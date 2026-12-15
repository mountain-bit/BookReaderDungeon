import type { DomainEvent } from '../../core/shared/domainEvents';
import type { AttackMissReason, EntityInstanceId } from '../../core/shared/types';

export interface MissTrajectoryGeometry {
  readonly endPx: { readonly x: number; readonly y: number };
  readonly impactKind: 'cover_ricochet' | 'floor_stick' | 'spell_fizzle';
  readonly dodgeVectorPx: { readonly x: number; readonly y: number } | null;
}

/**
 * Oblicza deterministyczną geometrię pudła / rykoszetu o osłonę / uniku celu (pure TS, bez Phasera).
 */
export function computeMissTrajectoryGeometry(params: {
  readonly attackerPx: { readonly x: number; readonly y: number };
  readonly targetPx: { readonly x: number; readonly y: number };
  readonly tileSize: number;
  readonly missReason: AttackMissReason;
  readonly isMagic: boolean;
  readonly obstaclePx?: { readonly x: number; readonly y: number };
  readonly missSide: -1 | 1;
}): MissTrajectoryGeometry {
  const { attackerPx, targetPx, tileSize, missReason, isMagic, obstaclePx, missSide } = params;

  if (missReason === 'cover' && obstaclePx) {
    return {
      endPx: { x: obstaclePx.x, y: obstaclePx.y },
      impactKind: 'cover_ricochet',
      dodgeVectorPx: null,
    };
  }

  const rawDx = targetPx.x - attackerPx.x;
  const rawDy = targetPx.y - attackerPx.y;
  const rawLen = Math.hypot(rawDx, rawDy);
  const dx = rawLen >= 1e-6 ? rawDx : tileSize;
  const dy = rawLen >= 1e-6 ? rawDy : 0;
  const len = rawLen >= 1e-6 ? rawLen : tileSize;
  const ux = dx / len;
  const uy = dy / len;

  if (missReason === 'cover') {
    return {
      endPx: {
        x: attackerPx.x + dx * 0.5,
        y: attackerPx.y + dy * 0.5,
      },
      impactKind: 'cover_ricochet',
      dodgeVectorPx: null,
    };
  }

  if (missReason === 'evaded') {
    const dodgeOffset = 13 * missSide;
    return {
      endPx: {
        x: targetPx.x + ux * (0.65 * tileSize),
        y: targetPx.y + uy * (0.65 * tileSize),
      },
      impactKind: isMagic ? 'spell_fizzle' : 'floor_stick',
      dodgeVectorPx: {
        x: -uy * dodgeOffset,
        y: ux * dodgeOffset,
      },
    };
  }

  // 'inaccurate': odchylenie kąta lotu o ±17° i przelot +0.75 * tileSize za cel
  const deviationRad = missSide * ((17 * Math.PI) / 180);
  const baseAngle = Math.atan2(dy, dx);
  const missedAngle = baseAngle + deviationRad;
  const travelDist = len + 0.75 * tileSize;

  return {
    endPx: {
      x: attackerPx.x + Math.cos(missedAngle) * travelDist,
      y: attackerPx.y + Math.sin(missedAngle) * travelDist,
    },
    impactKind: isMagic ? 'spell_fizzle' : 'floor_stick',
    dodgeVectorPx: null,
  };
}

export type PlaybackSimpleEvent = Extract<
  DomainEvent,
  {
    readonly type:
      | 'ArenaCleared'
      | 'HeroLeveledUp'
      | 'WeaponSwitched'
      | 'TileChanged'
      | 'EntityHealed'
      | 'DamageDealt'
      | 'StatusApplied'
      | 'StatusExpired';
  }
>;

export type PlaybackStep =
  | {
      readonly kind: 'enemy_turn_banner';
      readonly event: Extract<DomainEvent, { readonly type: 'EnemyTurnPhaseStarted' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'turn_banner';
      readonly event: Extract<DomainEvent, { readonly type: 'TurnStarted' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'turn_end_pause';
      readonly turn: number;
      readonly activeEntityId: EntityInstanceId;
      readonly durationMs: number;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'move';
      readonly event: Extract<DomainEvent, { readonly type: 'EntityMoved' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'defend';
      readonly event: Extract<DomainEvent, { readonly type: 'EntityDefended' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'attack';
      readonly event: Extract<DomainEvent, { readonly type: 'AttackResolved' }>;
      readonly pairedEvents: readonly DomainEvent[];
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'counter_attack';
      readonly event: Extract<DomainEvent, { readonly type: 'DamageDealt' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'ability';
      readonly event: Extract<DomainEvent, { readonly type: 'AbilityCast' }>;
      readonly missedEvents: readonly Extract<DomainEvent, { readonly type: 'AbilityMissed' }>[];
      readonly consequences: readonly DomainEvent[];
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'telegraph_mark';
      readonly event: Extract<DomainEvent, { readonly type: 'EnemyTelegraphed' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'telegraph_detonate';
      readonly event: Extract<DomainEvent, { readonly type: 'TelegraphTriggered' }>;
      readonly consequences: readonly DomainEvent[];
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'status_tick';
      readonly event: Extract<DomainEvent, { readonly type: 'StatusTicked' }>;
      readonly expiredEvent?: Extract<DomainEvent, { readonly type: 'StatusExpired' }>;
      readonly consequenceEvent?: Extract<
        DomainEvent,
        { readonly type: 'DamageDealt' | 'EntityHealed' }
      >;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'boss_phase';
      readonly event: Extract<DomainEvent, { readonly type: 'BossPhaseChanged' }>;
      readonly tileChanges: readonly Extract<DomainEvent, { readonly type: 'TileChanged' }>[];
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'summon';
      readonly event: Extract<DomainEvent, { readonly type: 'EntitySummoned' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'defeat';
      readonly event: Extract<DomainEvent, { readonly type: 'EntityDefeated' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'hero_defeated';
      readonly event: Extract<DomainEvent, { readonly type: 'HeroDefeated' }>;
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'harvest';
      readonly event: Extract<DomainEvent, { readonly type: 'InteractableHarvested' }>;
      readonly lootEvents: readonly Extract<DomainEvent, { readonly type: 'LootDropped' }>[];
      readonly emittedEvents: readonly DomainEvent[];
    }
  | {
      readonly kind: 'simple_event';
      readonly event: PlaybackSimpleEvent;
      readonly emittedEvents: readonly DomainEvent[];
    };

const NON_ARENA_META_EVENTS = new Set<DomainEvent['type']>([
  'PhaseChanged',
  'DreamBooksSynthesized',
  'DreamNodeEntered',
  'ResourceBagChanged',
  'VendorCampOpened',
  'VendorOfferPurchased',
  'RitualBooksConsumed',
  'RitualCandidatesRolled',
  'RitualHeroSelected',
  'BookshopDayStarted',
  'BookshopDayClosed',
  'BookSold',
  'CommissionCreated',
  'CommissionFulfilled',
  'MetaUpgradePurchased',
  'EmergencyBookGranted',
  'ToastEmitted',
]);

function isHardPlaybackBoundary(evt: DomainEvent): boolean {
  if (NON_ARENA_META_EVENTS.has(evt.type)) return true;
  switch (evt.type) {
    case 'EnemyTurnPhaseStarted':
    case 'TurnStarted':
    case 'TurnEnded':
    case 'EntityDefended':
    case 'WeaponSwitched':
    case 'AttackResolved':
    case 'AbilityCast':
    case 'TelegraphTriggered':
    case 'InteractableHarvested':
    case 'StatusTicked':
      return true;
    case 'EntityMoved':
      return evt.moveKind !== 'push' && evt.moveKind !== 'teleport';
    default:
      return false;
  }
}

function isIdleEnemyTurn(
  events: readonly DomainEvent[],
  startIndex: number,
  consumed: ReadonlySet<number>,
): number | null {
  const startEvt = events[startIndex];
  if (!startEvt || startEvt.type !== 'TurnStarted' || startEvt.isHero) {
    return null;
  }

  for (let j = startIndex + 1; j < events.length; j += 1) {
    if (consumed.has(j)) continue;
    const candidate = events[j];
    if (!candidate) continue;
    if (candidate.type === 'CombatLogAdded') continue;
    if (candidate.type === 'TurnEnded' && candidate.activeEntityId === startEvt.activeEntityId) {
      return j;
    }
    return null;
  }
  return null;
}

function hasUpcomingActiveEnemyTurn(
  events: readonly DomainEvent[],
  fromIndex: number,
  consumed: ReadonlySet<number>,
): boolean {
  for (let j = fromIndex; j < events.length; j += 1) {
    if (consumed.has(j)) continue;
    const evt = events[j];
    if (!evt) continue;
    if (evt.type === 'TurnStarted') {
      if (evt.isHero) return false;
      if (isIdleEnemyTurn(events, j, consumed) === null) {
        return true;
      }
    }
    if (evt.type === 'ArenaCleared' || evt.type === 'HeroDefeated') {
      return false;
    }
  }
  return false;
}

function findAdjacentBossPhaseIndex(
  events: readonly DomainEvent[],
  fromIndex: number,
  consumed: ReadonlySet<number>,
): number {
  for (let j = fromIndex + 1; j < events.length; j += 1) {
    if (consumed.has(j)) continue;
    const evt = events[j];
    if (!evt) continue;
    if (evt.type === 'BossPhaseChanged') return j;
    if (evt.type === 'TileChanged' || evt.type === 'StatusApplied' || evt.type === 'CombatLogAdded') {
      continue;
    }
    return -1;
  }
  return -1;
}

function appendLogToLastStep(steps: PlaybackStep[], logEvt: DomainEvent): void {
  const last = steps[steps.length - 1];
  if (!last) return;
  steps[steps.length - 1] = {
    ...last,
    emittedEvents: [...last.emittedEvents, logEvt],
  };
}

/**
 * Grupuje surowy strumień `DomainEvent[]` z pojedynczego `dispatch` w uporządkowane kroki sekwencera animacji.
 */
export function buildCombatPlaybackPlan(events: readonly DomainEvent[]): PlaybackStep[] {
  const steps: PlaybackStep[] = [];
  const consumed = new Set<number>();
  const activeEnemyIdsTurnStarted = new Set<EntityInstanceId>();

  for (let i = 0; i < events.length; i += 1) {
    if (consumed.has(i)) continue;
    const evt = events[i];
    if (!evt || NON_ARENA_META_EVENTS.has(evt.type)) continue;

    switch (evt.type) {
      case 'EnemyTurnPhaseStarted': {
        steps.push({
          kind: 'enemy_turn_banner',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'TurnStarted': {
        if (!evt.isHero) {
          const idleEndIdx = isIdleEnemyTurn(events, i, consumed);
          if (idleEndIdx !== null) {
            consumed.add(idleEndIdx);
            for (let k = i + 1; k < idleEndIdx; k += 1) {
              if (events[k]?.type === 'CombatLogAdded') {
                consumed.add(k);
              }
            }
            break;
          }
          activeEnemyIdsTurnStarted.add(evt.activeEntityId);
        }
        steps.push({
          kind: 'turn_banner',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'TurnEnded': {
        if (activeEnemyIdsTurnStarted.has(evt.activeEntityId)) {
          activeEnemyIdsTurnStarted.delete(evt.activeEntityId);
          if (hasUpcomingActiveEnemyTurn(events, i + 1, consumed)) {
            steps.push({
              kind: 'turn_end_pause',
              turn: evt.turn,
              activeEntityId: evt.activeEntityId,
              durationMs: 110,
              emittedEvents: [evt],
            });
          }
        }
        break;
      }

      case 'EntityMoved': {
        steps.push({
          kind: 'move',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'EntityDefended': {
        const emitted: DomainEvent[] = [evt];
        const nextEvt = events[i + 1];
        if (nextEvt?.type === 'CombatLogAdded') {
          consumed.add(i + 1);
          emitted.push(nextEvt);
        }
        steps.push({
          kind: 'defend',
          event: evt,
          emittedEvents: emitted,
        });
        break;
      }

      case 'AttackResolved': {
        const pairedEvents: DomainEvent[] = [];
        const emittedEvents: DomainEvent[] = [evt];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;

          if (next.type === 'DamageDealt' && next.fromAttackResolved === true) {
            // Wchłonięcie duplikatu obrażeń z AttackResolved, aby nie odejmować/logować HP podwójnie
            consumed.add(j);
            continue;
          }

          if (
            (next.type === 'DamageDealt' && next.sourceId.endsWith(':counter')) ||
            next.type === 'EntityDefeated' ||
            next.type === 'HeroDefeated' ||
            next.type === 'BossPhaseChanged' ||
            next.type === 'TileChanged' ||
            next.type === 'EnemyTelegraphed' ||
            next.type === 'EntitySummoned' ||
            next.type === 'HeroLeveledUp' ||
            next.type === 'LootDropped' ||
            next.type === 'ArenaCleared' ||
            isHardPlaybackBoundary(next)
          ) {
            break;
          }

          // Jeśli StatusApplied poprzedza bezpośrednio BossPhaseChanged (np. buff fazy bossa), przerwij przed nim
          if (next.type === 'StatusApplied' && findAdjacentBossPhaseIndex(events, j, consumed) >= 0) {
            break;
          }

          if (
            next.type === 'EntityHealed' ||
            next.type === 'StatusApplied' ||
            next.type === 'StatusExpired' ||
            next.type === 'CombatLogAdded'
          ) {
            consumed.add(j);
            pairedEvents.push(next);
            emittedEvents.push(next);
            continue;
          }

          break;
        }

        steps.push({
          kind: 'attack',
          event: evt,
          pairedEvents,
          emittedEvents,
        });
        break;
      }

      case 'DamageDealt': {
        if (evt.fromAttackResolved === true) {
          break;
        }
        if (evt.sourceId.endsWith(':counter')) {
          steps.push({
            kind: 'counter_attack',
            event: evt,
            emittedEvents: [evt],
          });
        } else {
          steps.push({
            kind: 'simple_event',
            event: evt,
            emittedEvents: [evt],
          });
        }
        break;
      }

      case 'AbilityCast': {
        const missedEvents: Extract<DomainEvent, { readonly type: 'AbilityMissed' }>[] = [];
        const consequences: DomainEvent[] = [];
        const emittedEvents: DomainEvent[] = [evt];
        const deferred: DomainEvent[] = [];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;

          if (isHardPlaybackBoundary(next)) {
            break;
          }

          consumed.add(j);

          if (next.type === 'AbilityMissed') {
            missedEvents.push(next);
            emittedEvents.push(next);
          } else if (
            next.type === 'EntityDefeated' ||
            next.type === 'HeroLeveledUp' ||
            next.type === 'LootDropped' ||
            next.type === 'BossPhaseChanged' ||
            next.type === 'TileChanged' ||
            next.type === 'EnemyTelegraphed' ||
            next.type === 'EntitySummoned' ||
            next.type === 'ArenaCleared' ||
            next.type === 'HeroDefeated' ||
            (next.type === 'DamageDealt' && next.sourceId.endsWith(':counter'))
          ) {
            deferred.push(next);
          } else if (next.type === 'DamageDealt') {
            if (next.fromAttackResolved !== true) {
              consequences.push(next);
              emittedEvents.push(next);
            }
          } else if (
            next.type === 'EntityHealed' ||
            next.type === 'StatusApplied' ||
            next.type === 'StatusExpired' ||
            (next.type === 'EntityMoved' && (next.moveKind === 'push' || next.moveKind === 'teleport'))
          ) {
            consequences.push(next);
            emittedEvents.push(next);
          } else if (next.type === 'CombatLogAdded') {
            if (deferred.length > 0 && deferred[deferred.length - 1]?.type === 'BossPhaseChanged') {
              deferred.push(next);
            } else {
              consequences.push(next);
              emittedEvents.push(next);
            }
          }
        }

        steps.push({
          kind: 'ability',
          event: evt,
          missedEvents,
          consequences,
          emittedEvents,
        });

        if (deferred.length > 0) {
          steps.push(...buildCombatPlaybackPlan(deferred));
        }
        break;
      }

      case 'EnemyTelegraphed': {
        steps.push({
          kind: 'telegraph_mark',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'TelegraphTriggered': {
        const consequences: DomainEvent[] = [];
        const emittedEvents: DomainEvent[] = [evt];
        const deferred: DomainEvent[] = [];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;
          if (isHardPlaybackBoundary(next)) {
            break;
          }

          consumed.add(j);
          if (
            next.type === 'EntityDefeated' ||
            next.type === 'HeroLeveledUp' ||
            next.type === 'LootDropped' ||
            next.type === 'BossPhaseChanged' ||
            next.type === 'TileChanged' ||
            next.type === 'EnemyTelegraphed' ||
            next.type === 'EntitySummoned' ||
            next.type === 'ArenaCleared' ||
            next.type === 'HeroDefeated' ||
            (next.type === 'DamageDealt' && next.sourceId.endsWith(':counter'))
          ) {
            deferred.push(next);
          } else if (
            (next.type === 'DamageDealt' && next.fromAttackResolved !== true) ||
            next.type === 'StatusApplied' ||
            next.type === 'StatusExpired' ||
            next.type === 'EntityHealed' ||
            next.type === 'CombatLogAdded'
          ) {
            consequences.push(next);
            emittedEvents.push(next);
          }
        }

        steps.push({
          kind: 'telegraph_detonate',
          event: evt,
          consequences,
          emittedEvents,
        });

        if (deferred.length > 0) {
          steps.push(...buildCombatPlaybackPlan(deferred));
        }
        break;
      }

      case 'StatusTicked': {
        let expiredEvent: Extract<DomainEvent, { readonly type: 'StatusExpired' }> | undefined;
        let consequenceEvent:
          | Extract<DomainEvent, { readonly type: 'DamageDealt' | 'EntityHealed' }>
          | undefined;
        const emittedEvents: DomainEvent[] = [evt];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;

          if (
            next.type === 'EnemyTurnPhaseStarted' ||
            next.type === 'TurnStarted' ||
            next.type === 'TurnEnded' ||
            next.type === 'AttackResolved' ||
            next.type === 'AbilityCast' ||
            next.type === 'TelegraphTriggered' ||
            next.type === 'InteractableHarvested' ||
            next.type === 'EntityDefended' ||
            next.type === 'WeaponSwitched' ||
            (next.type === 'EntityMoved' && next.moveKind !== 'push' && next.moveKind !== 'teleport')
          ) {
            break;
          }

          if (
            !expiredEvent &&
            next.type === 'StatusExpired' &&
            next.entityId === evt.entityId &&
            next.statusId === evt.statusId
          ) {
            consumed.add(j);
            expiredEvent = next;
            emittedEvents.push(next);
            continue;
          }

          if (
            !consequenceEvent &&
            evt.damageOrHeal < 0 &&
            next.type === 'DamageDealt' &&
            next.targetId === evt.entityId &&
            next.sourceId === evt.statusId
          ) {
            consumed.add(j);
            consequenceEvent = next;
            emittedEvents.push(next);
            continue;
          }

          if (
            !consequenceEvent &&
            evt.damageOrHeal > 0 &&
            next.type === 'EntityHealed' &&
            next.entityId === evt.entityId
          ) {
            consumed.add(j);
            consequenceEvent = next;
            emittedEvents.push(next);
          }
        }

        steps.push({
          kind: 'status_tick',
          event: evt,
          ...(expiredEvent ? { expiredEvent } : {}),
          ...(consequenceEvent ? { consequenceEvent } : {}),
          emittedEvents,
        });
        break;
      }

      case 'TileChanged': {
        const bossIdx = findAdjacentBossPhaseIndex(events, i, consumed);
        if (bossIdx >= 0) {
          const bossEvt = events[bossIdx];
          if (bossEvt && bossEvt.type === 'BossPhaseChanged') {
            consumed.add(bossIdx);
            const tileChanges: Extract<DomainEvent, { readonly type: 'TileChanged' }>[] = [evt];
            const emittedEvents: DomainEvent[] = [evt];
            const preStatuses: DomainEvent[] = [];

            for (let k = i + 1; k < bossIdx; k += 1) {
              if (consumed.has(k)) continue;
              const mid = events[k];
              if (!mid) continue;
              if (mid.type === 'TileChanged') {
                consumed.add(k);
                tileChanges.push(mid);
                emittedEvents.push(mid);
              } else if (mid.type === 'StatusApplied' || mid.type === 'CombatLogAdded') {
                consumed.add(k);
                preStatuses.push(mid);
              }
            }

            emittedEvents.push(...preStatuses, bossEvt);

            for (let k = bossIdx + 1; k < events.length; k += 1) {
              if (consumed.has(k)) continue;
              const post = events[k];
              if (!post) continue;
              if (post.type === 'TileChanged') {
                consumed.add(k);
                tileChanges.push(post);
                emittedEvents.push(post);
              } else if (post.type === 'CombatLogAdded') {
                consumed.add(k);
                emittedEvents.push(post);
              } else {
                break;
              }
            }

            steps.push({
              kind: 'boss_phase',
              event: bossEvt,
              tileChanges,
              emittedEvents,
            });
            break;
          }
        }

        steps.push({
          kind: 'simple_event',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'BossPhaseChanged': {
        const tileChanges: Extract<DomainEvent, { readonly type: 'TileChanged' }>[] = [];
        const emittedEvents: DomainEvent[] = [evt];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;
          if (next.type === 'TileChanged') {
            consumed.add(j);
            tileChanges.push(next);
            emittedEvents.push(next);
          } else if (next.type === 'CombatLogAdded') {
            consumed.add(j);
            emittedEvents.push(next);
          } else {
            break;
          }
        }

        steps.push({
          kind: 'boss_phase',
          event: evt,
          tileChanges,
          emittedEvents,
        });
        break;
      }

      case 'EntitySummoned': {
        steps.push({
          kind: 'summon',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'EntityDefeated': {
        steps.push({
          kind: 'defeat',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'HeroDefeated': {
        steps.push({
          kind: 'hero_defeated',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'InteractableHarvested': {
        const lootEvents: Extract<DomainEvent, { readonly type: 'LootDropped' }>[] = [];
        const emittedEvents: DomainEvent[] = [evt];

        for (let j = i + 1; j < events.length; j += 1) {
          if (consumed.has(j)) continue;
          const next = events[j];
          if (!next) continue;
          if (next.type === 'LootDropped') {
            consumed.add(j);
            lootEvents.push(next);
            emittedEvents.push(next);
          } else if (next.type === 'CombatLogAdded') {
            consumed.add(j);
            emittedEvents.push(next);
          } else {
            break;
          }
        }

        steps.push({
          kind: 'harvest',
          event: evt,
          lootEvents,
          emittedEvents,
        });
        break;
      }

      case 'ArenaCleared':
      case 'HeroLeveledUp':
      case 'WeaponSwitched':
      case 'EntityHealed':
      case 'StatusApplied':
      case 'StatusExpired': {
        steps.push({
          kind: 'simple_event',
          event: evt,
          emittedEvents: [evt],
        });
        break;
      }

      case 'CombatLogAdded': {
        appendLogToLastStep(steps, evt);
        break;
      }

      case 'AbilityMissed':
      case 'LootDropped': {
        // Samodzielne pominięte jeśli bez kontekstu lub obsługiwane w nadrzędnych krokach
        break;
      }
    }
  }

  return steps;
}
