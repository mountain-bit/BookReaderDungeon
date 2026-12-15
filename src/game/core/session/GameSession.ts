import { synthesizeBooksFromDream } from '../books/bookSynthesis';
import {
  autoStockShelves,
  buyFurniture,
  claimEmergencyBook,
  createInitialBookshopAndMeta,
  fulfillCommission,
  moveFurniture,
  placeBookOnShelf,
  purchaseMetaUpgrade,
  quickSellBook,
  removeBookFromShelf,
  setPricePolicy,
  simulateShopDay,
} from '../bookshop/bookshopEngine';
import { initArenaCombat, stepArenaCombat } from '../combat/combatEngine';
import { generateArena } from '../dream/arenaGenerator';
import {
  completeDreamMapNode,
  enterDreamMapNode,
  generateDreamMap,
} from '../dream/dreamMapGenerator';
import {
  createEmptyResourceBag,
  createInitialDreamTelemetry,
  recordTelemetryEntries,
  syncTelemetrySnapshot,
} from '../dream/dreamTelemetry';
import {
  executeVendorOffer,
  openVendorCamp,
  selectVendor,
} from '../dream/vendorSystem';
import { posEquals } from '../grid';
import {
  aggregateConsumedBooks,
  consumeBooksForRitual,
  generateHeroCandidates,
  rerollHeroCandidates,
} from '../hero/heroGenerator';
import {
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import type { DomainEvent } from '../shared/domainEvents';
import { GameCoreError, InvalidActionError } from '../shared/errors';
import { formatInstanceId, type BookInstanceId, type EntityInstanceId } from '../shared/ids';
import {
  clampBookLevel,
  SAVE_SCHEMA_VERSION,
  type ActiveDreamState,
  type BookInstance,
  type CombatCommand,
  type DreamSummaryState,
  type GameCommand,
  type GamePhase,
  type RunOutcome,
  type SaveGameState,
} from '../shared/types';
import {
  deserializeSaveState,
  sanitizeSaveState,
  serializeSaveState,
  type SaveLoadResult,
} from '../persistence/saveSerializer';
import { MemoryStorageAdapter, type SaveStorageAdapter } from '../persistence/storageAdapter';

export interface GameSessionOptions {
  readonly registries: GameRegistries;
  readonly balance?: GameBalanceConfig;
  readonly storage?: SaveStorageAdapter;
  readonly masterSeed?: number;
  readonly nowIso?: () => string;
}

export type DispatchResult =
  | {
      readonly ok: true;
      readonly state: SaveGameState;
      readonly events: readonly DomainEvent[];
    }
  | {
      readonly ok: false;
      readonly errorCode: string;
      readonly errorMessage: string;
      readonly state: SaveGameState;
      readonly events: readonly DomainEvent[];
    };

/**
 * Główna maszyna stanów i orkiestrator 6 faz gry oraz 30 komend GameCommand.
 */
export class GameSession {
  private registries: GameRegistries;
  private balance: GameBalanceConfig;
  private readonly storage: SaveStorageAdapter;
  private readonly nowIso: () => string;
  private rng: SeededRng;
  private state: SaveGameState;

  constructor(options: GameSessionOptions) {
    this.registries = options.registries;
    this.balance = deepFreezeBalanceConfig(options.balance ?? DEFAULT_BALANCE_CONFIG);
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    const seed = options.masterSeed ?? 202604;
    this.rng = new SeededRng(seed);
    this.state = this.buildNewGameState(seed);
  }

  getState(): SaveGameState {
    return this.state;
  }

  getRegistries(): GameRegistries {
    return this.registries;
  }

  getBalance(): GameBalanceConfig {
    return this.balance;
  }

  /**
   * Przeładowuje rejestry i opcjonalną konfigurację balansu w locie, bezpiecznie sanitizując stan gry.
   */
  reloadContent(
    nextRegistries: GameRegistries,
    nextBalance?: GameBalanceConfig,
  ): { readonly state: SaveGameState; readonly warnings: readonly string[] } {
    this.registries = nextRegistries;
    if (nextBalance !== undefined) {
      this.balance = deepFreezeBalanceConfig(nextBalance);
    }
    const sanitized = sanitizeSaveState(this.state, this.registries, this.balance);
    this.state = sanitized.state;
    this.rng = new SeededRng(this.state.masterSeed);
    this.rng.setState(this.state.rngState);
    return { state: this.state, warnings: sanitized.warnings };
  }

  /**
   * Podmienia bieżący stan sesji (np. z Sandbox DevTools lub importu snapshotu) po sanitizacji.
   */
  applySnapshot(
    nextState: SaveGameState,
    options: { readonly persist?: boolean } = {},
  ): { readonly state: SaveGameState; readonly warnings: readonly string[] } {
    const sanitized = sanitizeSaveState(nextState, this.registries, this.balance);
    this.state = {
      ...sanitized.state,
      savedAtIso: this.nowIso(),
    };
    this.rng = new SeededRng(this.state.masterSeed);
    this.rng.setState(this.state.rngState);
    if (options.persist) {
      this.saveToStorage();
    }
    return { state: this.state, warnings: sanitized.warnings };
  }

  startNewGame(masterSeed = this.state.masterSeed): SaveGameState {
    this.rng = new SeededRng(masterSeed);
    this.state = this.buildNewGameState(masterSeed);
    this.saveToStorage();
    return this.state;
  }

  saveToStorage(): void {
    this.storage.saveRaw(serializeSaveState(this.state));
  }

  loadFromStorage(): SaveLoadResult {
    const raw = this.storage.loadRaw();
    if (raw === null) {
      return { ok: false, error: 'Brak zapisanego stanu gry w pamięci.' };
    }
    return this.importSaveJson(raw);
  }

  exportSaveJson(): string {
    return serializeSaveState(this.state);
  }

  importSaveJson(rawJson: string): SaveLoadResult {
    const res = deserializeSaveState(rawJson, this.registries, this.balance);
    if (res.ok) {
      this.state = res.state;
      this.rng = new SeededRng(res.state.masterSeed);
      this.rng.setState(res.state.rngState);
    }
    return res;
  }

  /**
   * Wykonuje dowolną z 30 typowanych komend GameCommand atomowo — błędy nie mutują stanu.
   */
  dispatch(command: GameCommand): DispatchResult {
    const prevState = this.state;
    const prevRngState = this.rng.getState();
    let uidCounter = this.state.nextUid;

    const allocUid = (kind = 'uid'): string => {
      const seq = uidCounter;
      uidCounter += 1;
      return formatInstanceId(kind, seq);
    };
    const allocSeq = (): number => {
      const seq = uidCounter;
      uidCounter += 1;
      return seq;
    };
    const allocBookId = (): BookInstanceId => allocUid('book');
    const allocEntityId = (): EntityInstanceId => allocUid('entity');

    try {
      const outcome = this.processCommand(
        command,
        prevState,
        allocUid,
        allocSeq,
        allocBookId,
        allocEntityId,
      );

      this.state = {
        ...outcome.state,
        savedAtIso: this.nowIso(),
        rngState: this.rng.getState(),
        nextUid: uidCounter,
      };
      this.saveToStorage();

      return {
        ok: true,
        state: this.state,
        events: outcome.events,
      };
    } catch (err) {
      this.state = prevState;
      this.rng.setState(prevRngState);

      const errorCode =
        err instanceof InvalidActionError
          ? err.code
          : err instanceof GameCoreError
            ? err.name
            : 'INTERNAL_ACTION_ERROR';
      const errorMessage = err instanceof Error ? err.message : 'Nieznany błąd akcji.';

      return {
        ok: false,
        errorCode,
        errorMessage,
        state: this.state,
        events: [{ type: 'ToastEmitted', kind: 'error', message: errorMessage }],
      };
    }
  }

  private buildNewGameState(masterSeed: number): SaveGameState {
    let uidCounter = 1;
    const allocUid = (): string => {
      const seq = uidCounter;
      uidCounter += 1;
      return formatInstanceId('uid', seq);
    };
    const allocBookId = (): BookInstanceId => {
      const seq = uidCounter;
      uidCounter += 1;
      return formatInstanceId('book', seq);
    };

    const init = createInitialBookshopAndMeta({
      registries: this.registries,
      rng: this.rng,
      nextUid: allocUid,
      nextBookId: allocBookId,
      balance: this.balance,
    });

    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAtIso: this.nowIso(),
      masterSeed,
      rngState: this.rng.getState(),
      nextUid: uidCounter,
      phase: 'bookshop',
      booksById: init.booksById,
      bookshop: init.bookshop,
      meta: init.meta,
      activeDream: null,
      lastDreamSummary: null,
    };
  }

  private assertPhase(current: GamePhase, expected: GamePhase | readonly GamePhase[]): void {
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (!allowed.includes(current)) {
      throw new InvalidActionError(
        'INVALID_GAME_PHASE',
        `Komenda niedostępna w fazie "${current}".`,
      );
    }
  }

  private processCommand(
    cmd: GameCommand,
    state: SaveGameState,
    allocUid: (kind?: string) => string,
    allocSeq: () => number,
    allocBookId: () => BookInstanceId,
    allocEntityId: () => EntityInstanceId,
  ): { readonly state: SaveGameState; readonly events: readonly DomainEvent[] } {
    switch (cmd.type) {
      // ===== 1. Księgarnia (11) =====
      case 'bookshop/place_book': {
        this.assertPhase(state.phase, 'bookshop');
        const bookshop = placeBookOnShelf(
          state.bookshop,
          state.booksById,
          cmd.bookId,
          cmd.shelfInstanceId,
          cmd.slotIndex,
        );
        return { state: { ...state, bookshop }, events: [] };
      }
      case 'bookshop/remove_book': {
        this.assertPhase(state.phase, 'bookshop');
        const bookshop = removeBookFromShelf(state.bookshop, cmd.shelfInstanceId, cmd.slotIndex);
        return { state: { ...state, bookshop }, events: [] };
      }
      case 'bookshop/auto_stock': {
        this.assertPhase(state.phase, 'bookshop');
        const bookshop = autoStockShelves(state.bookshop, state.booksById, this.registries, this.balance);
        return {
          state: { ...state, bookshop },
          events: [{ type: 'ToastEmitted', kind: 'info', message: 'Uzupełniono półki automatycznie.' }],
        };
      }
      case 'bookshop/buy_furniture': {
        this.assertPhase(state.phase, 'bookshop');
        const bookshop = buyFurniture(
          state.bookshop,
          cmd.kind,
          cmd.defId,
          cmd.gridPos,
          this.registries,
          () => allocUid(cmd.kind),
        );
        return { state: { ...state, bookshop }, events: [] };
      }
      case 'bookshop/move_furniture': {
        this.assertPhase(state.phase, 'bookshop');
        const bookshop = moveFurniture(state.bookshop, cmd.kind, cmd.instanceId, cmd.gridPos);
        return { state: { ...state, bookshop }, events: [] };
      }
      case 'bookshop/set_price_policy': {
        this.assertPhase(state.phase, 'bookshop');
        return {
          state: { ...state, bookshop: setPricePolicy(state.bookshop, cmd.policy) },
          events: [],
        };
      }
      case 'bookshop/fulfill_commission': {
        this.assertPhase(state.phase, 'bookshop');
        const res = fulfillCommission({
          bookshop: state.bookshop,
          booksById: state.booksById,
          commissionId: cmd.commissionId,
          bookId: cmd.bookId,
          balance: this.balance,
        });
        return {
          state: { ...state, bookshop: res.bookshop, booksById: res.booksById },
          events: res.events,
        };
      }
      case 'bookshop/buy_upgrade': {
        this.assertPhase(state.phase, 'bookshop');
        const res = purchaseMetaUpgrade(state.bookshop, state.meta, cmd.upgradeId, this.registries);
        return {
          state: { ...state, bookshop: res.bookshop, meta: res.meta },
          events: res.events,
        };
      }
      case 'bookshop/open_shop': {
        this.assertPhase(state.phase, 'bookshop');
        const res = simulateShopDay({
          bookshop: state.bookshop,
          booksById: state.booksById,
          meta: state.meta,
          registries: this.registries,
          rng: this.rng,
          nextUid: () => allocUid('shop'),
          balance: this.balance,
        });
        return {
          state: { ...state, bookshop: res.bookshop, booksById: res.booksById },
          events: res.events,
        };
      }
      case 'bookshop/claim_emergency_book': {
        this.assertPhase(state.phase, 'bookshop');
        const res = claimEmergencyBook(
          state.bookshop,
          state.booksById,
          state.meta,
          this.registries,
          this.rng,
          allocBookId,
          this.balance,
        );
        return {
          state: { ...state, bookshop: res.bookshop, booksById: res.booksById },
          events: res.events,
        };
      }
      case 'bookshop/quick_sell_book': {
        this.assertPhase(state.phase, 'bookshop');
        const res = quickSellBook(state.bookshop, state.booksById, cmd.bookId, this.balance);
        return {
          state: { ...state, bookshop: res.bookshop, booksById: res.booksById },
          events: res.events,
        };
      }

      // ===== 2. Rytuał Snu (5) =====
      case 'ritual/open': {
        this.assertPhase(state.phase, 'bookshop');
        if (Object.keys(state.booksById).length === 0) {
          throw new InvalidActionError(
            'NO_BOOKS_FOR_RITUAL',
            'Nie masz żadnych książek do Rytuału Snu. Odbierz darmową broszurę zapasową!',
          );
        }
        const dreamSeed = this.rng.nextInt(1, 0x7fffffff);
        const placeholderTelemetry = createInitialDreamTelemetry({
          dreamSeed,
          consumedBooks: [],
          hero: {
            entityId: 'inst:entity:placeholder',
            name: '',
            classId: this.registries.classes.ids()[0] ?? ('class:vanguard' as const),
            level: 1,
            xp: 0,
            xpToNextLevel: 40,
            baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
            domainLevels: {},
            currentHp: 1,
            currentMana: 1,
            loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
            featIds: [],
            abilityIds: [],
            abilityCooldowns: {},
            statuses: [],
          },
          totalArenas: 5,
        });

        const activeDream: ActiveDreamState = {
          dreamSeed,
          rngState: this.rng.getState(),
          ritualCommitted: false,
          consumedBooks: [],
          ritualCandidates: [],
          rerollsRemaining: state.meta.rerollsPerDream,
          hero: null,
          resources: createEmptyResourceBag(),
          currentNodeId: null,
          mapState: null,
          activeArenaState: null,
          activeVendorState: null,
          telemetry: placeholderTelemetry,
        };

        return {
          state: { ...state, phase: 'dream_ritual', activeDream },
          events: [{ type: 'PhaseChanged', prev: 'bookshop', next: 'dream_ritual' }],
        };
      }
      case 'ritual/cancel': {
        this.assertPhase(state.phase, 'dream_ritual');
        if (state.activeDream?.ritualCommitted) {
          throw new InvalidActionError(
            'RITUAL_ALREADY_COMMITTED',
            'Książki zostały już spalone w Rytuale Snu — musisz wybrać bohatera.',
          );
        }
        return {
          state: { ...state, phase: 'bookshop', activeDream: null },
          events: [{ type: 'PhaseChanged', prev: 'dream_ritual', next: 'bookshop' }],
        };
      }
      case 'ritual/commit_books': {
        this.assertPhase(state.phase, 'dream_ritual');
        const dream = state.activeDream;
        if (!dream || dream.ritualCommitted) {
          throw new InvalidActionError(
            'RITUAL_ALREADY_COMMITTED',
            'Książki zostały już zatwierdzone w tym rytuale.',
          );
        }

        const consumed = consumeBooksForRitual(
          cmd.bookIds,
          state.booksById,
          state.bookshop,
          state.meta,
        );
        const profile = aggregateConsumedBooks(consumed.consumedBooks, state.meta, this.balance.hero);
        const candidates = generateHeroCandidates({
          consumedBooks: consumed.consumedBooks,
          meta: state.meta,
          registries: this.registries,
          rng: this.rng,
          nextEntityId: allocEntityId,
          nextItemInstanceId: () => allocUid('item'),
          balance: this.balance.hero,
        });

        const nextDream: ActiveDreamState = {
          ...dream,
          rngState: this.rng.getState(),
          ritualCommitted: true,
          consumedBooks: consumed.consumedBooks,
          ritualCandidates: candidates,
        };

        return {
          state: {
            ...state,
            booksById: consumed.nextBooksById,
            bookshop: consumed.nextBookshop,
            activeDream: nextDream,
          },
          events: [
            {
              type: 'RitualBooksConsumed',
              consumedBooks: consumed.consumedBooks,
              startingHeroLevel: profile.startingLevel,
              domainLevels: profile.domainLevels,
            },
            {
              type: 'RitualCandidatesRolled',
              candidates,
              rerollsRemaining: dream.rerollsRemaining,
            },
          ],
        };
      }
      case 'ritual/reroll': {
        this.assertPhase(state.phase, 'dream_ritual');
        const dream = state.activeDream;
        if (!dream || !dream.ritualCommitted) {
          throw new InvalidActionError(
            'RITUAL_NOT_COMMITTED',
            'Najpierw wybierz i spal książki, aby przerzucać kandydatów.',
          );
        }

        const reroll = rerollHeroCandidates({
          consumedBooks: dream.consumedBooks,
          meta: state.meta,
          rerollsRemaining: dream.rerollsRemaining,
          rngState: this.rng.getState(),
          registries: this.registries,
          nextEntityId: allocEntityId,
          nextItemInstanceId: () => allocUid('item'),
          balance: this.balance.hero,
        });
        this.rng.setState(reroll.nextRngState);

        return {
          state: {
            ...state,
            activeDream: {
              ...dream,
              rngState: reroll.nextRngState,
              ritualCandidates: reroll.candidates,
              rerollsRemaining: reroll.rerollsRemaining,
            },
          },
          events: [
            {
              type: 'RitualCandidatesRolled',
              candidates: reroll.candidates,
              rerollsRemaining: reroll.rerollsRemaining,
            },
          ],
        };
      }
      case 'ritual/select_hero': {
        this.assertPhase(state.phase, 'dream_ritual');
        const dream = state.activeDream;
        if (!dream || !dream.ritualCommitted) {
          throw new InvalidActionError(
            'RITUAL_NOT_COMMITTED',
            'Najpierw zatwierdź książki i wylosuj kandydatów.',
          );
        }
        const chosen = dream.ritualCandidates[cmd.candidateIndex];
        if (!chosen) {
          throw new InvalidActionError(
            'INVALID_CANDIDATE_INDEX',
            `Nieprawidłowy indeks kandydata: ${cmd.candidateIndex}.`,
          );
        }

        const profile = aggregateConsumedBooks(dream.consumedBooks, state.meta, this.balance.hero);
        const mapState = generateDreamMap({
          mapSeed: dream.dreamSeed,
          dreamDifficultyLevel: chosen.level,
          preferredDomainWeights: profile.consumedDomainWeights,
          registries: this.registries,
          balance: this.balance.dreamMap,
        });

        // Ścieżka do bossa przechodzi 1 węzeł na warstwę; vendor_camp jest na warstwie przed-bossowej opcjonalny
        const telemetry = createInitialDreamTelemetry({
          dreamSeed: dream.dreamSeed,
          consumedBooks: dream.consumedBooks,
          hero: chosen,
          totalArenas: Math.max(1, mapState.totalLayers - 1),
        });

        return {
          state: {
            ...state,
            phase: 'dream_map',
            activeDream: {
              ...dream,
              hero: chosen,
              mapState,
              telemetry,
            },
          },
          events: [
            { type: 'RitualHeroSelected', hero: chosen },
            { type: 'PhaseChanged', prev: 'dream_ritual', next: 'dream_map' },
          ],
        };
      }

      // ===== 3. Mapa Snu (2) =====
      case 'dream/enter_node': {
        this.assertPhase(state.phase, 'dream_map');
        const dream = state.activeDream;
        if (!dream || !dream.mapState || !dream.hero) {
          throw new InvalidActionError('DREAM_MAP_MISSING', 'Brak aktywnej mapy snu.');
        }

        const updatedMap = enterDreamMapNode(dream.mapState, cmd.nodeId);
        const targetNode = updatedMap.nodesById[cmd.nodeId];
        if (!targetNode) {
          throw new InvalidActionError('NODE_NOT_FOUND', `Nieznany węzeł ${cmd.nodeId}.`);
        }

        if (targetNode.type === 'vendor_camp') {
          const camp = openVendorCamp({
            arenaNodeId: targetNode.id,
            vendorIds: targetNode.vendorIds ?? this.registries.vendors.ids(),
            hero: dream.hero,
            resources: dream.resources,
            difficultyLevel: targetNode.difficultyLevel,
            themeDomainId: targetNode.themeDomainId,
            registries: this.registries,
            rng: this.rng,
            nextUid: () => allocUid('vendor'),
            balance: this.balance,
          });

          return {
            state: {
              ...state,
              phase: 'dream_vendor',
              activeDream: {
                ...dream,
                currentNodeId: targetNode.id,
                mapState: updatedMap,
                activeVendorState: camp.vendorState,
                activeArenaState: null,
              },
            },
            events: [
              { type: 'DreamNodeEntered', nodeId: targetNode.id },
              ...camp.events,
              { type: 'PhaseChanged', prev: 'dream_map', next: 'dream_vendor' },
            ],
          };
        }

        const arenaSpec = generateArena({
          node: targetNode,
          registries: this.registries,
          nextEntityId: allocEntityId,
          nextInteractableId: () => allocUid('inter'),
          balance: this.balance,
        });
        const combatInit = initArenaCombat({
          arenaNodeId: arenaSpec.arenaNodeId,
          grid: arenaSpec.grid,
          hero: dream.hero,
          heroStartPos: arenaSpec.heroStartPos,
          enemies: arenaSpec.enemies,
          interactables: arenaSpec.interactables,
          exitPortalPos: arenaSpec.exitPortalPos,
          registries: this.registries,
          rng: this.rng,
          difficultyLevel: arenaSpec.difficultyLevel,
          nextUid: () => allocUid('tele'),
          nextEntityId: allocEntityId,
          nextTelemetrySeq: allocSeq,
          balance: this.balance,
        });

        return {
          state: {
            ...state,
            phase: 'dream_arena',
            activeDream: {
              ...dream,
              currentNodeId: targetNode.id,
              mapState: updatedMap,
              hero: combatInit.hero,
              activeArenaState: combatInit.arena,
              activeVendorState: null,
            },
          },
          events: [
            { type: 'DreamNodeEntered', nodeId: targetNode.id },
            ...combatInit.events,
            { type: 'PhaseChanged', prev: 'dream_map', next: 'dream_arena' },
          ],
        };
      }
      case 'dream/abandon': {
        this.assertPhase(state.phase, ['dream_map', 'dream_arena', 'dream_vendor']);
        return this.finalizeDreamRun(state, 'defeat', allocBookId);
      }

      // ===== 4. Arena Walki (8) =====
      case 'arena/move':
      case 'arena/attack':
      case 'arena/switch_weapon':
      case 'arena/cast_ability':
      case 'arena/interact':
      case 'arena/defend':
      case 'arena/end_turn':
      case 'arena/exit_portal': {
        this.assertPhase(state.phase, 'dream_arena');
        const dream = state.activeDream;
        if (!dream || !dream.activeArenaState || !dream.hero || !dream.currentNodeId || !dream.mapState) {
          throw new InvalidActionError('ARENA_NOT_ACTIVE', 'Brak aktywnej areny walki.');
        }

        const combatCmd = this.translateArenaCommand(cmd, dream);
        const currentNode = dream.mapState.nodesById[dream.currentNodeId];

        const stepRes = stepArenaCombat({
          arena: dream.activeArenaState,
          hero: dream.hero,
          resources: dream.resources,
          command: combatCmd,
          registries: this.registries,
          rng: this.rng,
          nextEntityId: allocEntityId,
          nextUid: () => allocUid('cmb'),
          nextTelemetrySeq: allocSeq,
          difficultyLevel: currentNode?.difficultyLevel ?? 1,
          balance: this.balance,
        });

        let nextTelemetry = recordTelemetryEntries(
          dream.telemetry,
          stepRes.telemetryEntries,
          this.registries,
        );
        nextTelemetry = syncTelemetrySnapshot(
          nextTelemetry,
          stepRes.hero,
          stepRes.resources,
          cmd.type === 'arena/end_turn' ? 1 : 0,
        );

        const updatedState: SaveGameState = {
          ...state,
          activeDream: {
            ...dream,
            hero: stepRes.hero,
            resources: stepRes.resources,
            activeArenaState: stepRes.arena,
            telemetry: nextTelemetry,
          },
        };

        if (stepRes.arena.activePhase === 'hero_defeated') {
          const fin = this.finalizeDreamRun(updatedState, 'defeat', allocBookId);
          return {
            state: fin.state,
            events: [...stepRes.events, ...fin.events],
          };
        }

        if (stepRes.exitedArena) {
          const nextMap = completeDreamMapNode(dream.mapState, dream.currentNodeId);
          const isBossCleared = dream.currentNodeId === dream.mapState.bossNodeId;

          const clearedDreamState: SaveGameState = {
            ...updatedState,
            activeDream: {
              ...updatedState.activeDream!,
              mapState: nextMap,
              currentNodeId: null,
              activeArenaState: null,
            },
          };

          if (isBossCleared) {
            const fin = this.finalizeDreamRun(clearedDreamState, 'victory', allocBookId);
            return {
              state: fin.state,
              events: [...stepRes.events, ...fin.events],
            };
          }

          return {
            state: {
              ...clearedDreamState,
              phase: 'dream_map',
            },
            events: [
              ...stepRes.events,
              { type: 'PhaseChanged', prev: 'dream_arena', next: 'dream_map' },
            ],
          };
        }

        return { state: updatedState, events: stepRes.events };
      }

      // ===== 5. Obóz NPC (3) =====
      case 'vendor/select_vendor': {
        this.assertPhase(state.phase, 'dream_vendor');
        const dream = state.activeDream;
        if (!dream?.activeVendorState) {
          throw new InvalidActionError('VENDOR_NOT_ACTIVE', 'Brak aktywnego obozu NPC.');
        }
        return {
          state: {
            ...state,
            activeDream: {
              ...dream,
              activeVendorState: selectVendor(dream.activeVendorState, cmd.vendorId),
            },
          },
          events: [],
        };
      }
      case 'vendor/execute_offer': {
        this.assertPhase(state.phase, 'dream_vendor');
        const dream = state.activeDream;
        if (!dream || !dream.activeVendorState || !dream.hero || !dream.currentNodeId || !dream.mapState) {
          throw new InvalidActionError('VENDOR_NOT_ACTIVE', 'Brak aktywnego obozu NPC.');
        }
        const node = dream.mapState.nodesById[dream.currentNodeId];
        const res = executeVendorOffer({
          vendorState: dream.activeVendorState,
          offerId: cmd.offerId,
          targetWeaponSlot: cmd.targetWeaponSlot,
          hero: dream.hero,
          resources: dream.resources,
          difficultyLevel: node?.difficultyLevel ?? 1,
          themeDomainId: node?.themeDomainId ?? (this.registries.domains.ids()[0] ?? ('domain:alchemy' as const)),
          registries: this.registries,
          rng: this.rng,
          nextUid: () => allocUid('item'),
          nextTelemetrySeq: allocSeq,
          balance: this.balance,
        });

        let nextTelemetry = recordTelemetryEntries(
          dream.telemetry,
          res.telemetryEntries,
          this.registries,
        );
        nextTelemetry = syncTelemetrySnapshot(nextTelemetry, res.hero, res.resources, 0);

        return {
          state: {
            ...state,
            activeDream: {
              ...dream,
              hero: res.hero,
              resources: res.resources,
              activeVendorState: res.vendorState,
              telemetry: nextTelemetry,
            },
          },
          events: res.events,
        };
      }
      case 'vendor/leave': {
        this.assertPhase(state.phase, 'dream_vendor');
        const dream = state.activeDream;
        if (!dream || !dream.mapState || !dream.currentNodeId) {
          throw new InvalidActionError('VENDOR_NOT_ACTIVE', 'Brak aktywnego obozu NPC.');
        }
        const nextMap = completeDreamMapNode(dream.mapState, dream.currentNodeId);
        return {
          state: {
            ...state,
            phase: 'dream_map',
            activeDream: {
              ...dream,
              mapState: nextMap,
              currentNodeId: null,
              activeVendorState: null,
            },
          },
          events: [{ type: 'PhaseChanged', prev: 'dream_vendor', next: 'dream_map' }],
        };
      }

      // ===== 6. Podsumowanie Snu (1) =====
      case 'summary/claim': {
        this.assertPhase(state.phase, 'dream_summary');
        const summary = state.lastDreamSummary;
        if (!summary) {
          throw new InvalidActionError('NO_DREAM_SUMMARY', 'Brak podsumowania snu do odebrania.');
        }
        if (summary.claimed) {
          return {
            state: { ...state, phase: 'bookshop', bookshop: { ...state.bookshop, dayPhase: 'prep' } },
            events: [{ type: 'PhaseChanged', prev: 'dream_summary', next: 'bookshop' }],
          };
        }

        const nextBooksById: Record<BookInstanceId, BookInstance> = { ...state.booksById };
        const addedIds: BookInstanceId[] = [];
        let maxLevel = state.meta.highestBookLevelCrafted;

        for (const book of summary.generatedBooks) {
          nextBooksById[book.id] = book;
          addedIds.push(book.id);
          if (book.level > maxLevel) {
            maxLevel = clampBookLevel(book.level);
          }
        }

        return {
          state: {
            ...state,
            phase: 'bookshop',
            booksById: nextBooksById,
            bookshop: {
              ...state.bookshop,
              dayPhase: 'prep',
              storageBookIds: [...state.bookshop.storageBookIds, ...addedIds],
            },
            meta: {
              ...state.meta,
              totalDreamsCompleted: state.meta.totalDreamsCompleted + 1,
              highestBookLevelCrafted: maxLevel,
            },
            lastDreamSummary: { ...summary, claimed: true },
          },
          events: [
            {
              type: 'ToastEmitted',
              kind: 'success',
              message: `Dodano ${addedIds.length} nowych wyśnionych książek do magazynu!`,
            },
            { type: 'PhaseChanged', prev: 'dream_summary', next: 'bookshop' },
          ],
        };
      }
    }
  }

  private translateArenaCommand(
    cmd: Extract<GameCommand, { readonly type: `arena/${string}` }>,
    dream: ActiveDreamState,
  ): CombatCommand {
    switch (cmd.type) {
      case 'arena/move':
        return { type: 'move', targetPos: cmd.target };
      case 'arena/attack':
        return {
          type: 'attack_weapon',
          slot: cmd.slot ?? dream.hero!.loadout.activeWeaponSlot,
          targetPos: cmd.target,
        };
      case 'arena/switch_weapon':
        return { type: 'switch_weapon', slot: cmd.slot };
      case 'arena/cast_ability':
        return { type: 'use_ability', abilityId: cmd.abilityId, targetPos: cmd.target };
      case 'arena/interact': {
        let interId = cmd.interactableInstanceId;
        if (!interId && cmd.target && dream.activeArenaState) {
          interId = dream.activeArenaState.interactables.find((i) =>
            posEquals(i.pos, cmd.target!),
          )?.instanceId;
        }
        if (!interId) {
          throw new InvalidActionError(
            'INTERACTABLE_NOT_FOUND',
            'Nie wskazano prawidłowego obiektu interaktywnego.',
          );
        }
        return { type: 'interact', interactableInstanceId: interId };
      }
      case 'arena/defend':
        return { type: 'defend' };
      case 'arena/end_turn':
        return { type: 'end_turn' };
      case 'arena/exit_portal':
        return { type: 'exit_arena' };
    }
  }

  private finalizeDreamRun(
    state: SaveGameState,
    outcome: RunOutcome,
    allocBookId: () => BookInstanceId,
  ): { readonly state: SaveGameState; readonly events: readonly DomainEvent[] } {
    const dream = state.activeDream;
    if (!dream) {
      return {
        state: { ...state, phase: 'bookshop' },
        events: [{ type: 'PhaseChanged', prev: state.phase, next: 'bookshop' }],
      };
    }

    const syncedTelemetry = dream.hero
      ? syncTelemetrySnapshot(dream.telemetry, dream.hero, dream.resources, 0)
      : dream.telemetry;

    const synthesis = synthesizeBooksFromDream(
      {
        outcome,
        telemetry: syncedTelemetry,
        consumedBooks: dream.consumedBooks,
        dayCreated: state.bookshop.day,
        nextBookId: allocBookId,
      },
      this.registries,
      this.rng,
      this.registries,
      this.balance,
    );

    const summary: DreamSummaryState = {
      outcome,
      telemetry: syncedTelemetry,
      scoreBreakdown: synthesis.scoreBreakdown,
      totalScore: synthesis.scoreBreakdown.totalScore,
      generatedBooks: synthesis.books,
      claimed: false,
    };

    return {
      state: {
        ...state,
        phase: 'dream_summary',
        activeDream: null,
        lastDreamSummary: summary,
      },
      events: [
        {
          type: 'DreamBooksSynthesized',
          outcome,
          totalScore: synthesis.scoreBreakdown.totalScore,
          books: synthesis.books,
        },
        { type: 'PhaseChanged', prev: state.phase, next: 'dream_summary' },
      ],
    };
  }
}
