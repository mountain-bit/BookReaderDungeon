import type { VisibilityCoverReport } from '../../game/core/coverLos';
import {
  calculateEnemyCombatStats,
  getScaledEnemyDamageRange,
} from '../../game/core/combat/enemyFactory';
import {
  getHeroMovementBudget,
  getMaxReachableMoveCost,
} from '../../game/core/combat/movementEconomy';
import { getTile, inBounds, TILE_PROPERTIES, type CoverLevel, type TileKind } from '../../game/core/grid';
import {
  getEffectiveWeaponApCost,
  getGrantedWeaponAbilityIds,
  getWeaponDefinitionOrUnarmed,
} from '../../game/core/hero/equipment';
import { calculateHeroStats } from '../../game/core/hero/statCalculator';
import type { DomainEvent } from '../../game/core/shared/domainEvents';
import type {
  AbilityId,
  ArenaPhase,
  ArenaRuntimeState,
  AttackCategory,
  AttackMissReason,
  DamageType,
  EntityInstanceId,
  SaveGameState,
  WeaponSlotIndex,
} from '../../game/core/shared/types';
import type {
  ArenaPlaybackStatePayload,
  ArenaTargetingMode,
  ArenaTileHoverPayload,
  ArenaVisualVitalsPayload,
  MoveHoverPreview,
} from '../../game/events';
import type { GameRuntime } from '../../game/runtime';
import { badge, btn, clearChildren, el, formatPercent } from '../components/domHelpers';
import { createPipRow, createProgressBar } from '../components/StatBar';
import type { UiPanel } from './types';

interface LogLine {
  readonly turn: number;
  readonly text: string;
  readonly category: 'combat' | 'status' | 'ability' | 'feat' | 'system';
}

const MAX_LOG_LINES = 10;

const PHASE_LABELS: Readonly<Record<ArenaPhase, { readonly text: string; readonly color: string }>> = {
  player_turn: { text: 'Tura Gracza', color: '#34d399' },
  enemy_turn: { text: 'Tura Wrogów', color: '#f87171' },
  arena_cleared: { text: 'Arena Oczyszczona', color: '#fbbf24' },
  hero_defeated: { text: 'Bohater Poległ', color: '#ef4444' },
};

const COVER_LABELS: Readonly<Record<CoverLevel, { readonly text: string; readonly color: string }>> = {
  none: { text: 'Brak osłony', color: '#34d399' },
  half: { text: 'Półosłona', color: '#fbbf24' },
  full: { text: 'Pełna osłona', color: '#f87171' },
};

const TILE_LABELS: Readonly<Record<TileKind, string>> = {
  floor: 'Posadzka',
  wall: 'Ściana (pełna osłona)',
  low_cover: 'Niska osłona (murek)',
  water: 'Woda',
  brush: 'Gęste zarośla',
  hazard: 'Zagrożenie (ciernie/kwas)',
  exit_portal: 'Portal wyjścia',
};

const ATTACK_CATEGORY_LABELS: Readonly<
  Record<AttackCategory, { readonly text: string; readonly color: string }>
> = {
  melee: { text: 'Wręcz', color: '#f87171' },
  ranged: { text: 'Dystans', color: '#fbbf24' },
  magic: { text: 'Magia', color: '#c084fc' },
};

const DAMAGE_TYPE_LABELS: Readonly<Record<DamageType, string>> = {
  physical: 'Fizyczne',
  piercing: 'Kłute',
  fire: 'Ogień',
  poison: 'Trucizna',
  arcane: 'Arkana',
  nature: 'Natura',
  true: 'Nieuchronne',
};

const RAY_SHORT_LABELS: readonly string[] = ['L→L', 'L→P', 'P→L', 'P→P'];

const MISS_REASON_LABELS: Readonly<Record<AttackMissReason, string>> = {
  cover: 'Osłona',
  evaded: 'Unik',
  inaccurate: 'Niecelny',
};

const DEFAULT_PLAYBACK_STATE: ArenaPlaybackStatePayload = {
  playing: false,
  phaseBanner: null,
  activeActorId: null,
  activeActorName: null,
  isEnemyTurn: false,
  speedMultiplier: 1,
  pendingDefeatTransition: false,
};

export class ArenaPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;
  private readonly unsubscribers: Array<() => void> = [];

  private targetingMode: ArenaTargetingMode = { kind: 'default' };
  private hoverPayload: ArenaTileHoverPayload = {
    pos: null,
    coverReport: null,
    hoveredEnemyId: null,
    hoveredInteractableId: null,
    movePreview: null,
  };
  private logLines: LogLine[] = [];
  private currentArenaNodeId: string | null = null;
  private lastState: SaveGameState | null = null;
  private playbackState: ArenaPlaybackStatePayload = DEFAULT_PLAYBACK_STATE;
  private visualVitals: ArenaVisualVitalsPayload | null = null;
  private unclaimedDomainEvents: DomainEvent[] = [];
  private flushUnclaimedScheduled = false;
  private claimedByPlaybackThisTick = false;
  private readonly knownEntityNames = new Map<EntityInstanceId, string>();
  private destroyed = false;

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-panel-root' });

    this.unsubscribers.push(
      runtime.bus.on('arena:targeting_changed', (mode) => {
        this.targetingMode = mode;
        if (this.lastState) this.render(this.lastState);
      }),
      runtime.bus.on('arena:tile_hovered', (payload) => {
        this.hoverPayload = payload;
        if (this.lastState) this.render(this.lastState);
      }),
      runtime.bus.on('domain:event', (evt) => {
        this.captureUnclaimedDomainEvent(evt);
      }),
      runtime.bus.on('arena:playback_state', (payload) => {
        this.playbackState = payload;
        if (payload.playing) {
          this.unclaimedDomainEvents.length = 0;
          this.claimedByPlaybackThisTick = true;
          this.scheduleUnclaimedFlush();
        } else {
          this.visualVitals = null;
        }
        if (this.lastState) this.render(this.lastState);
      }),
      runtime.bus.on('arena:visual_vitals', (payload) => {
        this.visualVitals = payload;
        if (this.lastState) this.render(this.lastState);
      }),
      runtime.bus.on('arena:visual_event_played', (evt) => {
        this.recordEventEntityNames(evt);
        this.unclaimedDomainEvents.length = 0;
        this.claimedByPlaybackThisTick = true;
        this.scheduleUnclaimedFlush();
        const entry = this.formatDomainEventToLog(evt);
        if (entry) {
          this.pushLog(entry);
        }
      }),
    );
  }

  render(state: SaveGameState): void {
    this.lastState = state;
    clearChildren(this.element);

    const dream = state.activeDream;
    const hero = dream?.hero;
    const arena = dream?.activeArenaState;
    if (!dream || !hero || !arena) return;

    if (this.currentArenaNodeId !== arena.arenaNodeId) {
      this.currentArenaNodeId = arena.arenaNodeId;
      this.logLines = [];
      this.unclaimedDomainEvents = [];
      this.visualVitals = null;
      this.knownEntityNames.clear();
      this.targetingMode = { kind: 'default' };
    }

    if (this.playbackState.playing && this.playbackState.isEnemyTurn) {
      const actorSuffix = this.playbackState.activeActorName
        ? ` • ${this.playbackState.activeActorName}`
        : '';
      this.element.appendChild(
        el('div', {
          className: 'arena-turn-status is-enemy',
          text: `⚔ TURA PRZECIWNIKÓW${actorSuffix}`,
        }),
      );
    }

    this.element.appendChild(this.buildLeftHeroHud(state, arena));
    this.element.appendChild(this.buildRightInspectorHud(state, arena));
    this.element.appendChild(this.buildBottomDock(state, arena));
  }

  destroy(): void {
    this.destroyed = true;
    this.unclaimedDomainEvents.length = 0;
    this.visualVitals = null;
    this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.element.remove();
  }

  private captureUnclaimedDomainEvent(evt: DomainEvent): void {
    this.recordEventEntityNames(evt);
    if (this.playbackState.playing || this.claimedByPlaybackThisTick) {
      return;
    }
    this.unclaimedDomainEvents.push(evt);
    this.scheduleUnclaimedFlush();
  }

  private scheduleUnclaimedFlush(): void {
    if (this.flushUnclaimedScheduled) return;
    this.flushUnclaimedScheduled = true;
    queueMicrotask(() => {
      this.flushUnclaimedEvents();
    });
  }

  private flushUnclaimedEvents(): void {
    this.flushUnclaimedScheduled = false;
    if (this.destroyed) {
      this.unclaimedDomainEvents.length = 0;
      this.claimedByPlaybackThisTick = false;
      return;
    }
    const wasClaimed = this.claimedByPlaybackThisTick || this.playbackState.playing;
    this.claimedByPlaybackThisTick = false;
    if (wasClaimed || this.unclaimedDomainEvents.length === 0) {
      this.unclaimedDomainEvents.length = 0;
      return;
    }

    const batch = this.unclaimedDomainEvents.splice(0, this.unclaimedDomainEvents.length);
    let appended = false;
    for (const evt of batch) {
      const entry = this.formatDomainEventToLog(evt);
      if (entry) {
        this.prependLogEntry(entry);
        appended = true;
      }
    }
    if (appended && this.lastState && this.lastState.phase === 'dream_arena') {
      this.render(this.lastState);
    }
  }

  private recordEventEntityNames(evt: DomainEvent): void {
    switch (evt.type) {
      case 'TurnStarted':
        this.knownEntityNames.set(evt.activeEntityId, evt.actorName);
        break;
      case 'AttackResolved':
        this.knownEntityNames.set(evt.attackerId, evt.attackerName);
        this.knownEntityNames.set(evt.targetId, evt.targetName);
        break;
      case 'AbilityCast':
        this.knownEntityNames.set(evt.casterId, evt.casterName);
        for (const outcome of evt.targetOutcomes) {
          if (outcome.targetName) {
            this.knownEntityNames.set(outcome.targetId, outcome.targetName);
          }
        }
        break;
      case 'AbilityMissed':
        this.knownEntityNames.set(evt.casterId, evt.casterName);
        this.knownEntityNames.set(evt.targetId, evt.targetName);
        break;
      case 'EntitySummoned':
        if (evt.name) {
          this.knownEntityNames.set(evt.entityId, evt.name);
        }
        break;
      default:
        break;
    }
  }

  private resolveEntityName(entityId: EntityInstanceId | undefined): string {
    if (!entityId) return 'Nieznane źródło';
    const dream = this.lastState?.activeDream;
    if (dream?.hero?.entityId === entityId) {
      return dream.hero.name;
    }
    const enemy = dream?.activeArenaState?.enemies.find((e) => e.entityId === entityId);
    if (enemy) {
      return enemy.name;
    }
    return this.knownEntityNames.get(entityId) ?? entityId;
  }

  private resolveDamageSourceLabel(evt: Extract<DomainEvent, { readonly type: 'DamageDealt' }>): {
    readonly label: string;
    readonly category: LogLine['category'];
  } {
    const { sourceId, sourceEntityId } = evt;
    if (sourceId.includes(':counter')) {
      const actor = sourceEntityId ? `${this.resolveEntityName(sourceEntityId)} (` : '';
      return {
        label: sourceEntityId ? `${actor}Kontratak)` : 'Kontratak',
        category: 'combat',
      };
    }
    if (sourceId.startsWith('tile:')) {
      return { label: 'Pułapka terenu', category: 'combat' };
    }
    if (sourceId.startsWith('status:')) {
      const statusId = sourceId.slice('status:'.length);
      const statusDef = this.runtime.getRegistries().statuses.tryGet(statusId);
      return {
        label: statusDef ? `Status (${statusDef.name})` : 'Status',
        category: 'status',
      };
    }
    if (sourceId.startsWith('telegraph:')) {
      return {
        label: sourceEntityId ? `${this.resolveEntityName(sourceEntityId)} (Telegraf)` : 'Telegraf',
        category: 'combat',
      };
    }
    if (sourceId.startsWith('armor:') || sourceId.startsWith('shield:')) {
      return {
        label: sourceEntityId ? `${this.resolveEntityName(sourceEntityId)} (Odbicie)` : 'Odbicie',
        category: 'combat',
      };
    }

    const abilityDef = this.runtime.getRegistries().abilities.tryGet(sourceId);
    if (abilityDef) {
      return { label: abilityDef.name, category: 'ability' };
    }

    return {
      label: sourceEntityId ? this.resolveEntityName(sourceEntityId) : sourceId,
      category: 'combat',
    };
  }

  private formatDomainEventToLog(evt: DomainEvent): LogLine | null {
    const turn =
      (this.playbackState.playing ? this.visualVitals?.turn : undefined) ??
      this.lastState?.activeDream?.activeArenaState?.turn ??
      1;

    switch (evt.type) {
      case 'CombatLogAdded':
        return { turn: evt.turn, text: evt.text, category: evt.category };

      case 'AttackResolved': {
        if (evt.hit) {
          if (evt.blocked) {
            return {
              turn,
              text: `${evt.attackerName} → ${evt.targetName}: BLOK TARCZĄ (-${evt.damage} PŻ)`,
              category: 'combat',
            };
          }
          if (evt.crit) {
            return {
              turn,
              text: `${evt.attackerName} → ${evt.targetName}: KRYT! -${evt.damage} PŻ`,
              category: 'combat',
            };
          }
          return {
            turn,
            text: `${evt.attackerName} → ${evt.targetName}: -${evt.damage} PŻ`,
            category: 'combat',
          };
        }
        if (evt.missReason === 'cover') {
          return {
            turn,
            text: `${evt.attackerName} → ${evt.targetName}: Pudło (Osłona!)`,
            category: 'combat',
          };
        }
        if (evt.missReason === 'evaded' || evt.evaded) {
          return {
            turn,
            text: `${evt.attackerName} → ${evt.targetName}: Unik celu!`,
            category: 'combat',
          };
        }
        return {
          turn,
          text: `${evt.attackerName} → ${evt.targetName}: Niecelny strzał!`,
          category: 'combat',
        };
      }

      case 'AbilityCast': {
        if (evt.targetOutcomes.length === 0) {
          return {
            turn,
            text: `${evt.casterName} rzuca ${evt.abilityName}`,
            category: 'ability',
          };
        }
        const hits = evt.targetOutcomes.filter((o) => o.hit).length;
        const misses = evt.targetOutcomes.length - hits;
        const summary =
          misses === 0
            ? `trafień: ${hits}`
            : hits === 0
              ? `pudła: ${misses}`
              : `${hits} traf., ${misses} pud.`;
        return {
          turn,
          text: `${evt.casterName} rzuca ${evt.abilityName} (${summary})`,
          category: 'ability',
        };
      }

      case 'AbilityMissed': {
        const reasonLabel = MISS_REASON_LABELS[evt.missReason];
        return {
          turn,
          text: `${evt.casterName} (${evt.abilityName}) → ${evt.targetName}: NIE TRAFIŁ (${reasonLabel})`,
          category: 'ability',
        };
      }

      case 'DamageDealt': {
        if (evt.fromAttackResolved) return null;
        const targetName = this.resolveEntityName(evt.targetId);
        const source = this.resolveDamageSourceLabel(evt);
        return {
          turn,
          text: `${source.label} → ${targetName} zadaje -${evt.amount} PŻ`,
          category: source.category,
        };
      }

      case 'EntityHealed': {
        const entityName = this.resolveEntityName(evt.entityId);
        return {
          turn,
          text: `${entityName}: +${evt.amount} PŻ`,
          category: 'status',
        };
      }

      case 'EntityDefeated': {
        const entityName = this.resolveEntityName(evt.entityId);
        return {
          turn,
          text: evt.isHero ? `${entityName} poległ!` : `${entityName} pokonany!`,
          category: 'combat',
        };
      }

      case 'EntitySummoned': {
        const summonedName = evt.name ?? this.resolveEntityName(evt.entityId);
        return {
          turn,
          text: `Przyzwano: ${summonedName}!`,
          category: 'combat',
        };
      }

      case 'BossPhaseChanged':
        return { turn, text: `Faza Bossa: ${evt.title}`, category: 'combat' };

      case 'ArenaCleared':
        return {
          turn,
          text: 'Arena oczyszczona! Portal wyjścia jest otwarty.',
          category: 'system',
        };

      case 'HeroLeveledUp':
        return {
          turn,
          text: `Awans bohatera na poziom ${evt.newLevel}!`,
          category: 'feat',
        };

      default:
        return null;
    }
  }

  private prependLogEntry(entry: LogLine): void {
    this.logLines.unshift(entry);
    if (this.logLines.length > MAX_LOG_LINES) {
      this.logLines.length = MAX_LOG_LINES;
    }
  }

  private pushLog(entry: LogLine): void {
    this.prependLogEntry(entry);
    if (this.lastState && this.lastState.phase === 'dream_arena') {
      this.render(this.lastState);
    }
  }

  private buildLeftHeroHud(state: SaveGameState, arena: ArenaRuntimeState): HTMLElement {
    const dream = state.activeDream;
    const hero = dream?.hero;
    if (!dream || !hero) return el('div');

    const registries = this.runtime.getRegistries();
    const classDef = registries.classes.tryGet(hero.classId);
    const calc = calculateHeroStats(hero, registries);
    const d = calc.derived;
    const vitals = this.playbackState.playing ? this.visualVitals : null;
    const displayTurn = vitals?.turn ?? arena.turn;
    const displayPhase = vitals?.activePhase ?? arena.activePhase;
    const displayHeroHp = vitals?.heroCurrentHp ?? hero.currentHp;
    const displayHeroMaxHp = vitals?.heroMaxHp ?? d.maxHp;
    const displayHeroMana = vitals?.heroMana ?? hero.currentMana;
    const displayHeroMaxMana = vitals?.heroMaxMana ?? d.maxMana;
    const displayHeroAp = vitals?.heroRemainingAp ?? arena.heroRemainingAp;
    const displayHeroMp = vitals?.heroRemainingMp ?? arena.heroRemainingMp;
    const displayArena: ArenaRuntimeState = vitals
      ? {
          ...arena,
          turn: displayTurn,
          activePhase: displayPhase,
          heroRemainingAp: displayHeroAp,
          heroRemainingMp: displayHeroMp,
        }
      : arena;

    const phaseInfo = PHASE_LABELS[displayPhase];
    const totalItems = Object.values(dream.resources.items).reduce<number>(
      (acc, q) => acc + (q ?? 0),
      0,
    );

    const header = el(
      'div',
      { className: 'ui-sidebar-header stack-sm' },
      el(
        'div',
        { className: 'row-between' },
        el('strong', { text: `${hero.name} (${classDef?.name ?? hero.classId})` }),
        badge(`Tura ${displayTurn}`, { colorHex: '#38bdf8' }),
      ),
      el(
        'div',
        { className: 'row-between' },
        badge(phaseInfo.text, { colorHex: phaseInfo.color }),
        el('span', { className: 'muted', text: `Poz. ${hero.level} (${hero.xp}/${hero.xpToNextLevel} XP)` }),
      ),
    );

    const body = el('div', { className: 'ui-sidebar-body' });

    const budget = getHeroMovementBudget(displayArena, hero, registries);
    const maxCost = getMaxReachableMoveCost(budget);
    const isArenaCleared = displayPhase === 'arena_cleared';
    const movePerApText = budget.movementBlocked ? 'Zablokowany' : `${d.movementPoints} pkt`;
    const maxRangeText = isArenaCleared
      ? 'Swobodny (0 AP)'
      : budget.movementBlocked
        ? '0 pkt'
        : `${maxCost} pkt`;

    const vitalsBox = el(
      'div',
      { className: 'card-box' },
      createProgressBar({
        label: 'Zdrowie (HP)',
        current: displayHeroHp,
        max: displayHeroMaxHp,
        color: '#ef4444',
      }),
      createProgressBar({
        label: 'Mana',
        current: displayHeroMana,
        max: displayHeroMaxMana,
        color: '#6366f1',
      }),
      createPipRow({
        label: 'Akcje (AP)',
        current: displayHeroAp,
        max: d.actionPointsPerTurn,
        color: '#fbbf24',
      }),
      el(
        'div',
        { className: 'kv-grid' },
        this.kv('Ruch / 1 AP', movePerApText),
        this.kv('Maks. zasięg', maxRangeText),
      ),
    );

    if (displayHeroMp > 0 && !budget.movementBlocked) {
      vitalsBox.appendChild(
        badge(`Bank ruchu (0 AP): +${displayHeroMp} pkt`, {
          colorHex: '#34d399',
        }),
      );
    }

    vitalsBox.appendChild(this.renderMoveZoneLegend());

    vitalsBox.appendChild(
      el(
        'div',
        { className: 'kv-grid' },
        this.kv('Pancerz', `${d.armorRating}`),
        this.kv('Unik', formatPercent(d.evasionChance)),
        this.kv('Blok', calc.shieldActive ? formatPercent(d.blockChance) : 'Brak'),
        this.kv('Kryt', formatPercent(d.critChance)),
      ),
    );

    if (arena.heroDefending) {
      vitalsBox.appendChild(badge('Obrona / Tarcza podniesiona', { colorHex: '#38bdf8' }));
    }
    body.appendChild(vitalsBox);

    if (hero.statuses.length > 0) {
      const statusRow = el('div', { className: 'row-wrap' });
      for (const st of hero.statuses) {
        const def = registries.statuses.tryGet(st.statusId);
        const stacksText = st.stacks > 1 ? ` ×${st.stacks}` : '';
        statusRow.appendChild(
          badge(`${def?.name ?? st.statusId}${stacksText} (${st.remainingTurns}t)`, {
            colorHex: def?.color ?? '#94a3b8',
            title: def?.description,
          }),
        );
      }
      body.appendChild(
        el(
          'div',
          { className: 'card-box' },
          el('div', { className: 'section-title', text: 'Aktywne statusy' }),
          statusRow,
        ),
      );
    }

    const aliveEnemiesCount = arena.enemies.filter(
      (e) => (vitals ? (vitals.enemyHpById[e.entityId] ?? e.currentHp) : e.currentHp) > 0,
    ).length;

    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el(
          'div',
          { className: 'kv-grid' },
          this.kv('Esencja', `${dream.resources.dreamEssence}`, 'essence-text'),
          this.kv('Łupy', `${totalItems} szt.`),
          this.kv('Wrogowie', `${aliveEnemiesCount}`),
          this.kv('Obiekty', `${arena.interactables.filter((i) => i.usesRemaining > 0).length}`),
        ),
      ),
    );

    return el('aside', { className: 'ui-sidebar left compact' }, header, body);
  }

  private buildRightInspectorHud(state: SaveGameState, arena: ArenaRuntimeState): HTMLElement {
    const registries = this.runtime.getRegistries();
    const header = el(
      'div',
      { className: 'ui-sidebar-header row-between' },
      el('strong', { text: 'Taktyka i Osłony (4-LOS)' }),
      this.hoverPayload.pos
        ? badge(`(${this.hoverPayload.pos.x}, ${this.hoverPayload.pos.y})`, { colorHex: '#94a3b8' })
        : null,
    );

    const body = el('div', { className: 'ui-sidebar-body' });

    // Inspektor pola / wroga / obiektu
    const { pos, coverReport, hoveredEnemyId, hoveredInteractableId, movePreview } = this.hoverPayload;
    if (pos && inBounds(arena.grid, pos.x, pos.y)) {
      const tile = getTile(arena.grid, pos.x, pos.y);
      const tileProp = tile ? TILE_PROPERTIES[tile] : undefined;
      if (tile && tileProp) {
        const coverMeta = COVER_LABELS[tileProp.coverLevel];
        const previewInfo =
          tileProp.walkable && movePreview ? this.describeMovePreview(movePreview) : null;
        const isHeroTile = pos.x === arena.heroPos.x && pos.y === arena.heroPos.y;
        const showOutOfRange =
          tileProp.walkable &&
          movePreview !== null &&
          !movePreview.reachable &&
          !hoveredEnemyId &&
          !hoveredInteractableId &&
          !isHeroTile;

        body.appendChild(
          el(
            'div',
            { className: 'card-box' },
            el(
              'div',
              { className: 'row-between' },
              el('strong', { text: TILE_LABELS[tile] }),
              badge(coverMeta.text, { colorHex: coverMeta.color }),
            ),
            el('div', {
              className: 'muted',
              text: tileProp.walkable
                ? `Koszt pola: ${tileProp.moveCost} pkt ruchu`
                : 'Pole nieprzechodnie',
            }),
            previewInfo
              ? el('div', {
                  style: { fontSize: '12px', fontWeight: '600', color: previewInfo.color },
                  text: previewInfo.text,
                })
              : showOutOfRange
                ? el('div', {
                    className: 'muted',
                    text: 'Poza zasięgiem ruchu',
                  })
                : null,
          ),
        );
      }
    } else {
      body.appendChild(
        el('div', {
          className: 'card-box muted',
          text: 'Najedź kursorem na pole lub wroga, aby zobaczyć 4 linie widoczności, osłony oraz szansę trafienia.',
        }),
      );
    }

    if (hoveredEnemyId) {
      const enemy = arena.enemies.find((e) => e.entityId === hoveredEnemyId);
      if (enemy) {
        const vitals = this.playbackState.playing ? this.visualVitals : null;
        const enemyHp = vitals
          ? (vitals.enemyHpById[enemy.entityId] ?? enemy.currentHp)
          : enemy.currentHp;

        const enemyDef =
          enemy.definitionKind === 'boss'
            ? registries.bosses.tryGet(enemy.definitionId) ??
              registries.enemies.tryGet(enemy.definitionId)
            : registries.enemies.tryGet(enemy.definitionId) ??
              registries.bosses.tryGet(enemy.definitionId);

        const enemyBox = el(
          'div',
          { className: 'card-box highlight' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: enemy.name }),
            badge(
              enemy.definitionKind === 'boss'
                ? `BOSS Faza ${(enemy.currentBossPhaseIndex ?? 0) + 1}`
                : `Poz. ${enemy.level}`,
              { colorHex: enemy.definitionKind === 'boss' ? '#c084fc' : '#f87171' },
            ),
          ),
          createProgressBar({
            label: 'HP wroga',
            current: enemyHp,
            max: enemy.maxHp,
            color: '#f87171',
          }),
        );

        if (enemyDef) {
          const stats = calculateEnemyCombatStats(enemy, registries);
          const categoryInfo = ATTACK_CATEGORY_LABELS[enemyDef.attackCategory];
          const dmgRange = getScaledEnemyDamageRange(enemyDef, enemy, stats.damageMultiplier);
          const rangeUnit =
            enemyDef.attackRange === 1
              ? 'pole'
              : enemyDef.attackRange <= 4
                ? 'pola'
                : 'pól';

          enemyBox.appendChild(
            el(
              'div',
              { className: 'row-wrap' },
              badge(categoryInfo.text, { colorHex: categoryInfo.color }),
              el('span', {
                style: { fontWeight: '700', fontSize: '12px', color: 'var(--text-main)' },
                text: `Broń: ${enemyDef.weaponLabel}`,
              }),
            ),
          );

          enemyBox.appendChild(
            el(
              'div',
              { className: 'kv-grid' },
              this.kv(
                'Zasięg',
                `${enemyDef.attackRange} ${rangeUnit}${enemyDef.requiresLos ? ' (LOS)' : ''}`,
              ),
              this.kv(
                'Obrażenia',
                `${dmgRange.min}-${dmgRange.max} (${DAMAGE_TYPE_LABELS[enemyDef.damageType]})`,
              ),
              this.kv('Pancerz', `${stats.derived.armorRating}`),
              this.kv('Unik', formatPercent(stats.derived.evasionChance)),
              this.kv('AP / turę', `${stats.derived.actionPointsPerTurn}`),
              this.kv('Ruch / 1 AP', `${stats.derived.movementPoints} pkt`),
            ),
          );

          if (enemyDef.ignoresHalfCover) {
            enemyBox.appendChild(
              el(
                'div',
                { className: 'row-wrap' },
                badge('Ignoruje ½ osłony', { colorHex: '#fbbf24' }),
              ),
            );
          }

          if (enemyDef.description) {
            enemyBox.appendChild(
              el('div', {
                className: 'muted',
                text: enemyDef.description,
              }),
            );
          }
        } else {
          enemyBox.appendChild(
            el(
              'div',
              { className: 'kv-grid' },
              this.kv('Pancerz', `${enemy.armorRating}`),
              this.kv('Unik', formatPercent(enemy.evasionChance)),
            ),
          );
        }

        if (enemy.statuses.length > 0) {
          const stRow = el('div', { className: 'row-wrap' });
          for (const st of enemy.statuses) {
            const def = registries.statuses.tryGet(st.statusId);
            const stacksText = st.stacks > 1 ? ` ×${st.stacks}` : '';
            stRow.appendChild(
              badge(`${def?.name ?? st.statusId}${stacksText} (${st.remainingTurns}t)`, {
                colorHex: def?.color ?? '#94a3b8',
                title: def?.description,
              }),
            );
          }
          enemyBox.appendChild(stRow);
        }

        body.appendChild(enemyBox);
      }
    }

    if (hoveredInteractableId) {
      const inter = arena.interactables.find((i) => i.instanceId === hoveredInteractableId);
      if (inter) {
        const def = registries.interactables.tryGet(inter.interactableId);
        body.appendChild(
          el(
            'div',
            { className: 'card-box' },
            el(
              'div',
              { className: 'row-between' },
              el('strong', { text: def?.name ?? inter.interactableId }),
              badge(`Użycia: ${inter.usesRemaining}`, { colorHex: '#34d399' }),
            ),
            el('div', {
              className: 'muted',
              text: `${def?.description ?? ''} (Koszt: ${def?.apCost ?? 1} AP)`,
            }),
          ),
        );
      }
    }

    // 4-ray Cover/LOS breakdown
    if (coverReport) {
      body.appendChild(this.renderCoverReportBox(coverReport));
    }

    // Dziennik walki
    const logContainer = el('div', { className: 'combat-log' });
    if (this.logLines.length === 0) {
      logContainer.appendChild(
        el('div', { className: 'empty-state', text: 'Brak wpisów w dzienniku tej areny.' }),
      );
    } else {
      for (const line of this.logLines) {
        logContainer.appendChild(
          el('div', {
            className: `combat-log-entry ${line.category}`,
            text: `[T${line.turn}] ${line.text}`,
          }),
        );
      }
    }

    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Dziennik walki' }),
        logContainer,
      ),
    );

    void state;
    return el('aside', { className: 'ui-sidebar right compact' }, header, body);
  }

  private renderCoverReportBox(report: VisibilityCoverReport): HTMLElement {
    const coverInfo = COVER_LABELS[report.effectiveCover];
    const hitPct = Math.round(report.computedHitChance * 100);
    const hitColor = !report.canShoot
      ? '#f87171'
      : hitPct >= 75
        ? '#34d399'
        : hitPct >= 45
          ? '#fbbf24'
          : '#f87171';

    const rayPills = el('div', { className: 'ray-pills' });
    for (let i = 0; i < report.rays.length; i += 1) {
      const ray = report.rays[i];
      if (!ray) continue;
      const statusText =
        ray.status === 'clear' ? 'Czysty' : ray.status === 'half_cover' ? '½ Osł.' : 'Blok';
      rayPills.appendChild(
        el('div', {
          className: `ray-pill ${ray.status}`,
          title: `Promień ${RAY_SHORT_LABELS[i]}: długość ${ray.length.toFixed(1)}, półosłon: ${ray.halfCoverCount}`,
          text: `${RAY_SHORT_LABELS[i]} ${statusText}`,
        }),
      );
    }

    const bd = report.breakdown;
    return el(
      'div',
      { className: 'cover-box' },
      el(
        'div',
        { className: 'row-between' },
        el('span', {
          className: 'cover-hit-big',
          style: { color: hitColor },
          text: report.canShoot ? `Trafienie: ${hitPct}%` : 'BRAK STRZAŁU',
        }),
        badge(coverInfo.text, { colorHex: coverInfo.color }),
      ),
      rayPills,
      el('div', {
        className: 'muted',
        style: { fontSize: '11px' },
        text: `Promienie — czyste: ${report.clearRayCount} • półosłona: ${report.halfCoverRayCount} • pełna: ${report.blockedRayCount}`,
      }),
      el('div', {
        className: 'muted',
        style: { fontSize: '11px' },
        text: `Baza ${formatPercent(bd.baseAccuracy)} | Unik -${formatPercent(bd.defenderEvasion)} | Osłona ×${bd.coverFactorAvg.toFixed(2)} | Dystans ×${bd.distanceFactorAvg.toFixed(2)}`,
      }),
    );
  }

  private buildBottomDock(state: SaveGameState, arena: ArenaRuntimeState): HTMLElement {
    const hero = state.activeDream?.hero;
    if (!hero) return el('div');

    const registries = this.runtime.getRegistries();
    const isPlaying = this.playbackState.playing;
    const isPlayerTurn = arena.activePhase === 'player_turn';

    const modeLabel = this.describeTargetingMode(registries);
    const playbackControls = el(
      'div',
      { className: 'playback-controls' },
      btn(
        `Tempo: ${this.playbackState.speedMultiplier}×`,
        () => {
          this.runtime.bus.emit('arena:playback_control', { action: 'toggle_speed' });
        },
        {
          size: 'sm',
          active: this.playbackState.speedMultiplier === 2,
          title: 'Przełącz prędkość odtwarzania animacji walki (1× / 2×).',
        },
      ),
      isPlaying
        ? btn(
            'Pomiń ⏭',
            () => {
              this.runtime.bus.emit('arena:playback_control', { action: 'skip' });
            },
            {
              size: 'sm',
              variant: 'primary',
              title: 'Pomiń bieżącą sekwencję animacji walki.',
            },
          )
        : null,
    );

    const topStrip = el(
      'div',
      { className: 'row-between' },
      el(
        'div',
        { className: 'row' },
        badge(modeLabel, {
          colorHex: this.targetingMode.kind === 'default' ? '#94a3b8' : '#fbbf24',
        }),
        this.targetingMode.kind !== 'default'
          ? btn(
              'Anuluj [ESC]',
              () => {
                this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
              },
              { size: 'sm', variant: 'ghost', disabled: isPlaying },
            )
          : null,
      ),
      el(
        'div',
        { className: 'row' },
        el('span', {
          className: 'muted',
          style: { fontSize: '11px' },
          text: 'LPM: ruch/atak • [1-3]: broń • [Spacja]: koniec tury • WASD/Scroll: kamera',
        }),
        playbackControls,
      ),
    );

    // 3 sloty broni
    const weaponsGroup = el('div', { className: 'weapon-group' });
    const slots: readonly WeaponSlotIndex[] = [0, 1, 2];
    for (const slot of slots) {
      const wInst = hero.loadout.weapons[slot] ?? null;
      const wDef = getWeaponDefinitionOrUnarmed(wInst, registries);
      const isActive = hero.loadout.activeWeaponSlot === slot;
      const isTargeting =
        this.targetingMode.kind === 'attack' && this.targetingMode.slot === slot;
      const apCost = getEffectiveWeaponApCost(hero, wInst, wDef, registries);
      const enh = wInst && wInst.enhancementLevel > 0 ? ` +${wInst.enhancementLevel}` : '';
      const classes = ['weapon-slot'];
      if (isActive) classes.push('is-active');
      if (isTargeting) classes.push('is-targeting');

      const slotBtn = el(
        'button',
        {
          className: classes.join(' '),
          attrs: { type: 'button' },
          title: `${wDef.description} | Zasięg ${wDef.minRange}-${wDef.maxRange} | Koszt ${apCost} AP`,
          onClick: () => {
            if (!isActive) {
              this.runtime.bus.emit('command:request', { type: 'arena/switch_weapon', slot });
            } else if (isTargeting) {
              this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
            } else {
              this.runtime.bus.emit('arena:targeting_changed', { kind: 'attack', slot });
            }
          },
        },
        el('div', {
          className: 'weapon-slot-title',
          text: `[${slot + 1}] ${wInst ? `${wDef.name}${enh}` : 'Pięści (pusty)'}`,
        }),
        el(
          'div',
          { className: 'weapon-slot-meta' },
          el('span', { text: `${apCost} AP • ${wDef.baseDamageMin}-${wDef.baseDamageMax}` }),
          el('span', { text: `Zas. ${wDef.maxRange}` }),
        ),
      );
      slotBtn.disabled = !isPlayerTurn || isPlaying;
      weaponsGroup.appendChild(slotBtn);
    }

    // Umiejętności (klasowe + domenowe + z broni)
    const abilityIds = new Set<AbilityId>([
      ...hero.abilityIds,
      ...getGrantedWeaponAbilityIds(hero, registries),
    ]);
    const abilitiesGroup = el('div', { className: 'ability-group' });

    for (const abilityId of abilityIds) {
      const abil = registries.abilities.tryGet(abilityId);
      if (!abil) continue;
      const cd = hero.abilityCooldowns[abilityId] ?? 0;
      const canAfford =
        isPlayerTurn &&
        !isPlaying &&
        cd <= 0 &&
        arena.heroRemainingAp >= abil.apCost &&
        hero.currentMana >= abil.manaCost;
      const isTargeting =
        this.targetingMode.kind === 'ability' && this.targetingMode.abilityId === abilityId;

      const abilBtn = el(
        'button',
        {
          className: isTargeting ? 'ability-btn is-targeting' : 'ability-btn',
          attrs: { type: 'button' },
          title: abil.description,
          onClick: () => {
            if (abil.targeting.kind === 'self') {
              this.runtime.bus.emit('command:request', {
                type: 'arena/cast_ability',
                abilityId,
                target: arena.heroPos,
              });
              this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
              return;
            }
            if (isTargeting) {
              this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
            } else {
              this.runtime.bus.emit('arena:targeting_changed', {
                kind: 'ability',
                abilityId,
              });
            }
          },
        },
        el('div', { className: 'weapon-slot-title', text: abil.name }),
        el(
          'div',
          { className: 'weapon-slot-meta' },
          el('span', { text: `${abil.apCost} AP${abil.manaCost > 0 ? ` • ${abil.manaCost} Many` : ''}` }),
          el('span', { text: cd > 0 ? `CD: ${cd}t` : abil.targeting.kind === 'self' ? 'Auto' : 'Celuj' }),
        ),
      );
      abilBtn.disabled = !canAfford;
      abilitiesGroup.appendChild(abilBtn);
    }

    // Akcje taktyczne
    const actionsGroup = el(
      'div',
      { className: 'action-group' },
      btn(
        'Obrona (1 AP)',
        () => {
          this.runtime.bus.emit('command:request', { type: 'arena/defend' });
        },
        {
          disabled: !isPlayerTurn || isPlaying || arena.heroRemainingAp < 1 || arena.heroDefending,
          title: 'Podnieś tarczę lub przyjmij postawę obronną do następnej tury.',
        },
      ),
      btn(
        'Interakcja',
        () => {
          const next: ArenaTargetingMode =
            this.targetingMode.kind === 'interact' ? { kind: 'default' } : { kind: 'interact' };
          this.runtime.bus.emit('arena:targeting_changed', next);
        },
        {
          active: this.targetingMode.kind === 'interact',
          disabled: isPlaying || (!isPlayerTurn && arena.activePhase !== 'arena_cleared'),
          title: 'Kliknij sąsiedni obiekt (zioła, żyłę rudy, drzewo, skrzynię).',
        },
      ),
      btn(
        'Koniec Tury',
        () => {
          this.runtime.bus.emit('arena:targeting_changed', { kind: 'default' });
          this.runtime.bus.emit('command:request', { type: 'arena/end_turn' });
        },
        { variant: 'primary', disabled: !isPlayerTurn || isPlaying },
      ),
    );

    if (arena.exitPortalUnlocked) {
      actionsGroup.appendChild(
        btn(
          'Wejdź w Portal Wyjścia',
          () => {
            this.runtime.bus.emit('command:request', { type: 'arena/exit_portal' });
          },
          { variant: 'success', disabled: isPlaying },
        ),
      );
    }

    actionsGroup.appendChild(
      btn(
        'Przerwij Sen',
        () => {
          this.runtime.bus.emit('command:request', { type: 'dream/abandon' });
        },
        { variant: 'danger', size: 'sm', disabled: isPlaying },
      ),
    );

    const dockRow = el(
      'div',
      { className: 'arena-dock-row' },
      weaponsGroup,
      abilitiesGroup.childNodes.length > 0 ? el('div', { className: 'dock-divider' }) : null,
      abilitiesGroup.childNodes.length > 0 ? abilitiesGroup : null,
      el('div', { className: 'dock-divider' }),
      actionsGroup,
    );

    return el('div', { className: 'ui-bottombar' }, topStrip, dockRow);
  }

  private describeTargetingMode(registries: ReturnType<GameRuntime['getRegistries']>): string {
    if (this.targetingMode.kind === 'attack') {
      return `Celowanie: Atak bronią [Slot ${this.targetingMode.slot + 1}]`;
    }
    if (this.targetingMode.kind === 'ability') {
      const def = registries.abilities.tryGet(this.targetingMode.abilityId);
      return `Celowanie: ${def?.name ?? this.targetingMode.abilityId}`;
    }
    if (this.targetingMode.kind === 'interact') {
      return 'Tryb: Interakcja z obiektem';
    }
    return 'Tryb domyślny: Ruch / Szybki atak / Interakcja';
  }

  private renderMoveZoneLegend(): HTMLElement {
    return el(
      'div',
      {
        className: 'muted',
        style: {
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '4px',
          fontSize: '10.5px',
          lineHeight: '1.2',
        },
      },
      this.legendDot('#34d399'),
      '0 AP bank',
      '•',
      this.legendDot('#38bdf8'),
      '1 AP',
      '•',
      this.legendDot('#fbbf24'),
      '2 AP',
      '•',
      this.legendDot('#f97316'),
      '3+ AP',
    );
  }

  private legendDot(colorHex: string): HTMLElement {
    return el('span', {
      className: 'trait-dot',
      style: { backgroundColor: colorHex },
    });
  }

  private describeMovePreview(
    movePreview: MoveHoverPreview,
  ): { readonly text: string; readonly color: string } | null {
    if (!movePreview.reachable) {
      return null;
    }
    const { freeExploration, apCost, pathCost, remainingMpAfter } = movePreview;
    if (freeExploration) {
      return {
        text: 'Ruch: 0 AP (arena oczyszczona)',
        color: '#34d399',
      };
    }
    if (apCost === 0) {
      return {
        text: `Ruch z banku: 0 AP (pozostanie +${remainingMpAfter} pkt)`,
        color: '#34d399',
      };
    }
    const remainderSuffix = remainingMpAfter > 0 ? `, resztka: +${remainingMpAfter} pkt` : '';
    if (apCost === 1) {
      return {
        text: `Koszt ruchu: 1 AP (trasa ${pathCost} pkt${remainderSuffix})`,
        color: '#38bdf8',
      };
    }
    return {
      text: `Sprint: ${apCost} AP (trasa ${pathCost} pkt${remainderSuffix})`,
      color: apCost === 2 ? '#fbbf24' : '#f97316',
    };
  }

  private kv(label: string, value: string, valueClass?: string): HTMLElement {
    return el(
      'div',
      { className: 'kv-item' },
      el('span', { className: 'kv-label', text: label }),
      el('span', { className: valueClass ? `kv-value ${valueClass}` : 'kv-value', text: value }),
    );
  }
}
