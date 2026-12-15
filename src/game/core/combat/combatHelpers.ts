import {
  createGridCoverView,
  evaluateVisibilityAndCover,
  type CoverGridView,
  type VisibilityCoverParams,
} from '../coverLos';
import {
  directionBetween,
  getTile,
  inBounds,
  isWalkable,
  posEquals,
  posKey,
  setTile,
  TILE_PROPERTIES,
  type CoverLevel,
  type GridMap,
  type GridPos,
} from '../grid';
import type { SeededRng } from '../rng';
import type {
  AbilityId,
  ArenaRuntimeState,
  DamageType,
  DomainId,
  DreamActionCategory,
  DreamActionLogEntry,
  DreamInventoryItem,
  EnemyInstanceState,
  EntityInstanceId,
  HeroState,
  ResourceBag,
} from '../shared/types';
import type { DomainEvent } from '../shared/domainEvents';
import type {
  BossDefinition,
  CombatBoardView,
  CombatEffect,
  IncomingDamageDraft,
} from '../registry/definitions';
import type { GameRegistries } from '../registry/GameRegistries';
import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import { collectHeroHookProviders, createDefaultIncomingDamageDraft, runKillHooks, runTakeDamageHooks } from '../hero/modifiers';
import { calculateHeroStats, computeLevelUpStats } from '../hero/statCalculator';
import { applyStatus, dispelStatuses, removeStatus } from '../hero/statusSystem';
import { isShieldActive } from '../hero/equipment';
import {
  collectEnemyHookProviders,
  createEnemyInstance,
  enemyToActorSnapshot,
  getEnemyOrBossDefinition,
  getScaledEnemyEssenceRange,
  getScaledEnemyXpReward,
  heroToActorSnapshot,
} from './enemyFactory';

export interface CombatMutableContext {
  arena: ArenaRuntimeState;
  hero: HeroState;
  resources: ResourceBag;
  events: DomainEvent[];
  telemetryEntries: DreamActionLogEntry[];
  xpGained: number;
  scoreGained: number;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextEntityId: () => EntityInstanceId;
  readonly nextUid: () => string;
  readonly nextTelemetrySeq: () => number;
  readonly difficultyLevel: number;
  readonly balance?: GameBalanceConfig;
}

function getCombatBalance(
  ctx: CombatMutableContext,
  override?: GameBalanceConfig,
): GameBalanceConfig {
  return override ?? ctx.balance ?? DEFAULT_BALANCE_CONFIG;
}

export interface CombatEffectBatchSummary {
  readonly bonusHarvestQuantity: number;
  readonly bonusHarvestDomainPoints: Partial<Record<DomainId, number>>;
}

export function appendTelemetry(
  ctx: CombatMutableContext,
  category: DreamActionLogEntry['category'],
  sourceDefId: string,
  domainAffinity: Partial<Record<DomainId, number>>,
  scoreValue: number,
): void {
  if (scoreValue === 0 && Object.keys(domainAffinity).length === 0) return;
  ctx.scoreGained += scoreValue;
  ctx.telemetryEntries.push({
    seq: ctx.nextTelemetrySeq(),
    arenaNodeId: ctx.arena.arenaNodeId,
    turn: ctx.arena.turn,
    category,
    sourceDefId,
    domainAffinity: { ...domainAffinity },
    scoreValue,
  });
}

export function addResourcesToBag(
  bag: ResourceBag,
  itemsGained: readonly DreamInventoryItem[],
  essenceDelta: number,
): ResourceBag {
  if (itemsGained.length === 0 && essenceDelta === 0) {
    return bag;
  }
  const nextItems: Record<string, number> = { ...(bag.items as Record<string, number>) };
  for (const item of itemsGained) {
    if (item.quantity <= 0) continue;
    nextItems[item.itemId] = (nextItems[item.itemId] ?? 0) + item.quantity;
  }
  return {
    items: nextItems,
    dreamEssence: Math.max(0, bag.dreamEssence + essenceDelta),
  };
}

/**
 * Buduje zbiór zablokowanych pól ruchu (obiekty interaktywne blokujące ruch + jednostki).
 */
export function buildBlockedKeys(
  arena: ArenaRuntimeState,
  registries: GameRegistries,
  excludeEntityIds?: ReadonlySet<EntityInstanceId>,
): Set<string> {
  const blocked = new Set<string>();
  if (!excludeEntityIds?.has(arena.activeEntityId) && !excludeEntityIds?.has('inst:entity:hero' as EntityInstanceId)) {
    // Uwaga: używamy rzeczywistego ID bohatera przekazując je jawnie tam gdzie potrzeba
  }
  for (const inter of arena.interactables) {
    const def = registries.interactables.tryGet(inter.interactableId);
    if (def?.blocksMovement) {
      blocked.add(posKey(inter.pos));
    }
  }
  for (const enemy of arena.enemies) {
    if (enemy.currentHp > 0 && !excludeEntityIds?.has(enemy.entityId)) {
      blocked.add(posKey(enemy.pos));
    }
  }
  return blocked;
}

export function buildBlockedKeysWithHero(
  arena: ArenaRuntimeState,
  heroId: EntityInstanceId,
  registries: GameRegistries,
  excludeEntityIds?: ReadonlySet<EntityInstanceId>,
): Set<string> {
  const blocked = buildBlockedKeys(arena, registries, excludeEntityIds);
  if (!excludeEntityIds?.has(heroId)) {
    blocked.add(posKey(arena.heroPos));
  }
  return blocked;
}

/**
 * Tworzy widok osłon CoverGridView dla całej areny z uwzględnieniem obiektów i jednostek.
 */
export function buildArenaCoverView(
  arena: ArenaRuntimeState,
  registries: GameRegistries,
  excludeUnitKeys?: ReadonlySet<string>,
): CoverGridView {
  const interactableCovers = new Map<string, CoverLevel>();
  for (const inter of arena.interactables) {
    const def = registries.interactables.tryGet(inter.interactableId);
    if (def && def.coverLevel !== 'none') {
      interactableCovers.set(posKey(inter.pos), def.coverLevel);
    }
  }

  const unitPositions = new Set<string>([posKey(arena.heroPos)]);
  for (const enemy of arena.enemies) {
    if (enemy.currentHp > 0) {
      unitPositions.add(posKey(enemy.pos));
    }
  }

  return createGridCoverView(arena.grid, {
    interactableCovers,
    unitPositions,
    excludeUnitKeys,
  });
}

/**
 * Tworzy snapshot całej planszy dla hooków zdolności i statusów.
 */
export function buildCombatBoardView(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
  opts: {
    readonly overrideEnemies?: readonly ReturnType<typeof enemyToActorSnapshot>[];
  } = {},
): CombatBoardView {
  const heroStats = calculateHeroStats(hero, registries);
  const heroSnap = heroToActorSnapshot(
    hero,
    arena.heroPos,
    heroStats.effectiveBaseStats,
    heroStats.derived,
  );
  const enemySnaps =
    opts.overrideEnemies ??
    arena.enemies.filter((e) => e.currentHp > 0).map((e) => enemyToActorSnapshot(e, registries));

  const blocked = buildBlockedKeysWithHero(arena, hero.entityId, registries);

  return {
    grid: arena.grid,
    turn: arena.turn,
    hero: heroSnap,
    enemies: enemySnaps,
    isWalkableAndEmpty(pos: GridPos): boolean {
      return inBounds(arena.grid, pos.x, pos.y) && isWalkable(arena.grid, pos.x, pos.y) && !blocked.has(posKey(pos));
    },
    hasLineOfSight(from: GridPos, to: GridPos): boolean {
      const localCover = buildArenaCoverView(
        arena,
        registries,
        new Set([posKey(from), posKey(to)]),
      );
      return evaluateVisibilityAndCover(localCover, from, to, { requiresLineOfSight: true }).isVisible;
    },
    evaluateCover(from: GridPos, to: GridPos, params?: VisibilityCoverParams) {
      const localCover = buildArenaCoverView(
        arena,
        registries,
        new Set([posKey(from), posKey(to)]),
      );
      return evaluateVisibilityAndCover(localCover, from, to, params);
    },
  };
}

export function cloneGridMap(grid: GridMap): GridMap {
  return {
    width: grid.width,
    height: grid.height,
    tiles: [...grid.tiles],
  };
}

/**
 * Stosuje efekt wejścia na kafelek (np. hazard -> obrażenia / status).
 */
export function applyTileStepEffects(
  ctx: CombatMutableContext,
  entityId: EntityInstanceId,
  pos: GridPos,
  balance?: GameBalanceConfig,
): void {
  const tile = getTile(ctx.arena.grid, pos.x, pos.y);
  if (!tile) return;
  const bal = getCombatBalance(ctx, balance);
  const props = bal.terrain.tiles[tile] ?? TILE_PROPERTIES[tile];

  if (props.onStepDamage && props.onStepDamage > 0) {
    applyDirectDamageToEntity(ctx, entityId, entityId, props.onStepDamage, 'true', `tile:${tile}`, true, undefined, bal);
  }
  if (props.onStepStatusId) {
    applyStatusToEntity(ctx, entityId, props.onStepStatusId, bal.combat.defaultTileStatusDuration, 1, entityId);
  }
}

export function applyStatusToEntity(
  ctx: CombatMutableContext,
  targetEntityId: EntityInstanceId,
  statusId: ArenaRuntimeState['enemies'][number]['statuses'][number]['statusId'],
  durationTurns: number,
  stacks = 1,
  sourceEntityId?: EntityInstanceId,
): void {
  if (durationTurns <= 0) return;

  if (targetEntityId === ctx.hero.entityId) {
    const nextStatuses = applyStatus(
      ctx.hero.statuses,
      { statusId, durationTurns, stacks, sourceEntityId },
      ctx.registries,
    );
    ctx.hero = { ...ctx.hero, statuses: nextStatuses };
    ctx.events.push({
      type: 'StatusApplied',
      entityId: targetEntityId,
      statusId,
      stacks,
      durationTurns,
    });
    return;
  }

  const idx = ctx.arena.enemies.findIndex((e) => e.entityId === targetEntityId);
  if (idx === -1) return;
  const enemy = ctx.arena.enemies[idx];
  if (!enemy || enemy.currentHp <= 0) return;

  const nextStatuses = applyStatus(
    enemy.statuses,
    { statusId, durationTurns, stacks, sourceEntityId },
    ctx.registries,
  );
  const nextEnemies = ctx.arena.enemies.map((e, i) => (i === idx ? { ...e, statuses: nextStatuses } : e));
  ctx.arena = { ...ctx.arena, enemies: nextEnemies };
  ctx.events.push({
    type: 'StatusApplied',
    entityId: targetEntityId,
    statusId,
    stacks,
    durationTurns,
  });
}

export function applyDirectDamageToEntity(
  ctx: CombatMutableContext,
  sourceEntityId: EntityInstanceId,
  targetEntityId: EntityInstanceId,
  rawAmount: number,
  damageType: DamageType,
  sourceId: string,
  ignoreArmor = false,
  extra?: {
    readonly sourceEntityId?: EntityInstanceId;
    readonly fromAttackResolved?: boolean;
  },
  balance?: GameBalanceConfig,
): number {
  const bal = getCombatBalance(ctx, balance);
  const mitigationBase = bal.combat.armorMitigationBase;
  const mitigationFactor = bal.combat.armorMitigationFactor;
  const isCounterOrInternal =
    sourceId.includes(':counter') ||
    sourceId.startsWith('armor:') ||
    sourceId.startsWith('shield:') ||
    sourceId.startsWith('status:') ||
    sourceId.startsWith('tile:');

  if (targetEntityId === ctx.hero.entityId) {
    if (ctx.hero.currentHp <= 0) return 0;
    const heroStats = calculateHeroStats(ctx.hero, ctx.registries);
    const tile = getTile(ctx.arena.grid, ctx.arena.heroPos.x, ctx.arena.heroPos.y);
    const tileDefense = tile ? (bal.terrain.tiles[tile]?.defenseBonus ?? TILE_PROPERTIES[tile].defenseBonus) : 0;
    const effArmor = ignoreArmor || damageType === 'true' ? 0 : Math.max(0, heroStats.derived.armorRating + tileDefense);
    let dmg = Math.max(1, Math.round(rawAmount * (mitigationBase / (mitigationBase + effArmor * mitigationFactor))));

    let incomingDraft: IncomingDamageDraft = createDefaultIncomingDamageDraft();
    let hookEffects: readonly CombatEffect[] = [];

    if (!isCounterOrInternal) {
      const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
      const defenderSnap = board.hero;
      const attackerEnemy = ctx.arena.enemies.find((e) => e.entityId === sourceEntityId);
      const attackerSnap = attackerEnemy ? enemyToActorSnapshot(attackerEnemy, ctx.registries, bal) : defenderSnap;
      const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
        includeShield: isShieldActive(ctx.hero, ctx.registries),
      });
      hookEffects = runTakeDamageHooks(
        providers,
        {
          defender: defenderSnap,
          attacker: attackerSnap,
          incomingDamage: dmg,
          damageType,
          attackCategory: damageType === 'physical' || damageType === 'piercing' ? 'melee' : 'magic',
          board,
          rng: ctx.rng,
        },
        incomingDraft,
      );
      dmg = Math.max(0, Math.round((dmg - incomingDraft.flatReduction) * incomingDraft.multiplier));
      if (incomingDraft.damageAbsorbedByMana > 0 && ctx.hero.currentMana > 0 && dmg > 0) {
        const absorbed = Math.min(ctx.hero.currentMana, incomingDraft.damageAbsorbedByMana, dmg);
        dmg -= absorbed;
        ctx.hero = { ...ctx.hero, currentMana: ctx.hero.currentMana - absorbed };
      }
    }

    const dealt = Math.min(ctx.hero.currentHp, Math.max(0, dmg));
    const remainingHpAfter = Math.max(0, ctx.hero.currentHp - dealt);
    ctx.hero = { ...ctx.hero, currentHp: remainingHpAfter };
    ctx.events.push({
      type: 'DamageDealt',
      sourceId,
      sourceEntityId: extra?.sourceEntityId ?? sourceEntityId,
      targetId: ctx.hero.entityId,
      targetPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      amount: dealt,
      damageType,
      remainingHpAfter,
      ...(extra?.fromAttackResolved && !isCounterOrInternal ? { fromAttackResolved: true } : {}),
    });
    if (hookEffects.length > 0) {
      applyCombatEffects(ctx, sourceEntityId, hookEffects);
    }
    checkHeroDeath(ctx);
    return dealt;
  }

  const enemyIdx = ctx.arena.enemies.findIndex((e) => e.entityId === targetEntityId);
  if (enemyIdx === -1) return 0;
  const enemy = ctx.arena.enemies[enemyIdx];
  if (!enemy || enemy.currentHp <= 0) return 0;

  const snap = enemyToActorSnapshot(enemy, ctx.registries, bal);
  const tile = getTile(ctx.arena.grid, enemy.pos.x, enemy.pos.y);
  const tileDefense = tile ? (bal.terrain.tiles[tile]?.defenseBonus ?? TILE_PROPERTIES[tile].defenseBonus) : 0;
  const effArmor = ignoreArmor || damageType === 'true' ? 0 : Math.max(0, snap.derived.armorRating + tileDefense);
  let dmg = Math.max(1, Math.round(rawAmount * (mitigationBase / (mitigationBase + effArmor * mitigationFactor))));

  let hookEffects: readonly CombatEffect[] = [];
  if (!isCounterOrInternal) {
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const attackerSnap =
      sourceEntityId === ctx.hero.entityId
        ? board.hero
        : board.enemies.find((e) => e.entityId === sourceEntityId) ?? snap;
    const incomingDraft = createDefaultIncomingDamageDraft();
    const providers = collectEnemyHookProviders(enemy, ctx.registries);
    hookEffects = runTakeDamageHooks(
      providers,
      {
        defender: snap,
        attacker: attackerSnap,
        incomingDamage: dmg,
        damageType,
        attackCategory: damageType === 'physical' || damageType === 'piercing' ? 'melee' : 'magic',
        board,
        rng: ctx.rng,
      },
      incomingDraft,
    );
    dmg = Math.max(0, Math.round((dmg - incomingDraft.flatReduction) * incomingDraft.multiplier));
  }

  const dealt = Math.min(enemy.currentHp, Math.max(0, dmg));
  const nextHp = Math.max(0, enemy.currentHp - dealt);
  ctx.arena = {
    ...ctx.arena,
    enemies: ctx.arena.enemies.map((e, i) => (i === enemyIdx ? { ...e, currentHp: nextHp } : e)),
  };
  ctx.events.push({
    type: 'DamageDealt',
    sourceId,
    sourceEntityId: extra?.sourceEntityId ?? sourceEntityId,
    targetId: enemy.entityId,
    targetPos: { x: enemy.pos.x, y: enemy.pos.y },
    amount: dealt,
    damageType,
    remainingHpAfter: nextHp,
    ...(extra?.fromAttackResolved && !isCounterOrInternal ? { fromAttackResolved: true } : {}),
  });

  if (nextHp <= 0) {
    resolveEnemyDeath(ctx, enemy.entityId, sourceEntityId, undefined, bal);
  } else {
    checkBossPhaseTransitions(ctx, enemy.entityId, bal);
  }

  if (hookEffects.length > 0) {
    applyCombatEffects(ctx, targetEntityId, hookEffects);
  }

  return dealt;
}

/**
 * Interpretuje i aplikuje listę polimorficznych efektów CombatEffect.
 */
export function applyCombatEffects(
  ctx: CombatMutableContext,
  actorEntityId: EntityInstanceId,
  effects: readonly CombatEffect[],
): CombatEffectBatchSummary {
  let bonusHarvestQuantity = 0;
  const bonusHarvestDomainPoints: Partial<Record<DomainId, number>> = {};

  for (const effect of effects) {
    switch (effect.type) {
      case 'deal_damage': {
        applyDirectDamageToEntity(
          ctx,
          actorEntityId,
          effect.targetEntityId,
          effect.amount,
          effect.damageType,
          effect.sourceId,
          effect.ignoreArmor ?? false,
        );
        break;
      }
      case 'heal_hp': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          const stats = calculateHeroStats(ctx.hero, ctx.registries);
          const healed = Math.max(0, Math.min(stats.derived.maxHp - ctx.hero.currentHp, effect.amount));
          const nextHp = ctx.hero.currentHp + healed;
          ctx.hero = { ...ctx.hero, currentHp: nextHp };
          if (healed > 0) {
            ctx.events.push({
              type: 'EntityHealed',
              entityId: ctx.hero.entityId,
              amount: healed,
              currentHpAfter: nextHp,
            });
          }
        } else {
          const idx = ctx.arena.enemies.findIndex((e) => e.entityId === effect.targetEntityId);
          const targetEnemy = idx >= 0 ? ctx.arena.enemies[idx] : undefined;
          if (targetEnemy && targetEnemy.currentHp > 0) {
            const healed = Math.max(0, Math.min(targetEnemy.maxHp - targetEnemy.currentHp, effect.amount));
            if (healed > 0) {
              const nextHp = targetEnemy.currentHp + healed;
              ctx.arena = {
                ...ctx.arena,
                enemies: ctx.arena.enemies.map((e, i) =>
                  i === idx ? { ...e, currentHp: nextHp } : e,
                ),
              };
              ctx.events.push({
                type: 'EntityHealed',
                entityId: targetEnemy.entityId,
                amount: healed,
                currentHpAfter: nextHp,
              });
            }
          }
        }
        break;
      }
      case 'restore_mana': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          const stats = calculateHeroStats(ctx.hero, ctx.registries);
          ctx.hero = {
            ...ctx.hero,
            currentMana: Math.min(stats.derived.maxMana, ctx.hero.currentMana + Math.max(0, effect.amount)),
          };
        }
        break;
      }
      case 'spend_mana': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          ctx.hero = {
            ...ctx.hero,
            currentMana: Math.max(0, ctx.hero.currentMana - Math.max(0, effect.amount)),
          };
        }
        break;
      }
      case 'grant_ap': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          ctx.arena = {
            ...ctx.arena,
            heroRemainingAp: Math.max(0, ctx.arena.heroRemainingAp + effect.amount),
          };
        }
        break;
      }
      case 'grant_mp': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          ctx.arena = {
            ...ctx.arena,
            heroRemainingMp: Math.max(0, ctx.arena.heroRemainingMp + effect.amount),
          };
        }
        break;
      }
      case 'apply_status': {
        applyStatusToEntity(
          ctx,
          effect.targetEntityId,
          effect.statusId,
          effect.durationTurns,
          effect.stacks ?? 1,
          effect.sourceEntityId ?? actorEntityId,
        );
        break;
      }
      case 'remove_status': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          ctx.hero = {
            ...ctx.hero,
            statuses: removeStatus(ctx.hero.statuses, effect.statusId, effect.stacksToRemove),
          };
        } else {
          ctx.arena = {
            ...ctx.arena,
            enemies: ctx.arena.enemies.map((e) =>
              e.entityId === effect.targetEntityId
                ? { ...e, statuses: removeStatus(e.statuses, effect.statusId, effect.stacksToRemove) }
                : e,
            ),
          };
        }
        break;
      }
      case 'dispel_statuses': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          const res = dispelStatuses(ctx.hero.statuses, effect.polarity, effect.maxCount, ctx.registries);
          ctx.hero = { ...ctx.hero, statuses: res.nextStatuses };
          for (const removedId of res.removedIds) {
            ctx.events.push({ type: 'StatusExpired', entityId: ctx.hero.entityId, statusId: removedId });
          }
        } else {
          const idx = ctx.arena.enemies.findIndex((e) => e.entityId === effect.targetEntityId);
          const targetEnemy = idx >= 0 ? ctx.arena.enemies[idx] : undefined;
          if (targetEnemy) {
            const res = dispelStatuses(targetEnemy.statuses, effect.polarity, effect.maxCount, ctx.registries);
            ctx.arena = {
              ...ctx.arena,
              enemies: ctx.arena.enemies.map((e, i) =>
                i === idx ? { ...e, statuses: res.nextStatuses } : e,
              ),
            };
            for (const removedId of res.removedIds) {
              ctx.events.push({ type: 'StatusExpired', entityId: targetEnemy.entityId, statusId: removedId });
            }
          }
        }
        break;
      }
      case 'push_entity': {
        applyPushEntity(ctx, actorEntityId, effect);
        break;
      }
      case 'teleport_entity': {
        applyTeleportEntity(ctx, effect.targetEntityId, effect.targetPos);
        break;
      }
      case 'modify_cooldown': {
        if (effect.targetEntityId === ctx.hero.entityId) {
          const nextCd: Partial<Record<AbilityId, number>> = { ...ctx.hero.abilityCooldowns };
          if (effect.abilityId === 'all') {
            for (const key of Object.keys(nextCd) as AbilityId[]) {
              const cur = nextCd[key] ?? 0;
              nextCd[key] = Math.max(0, cur + effect.deltaTurns);
            }
          } else {
            const cur = nextCd[effect.abilityId] ?? 0;
            nextCd[effect.abilityId] = Math.max(0, cur + effect.deltaTurns);
          }
          ctx.hero = { ...ctx.hero, abilityCooldowns: nextCd };
        }
        break;
      }
      case 'bonus_harvest_yield': {
        bonusHarvestQuantity += effect.bonusQuantity;
        if (effect.domainBonusPoints) {
          for (const [domId, pts] of Object.entries(effect.domainBonusPoints)) {
            if (pts !== undefined && pts > 0) {
              const key = domId as DomainId;
              bonusHarvestDomainPoints[key] = (bonusHarvestDomainPoints[key] ?? 0) + pts;
            }
          }
        }
        break;
      }
      case 'log_message': {
        ctx.events.push({
          type: 'CombatLogAdded',
          turn: ctx.arena.turn,
          text: effect.text,
          category: effect.category,
        });
        break;
      }
    }
  }

  return {
    bonusHarvestQuantity,
    bonusHarvestDomainPoints,
  };
}

function applyPushEntity(
  ctx: CombatMutableContext,
  sourceEntityId: EntityInstanceId,
  effect: Extract<CombatEffect, { readonly type: 'push_entity' }>,
): void {
  const isHero = effect.targetEntityId === ctx.hero.entityId;
  const currentEnemy = isHero
    ? undefined
    : ctx.arena.enemies.find((e) => e.entityId === effect.targetEntityId && e.currentHp > 0);
  if (!isHero && !currentEnemy) return;

  let curPos: GridPos = isHero ? ctx.arena.heroPos : (currentEnemy as EnemyInstanceState).pos;
  const dx = curPos.x - effect.fromPos.x;
  const dy = curPos.y - effect.fromPos.y;
  if (dx === 0 && dy === 0) return;

  const step: GridPos =
    Math.abs(dx) >= Math.abs(dy)
      ? { x: Math.sign(dx), y: 0 }
      : { x: 0, y: Math.sign(dy) };

  const blocked = buildBlockedKeysWithHero(
    ctx.arena,
    ctx.hero.entityId,
    ctx.registries,
    new Set([effect.targetEntityId]),
  );

  for (let i = 0; i < effect.distance; i += 1) {
    const nextPos: GridPos = { x: curPos.x + step.x, y: curPos.y + step.y };
    const canEnter =
      inBounds(ctx.arena.grid, nextPos.x, nextPos.y) &&
      isWalkable(ctx.arena.grid, nextPos.x, nextPos.y) &&
      !blocked.has(posKey(nextPos));

    if (!canEnter) {
      if (effect.collisionDamage && effect.collisionDamage > 0) {
        applyDirectDamageToEntity(
          ctx,
          sourceEntityId,
          effect.targetEntityId,
          effect.collisionDamage,
          'physical',
          'collision:push',
          false,
        );
      }
      break;
    }

    const prevPos = curPos;
    curPos = nextPos;
    if (isHero) {
      ctx.arena = { ...ctx.arena, heroPos: curPos };
    } else {
      ctx.arena = {
        ...ctx.arena,
        enemies: ctx.arena.enemies.map((e) =>
          e.entityId === effect.targetEntityId ? { ...e, pos: curPos } : e,
        ),
      };
    }
    ctx.events.push({
      type: 'EntityMoved',
      entityId: effect.targetEntityId,
      from: prevPos,
      to: curPos,
      path: [curPos],
      moveKind: 'push',
    });
    applyTileStepEffects(ctx, effect.targetEntityId, curPos);
  }
}

function applyTeleportEntity(
  ctx: CombatMutableContext,
  targetEntityId: EntityInstanceId,
  targetPos: GridPos,
): void {
  const blocked = buildBlockedKeysWithHero(
    ctx.arena,
    ctx.hero.entityId,
    ctx.registries,
    new Set([targetEntityId]),
  );
  if (
    !inBounds(ctx.arena.grid, targetPos.x, targetPos.y) ||
    !isWalkable(ctx.arena.grid, targetPos.x, targetPos.y) ||
    blocked.has(posKey(targetPos))
  ) {
    return;
  }

  if (targetEntityId === ctx.hero.entityId) {
    const prevPos = ctx.arena.heroPos;
    ctx.arena = {
      ...ctx.arena,
      heroPos: { x: targetPos.x, y: targetPos.y },
      heroFacing: directionBetween(prevPos, targetPos),
    };
    ctx.events.push({
      type: 'EntityMoved',
      entityId: ctx.hero.entityId,
      from: prevPos,
      to: { x: targetPos.x, y: targetPos.y },
      path: [{ x: targetPos.x, y: targetPos.y }],
      moveKind: 'teleport',
    });
    applyTileStepEffects(ctx, ctx.hero.entityId, targetPos);
    return;
  }

  const enemy = ctx.arena.enemies.find((e) => e.entityId === targetEntityId && e.currentHp > 0);
  if (!enemy) return;
  const prevPos = enemy.pos;
  ctx.arena = {
    ...ctx.arena,
    enemies: ctx.arena.enemies.map((e) =>
      e.entityId === targetEntityId
        ? { ...e, pos: { x: targetPos.x, y: targetPos.y }, facing: directionBetween(prevPos, targetPos) }
        : e,
    ),
  };
  ctx.events.push({
    type: 'EntityMoved',
    entityId: targetEntityId,
    from: prevPos,
    to: { x: targetPos.x, y: targetPos.y },
    path: [{ x: targetPos.x, y: targetPos.y }],
    moveKind: 'teleport',
  });
  applyTileStepEffects(ctx, targetEntityId, targetPos);
}

/**
 * Sprawdza i wyzwala zmiany faz wielofazowych bossów po otrzymaniu obrażeń lub w turze.
 */
export function checkBossPhaseTransitions(
  ctx: CombatMutableContext,
  bossEntityId: EntityInstanceId,
  balance?: GameBalanceConfig,
): void {
  const bal = getCombatBalance(ctx, balance);
  let idx = ctx.arena.enemies.findIndex((e) => e.entityId === bossEntityId);
  if (idx === -1) return;
  let boss = ctx.arena.enemies[idx];
  if (!boss || boss.currentHp <= 0 || boss.definitionKind !== 'boss') return;

  const bossDef = ctx.registries.bosses.tryGet(boss.definitionId as BossDefinition['id']);
  if (!bossDef) return;

  const triggered = new Set(boss.triggeredBossPhaseIndices ?? [boss.currentBossPhaseIndex ?? 0]);

  for (const phase of bossDef.phases) {
    if (triggered.has(phase.phaseIndex)) continue;
    const hpRatio = boss.maxHp > 0 ? boss.currentHp / boss.maxHp : 0;
    const shouldEnter = phase.trigger({
      boss,
      turn: ctx.arena.turn,
      hpRatio,
      grid: ctx.arena.grid,
      heroPos: ctx.arena.heroPos,
      allEnemies: ctx.arena.enemies,
    });
    if (!shouldEnter) continue;

    triggered.add(phase.phaseIndex);
    const enterRes = phase.onPhaseEnter({
      boss,
      turn: ctx.arena.turn,
      hpRatio,
      grid: ctx.arena.grid,
      heroPos: ctx.arena.heroPos,
      allEnemies: ctx.arena.enemies,
      rng: ctx.rng,
      nextUid: ctx.nextUid,
    });

    let updatedStatuses = boss.statuses;
    if (enterRes.cleanseNegativeStatuses) {
      updatedStatuses = dispelStatuses(updatedStatuses, 'debuff', 99, ctx.registries).nextStatuses;
    }
    if (enterRes.appliedSelfStatuses) {
      for (const st of enterRes.appliedSelfStatuses) {
        updatedStatuses = applyStatus(
          updatedStatuses,
          {
            statusId: st.statusId,
            durationTurns: st.remainingTurns,
            stacks: st.stacks,
            sourceEntityId: st.sourceEntityId ?? boss.entityId,
          },
          ctx.registries,
        );
        ctx.events.push({
          type: 'StatusApplied',
          entityId: boss.entityId,
          statusId: st.statusId,
          stacks: st.stacks,
          durationTurns: st.remainingTurns,
        });
      }
    }

    let nextGrid = ctx.arena.grid;
    if (enterRes.mutatedTiles && enterRes.mutatedTiles.length > 0) {
      nextGrid = cloneGridMap(ctx.arena.grid);
      for (const mut of enterRes.mutatedTiles) {
        const prevTile = getTile(nextGrid, mut.pos.x, mut.pos.y);
        if (prevTile !== undefined && prevTile !== mut.newTile) {
          setTile(nextGrid, mut.pos.x, mut.pos.y, mut.newTile);
          ctx.events.push({
            type: 'TileChanged',
            pos: mut.pos,
            previousTile: prevTile,
            newTile: mut.newTile,
          });
        }
      }
    }

    const updatedBoss: EnemyInstanceState = {
      ...boss,
      currentBossPhaseIndex: phase.phaseIndex,
      triggeredBossPhaseIndices: [...triggered],
      aiBehaviorId: phase.aiBehaviorId,
      statuses: updatedStatuses,
    };

    const nextEnemies = ctx.arena.enemies.map((e, i) => (i === idx ? updatedBoss : e));
    ctx.arena = { ...ctx.arena, grid: nextGrid, enemies: nextEnemies };

    ctx.events.push({
      type: 'BossPhaseChanged',
      bossEntityId: boss.entityId,
      bossId: bossDef.id,
      phaseIndex: phase.phaseIndex,
      title: phase.title,
    });
    ctx.events.push({
      type: 'CombatLogAdded',
      turn: ctx.arena.turn,
      text: enterRes.narrativeLog,
      category: 'combat',
    });

    if (enterRes.addedTelegraphs && enterRes.addedTelegraphs.length > 0) {
      const nextTelegraphs = [...ctx.arena.activeTelegraphs];
      for (const spec of enterRes.addedTelegraphs) {
        const teleId = ctx.nextUid();
        const delayTurns = spec.delayTurns ?? bal.bosses.phaseTelegraphDefaultDelay;
        const triggersOnTurn = ctx.arena.turn + Math.max(0, delayTurns);
        nextTelegraphs.push({
          id: teleId,
          sourceEntityId: boss.entityId,
          label: spec.label,
          tiles: spec.tiles,
          triggersOnTurn,
          damageMin: spec.damageMin,
          damageMax: spec.damageMax,
          damageType: spec.damageType,
          statusId: spec.statusId,
          statusDuration: spec.statusDuration,
          statusStacks: spec.statusStacks,
          affectEnemies: spec.affectEnemies,
          sourceAbilityId: spec.sourceAbilityId,
        });
        ctx.events.push({
          type: 'EnemyTelegraphed',
          sourceEntityId: boss.entityId,
          telegraphId: teleId,
          tiles: spec.tiles,
          triggersOnTurn,
          damageType: spec.damageType,
          label: spec.label,
        });
      }
      ctx.arena = { ...ctx.arena, activeTelegraphs: nextTelegraphs };
    }

    if (enterRes.summonedEnemies && enterRes.summonedEnemies.length > 0) {
      const blocked = buildBlockedKeysWithHero(ctx.arena, ctx.hero.entityId, ctx.registries);
      const summonedList: EnemyInstanceState[] = [];
      for (const sumSpec of enterRes.summonedEnemies) {
        if (
          !inBounds(ctx.arena.grid, sumSpec.pos.x, sumSpec.pos.y) ||
          !isWalkable(ctx.arena.grid, sumSpec.pos.x, sumSpec.pos.y) ||
          blocked.has(posKey(sumSpec.pos))
        ) {
          continue;
        }
        const levelOffset = sumSpec.levelOffset ?? bal.bosses.summonedMinionLevelOffset;
        const summoned = createEnemyInstance(
          {
            entityId: ctx.nextEntityId(),
            definitionKind: 'enemy',
            definitionId: sumSpec.enemyId,
            pos: sumSpec.pos,
            level: Math.max(1, boss.level + levelOffset),
          },
          ctx.registries,
          ctx.difficultyLevel,
          bal,
        );
        blocked.add(posKey(summoned.pos));
        summonedList.push(summoned);
        ctx.events.push({
          type: 'EntitySummoned',
          entityId: summoned.entityId,
          pos: summoned.pos,
          definitionKind: summoned.definitionKind,
          definitionId: summoned.definitionId,
          name: summoned.name,
          maxHp: summoned.maxHp,
          facing: summoned.facing,
        });
      }
      if (summonedList.length > 0) {
        ctx.arena = { ...ctx.arena, enemies: [...ctx.arena.enemies, ...summonedList] };
      }
    }

    if (!bal.bosses.allowMultiPhaseTransitionPerHit) {
      break;
    }

    idx = ctx.arena.enemies.findIndex((e) => e.entityId === bossEntityId);
    if (idx === -1) break;
    boss = ctx.arena.enemies[idx];
    if (!boss || boss.currentHp <= 0) break;
  }
}

/**
 * Rozwiązuje pokonanie przeciwnika lub bossa (XP, awans, łupy, telemetria, onKill, clearsMinionsOnDeath, wyczyszczenie areny).
 */
export function resolveEnemyDeath(
  ctx: CombatMutableContext,
  enemyEntityId: EntityInstanceId,
  killerEntityId?: EntityInstanceId,
  weaponDefUsed?: Parameters<typeof runKillHooks>[1]['weaponDef'],
  balance?: GameBalanceConfig,
): void {
  const bal = getCombatBalance(ctx, balance);
  const enemy = ctx.arena.enemies.find((e) => e.entityId === enemyEntityId);
  if (!enemy) return;

  const remainingEnemies = ctx.arena.enemies.filter((e) => e.entityId !== enemyEntityId);
  const remainingTelegraphs = ctx.arena.activeTelegraphs.filter((t) => t.sourceEntityId !== enemyEntityId);
  ctx.arena = {
    ...ctx.arena,
    enemies: remainingEnemies,
    activeTelegraphs: remainingTelegraphs,
  };

  ctx.events.push({
    type: 'EntityDefeated',
    entityId: enemy.entityId,
    pos: enemy.pos,
    isHero: false,
  });

  const def = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, ctx.registries);

  // XP oraz potencjalny awans poziomu bohatera
  const xpGain = getScaledEnemyXpReward(def, enemy, bal);
  ctx.xpGained += xpGain;
  let updatedHero: HeroState = { ...ctx.hero, xp: ctx.hero.xp + xpGain };
  while (updatedHero.xp >= updatedHero.xpToNextLevel) {
    updatedHero = {
      ...updatedHero,
      xp: updatedHero.xp - updatedHero.xpToNextLevel,
    };
    updatedHero = computeLevelUpStats(updatedHero, ctx.registries, ctx.rng);
    ctx.events.push({
      type: 'HeroLeveledUp',
      entityId: updatedHero.entityId,
      newLevel: updatedHero.level,
    });
  }
  ctx.hero = updatedHero;

  // Łupy i esencja snu
  const drops: DreamInventoryItem[] = [];
  for (const entry of def.lootTable) {
    if (ctx.rng.chance(entry.chance)) {
      const qty = ctx.rng.nextInt(entry.minQty, entry.maxQty);
      if (qty > 0) {
        drops.push({ itemId: entry.itemId, quantity: qty });
        ctx.events.push({ type: 'LootDropped', itemId: entry.itemId, quantity: qty });
      }
    }
  }
  const essenceRange = getScaledEnemyEssenceRange(def, enemy, bal);
  const essenceGained =
    essenceRange.max > 0 ? ctx.rng.nextInt(essenceRange.min, essenceRange.max) : 0;
  if (essenceGained > 0) {
    ctx.events.push({ type: 'LootDropped', dreamEssence: essenceGained });
  }
  ctx.resources = addResourcesToBag(ctx.resources, drops, essenceGained);

  const actionCategory: DreamActionCategory =
    enemy.definitionKind === 'boss' ? 'boss_kill' : 'combat_kill';
  appendTelemetry(ctx, actionCategory, def.id, def.domainAffinity, def.scoreValue);

  if (enemy.definitionKind === 'boss') {
    const bossDef = ctx.registries.bosses.get(enemy.definitionId as BossDefinition['id']);
    if (bossDef.guaranteedLoot.length > 0) {
      ctx.resources = addResourcesToBag(ctx.resources, bossDef.guaranteedLoot, 0);
      for (const gl of bossDef.guaranteedLoot) {
        ctx.events.push({ type: 'LootDropped', itemId: gl.itemId, quantity: gl.quantity });
      }
    }
    appendTelemetry(
      ctx,
      'boss_kill',
      `${bossDef.id}:milestone`,
      bossDef.guaranteedDomainPoints,
      bossDef.bossScoreValue,
    );

    if (bossDef.clearsMinionsOnDeath) {
      const minions = ctx.arena.enemies.filter((e) => e.definitionKind !== 'boss');
      if (minions.length > 0) {
        ctx.arena = {
          ...ctx.arena,
          enemies: ctx.arena.enemies.filter((e) => e.definitionKind === 'boss'),
          activeTelegraphs: [],
        };
        for (const m of minions) {
          ctx.events.push({
            type: 'EntityDefeated',
            entityId: m.entityId,
            pos: m.pos,
            isHero: false,
          });
        }
      }
    }
  }

  // Hooki onKill dla bohatera
  if (killerEntityId === ctx.hero.entityId && ctx.hero.currentHp > 0) {
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const killerSnap = board.hero;
    const victimSnap = enemyToActorSnapshot(enemy, ctx.registries, bal);
    const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
      includeShield: isShieldActive(ctx.hero, ctx.registries),
    });
    const killEffects = runKillHooks(providers, {
      killer: killerSnap,
      victim: victimSnap,
      weaponDef: weaponDefUsed,
      board,
    });
    if (killEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, killEffects);
    }
  }

  checkArenaCleared(ctx, bal);
}

export function checkHeroDeath(ctx: CombatMutableContext): boolean {
  if (ctx.hero.currentHp > 0 || ctx.arena.activePhase === 'hero_defeated') {
    return ctx.hero.currentHp <= 0;
  }
  ctx.arena = {
    ...ctx.arena,
    activePhase: 'hero_defeated',
    heroRemainingAp: 0,
    heroRemainingMp: 0,
  };
  ctx.events.push({
    type: 'EntityDefeated',
    entityId: ctx.hero.entityId,
    pos: ctx.arena.heroPos,
    isHero: true,
  });
  ctx.events.push({
    type: 'HeroDefeated',
    entityId: ctx.hero.entityId,
  });
  return true;
}

export function checkArenaCleared(
  ctx: CombatMutableContext,
  balance?: GameBalanceConfig,
): boolean {
  if (ctx.hero.currentHp <= 0 || ctx.arena.activePhase === 'hero_defeated') {
    return false;
  }
  const bal = getCombatBalance(ctx, balance);
  const aliveCount = ctx.arena.enemies.filter((e) => e.currentHp > 0).length;
  if (aliveCount === 0 && ctx.arena.activePhase !== 'arena_cleared') {
    ctx.arena = {
      ...ctx.arena,
      activePhase: 'arena_cleared',
      exitPortalUnlocked: true,
      activeTelegraphs: [],
    };
    const remainingInteractables = ctx.arena.interactables.filter((i) => i.usesRemaining > 0).length;
    ctx.events.push({
      type: 'ArenaCleared',
      arenaNodeId: ctx.arena.arenaNodeId,
      exitPortalPos: ctx.arena.exitPortalPos,
      remainingInteractables,
    });
    appendTelemetry(ctx, 'arena_cleared', ctx.arena.arenaNodeId, {}, bal.combat.arenaClearedBonusScore);
    return true;
  }
  return ctx.arena.activePhase === 'arena_cleared';
}

export function tileDistanceEquals(a: GridPos, b: GridPos): boolean {
  return posEquals(a, b);
}
