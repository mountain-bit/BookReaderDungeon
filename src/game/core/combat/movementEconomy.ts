import type { GridPos } from '../grid';
import { posKey } from '../grid';
import { hasHeroFlag } from '../hero/modifiers';
import { calculateHeroStats } from '../hero/statCalculator';
import { computeReachableTiles, type ReachableNode } from '../pathfinding';
import type { GameRegistries } from '../registry/GameRegistries';
import type { ArenaRuntimeState, HeroState } from '../shared/types';
import { buildBlockedKeysWithHero } from './combatHelpers';

export type ReachableTileNode = ReachableNode;

export interface MovementBudget {
  readonly remainingAp: number;
  readonly remainingMpBank: number;
  readonly mpPerAp: number;
  readonly movementBlocked: boolean;
}

export interface MoveCostEvaluation {
  readonly reachable: boolean;
  readonly pathCost: number;
  readonly apCost: number;
  readonly nextMpBank: number;
  readonly nextAp: number;
}

export interface ReachableMoveTile {
  readonly node: ReachableTileNode;
  readonly apCost: number;
  readonly nextMpBank: number;
}

/**
 * Oblicza bieżący budżet ruchu bohatera na podstawie statystyk, statusów i stanu areny.
 */
export function getHeroMovementBudget(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
): MovementBudget {
  const stats = calculateHeroStats(hero, registries);
  const movementBlocked =
    hasHeroFlag(stats.activeProviders, 'preventsAction') ||
    hasHeroFlag(stats.activeProviders, 'preventsMovement');

  return {
    remainingAp: Math.max(0, arena.heroRemainingAp),
    remainingMpBank: Math.max(0, arena.heroRemainingMp),
    mpPerAp: Math.max(0, stats.derived.movementPoints),
    movementBlocked,
  };
}

/**
 * Zwraca maksymalny koszt ścieżki możliwy do pokonania przy zadanym budżecie AP i banku MP.
 */
export function getMaxReachableMoveCost(budget: MovementBudget): number {
  if (budget.movementBlocked) {
    return 0;
  }
  return Math.max(0, budget.remainingMpBank) + Math.max(0, budget.remainingAp) * Math.max(0, budget.mpPerAp);
}

/**
 * Wycenia koszt AP i pozostały bank MP po przejściu trasy o koszcie `pathCost`.
 * Gwarantuje niezmiennik dzielenia trasy (bank MP zużywa się przed pobraniem kolejnego AP).
 */
export function evaluateMoveCost(pathCost: number, budget: MovementBudget): MoveCostEvaluation {
  if (budget.movementBlocked || !Number.isFinite(pathCost) || pathCost <= 0) {
    return {
      reachable: false,
      pathCost,
      apCost: 0,
      nextMpBank: budget.remainingMpBank,
      nextAp: budget.remainingAp,
    };
  }

  if (pathCost <= budget.remainingMpBank) {
    return {
      reachable: true,
      pathCost,
      apCost: 0,
      nextMpBank: budget.remainingMpBank - pathCost,
      nextAp: budget.remainingAp,
    };
  }

  if (budget.mpPerAp <= 0) {
    return {
      reachable: false,
      pathCost,
      apCost: 0,
      nextMpBank: budget.remainingMpBank,
      nextAp: budget.remainingAp,
    };
  }

  const deficit = pathCost - budget.remainingMpBank;
  const apCost = Math.ceil(deficit / budget.mpPerAp);
  if (apCost > budget.remainingAp) {
    return {
      reachable: false,
      pathCost,
      apCost,
      nextMpBank: budget.remainingMpBank,
      nextAp: budget.remainingAp,
    };
  }

  const nextMpBank = budget.remainingMpBank + apCost * budget.mpPerAp - pathCost;
  return {
    reachable: true,
    pathCost,
    apCost,
    nextMpBank,
    nextAp: budget.remainingAp - apCost,
  };
}

/**
 * Buduje mapę wszystkich osiągalnych pól ruchu bohatera wraz z wyliczonym kosztem AP i resztką banku MP.
 */
export function computeHeroReachableMoveMap(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
): Map<string, ReachableMoveTile> {
  const result = new Map<string, ReachableMoveTile>();
  const blocked = buildBlockedKeysWithHero(
    arena,
    hero.entityId,
    registries,
    new Set([hero.entityId]),
  );

  if (arena.activePhase === 'arena_cleared') {
    const reachable = computeReachableTiles(arena.grid, arena.heroPos, 99, {
      blockedKeys: blocked,
    });
    for (const [key, node] of reachable.entries()) {
      if (node.cost <= 0 || blocked.has(key)) continue;
      result.set(key, {
        node,
        apCost: 0,
        nextMpBank: arena.heroRemainingMp,
      });
    }
    return result;
  }

  if (arena.activePhase !== 'player_turn') {
    return result;
  }

  const budget = getHeroMovementBudget(arena, hero, registries);
  const maxCost = getMaxReachableMoveCost(budget);
  if (maxCost <= 0) {
    return result;
  }

  const reachable = computeReachableTiles(arena.grid, arena.heroPos, maxCost, {
    blockedKeys: blocked,
  });

  for (const [key, node] of reachable.entries()) {
    if (node.cost <= 0 || blocked.has(key)) continue;
    const evalRes = evaluateMoveCost(node.cost, budget);
    if (evalRes.reachable) {
      result.set(key, {
        node,
        apCost: evalRes.apCost,
        nextMpBank: evalRes.nextMpBank,
      });
    }
  }

  return result;
}

export function getHeroMoveTargetEvaluation(
  arena: ArenaRuntimeState,
  hero: HeroState,
  targetPos: GridPos,
  registries: GameRegistries,
): ReachableMoveTile | null {
  const map = computeHeroReachableMoveMap(arena, hero, registries);
  return map.get(posKey(targetPos)) ?? null;
}
