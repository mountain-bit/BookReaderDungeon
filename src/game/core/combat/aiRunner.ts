import { evaluateVisibilityAndCover } from '../coverLos';
import {
  directionBetween,
  getNeighbors4,
  getTile,
  inBounds,
  isWalkable,
  manhattanDistance,
  posEquals,
  posKey,
  TILE_PROPERTIES,
  type GridPos,
} from '../grid';
import {
  computeReachableTiles,
  findPathAStar,
  getTilesInPattern,
  type TargetPattern,
} from '../pathfinding';
import type {
  AbilityApCost,
  AbilityId,
  AiStep,
  EnemyInstanceState,
  EntityInstanceId,
} from '../shared/types';
import type { AbilityDefinition, AiContext } from '../registry/definitions';
import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import { inferAbilityVfx, runAbility } from '../hero/abilityRunner';
import { hasHeroFlag, runTurnEndHooks, runTurnStartHooks } from '../hero/modifiers';
import { calculateHeroStats } from '../hero/statCalculator';
import { tickStatuses } from '../hero/statusSystem';
import { resolveEnemyBasicAttack } from './actionResolver';
import {
  applyCombatEffects,
  applyTileStepEffects,
  buildArenaCoverView,
  buildBlockedKeysWithHero,
  buildCombatBoardView,
  checkArenaCleared,
  checkBossPhaseTransitions,
  checkHeroDeath,
  type CombatMutableContext,
} from './combatHelpers';
import {
  calculateEnemyCombatStats,
  enemyToActorSnapshot,
  getEnemyAccuracyBonus,
  getEnemyOrBossDefinition,
  heroToActorSnapshot,
} from './enemyFactory';
import {
  evaluateMoveCost,
  getMaxReachableMoveCost,
  type MoveCostEvaluation,
  type MovementBudget,
} from './movementEconomy';

function decrementEnemyCooldowns(
  cooldowns: Partial<Record<AbilityId, number>>,
): Partial<Record<AbilityId, number>> {
  const next: Partial<Record<AbilityId, number>> = {};
  for (const [id, val] of Object.entries(cooldowns)) {
    if (val !== undefined && val > 1) {
      next[id as AbilityId] = val - 1;
    }
  }
  return next;
}

function getTileMoveCostFromBalance(
  tile: ReturnType<typeof getTile>,
  balance: GameBalanceConfig,
): number {
  if (!tile) return Infinity;
  const bp = balance.terrain.tiles[tile];
  if (bp) {
    return bp.moveCost === null ? Infinity : bp.moveCost;
  }
  return TILE_PROPERTIES[tile].moveCost;
}

/**
 * Buduje polimorficzny kontekst taktyczny AiContext dla konkretnego wroga/bossa.
 */
export function buildAiContext(
  ctx: CombatMutableContext,
  enemy: EnemyInstanceState,
  balance?: GameBalanceConfig,
): AiContext {
  const effBalance = balance ?? ctx.balance ?? DEFAULT_BALANCE_CONFIG;
  const selfDef = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, ctx.registries);
  const enemyStats = calculateEnemyCombatStats(enemy, ctx.registries, effBalance);
  const heroStats = calculateHeroStats(ctx.hero, ctx.registries);
  const heroDerived = heroStats.derived;
  const arena = ctx.arena;
  const preventedAction = hasHeroFlag(enemyStats.providers, 'preventsAction');
  const preventsMovement = preventedAction || hasHeroFlag(enemyStats.providers, 'preventsMovement');
  const availableAbilityIds = enemyStats.unlockedAbilityIds.filter(
    (id) => (enemy.abilityCooldowns[id] ?? 0) <= 0,
  );
  const accuracyBonus = getEnemyAccuracyBonus(enemy, effBalance);

  const evaluateShotFrom = (fromPos: GridPos, targetPos: GridPos) => {
    const view = buildArenaCoverView(
      arena,
      ctx.registries,
      new Set([posKey(fromPos), posKey(targetPos)]),
    );
    const targetingHero = posEquals(targetPos, arena.heroPos);
    return evaluateVisibilityAndCover(view, fromPos, targetPos, {
      minRange: 1,
      maxRange: selfDef.attackRange,
      requiresLineOfSight: selfDef.requiresLos,
      baseAccuracy: selfDef.baseAccuracy ?? effBalance.combat.coverLos.defaultEnemyAccuracy,
      bonusAccuracy: accuracyBonus,
      defenderEvasion: targetingHero ? heroDerived.evasionChance : 0,
      optimalRange: selfDef.optimalRange,
      rangeFalloffPerTile:
        selfDef.rangeFalloffPerTile ?? effBalance.combat.coverLos.weaponFallbackRangeFalloff,
      ignoresHalfCover: selfDef.ignoresHalfCover ?? false,
      ignoresUnitCover: selfDef.ignoresUnitCover ?? false,
      bypassCoverCheck: selfDef.bypassCoverCheck ?? false,
    });
  };

  const evaluateDefenseAt = (pos: GridPos, threatPos: GridPos) => {
    const view = buildArenaCoverView(
      arena,
      ctx.registries,
      new Set([posKey(threatPos), posKey(pos)]),
    );
    return evaluateVisibilityAndCover(view, threatPos, pos, {
      minRange: 1,
      maxRange: 99,
      requiresLineOfSight: true,
    });
  };

  const getAbilityApCost = (abilityId: AbilityId): AbilityApCost =>
    ctx.registries.abilities.tryGet(abilityId)?.apCost ?? 1;

  const evaluateMoveFrom = (
    fromPos: GridPos,
    targetPos: GridPos,
    remainingAp: number,
    remainingMpBank = 0,
  ): MoveCostEvaluation => {
    const mpPerAp = preventsMovement ? 0 : Math.max(0, enemyStats.derived.movementPoints);
    const budget: MovementBudget = {
      remainingAp: Math.max(0, remainingAp),
      remainingMpBank: Math.max(0, remainingMpBank),
      mpPerAp,
      movementBlocked: preventsMovement,
    };

    if (posEquals(fromPos, targetPos)) {
      return {
        reachable: false,
        pathCost: 0,
        apCost: 0,
        nextMpBank: budget.remainingMpBank,
        nextAp: budget.remainingAp,
      };
    }

    const blocked = buildBlockedKeysWithHero(
      arena,
      ctx.hero.entityId,
      ctx.registries,
      new Set([enemy.entityId]),
    );
    if (!inBounds(arena.grid, targetPos.x, targetPos.y) || blocked.has(posKey(targetPos))) {
      return {
        reachable: false,
        pathCost: Infinity,
        apCost: 0,
        nextMpBank: budget.remainingMpBank,
        nextAp: budget.remainingAp,
      };
    }

    const path = findPathAStar(arena.grid, fromPos, targetPos, {
      blockedKeys: blocked,
      ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
    });
    if (!path || path.length === 0) {
      return {
        reachable: false,
        pathCost: Infinity,
        apCost: 0,
        nextMpBank: budget.remainingMpBank,
        nextAp: budget.remainingAp,
      };
    }

    let totalCost = 0;
    for (const step of path) {
      const tile = getTile(arena.grid, step.x, step.y);
      const stepCost = selfDef.ignoreTerrainCost ? 1 : getTileMoveCostFromBalance(tile, effBalance);
      totalCost += stepCost;
    }

    return evaluateMoveCost(totalCost, budget);
  };

  const findApproachStep = (targetPos: GridPos, maxMp: number, fromPos?: GridPos): GridPos | null => {
    if (preventsMovement || maxMp <= 0) return null;
    const origin = fromPos ?? enemy.pos;
    if (manhattanDistance(origin, targetPos) <= 1 && posEquals(targetPos, arena.heroPos)) {
      return null;
    }

    const blocked = buildBlockedKeysWithHero(
      arena,
      ctx.hero.entityId,
      ctx.registries,
      new Set([enemy.entityId]),
    );
    const isTargetBlocked = blocked.has(posKey(targetPos));
    let fullPath = findPathAStar(arena.grid, origin, targetPos, {
      blockedKeys: blocked,
      allowGoalOccupied: true,
      ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
    });

    if (fullPath && fullPath.length > 0 && isTargetBlocked) {
      const last = fullPath[fullPath.length - 1];
      if (last && posEquals(last, targetPos)) {
        fullPath = fullPath.slice(0, -1);
      }
    }

    if (!fullPath || fullPath.length === 0) {
      // Jeśli bezpośrednia ścieżka zablokowana, spróbuj podejść na wolne sąsiednie pole wokół celu
      const candidates = getNeighbors4(arena.grid, targetPos).filter(
        (n) => isWalkable(arena.grid, n.x, n.y) && !blocked.has(posKey(n)),
      );
      let bestAlt: GridPos[] | null = null;
      for (const cand of candidates) {
        const altPath = findPathAStar(arena.grid, origin, cand, {
          blockedKeys: blocked,
          ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
        });
        if (altPath && altPath.length > 0 && (!bestAlt || altPath.length < bestAlt.length)) {
          bestAlt = altPath;
        }
      }
      fullPath = bestAlt;
    }

    if (!fullPath || fullPath.length === 0) return null;

    let costSoFar = 0;
    let bestStep: GridPos | null = null;
    for (const step of fullPath) {
      const tile = getTile(arena.grid, step.x, step.y);
      const stepCost = selfDef.ignoreTerrainCost ? 1 : getTileMoveCostFromBalance(tile, effBalance);
      if (costSoFar + stepCost > maxMp) break;
      costSoFar += stepCost;
      bestStep = step;
    }
    return bestStep;
  };

  const getAbilityMeta = (abilityId: AbilityId): AbilityDefinition | undefined =>
    ctx.registries.abilities.tryGet(abilityId);

  const canCastAbilityAt = (abilityId: AbilityId, targetPos: GridPos): boolean => {
    if (preventedAction) return false;
    if (!availableAbilityIds.includes(abilityId)) return false;
    const ability = ctx.registries.abilities.tryGet(abilityId);
    if (!ability) return false;
    if (enemyStats.derived.actionPointsPerTurn < ability.apCost) return false;
    if (!inBounds(arena.grid, targetPos.x, targetPos.y)) return false;

    const dist = manhattanDistance(enemy.pos, targetPos);
    const targeting = ability.targeting;
    const coverView = buildArenaCoverView(
      arena,
      ctx.registries,
      new Set([posKey(enemy.pos), posKey(targetPos)]),
    );

    switch (targeting.kind) {
      case 'self':
        if (!posEquals(enemy.pos, targetPos)) return false;
        break;
      case 'single_enemy': {
        if (dist < targeting.minRange || dist > targeting.maxRange) return false;
        if (!posEquals(targetPos, arena.heroPos) || ctx.hero.currentHp <= 0) return false;
        if (targeting.requiresLos) {
          const vis = evaluateVisibilityAndCover(coverView, enemy.pos, targetPos, {
            minRange: targeting.minRange,
            maxRange: targeting.maxRange,
            requiresLineOfSight: true,
          });
          if (!vis.isVisible) return false;
        }
        break;
      }
      case 'single_tile': {
        if (dist < targeting.minRange || dist > targeting.maxRange) return false;
        if (targeting.requiresLos) {
          const vis = evaluateVisibilityAndCover(coverView, enemy.pos, targetPos, {
            minRange: targeting.minRange,
            maxRange: targeting.maxRange,
            requiresLineOfSight: true,
          });
          if (!vis.isVisible) return false;
        }
        if (targeting.requireEmpty || targeting.requireWalkable) {
          const blocked = buildBlockedKeysWithHero(
            arena,
            ctx.hero.entityId,
            ctx.registries,
            new Set([enemy.entityId]),
          );
          if (!isWalkable(arena.grid, targetPos.x, targetPos.y) || blocked.has(posKey(targetPos))) {
            return false;
          }
        }
        break;
      }
      case 'aoe_radius': {
        if (dist < targeting.minRange || dist > targeting.maxRange) return false;
        if (targeting.requiresLos) {
          const vis = evaluateVisibilityAndCover(coverView, enemy.pos, targetPos, {
            minRange: targeting.minRange,
            maxRange: targeting.maxRange,
            requiresLineOfSight: true,
          });
          if (!vis.isVisible) return false;
        }
        break;
      }
      case 'line': {
        if (posEquals(enemy.pos, targetPos)) return false;
        const lineTiles = getTilesInPattern(
          arena.grid,
          enemy.pos,
          targetPos,
          { shape: 'line', length: targeting.range, stopAtWall: targeting.stopAtWall },
          coverView,
        );
        if (!lineTiles.some((p) => posEquals(p, targetPos))) return false;
        break;
      }
      case 'cone': {
        if (posEquals(enemy.pos, targetPos)) return false;
        const coneTiles = getTilesInPattern(
          arena.grid,
          enemy.pos,
          targetPos,
          { shape: 'cone', length: targeting.range, spread: targeting.spread },
          coverView,
        );
        if (!coneTiles.some((p) => posEquals(p, targetPos))) return false;
        break;
      }
    }

    if (ability.canUse) {
      const casterSnap = enemyToActorSnapshot(enemy, ctx.registries, effBalance);
      const allLivingSnaps = arena.enemies
        .filter((e) => e.currentHp > 0)
        .map((e) => enemyToActorSnapshot(e, ctx.registries, effBalance));
      const heroSnap = heroToActorSnapshot(
        ctx.hero,
        arena.heroPos,
        heroStats.effectiveBaseStats,
        heroDerived,
      );
      const targetPool =
        targeting.kind === 'single_tile' ? [heroSnap, ...allLivingSnaps] : [heroSnap];
      const baseBoard = buildCombatBoardView(arena, ctx.hero, ctx.registries);
      const checkRes = ability.canUse({
        caster: casterSnap,
        targetPos,
        board: {
          ...baseBoard,
          hero: casterSnap,
          enemies: targetPool,
        },
        remainingAp: enemyStats.derived.actionPointsPerTurn,
        registries: ctx.registries,
        coverView,
      });
      if (!checkRes.ok) return false;
    }

    return true;
  };

  return {
    self: enemy,
    selfDef,
    selfDerived: enemyStats.derived,
    availableAbilityIds,
    effectiveAiParams: enemyStats.effectiveAiParams,
    preventsMovement,
    hero: ctx.hero,
    heroPos: arena.heroPos,
    grid: arena.grid,
    allEnemies: arena.enemies,
    activeTelegraphs: arena.activeTelegraphs,
    turn: arena.turn,
    rng: ctx.rng,
    canSeeHero(aggroRange: number): boolean {
      const dist = manhattanDistance(enemy.pos, arena.heroPos);
      if (dist > aggroRange) return false;
      if (dist <= 1) return true;
      const view = buildArenaCoverView(
        arena,
        ctx.registries,
        new Set([posKey(enemy.pos), posKey(arena.heroPos)]),
      );
      return evaluateVisibilityAndCover(view, enemy.pos, arena.heroPos, {
        minRange: 1,
        maxRange: aggroRange,
        requiresLineOfSight: true,
      }).isVisible;
    },
    evaluateShotFrom,
    evaluateDefenseAt,
    getAbilityApCost,
    canCastAbilityAt,
    getAbilityMeta,
    evaluateMoveFrom,
    findApproachStep,
    findOptimalRangeTile(
      minDist: number,
      maxDist: number,
      requireLos: boolean,
      preferCover: boolean,
      maxMpOverride?: number,
      fromPos?: GridPos,
    ): GridPos | null {
      const origin = fromPos ?? enemy.pos;
      const mpBudget = maxMpOverride ?? enemyStats.derived.movementPoints;
      if (preventsMovement || mpBudget <= 0) return null;

      const blocked = buildBlockedKeysWithHero(
        arena,
        ctx.hero.entityId,
        ctx.registries,
        new Set([enemy.entityId]),
      );
      const reachable = computeReachableTiles(arena.grid, origin, mpBudget, {
        blockedKeys: blocked,
        ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
      });

      let bestPos: GridPos | null = null;
      let bestScore = -Infinity;

      for (const node of reachable.values()) {
        const tilePos = node.pos;
        if (!posEquals(tilePos, origin) && blocked.has(posKey(tilePos))) continue;
        const dist = manhattanDistance(tilePos, arena.heroPos);
        if (dist < minDist || dist > maxDist) continue;

        const shot = evaluateShotFrom(tilePos, arena.heroPos);
        if (requireLos && !shot.isVisible) continue;

        const defense = evaluateDefenseAt(tilePos, arena.heroPos);
        const coverBonus = preferCover
          ? defense.blockedRayCount * 3 + defense.halfCoverRayCount * 1.5
          : 0;
        const idealRange = (minDist + maxDist) / 2;
        const distPenalty = Math.abs(dist - idealRange) * 0.6;
        const score = shot.computedHitChance * 10 + coverBonus - distPenalty - node.cost * 0.2;

        if (
          score > bestScore ||
          (score === bestScore && bestPos && (tilePos.y < bestPos.y || (tilePos.y === bestPos.y && tilePos.x < bestPos.x)))
        ) {
          bestScore = score;
          bestPos = tilePos;
        }
      }
      return bestPos;
    },
    findFlankTile(maxMpOverride?: number, fromPos?: GridPos): GridPos | null {
      const origin = fromPos ?? enemy.pos;
      const mpBudget = maxMpOverride ?? enemyStats.derived.movementPoints;
      if (preventsMovement || mpBudget <= 0) return null;

      const blocked = buildBlockedKeysWithHero(
        arena,
        ctx.hero.entityId,
        ctx.registries,
        new Set([enemy.entityId]),
      );
      const reachable = computeReachableTiles(arena.grid, origin, mpBudget, {
        blockedKeys: blocked,
        ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
      });

      const adjacentToHero = getNeighbors4(arena.grid, arena.heroPos).filter(
        (n) => isWalkable(arena.grid, n.x, n.y) && (posEquals(n, origin) || !blocked.has(posKey(n))),
      );

      let bestTile: GridPos | null = null;
      let bestScore = -Infinity;
      const facingVec: Record<typeof arena.heroFacing, GridPos> = {
        N: { x: 0, y: -1 },
        E: { x: 1, y: 0 },
        S: { x: 0, y: 1 },
        W: { x: -1, y: 0 },
      };
      const f = facingVec[arena.heroFacing];

      for (const adj of adjacentToHero) {
        const rNode = reachable.get(posKey(adj));
        if (!rNode) continue;
        // Wyżej punktowane pola za plecami lub z boku bohatera
        const relX = adj.x - arena.heroPos.x;
        const relY = adj.y - arena.heroPos.y;
        const dot = relX * f.x + relY * f.y;
        const flankBonus = dot < 0 ? 4 : dot === 0 ? 2 : 0;
        const defBonus = evaluateDefenseAt(adj, arena.heroPos).halfCoverRayCount * 0.5;
        const score = flankBonus + defBonus - rNode.cost * 0.3;
        if (score > bestScore) {
          bestScore = score;
          bestTile = adj;
        }
      }

      if (bestTile) return bestTile;

      // Jeśli żadne przyległe pole nie jest w zasięgu tego budżetu ruchu, podejdź w stronę bocznego pola bohatera
      for (const adj of adjacentToHero) {
        const step = findApproachStep(adj, mpBudget, origin);
        if (step) return step;
      }
      return null;
    },
    findWoundedAlly(maxRange: number, hpRatioThreshold: number): EnemyInstanceState | null {
      const candidates = arena.enemies
        .filter((e) => {
          if (e.currentHp <= 0 || e.maxHp <= 0) return false;
          const ratio = e.currentHp / e.maxHp;
          if (ratio > hpRatioThreshold) return false;
          return manhattanDistance(enemy.pos, e.pos) <= maxRange;
        })
        .sort((a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp || a.entityId.localeCompare(b.entityId));
      return candidates[0] ?? null;
    },
    findBestTelegraphTiles(pattern: TargetPattern, preferredCenter: GridPos): GridPos[] {
      const coverView = buildArenaCoverView(arena, ctx.registries);
      const rawTiles = getTilesInPattern(arena.grid, enemy.pos, preferredCenter, pattern, coverView);
      return rawTiles.filter((p) => {
        const tile = getTile(arena.grid, p.x, p.y);
        return tile !== undefined && tile !== 'wall';
      });
    },
    computePatrolStep() {
      const waypoints = enemy.patrolWaypoints;
      if (!waypoints || waypoints.length === 0) {
        return {
          targetPos: null,
          nextMemory: { ...enemy.aiMemory, mode: 'patrol' as const },
        };
      }

      let idx = Math.max(0, Math.min(waypoints.length - 1, enemy.aiMemory.patrolIndex));
      let dir: 1 | -1 = enemy.aiMemory.patrolDirection;
      let targetWp = waypoints[idx];

      if (targetWp && posEquals(enemy.pos, targetWp) && waypoints.length > 1) {
        let nextIdx = idx + dir;
        if (nextIdx >= waypoints.length || nextIdx < 0) {
          dir = dir === 1 ? -1 : 1;
          nextIdx = idx + dir;
        }
        idx = Math.max(0, Math.min(waypoints.length - 1, nextIdx));
        targetWp = waypoints[idx];
      }

      const step = targetWp ? findApproachStep(targetWp, enemyStats.derived.movementPoints) : null;
      return {
        targetPos: step,
        nextMemory: {
          ...enemy.aiMemory,
          mode: 'patrol' as const,
          patrolIndex: idx,
          patrolDirection: dir,
        },
      };
    },
  };
}

function executeEnemyMoveStep(
  ctx: CombatMutableContext,
  enemyId: EntityInstanceId,
  targetPos: GridPos,
  budget: MovementBudget,
): { readonly moved: boolean; readonly nextAp: number; readonly nextMpBank: number } {
  const unchanged = {
    moved: false,
    nextAp: budget.remainingAp,
    nextMpBank: budget.remainingMpBank,
  };
  const enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
  if (!enemy || posEquals(enemy.pos, targetPos)) return unchanged;

  const maxCost = getMaxReachableMoveCost(budget);
  if (maxCost <= 0) return unchanged;

  const selfDef = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, ctx.registries);
  const blocked = buildBlockedKeysWithHero(
    ctx.arena,
    ctx.hero.entityId,
    ctx.registries,
    new Set([enemy.entityId]),
  );
  if (!inBounds(ctx.arena.grid, targetPos.x, targetPos.y) || blocked.has(posKey(targetPos))) {
    return unchanged;
  }

  const reachable = computeReachableTiles(ctx.arena.grid, enemy.pos, maxCost, {
    blockedKeys: blocked,
    ignoreTerrainCost: selfDef.ignoreTerrainCost ?? false,
  });
  const node = reachable.get(posKey(targetPos));
  if (!node) return unchanged;

  const evalRes = evaluateMoveCost(node.cost, budget);
  if (!evalRes.reachable || evalRes.apCost > budget.remainingAp) {
    return unchanged;
  }

  const path = node.path ?? [targetPos];
  const fromPos = { x: enemy.pos.x, y: enemy.pos.y };
  const lastStep = path[path.length - 1] ?? targetPos;
  const facing = path.length > 0 ? directionBetween(path[path.length - 2] ?? fromPos, lastStep) : enemy.facing;

  ctx.arena = {
    ...ctx.arena,
    enemies: ctx.arena.enemies.map((e) =>
      e.entityId === enemyId ? { ...e, pos: { x: targetPos.x, y: targetPos.y }, facing } : e,
    ),
  };

  ctx.events.push({
    type: 'EntityMoved',
    entityId: enemyId,
    from: fromPos,
    to: { x: targetPos.x, y: targetPos.y },
    path,
    moveKind: 'walk',
  });

  for (const step of path) {
    applyTileStepEffects(ctx, enemyId, step);
    const stillAlive = ctx.arena.enemies.some((e) => e.entityId === enemyId && e.currentHp > 0);
    if (!stillAlive) break;
  }

  return {
    moved: true,
    nextAp: evalRes.nextAp,
    nextMpBank: evalRes.nextMpBank,
  };
}

function executeEnemyAbilityStep(
  ctx: CombatMutableContext,
  enemyId: EntityInstanceId,
  abilityId: AbilityId,
  targetPos: GridPos,
  remainingAp: number,
  balance: GameBalanceConfig,
): AbilityApCost | null {
  const enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
  if (!enemy) return null;

  const ability = ctx.registries.abilities.tryGet(abilityId);
  if (!ability || remainingAp < ability.apCost) return null;

  const enemyStats = calculateEnemyCombatStats(enemy, ctx.registries, balance);
  const casterSnap = enemyToActorSnapshot(enemy, ctx.registries, balance);

  const heroStats = calculateHeroStats(ctx.hero, ctx.registries);
  const heroSnap = {
    entityId: ctx.hero.entityId,
    isHero: true,
    pos: ctx.arena.heroPos,
    level: ctx.hero.level,
    maxHp: heroStats.derived.maxHp,
    currentHp: ctx.hero.currentHp,
    maxMana: heroStats.derived.maxMana,
    currentMana: ctx.hero.currentMana,
    baseStats: heroStats.effectiveBaseStats,
    derived: heroStats.derived,
    statuses: ctx.hero.statuses,
  };

  const allLivingSnaps = ctx.arena.enemies
    .filter((e) => e.currentHp > 0)
    .map((e) => enemyToActorSnapshot(e, ctx.registries, balance));

  // Dla umiejętności typu single_tile (np. leczenie sojusznika ability:blight_mend)
  // przekazujemy wszystkie jednostki areny; dla ataków wymierzonych w gracza — bohatera.
  const targetPool =
    ability.targeting.kind === 'single_tile' ? [heroSnap, ...allLivingSnaps] : [heroSnap];

  const baseBoard = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries, {
    overrideEnemies: targetPool,
  });

  const runResult = runAbility(
    {
      caster: casterSnap,
      targetPos,
      board: {
        ...baseBoard,
        hero: casterSnap,
        enemies: targetPool,
      },
      remainingAp,
      registries: ctx.registries,
    },
    ability,
    enemyStats.unlockedAbilityIds,
    enemy.abilityCooldowns,
    ctx.rng,
  );

  if (!runResult.ok) return null;

  const nextCooldowns =
    runResult.cooldownSet > 0
      ? { ...enemy.abilityCooldowns, [abilityId]: runResult.cooldownSet }
      : enemy.abilityCooldowns;

  ctx.arena = {
    ...ctx.arena,
    enemies: ctx.arena.enemies.map((e) =>
      e.entityId === enemyId
        ? {
            ...e,
            abilityCooldowns: nextCooldowns,
            aiMemory: { ...e.aiMemory, turnsSinceLastAbility: 0 },
            facing: posEquals(e.pos, targetPos) ? e.facing : directionBetween(e.pos, targetPos),
          }
        : e,
    ),
  };

  const nameById = new Map<EntityInstanceId, string>([
    [ctx.hero.entityId, ctx.hero.name],
    ...ctx.arena.enemies.map((e) => [e.entityId, e.name] as const),
  ]);
  const vfx = inferAbilityVfx(ability);
  const outcomes = runResult.targetOutcomes.map((o) => ({
    ...o,
    targetName: o.targetName ?? nameById.get(o.targetId),
  }));

  ctx.events.push({
    type: 'AbilityCast',
    casterId: enemyId,
    casterName: enemy.name,
    casterPos: { x: enemy.pos.x, y: enemy.pos.y },
    abilityId,
    abilityName: ability.name,
    targetPos,
    affectedTiles: runResult.affectedTiles,
    vfxKind: vfx.kind,
    vfxColor: vfx.color,
    ...(vfx.secondaryColor !== undefined ? { vfxSecondaryColor: vfx.secondaryColor } : {}),
    targetOutcomes: outcomes,
  });

  for (const outcome of outcomes) {
    if (!outcome.hit && outcome.missReason) {
      ctx.events.push({
        type: 'AbilityMissed',
        casterId: enemyId,
        casterName: enemy.name,
        abilityId,
        abilityName: ability.name,
        targetId: outcome.targetId,
        targetName: outcome.targetName ?? outcome.targetId,
        targetPos: outcome.targetPos,
        hitChance: outcome.hitChance,
        effectiveCover: outcome.effectiveCover,
        missReason: outcome.missReason,
        ...(outcome.coverObstacleTile ? { coverObstacleTile: outcome.coverObstacleTile } : {}),
        ...(outcome.coverObstaclePoint ? { coverObstaclePoint: outcome.coverObstaclePoint } : {}),
        missSide: outcome.missSide ?? 1,
      });
    }
  }

  if (runResult.effects.length > 0) {
    applyCombatEffects(ctx, enemyId, runResult.effects);
  }

  return runResult.apSpent;
}

function executeAiSteps(
  ctx: CombatMutableContext,
  enemyId: EntityInstanceId,
  steps: readonly AiStep[],
  balance: GameBalanceConfig,
): void {
  if (ctx.hero.currentHp <= 0) return;
  const initialEnemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
  if (!initialEnemy) return;
  const initialStats = calculateEnemyCombatStats(initialEnemy, ctx.registries, balance);

  let remainingAp = Math.max(0, initialStats.derived.actionPointsPerTurn);
  let remainingMpBank = 0;
  const maxAiSteps = Math.max(1, balance.combat.maxAiStepsPerTurn);
  const telegraphApCost = Math.max(0, balance.combat.enemyTelegraphApCost);

  for (const step of steps.slice(0, maxAiSteps)) {
    if (ctx.hero.currentHp <= 0 || ctx.arena.activePhase === 'arena_cleared') break;
    const currentEnemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
    if (!currentEnemy) break;

    const stats = calculateEnemyCombatStats(currentEnemy, ctx.registries, balance);
    if (hasHeroFlag(stats.providers, 'preventsAction')) break;

    switch (step.kind) {
      case 'move_to': {
        if (hasHeroFlag(stats.providers, 'preventsMovement')) break;
        const moveRes = executeEnemyMoveStep(ctx, enemyId, step.targetPos, {
          remainingAp,
          remainingMpBank,
          mpPerAp: Math.max(0, stats.derived.movementPoints),
          movementBlocked: false,
        });
        if (moveRes.moved) {
          remainingAp = moveRes.nextAp;
          remainingMpBank = moveRes.nextMpBank;
        }
        break;
      }
      case 'basic_attack': {
        if (remainingAp < 1) break;
        const attacked = resolveEnemyBasicAttack(ctx, currentEnemy, step.targetPos);
        if (attacked) {
          remainingAp = Math.max(0, remainingAp - 1);
        }
        break;
      }
      case 'use_ability': {
        const ability = ctx.registries.abilities.tryGet(step.abilityId);
        if (!ability || remainingAp < ability.apCost) break;
        const apSpent = executeEnemyAbilityStep(
          ctx,
          enemyId,
          step.abilityId,
          step.targetPos,
          remainingAp,
          balance,
        );
        if (apSpent !== null) {
          remainingAp = Math.max(0, remainingAp - apSpent);
        }
        break;
      }
      case 'create_telegraph': {
        if (remainingAp < telegraphApCost) break;
        remainingAp = Math.max(0, remainingAp - telegraphApCost);
        const teleId = ctx.nextUid();
        const triggersOnTurn = ctx.arena.turn + (step.delayTurns ?? 1);
        ctx.arena = {
          ...ctx.arena,
          activeTelegraphs: [
            ...ctx.arena.activeTelegraphs,
            {
              id: teleId,
              sourceEntityId: enemyId,
              label: step.spec.label,
              tiles: step.spec.tiles,
              triggersOnTurn,
              damageMin: step.spec.damageMin,
              damageMax: step.spec.damageMax,
              damageType: step.spec.damageType,
              statusId: step.spec.statusId,
              statusDuration: step.spec.statusDuration,
              statusStacks: step.spec.statusStacks,
              affectEnemies: step.spec.affectEnemies,
              sourceAbilityId: step.spec.sourceAbilityId,
            },
          ],
        };
        ctx.events.push({
          type: 'EnemyTelegraphed',
          sourceEntityId: enemyId,
          telegraphId: teleId,
          tiles: step.spec.tiles,
          triggersOnTurn,
          damageType: step.spec.damageType,
          label: step.spec.label,
        });
        break;
      }
      case 'wait':
        break;
    }
  }
}

/**
 * Wykonuje tury wszystkich żywych przeciwników kolejno w bieżącej turze.
 */
export function runAllEnemiesTurn(
  ctx: CombatMutableContext,
  balance?: GameBalanceConfig,
): void {
  const effBalance = balance ?? ctx.balance ?? DEFAULT_BALANCE_CONFIG;
  const actorOrder = ctx.arena.enemies.filter((e) => e.currentHp > 0).map((e) => e.entityId);

  for (const enemyId of actorOrder) {
    if (ctx.hero.currentHp <= 0 || ctx.arena.activePhase === 'arena_cleared') break;
    let enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
    if (!enemy) continue;

    ctx.arena = { ...ctx.arena, activeEntityId: enemyId };
    ctx.events.push({
      type: 'TurnStarted',
      turn: ctx.arena.turn,
      activeEntityId: enemyId,
      isHero: false,
      actorName: enemy.name,
      actorPos: { x: enemy.pos.x, y: enemy.pos.y },
    });

    // Odświeżenie cooldownów i pamięci umiejętności
    enemy = {
      ...enemy,
      abilityCooldowns: decrementEnemyCooldowns(enemy.abilityCooldowns),
      aiMemory: {
        ...enemy.aiMemory,
        turnsSinceLastAbility: enemy.aiMemory.turnsSinceLastAbility + 1,
      },
    };
    ctx.arena = {
      ...ctx.arena,
      enemies: ctx.arena.enemies.map((e) => (e.entityId === enemyId ? enemy! : e)),
    };

    // Sprawdź przejścia faz bossa oparte o numer tury
    if (enemy.definitionKind === 'boss') {
      checkBossPhaseTransitions(ctx, enemyId, effBalance);
      enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
      if (!enemy) continue;
    }

    // Statusy turn_start + onTurnStart wroga
    const startBoard = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const enemySnap = enemyToActorSnapshot(enemy, ctx.registries, effBalance);
    const startTick = tickStatuses(
      enemy.statuses,
      'turn_start',
      { actor: enemySnap, board: startBoard, rng: ctx.rng },
      ctx.registries,
    );
    ctx.arena = {
      ...ctx.arena,
      enemies: ctx.arena.enemies.map((e) =>
        e.entityId === enemyId ? { ...e, statuses: startTick.nextStatuses } : e,
      ),
    };
    for (const expId of startTick.expiredIds) {
      ctx.events.push({ type: 'StatusExpired', entityId: enemyId, statusId: expId });
    }
    if (startTick.effects.length > 0) {
      applyCombatEffects(ctx, enemyId, startTick.effects);
    }

    enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
    if (!enemy) continue;

    const turnStartHooks = runTurnStartHooks(
      calculateEnemyCombatStats(enemy, ctx.registries, effBalance).providers,
      {
        actor: enemyToActorSnapshot(enemy, ctx.registries, effBalance),
        board: buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries),
        rng: ctx.rng,
      },
    );
    if (turnStartHooks.length > 0) {
      applyCombatEffects(ctx, enemyId, turnStartHooks);
    }

    enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
    if (!enemy) continue;

    const enemyStats = calculateEnemyCombatStats(enemy, ctx.registries, effBalance);
    const preventedAction = hasHeroFlag(enemyStats.providers, 'preventsAction');

    if (!preventedAction && enemyStats.derived.actionPointsPerTurn > 0) {
      const aiDef = ctx.registries.aiBehaviors.get(enemyStats.effectiveAiBehaviorId);
      const aiCtx = buildAiContext(ctx, enemy, effBalance);
      const plan = aiDef.decideTurn(aiCtx);

      ctx.arena = {
        ...ctx.arena,
        enemies: ctx.arena.enemies.map((e) =>
          e.entityId === enemyId
            ? { ...e, aiMemory: plan.updatedMemory, intent: null }
            : e,
        ),
      };

      executeAiSteps(ctx, enemyId, plan.steps, effBalance);
    }

    // Statusy turn_end + onTurnEnd wroga
    enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
    if (enemy) {
      const endStats = calculateEnemyCombatStats(enemy, ctx.registries, effBalance);
      const endBoard = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
      const endHooks = runTurnEndHooks(endStats.providers, {
        actor: enemyToActorSnapshot(enemy, ctx.registries, effBalance),
        board: endBoard,
        rng: ctx.rng,
      });
      if (endHooks.length > 0) {
        applyCombatEffects(ctx, enemyId, endHooks);
      }

      enemy = ctx.arena.enemies.find((e) => e.entityId === enemyId && e.currentHp > 0);
      if (enemy) {
        const tickEnd = tickStatuses(
          enemy.statuses,
          'turn_end',
          {
            actor: enemyToActorSnapshot(enemy, ctx.registries, effBalance),
            board: buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries),
            rng: ctx.rng,
          },
          ctx.registries,
        );
        ctx.arena = {
          ...ctx.arena,
          enemies: ctx.arena.enemies.map((e) =>
            e.entityId === enemyId ? { ...e, statuses: tickEnd.nextStatuses } : e,
          ),
        };
        for (const expId of tickEnd.expiredIds) {
          ctx.events.push({ type: 'StatusExpired', entityId: enemyId, statusId: expId });
        }
        if (tickEnd.effects.length > 0) {
          applyCombatEffects(ctx, enemyId, tickEnd.effects);
        }
      }
    }

    ctx.events.push({ type: 'TurnEnded', turn: ctx.arena.turn, activeEntityId: enemyId });
    if (checkHeroDeath(ctx)) break;
  }

  checkArenaCleared(ctx, effBalance);
}
