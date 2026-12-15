import {
  compileTerrainTable,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type {
  ArenaPresetBlueprint,
  BookPresetBlueprint,
  HeroBuildPresetBlueprint,
} from '../blueprints/contentPackTypes';
import { createBookInstance } from '../books/bookFactory';
import { synthesizeBooksFromDream } from '../books/bookSynthesis';
import { autoStockShelves } from '../bookshop/bookshopLayout';
import { computeShopTier } from '../bookshop/bookshopPricing';
import { recomputeProgressionFromUpgradeLevels } from '../bookshop/metaUpgrades';
import { initArenaCombat } from '../combat/combatEngine';
import { createEnemyInstance, type SpawnEnemySpec } from '../combat/enemyFactory';
import { computeWalkableBfs, generateArena } from '../dream/arenaGenerator';
import { instantiateArenaFromPreset } from '../dream/arenaPresets';
import { generateDreamMap } from '../dream/dreamMapGenerator';
import {
  createEmptyResourceBag,
  createInitialDreamTelemetry,
} from '../dream/dreamTelemetry';
import { openVendorCamp } from '../dream/vendorSystem';
import {
  getTile,
  inBounds,
  isWalkable,
  manhattanDistance,
  posEquals,
  posKey,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
} from '../grid';
import { calculateDerivedStats, xpToNextLevel } from '../hero/statCalculator';
import { applyStatus, removeStatus } from '../hero/statusSystem';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import { InvalidActionError } from '../shared/errors';
import { formatInstanceId } from '../shared/ids';
import {
  clampBookLevel,
  type AbilityId,
  type ActiveDreamState,
  type ArenaInteractableState,
  type ArenaNodeId,
  type ArmorInstance,
  type BookDomainTrait,
  type BookInstance,
  type BookInstanceId,
  type BookLevel,
  type BookshopState,
  type BossId,
  type DomainId,
  type DreamMapState,
  type DreamNodeType,
  type DreamSummaryState,
  type EnemyId,
  type EntityInstanceId,
  type FeatId,
  type GamePhase,
  type HeroClassId,
  type HeroState,
  type MetaUpgradeId,
  type SaveGameState,
  type ShieldInstance,
  type StatKey,
  type StatusId,
  type WeaponInstance,
} from '../shared/types';

export interface DevSandboxHost {
  getState(): SaveGameState;
  getRegistries(): GameRegistries;
  getBalance(): GameBalanceConfig;
  applySnapshot(
    nextState: SaveGameState,
    options?: { readonly persist?: boolean },
  ): { readonly state: SaveGameState; readonly warnings: readonly string[] };
  reloadContent?(registries: GameRegistries, balance?: GameBalanceConfig): unknown;
}

export interface DevSandboxControllerOptions {
  readonly bookPresets?: readonly BookPresetBlueprint[];
  readonly persist?: boolean;
}

export interface StartInstantArenaOptions {
  readonly heroPreset?: HeroBuildPresetBlueprint;
  readonly classId?: HeroClassId;
  readonly level?: number;
  readonly difficultyLevel: number;
  readonly arenaPreset?: ArenaPresetBlueprint;
  readonly nodeType?: Exclude<DreamNodeType, 'vendor_camp'>;
  readonly enemyIds?: readonly EnemyId[];
  readonly bossId?: BossId;
  readonly themeDomainId?: DomainId;
  readonly seed?: number;
}

const STAT_KEYS: readonly StatKey[] = [
  'speed',
  'reflex',
  'strength',
  'agility',
  'intelligence',
];

/**
 * Czysty kontroler Sandbox DevTools operujący przez `DevSandboxHost` (ZERO Phasera i ZERO DOM).
 */
export class DevSandboxController {
  private readonly host: DevSandboxHost;
  private readonly persist: boolean;
  private bookPresets: readonly BookPresetBlueprint[];

  constructor(host: DevSandboxHost, options: DevSandboxControllerOptions = {}) {
    this.host = host;
    this.persist = options.persist ?? false;
    this.bookPresets = [...(options.bookPresets ?? [])];
  }

  setBookPresets(presets: readonly BookPresetBlueprint[]): void {
    this.bookPresets = [...presets];
  }

  getBookPresets(): readonly BookPresetBlueprint[] {
    return this.bookPresets;
  }

  private commit(nextState: SaveGameState): SaveGameState {
    return this.host.applySnapshot(nextState, { persist: this.persist }).state;
  }

  /**
   * Zmienia złoto księgarni o `delta` (bezpiecznie przycięte od dołu do 0).
   */
  giveGold(delta: number): SaveGameState {
    const state = this.host.getState();
    const nextGold = Math.max(0, Math.round(state.bookshop.gold + delta));
    return this.commit({
      ...state,
      bookshop: {
        ...state.bookshop,
        gold: nextGold,
      },
    });
  }

  /**
   * Ustawia reputację księgarni i natychmiast przelicza poziom prestiżu `shopTier`.
   */
  setReputation(val: number): SaveGameState {
    const state = this.host.getState();
    const balance = this.host.getBalance();
    const nextRep = Math.max(0, Math.round(val));
    return this.commit({
      ...state,
      bookshop: {
        ...state.bookshop,
        reputation: nextRep,
        shopTier: computeShopTier(nextRep, balance),
      },
    });
  }

  /**
   * Tworzy książkę z presetu (ID lub obiektu `BookPresetBlueprint`) i umieszcza ją w magazynie lub na półkach.
   */
  spawnBookFromPreset(
    preset: string | BookPresetBlueprint,
    placement: 'storage' | 'auto_shelf' = 'storage',
    presetsOverride?: readonly BookPresetBlueprint[],
  ): SaveGameState {
    const bp =
      typeof preset === 'string'
        ? (presetsOverride ?? this.bookPresets).find((p) => p.id === preset)
        : preset;
    if (!bp) {
      throw new InvalidActionError(
        'BOOK_PRESET_NOT_FOUND',
        `Nie znaleziono presetu książki "${String(preset)}".`,
      );
    }

    return this.insertBookToShop(
      bp.level,
      bp.traits,
      bp.titleOverride,
      bp.baseValueOverride,
      placement,
    );
  }

  /**
   * Tworzy niestandardową książkę o zadanym poziomie i cechach domenowych.
   */
  spawnCustomBook(
    level: BookLevel | number,
    traits: readonly BookDomainTrait[],
    title?: string,
    placement: 'storage' | 'auto_shelf' = 'storage',
  ): SaveGameState {
    const registries = this.host.getRegistries();
    for (const trait of traits) {
      if (!registries.domains.tryGet(trait.domainId)) {
        throw new InvalidActionError(
          'UNKNOWN_DOMAIN',
          `Nieznana domena wiedzy "${trait.domainId}" w cesze książki.`,
        );
      }
    }
    return this.insertBookToShop(clampBookLevel(level), traits, title, undefined, placement);
  }

  private insertBookToShop(
    level: BookLevel,
    traits: readonly BookDomainTrait[],
    title: string | undefined,
    overrideBaseValue: number | undefined,
    placement: 'storage' | 'auto_shelf',
  ): SaveGameState {
    const state = this.host.getState();
    const registries = this.host.getRegistries();
    const balance = this.host.getBalance();
    const rng = new SeededRng(state.rngState || state.masterSeed || 1);

    let nextUid = state.nextUid;
    const bookId = formatInstanceId('book', nextUid);
    nextUid += 1;

    const book = createBookInstance(
      {
        id: bookId,
        level,
        traits,
        origin: { source: 'reward', dayCreated: state.bookshop.day },
        title,
        overrideBaseValue,
      },
      registries,
      rng,
      balance.books,
    );

    const nextBooksById: Record<BookInstanceId, BookInstance> = {
      ...state.booksById,
      [book.id]: book,
    };

    let nextBookshop: BookshopState = {
      ...state.bookshop,
      storageBookIds: [...state.bookshop.storageBookIds, book.id],
    };

    if (placement === 'auto_shelf') {
      nextBookshop = autoStockShelves(nextBookshop, nextBooksById, registries, balance);
    }

    return this.commit({
      ...state,
      nextUid,
      rngState: rng.getState(),
      booksById: nextBooksById,
      bookshop: nextBookshop,
    });
  }

  /**
   * Odblokowuje wszystkie domeny wiedzy oraz klasy bohaterów w meta-progresji.
   */
  unlockAllDomains(): SaveGameState {
    const state = this.host.getState();
    const registries = this.host.getRegistries();
    return this.commit({
      ...state,
      meta: {
        ...state.meta,
        unlockedDomainIds: registries.domains.ids(),
        unlockedClassIds: registries.classes.ids(),
      },
    });
  }

  /**
   * Ustawia poziom meta-ulepszenia księgarni i idempotentnie przelicza limity `meta` oraz rozmiar siatki sklepu.
   */
  setUpgradeLevel(upgradeId: MetaUpgradeId, level: number): SaveGameState {
    const state = this.host.getState();
    const registries = this.host.getRegistries();
    const balance = this.host.getBalance();
    const def = registries.upgrades.get(upgradeId);

    const clamped = Math.max(0, Math.min(def.maxLevel, Math.floor(level)));
    const nextLevels: Partial<Record<MetaUpgradeId, number>> = { ...state.meta.upgradeLevels };
    if (clamped === 0) {
      delete nextLevels[upgradeId];
    } else {
      nextLevels[upgradeId] = clamped;
    }

    const recomputed = recomputeProgressionFromUpgradeLevels(
      { ...state.meta, upgradeLevels: nextLevels },
      state.bookshop,
      registries,
      balance,
    );

    return this.commit({
      ...state,
      meta: recomputed.meta,
      bookshop: recomputed.bookshop,
    });
  }

  /**
   * Natychmiast uruchamia grywalną arenę walki z pełnym `ActiveDreamState`, `DreamMapState` i `ArenaRuntimeState`,
   * w pełni zgodną z `ArenaScene` oraz komendami `GameSession`.
   */
  startInstantArena(options: StartInstantArenaOptions): SaveGameState {
    const state = this.host.getState();
    const registries = this.host.getRegistries();
    const balance = this.host.getBalance();
    const seed = options.seed ?? (state.rngState || state.masterSeed || 202604);
    const rng = new SeededRng(seed);

    let uidCounter = state.nextUid;
    const allocUid = (kind: string): string => formatInstanceId(kind, uidCounter++);
    const allocSeq = (): number => uidCounter++;

    const hero = this.buildSandboxHero(options, registries, rng, allocUid, balance);

    const themeDomainId =
      options.themeDomainId ??
      (options.heroPreset?.domainLevels
        ? (Object.keys(options.heroPreset.domainLevels)[0] as DomainId | undefined)
        : undefined) ??
      registries.domains.ids()[0];

    if (!themeDomainId) {
      throw new InvalidActionError('EMPTY_DOMAIN_REGISTRY', 'Brak domen wiedzy w rejestrach gry.');
    }

    const difficultyLevel = Math.max(1, Math.round(options.difficultyLevel));
    const mapState = generateDreamMap(
      {
        mapSeed: seed,
        dreamDifficultyLevel: difficultyLevel,
        preferredDomainWeights: { [themeDomainId]: 3 },
        registries,
        balance: balance.dreamMap,
      },
      balance.dreamMap,
    );

    const nodeType: Exclude<DreamNodeType, 'vendor_camp'> =
      options.bossId !== undefined
        ? 'boss_arena'
        : options.arenaPreset?.nodeType ?? options.nodeType ?? 'combat_arena';

    const targetNodeId = this.selectSandboxMapNodeId(mapState, nodeType);
    const baseNode = mapState.nodesById[targetNodeId]!;
    const activeNode = {
      ...baseNode,
      type: nodeType,
      difficultyLevel,
      themeDomainId,
      bossId: options.bossId ?? baseNode.bossId ?? registries.bosses.ids()[0],
      status: 'active' as const,
    };

    const updatedMapState: DreamMapState = {
      ...mapState,
      nodesById: {
        ...mapState.nodesById,
        [targetNodeId]: activeNode,
      },
      visitedNodeIds: mapState.visitedNodeIds.includes(targetNodeId)
        ? mapState.visitedNodeIds
        : [...mapState.visitedNodeIds, targetNodeId],
    };

    const tileTable = compileTerrainTable(balance.terrain);
    let grid: GridMap;
    let heroStartPos: GridPos;
    let exitPortalPos: GridPos;
    let enemies: SpawnEnemySpec[];
    let interactables: ArenaInteractableState[];

    if (options.arenaPreset) {
      const preset = options.arenaPreset;
      if (preset.tiles.length !== preset.width * preset.height) {
        throw new InvalidActionError(
          'INVALID_ARENA_PRESET',
          `Preset areny "${preset.id}" ma niezgodną liczbę kafelków (${preset.tiles.length} vs ${preset.width * preset.height}).`,
        );
      }
      const fromPreset = instantiateArenaFromPreset(preset, registries, rng, {
        arenaNodeId: activeNode.id,
        difficultyLevel,
        nextUid: () => allocUid('inter'),
        nextEntityId: () => allocUid('entity') as EntityInstanceId,
        nextInteractableId: () => allocUid('inter'),
        balance,
      });
      grid = fromPreset.grid;
      heroStartPos = fromPreset.heroStartPos;
      exitPortalPos = fromPreset.exitPortalPos;
      interactables = [...fromPreset.interactables];

      if (options.bossId !== undefined || (options.enemyIds && options.enemyIds.length > 0)) {
        enemies = this.placeExplicitSandboxEnemies(
          grid,
          heroStartPos,
          exitPortalPos,
          interactables,
          options.enemyIds,
          options.bossId,
          difficultyLevel,
          registries,
          rng,
          () => allocUid('entity'),
          tileTable,
        );
      } else {
        enemies = [...fromPreset.enemies];
      }
    } else {
      const generated = generateArena(
        {
          node: activeNode,
          registries,
          nextEntityId: () => allocUid('entity'),
          nextInteractableId: () => allocUid('inter'),
          balance,
        },
        balance,
      );
      grid = generated.grid;
      heroStartPos = generated.heroStartPos;
      exitPortalPos = generated.exitPortalPos;
      interactables = [...generated.interactables];

      if (options.bossId !== undefined || (options.enemyIds && options.enemyIds.length > 0)) {
        enemies = this.placeExplicitSandboxEnemies(
          grid,
          heroStartPos,
          exitPortalPos,
          interactables,
          options.enemyIds,
          options.bossId,
          difficultyLevel,
          registries,
          rng,
          () => allocUid('entity'),
          tileTable,
        );
      } else {
        enemies = [...generated.enemies];
      }
    }

    const combatInit = initArenaCombat({
      arenaNodeId: activeNode.id,
      grid,
      hero,
      heroStartPos,
      enemies,
      interactables,
      exitPortalPos,
      registries,
      rng,
      difficultyLevel,
      balance,
      nextUid: () => allocUid('cmb'),
      nextEntityId: () => allocUid('entity'),
      nextTelemetrySeq: allocSeq,
    });

    const totalArenas = Object.values(updatedMapState.nodesById).filter(
      (n) => n.type !== 'vendor_camp',
    ).length;

    const telemetry = createInitialDreamTelemetry({
      dreamSeed: seed,
      consumedBooks: [],
      hero: combatInit.hero,
      totalArenas: Math.max(1, totalArenas),
    });

    const activeDream: ActiveDreamState = {
      dreamSeed: seed,
      rngState: rng.getState(),
      ritualCommitted: true,
      consumedBooks: [],
      ritualCandidates: [],
      rerollsRemaining: state.meta.rerollsPerDream,
      hero: combatInit.hero,
      resources: createEmptyResourceBag(),
      currentNodeId: activeNode.id,
      mapState: updatedMapState,
      activeArenaState: combatInit.arena,
      activeVendorState: null,
      telemetry,
    };

    return this.commit({
      ...state,
      nextUid: uidCounter,
      rngState: rng.getState(),
      phase: 'dream_arena',
      activeDream,
    });
  }

  /**
   * Przywraca bohaterowi pełne punkty życia oraz many w aktywnym śnie.
   */
  healHeroFull(): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    if (!dream?.hero) {
      throw new InvalidActionError('HERO_NOT_ACTIVE', 'Brak aktywnego bohatera w śnie.');
    }
    const derived = calculateDerivedStats(dream.hero, this.host.getRegistries(), {}, this.host.getBalance().hero);
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        hero: {
          ...dream.hero,
          currentHp: derived.maxHp,
          currentMana: derived.maxMana,
        },
      },
    });
  }

  /**
   * Bezpośrednio ustawia aktualne PŻ oraz Manę aktywnego bohatera (w granicach `[0, max]`).
   */
  setHeroVitals(hp: number, mana: number): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    if (!dream?.hero) {
      throw new InvalidActionError('HERO_NOT_ACTIVE', 'Brak aktywnego bohatera w śnie.');
    }
    const derived = calculateDerivedStats(dream.hero, this.host.getRegistries(), {}, this.host.getBalance().hero);
    const nextHp = Math.max(0, Math.min(derived.maxHp, Math.round(hp)));
    const nextMana = Math.max(0, Math.min(derived.maxMana, Math.round(mana)));
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        hero: {
          ...dream.hero,
          currentHp: nextHp,
          currentMana: nextMana,
        },
      },
    });
  }

  /**
   * Nakłada status bojowy na aktywnego bohatera wg polityki stackowania z rejestru statusów.
   */
  addHeroStatus(statusId: StatusId, turns: number, stacks = 1): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    if (!dream?.hero) {
      throw new InvalidActionError('HERO_NOT_ACTIVE', 'Brak aktywnego bohatera w śnie.');
    }
    const registries = this.host.getRegistries();
    registries.statuses.get(statusId);
    const nextStatuses = applyStatus(
      dream.hero.statuses,
      {
        statusId,
        durationTurns: Math.max(1, Math.round(turns)),
        stacks: Math.max(1, Math.round(stacks)),
        sourceEntityId: dream.hero.entityId,
      },
      registries,
    );
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        hero: {
          ...dream.hero,
          statuses: nextStatuses,
        },
      },
    });
  }

  /**
   * Usuwa wybrany status z aktywnego bohatera.
   */
  removeHeroStatus(statusId: StatusId): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    if (!dream?.hero) {
      throw new InvalidActionError('HERO_NOT_ACTIVE', 'Brak aktywnego bohatera w śnie.');
    }
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        hero: {
          ...dream.hero,
          statuses: removeStatus(dream.hero.statuses, statusId),
        },
      },
    });
  }

  /**
   * Dodaje punkty akcji (AP) i punkty ruchu (MP) bohaterowi na aktywnej arenie walki.
   */
  grantCombatApMp(ap: number, mp: number): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    const arena = dream?.activeArenaState;
    if (!dream || !arena) {
      throw new InvalidActionError('ARENA_NOT_ACTIVE', 'Brak aktywnej areny walki.');
    }
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        activeArenaState: {
          ...arena,
          heroRemainingAp: Math.max(0, arena.heroRemainingAp + Math.round(ap)),
          heroRemainingMp: Math.max(0, arena.heroRemainingMp + Math.round(mp)),
        },
      },
    });
  }

  /**
   * Spawnuje nowego przeciwnika lub bossa na wskazanym wolnym polu aktywnej areny.
   */
  spawnEnemyInArena(
    definitionId: EnemyId | BossId,
    kind: 'enemy' | 'boss',
    pos: GridPos,
    level?: number,
  ): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    const arena = dream?.activeArenaState;
    if (!dream || !arena) {
      throw new InvalidActionError('ARENA_NOT_ACTIVE', 'Brak aktywnej areny walki.');
    }
    const registries = this.host.getRegistries();
    const balance = this.host.getBalance();
    const tileTable = compileTerrainTable(balance.terrain);
    if (!inBounds(arena.grid, pos.x, pos.y) || !isWalkable(arena.grid, pos.x, pos.y, tileTable)) {
      throw new InvalidActionError(
        'INVALID_SPAWN_POS',
        `Pole (${pos.x}, ${pos.y}) jest poza mapą lub nieprzechodnie.`,
      );
    }
    if (posEquals(arena.heroPos, pos)) {
      throw new InvalidActionError(
        'SPAWN_POS_OCCUPIED',
        `Pole (${pos.x}, ${pos.y}) zajmuje bohater.`,
      );
    }
    if (arena.enemies.some((e) => e.currentHp > 0 && posEquals(e.pos, pos))) {
      throw new InvalidActionError(
        'SPAWN_POS_OCCUPIED',
        `Pole (${pos.x}, ${pos.y}) zajmuje inny przeciwnik.`,
      );
    }
    const hasBlockingInter = arena.interactables.some((inter) => {
      if (!posEquals(inter.pos, pos)) return false;
      return registries.interactables.tryGet(inter.interactableId)?.blocksMovement === true;
    });
    if (hasBlockingInter) {
      throw new InvalidActionError(
        'SPAWN_POS_OCCUPIED',
        `Pole (${pos.x}, ${pos.y}) blokuje obiekt interaktywny.`,
      );
    }

    const nodeDiff =
      dream.currentNodeId && dream.mapState
        ? (dream.mapState.nodesById[dream.currentNodeId]?.difficultyLevel ?? 1)
        : 1;
    const effectiveLevel = Math.max(1, level ?? nodeDiff);

    let nextUid = state.nextUid;
    const entityId = formatInstanceId('entity', nextUid) as EntityInstanceId;
    nextUid += 1;

    const spawned = createEnemyInstance(
      {
        entityId,
        definitionKind: kind,
        definitionId,
        pos,
        level: effectiveLevel,
      },
      registries,
      effectiveLevel,
      balance,
    );

    return this.commit({
      ...state,
      nextUid,
      activeDream: {
        ...dream,
        activeArenaState: {
          ...arena,
          activePhase: arena.activePhase === 'arena_cleared' ? 'player_turn' : arena.activePhase,
          exitPortalUnlocked:
            arena.activePhase === 'arena_cleared' ? false : arena.exitPortalUnlocked,
          enemies: [...arena.enemies, spawned],
        },
      },
    });
  }

  /**
   * Natychmiast eliminuje wskazanego przeciwnika z aktywnej areny i otwiera portal po wybiciu wrogów.
   */
  killEnemyInArena(entityId: EntityInstanceId): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    const arena = dream?.activeArenaState;
    if (!dream || !arena) {
      throw new InvalidActionError('ARENA_NOT_ACTIVE', 'Brak aktywnej areny walki.');
    }
    const exists = arena.enemies.some((e) => e.entityId === entityId);
    if (!exists) {
      throw new InvalidActionError(
        'ENEMY_NOT_FOUND',
        `Nie znaleziono przeciwnika "${entityId}" na aktywnej arenie.`,
      );
    }

    const remainingEnemies = arena.enemies.filter((e) => e.entityId !== entityId);
    const remainingTelegraphs = arena.activeTelegraphs.filter(
      (t) => t.sourceEntityId !== entityId,
    );
    const allDead = remainingEnemies.filter((e) => e.currentHp > 0).length === 0;

    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        activeArenaState: {
          ...arena,
          enemies: remainingEnemies,
          activeTelegraphs: remainingTelegraphs,
          activePhase: allDead ? 'arena_cleared' : arena.activePhase,
          exitPortalUnlocked: allDead ? true : arena.exitPortalUnlocked,
        },
      },
    });
  }

  /**
   * Usuwa wszystkich przeciwników z aktywnej areny i odblokowuje portal wyjścia.
   */
  clearCurrentArena(): SaveGameState {
    const state = this.host.getState();
    const dream = state.activeDream;
    const arena = dream?.activeArenaState;
    if (!dream || !arena) {
      throw new InvalidActionError('ARENA_NOT_ACTIVE', 'Brak aktywnej areny walki.');
    }
    return this.commit({
      ...state,
      activeDream: {
        ...dream,
        activeArenaState: {
          ...arena,
          enemies: [],
          activeTelegraphs: [],
          activePhase: 'arena_cleared',
          exitPortalUnlocked: true,
        },
      },
    });
  }

  /**
   * Przełącza grę bezpośrednio do dowolnej z 6 faz gry, bezpiecznie inicjalizując brakujące pod-stany.
   */
  jumpToPhase(phase: GamePhase): SaveGameState {
    const state = this.host.getState();
    const registries = this.host.getRegistries();
    const balance = this.host.getBalance();
    const rng = new SeededRng(state.rngState || state.masterSeed || 202604);
    let uidCounter = state.nextUid;
    const allocUid = (kind: string): string => formatInstanceId(kind, uidCounter++);

    if (phase === 'bookshop') {
      return this.commit({
        ...state,
        phase: 'bookshop',
        activeDream: null,
        bookshop: { ...state.bookshop, dayPhase: 'prep' },
      });
    }

    if (phase === 'dream_ritual') {
      const dream =
        state.activeDream ??
        this.createBootstrapDreamState(state, registries, rng, allocUid, balance);
      return this.commit({
        ...state,
        nextUid: uidCounter,
        rngState: rng.getState(),
        phase: 'dream_ritual',
        activeDream: {
          ...dream,
          activeArenaState: null,
          activeVendorState: null,
        },
      });
    }

    if (phase === 'dream_map') {
      const baseDream = this.ensureDreamWithHeroAndMap(
        state,
        registries,
        rng,
        allocUid,
        balance,
      );
      return this.commit({
        ...state,
        nextUid: uidCounter,
        rngState: rng.getState(),
        phase: 'dream_map',
        activeDream: {
          ...baseDream,
          currentNodeId: null,
          activeArenaState: null,
          activeVendorState: null,
        },
      });
    }

    if (phase === 'dream_arena') {
      if (state.activeDream?.activeArenaState) {
        return this.commit({ ...state, phase: 'dream_arena' });
      }
      return this.startInstantArena({ difficultyLevel: 1 });
    }

    if (phase === 'dream_vendor') {
      const baseDream = this.ensureDreamWithHeroAndMap(
        state,
        registries,
        rng,
        allocUid,
        balance,
      );
      if (baseDream.activeVendorState) {
        return this.commit({
          ...state,
          nextUid: uidCounter,
          rngState: rng.getState(),
          phase: 'dream_vendor',
          activeDream: baseDream,
        });
      }
      const mapState = baseDream.mapState!;
      const vendorNode =
        Object.values(mapState.nodesById).find((n) => n.type === 'vendor_camp') ??
        mapState.nodesById[mapState.startNodeIds[0]!]!;
      const camp = openVendorCamp(
        {
          arenaNodeId: vendorNode.id,
          vendorIds: vendorNode.vendorIds ?? registries.vendors.ids(),
          hero: baseDream.hero!,
          resources: baseDream.resources,
          difficultyLevel: vendorNode.difficultyLevel,
          themeDomainId: vendorNode.themeDomainId,
          registries,
          rng,
          nextUid: () => allocUid('vendor'),
          balance,
        },
        balance,
      );
      const nextNodes = {
        ...mapState.nodesById,
        [vendorNode.id]: { ...vendorNode, status: 'active' as const },
      };
      return this.commit({
        ...state,
        nextUid: uidCounter,
        rngState: rng.getState(),
        phase: 'dream_vendor',
        activeDream: {
          ...baseDream,
          currentNodeId: vendorNode.id,
          mapState: { ...mapState, nodesById: nextNodes },
          activeVendorState: camp.vendorState,
          activeArenaState: null,
        },
      });
    }

    // dream_summary
    let summary: DreamSummaryState | null = state.lastDreamSummary;
    if (!summary) {
      const baseDream =
        state.activeDream ??
        this.ensureDreamWithHeroAndMap(state, registries, rng, allocUid, balance);
      const synthesis = synthesizeBooksFromDream(
        {
          outcome: 'victory',
          telemetry: baseDream.telemetry,
          consumedBooks: baseDream.consumedBooks,
          dayCreated: state.bookshop.day,
          nextBookId: () => allocUid('book'),
        },
        registries,
        rng,
        registries,
        balance,
      );
      summary = {
        outcome: 'victory',
        telemetry: baseDream.telemetry,
        scoreBreakdown: synthesis.scoreBreakdown,
        totalScore: synthesis.scoreBreakdown.totalScore,
        generatedBooks: synthesis.books,
        claimed: false,
      };
    }

    return this.commit({
      ...state,
      nextUid: uidCounter,
      rngState: rng.getState(),
      phase: 'dream_summary',
      activeDream: null,
      lastDreamSummary: summary,
    });
  }

  private buildSandboxHero(
    options: StartInstantArenaOptions,
    registries: GameRegistries,
    rng: SeededRng,
    allocUid: (kind: string) => string,
    balance: GameBalanceConfig,
  ): HeroState {
    const preset = options.heroPreset;
    const classId = preset?.classId ?? options.classId ?? registries.classes.ids()[0];
    if (!classId) {
      throw new InvalidActionError('EMPTY_CLASS_REGISTRY', 'Brak klas bohaterów w rejestrach gry.');
    }
    const classDef = registries.classes.get(classId);
    const level = Math.max(1, Math.round(options.level ?? preset?.level ?? 1));

    const baseStats: Record<StatKey, number> = { ...classDef.startingStats };
    const progGen = balance.hero.progression.generator;
    const budget =
      Math.max(0, level - 1) * progGen.statPointsPerStartingLevel +
      Math.floor(Math.max(0, level - 1) / Math.max(1, progGen.generatorBonusStatEveryNLevels));

    const weightedStats = STAT_KEYS.map((k) => ({
      item: k,
      weight: Math.max(balance.hero.progression.minGrowthWeight, classDef.statGrowthWeights[k]),
    }));
    for (let i = 0; i < budget; i += 1) {
      const picked = rng.pickWeighted(weightedStats);
      baseStats[picked] += 1;
    }

    const domainLevels: Partial<Record<DomainId, BookLevel>> = {};
    if (preset?.domainLevels) {
      for (const [domId, lvl] of Object.entries(preset.domainLevels)) {
        if (lvl !== undefined && registries.domains.tryGet(domId as DomainId)) {
          domainLevels[domId as DomainId] = clampBookLevel(lvl);
        }
      }
    } else if (options.themeDomainId && registries.domains.tryGet(options.themeDomainId)) {
      domainLevels[options.themeDomainId] = clampBookLevel(Math.min(20, level));
    }

    const abilityIds: AbilityId[] = [];
    const addAbility = (id: AbilityId): void => {
      if (!abilityIds.includes(id) && registries.abilities.has(id)) {
        abilityIds.push(id);
      }
    };
    for (const id of classDef.startingAbilityIds) addAbility(id);
    for (const ms of classDef.abilityMilestones) {
      if (level >= ms.minLevel) addAbility(ms.abilityId);
    }

    const featIds: FeatId[] = [];
    const addFeat = (id: FeatId): void => {
      if (!featIds.includes(id) && registries.feats.has(id)) {
        featIds.push(id);
      }
    };

    for (const [rawDomId, domLvl] of Object.entries(domainLevels)) {
      if (domLvl === undefined) continue;
      const domDef = registries.domains.tryGet(rawDomId as DomainId);
      if (!domDef) continue;
      for (const tier of domDef.unlockTiers) {
        if (domLvl < tier.minLevel) continue;
        for (const abId of tier.abilityIds ?? []) addAbility(abId);
        for (const fId of tier.featIds ?? []) addFeat(fId);
      }
    }

    for (const abId of preset?.abilityIds ?? []) addAbility(abId);
    for (const fId of preset?.featIds ?? []) addFeat(fId);

    const weapons: [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null] = [
      null,
      null,
      null,
    ];
    if (preset?.weaponIds && preset.weaponIds.length > 0) {
      for (let slot = 0; slot < Math.min(3, preset.weaponIds.length); slot += 1) {
        const wId = preset.weaponIds[slot];
        if (wId && registries.weapons.tryGet(wId)) {
          weapons[slot] = {
            instanceId: allocUid('item'),
            weaponId: wId,
            enhancementLevel: 0,
          };
        }
      }
    } else {
      const allWeapons = registries.weapons.getAll();
      const preferredWeapon =
        allWeapons.find((w) =>
          w.tags?.some((t) => classDef.preferredWeaponTags.includes(t)),
        ) ?? allWeapons[0];
      if (preferredWeapon) {
        weapons[0] = {
          instanceId: allocUid('item'),
          weaponId: preferredWeapon.id,
          enhancementLevel: 0,
        };
      }
    }

    let armor: ArmorInstance | null = null;
    if (preset?.armorId && registries.armors.tryGet(preset.armorId)) {
      armor = { instanceId: allocUid('item'), armorId: preset.armorId, enhancementLevel: 0 };
    } else {
      const allArmors = registries.armors.getAll();
      const preferredArmor =
        allArmors.find((a) => classDef.preferredArmorWeights.includes(a.weightClass)) ??
        allArmors[0];
      if (preferredArmor) {
        armor = { instanceId: allocUid('item'), armorId: preferredArmor.id, enhancementLevel: 0 };
      }
    }

    let shield: ShieldInstance | null = null;
    if (preset?.shieldId && registries.shields.tryGet(preset.shieldId)) {
      shield = { instanceId: allocUid('item'), shieldId: preset.shieldId, enhancementLevel: 0 };
    } else if (classDef.prefersShield && registries.shields.size > 0) {
      const firstShield = registries.shields.getAll()[0];
      if (firstShield) {
        shield = { instanceId: allocUid('item'), shieldId: firstShield.id, enhancementLevel: 0 };
      }
    }

    const draftHero: HeroState = {
      entityId: allocUid('entity') as EntityInstanceId,
      name: preset?.name ?? `Sandbox (${classDef.name})`,
      classId: classDef.id,
      level,
      xp: 0,
      xpToNextLevel: xpToNextLevel(level, balance.hero),
      baseStats,
      domainLevels,
      currentHp: 1,
      currentMana: 0,
      loadout: {
        weapons,
        activeWeaponSlot: 0,
        armor,
        shield,
      },
      featIds,
      abilityIds,
      abilityCooldowns: {},
      statuses: [],
    };

    const derived = calculateDerivedStats(draftHero, registries, {}, balance.hero);
    return {
      ...draftHero,
      currentHp: derived.maxHp,
      currentMana: derived.maxMana,
    };
  }

  private selectSandboxMapNodeId(
    mapState: DreamMapState,
    nodeType: Exclude<DreamNodeType, 'vendor_camp'>,
  ): ArenaNodeId {
    if (nodeType === 'boss_arena') {
      return mapState.bossNodeId;
    }
    const matchingStart = mapState.startNodeIds.find(
      (id) => mapState.nodesById[id]?.type === nodeType,
    );
    if (matchingStart) {
      return matchingStart;
    }
    return mapState.startNodeIds[0] ?? mapState.bossNodeId;
  }

  private placeExplicitSandboxEnemies(
    grid: GridMap,
    heroStartPos: GridPos,
    exitPortalPos: GridPos,
    interactables: readonly ArenaInteractableState[],
    enemyIds: readonly EnemyId[] | undefined,
    bossId: BossId | undefined,
    difficultyLevel: number,
    registries: GameRegistries,
    rng: SeededRng,
    nextEntityId: () => EntityInstanceId,
    tileTable: TerrainTileTable,
  ): SpawnEnemySpec[] {
    const bfs = computeWalkableBfs(grid, heroStartPos, undefined, tileTable);
    const occupied = new Set<string>([posKey(heroStartPos), posKey(exitPortalPos)]);
    for (const inter of interactables) {
      if (registries.interactables.tryGet(inter.interactableId)?.blocksMovement) {
        occupied.add(posKey(inter.pos));
      }
    }

    const candidateSpots = [...bfs]
      .map((k) => {
        const [rawX, rawY] = k.split(',');
        return { x: Number(rawX), y: Number(rawY) };
      })
      .filter((p) => !occupied.has(posKey(p)) && getTile(grid, p.x, p.y) !== 'hazard')
      .sort(
        (a, b) =>
          manhattanDistance(b, heroStartPos) - manhattanDistance(a, heroStartPos) ||
          a.x - b.x ||
          a.y - b.y,
      );

    const pickFreeSpot = (minDist: number): GridPos | null => {
      const preferred = candidateSpots.filter(
        (p) => !occupied.has(posKey(p)) && manhattanDistance(p, heroStartPos) >= minDist,
      );
      if (preferred.length > 0) {
        const chosen = preferred[0] ?? rng.pick(preferred);
        occupied.add(posKey(chosen));
        return chosen;
      }
      const fallback = candidateSpots.find((p) => !occupied.has(posKey(p)));
      if (fallback) {
        occupied.add(posKey(fallback));
        return fallback;
      }
      return null;
    };

    const specs: SpawnEnemySpec[] = [];
    if (bossId !== undefined) {
      registries.bosses.get(bossId);
      const pos = pickFreeSpot(4);
      if (pos) {
        specs.push({
          entityId: nextEntityId(),
          definitionKind: 'boss',
          definitionId: bossId,
          pos,
          level: difficultyLevel,
          facing: 'W',
        });
      }
    }
    for (const eId of enemyIds ?? []) {
      registries.enemies.get(eId);
      const pos = pickFreeSpot(3);
      if (pos) {
        specs.push({
          entityId: nextEntityId(),
          definitionKind: 'enemy',
          definitionId: eId,
          pos,
          level: difficultyLevel,
          facing: 'W',
        });
      }
    }
    return specs;
  }

  private createBootstrapDreamState(
    state: SaveGameState,
    registries: GameRegistries,
    rng: SeededRng,
    allocUid: (kind: string) => string,
    balance: GameBalanceConfig,
  ): ActiveDreamState {
    const hero = this.buildSandboxHero(
      { difficultyLevel: 1 },
      registries,
      rng,
      allocUid,
      balance,
    );
    const telemetry = createInitialDreamTelemetry({
      dreamSeed: state.masterSeed,
      consumedBooks: [],
      hero,
      totalArenas: 5,
    });
    return {
      dreamSeed: state.masterSeed,
      rngState: rng.getState(),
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
      telemetry,
    };
  }

  private ensureDreamWithHeroAndMap(
    state: SaveGameState,
    registries: GameRegistries,
    rng: SeededRng,
    allocUid: (kind: string) => string,
    balance: GameBalanceConfig,
  ): ActiveDreamState {
    const base =
      state.activeDream ??
      this.createBootstrapDreamState(state, registries, rng, allocUid, balance);
    const hero =
      base.hero ??
      this.buildSandboxHero({ difficultyLevel: 1 }, registries, rng, allocUid, balance);
    const mapState =
      base.mapState ??
      generateDreamMap(
        {
          mapSeed: base.dreamSeed,
          dreamDifficultyLevel: hero.level,
          registries,
          balance: balance.dreamMap,
        },
        balance.dreamMap,
      );
    return {
      ...base,
      ritualCommitted: true,
      hero,
      mapState,
      telemetry: createInitialDreamTelemetry({
        dreamSeed: base.dreamSeed,
        consumedBooks: base.consumedBooks,
        hero,
        totalArenas: Math.max(1, mapState.totalLayers - 1),
      }),
    };
  }
}
