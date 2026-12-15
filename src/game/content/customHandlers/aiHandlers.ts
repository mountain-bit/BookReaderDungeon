import type { CustomHandlerCatalog } from '../../core/blueprints/customHandlers';
import { getScaledEnemyDamageRange } from '../../core/combat/enemyFactory';
import { manhattanDistance, posEquals, type GridPos } from '../../core/grid';
import { getTilesInPattern } from '../../core/pathfinding';
import type { AbilityDefinition, AiContext } from '../../core/registry/definitions';
import type { AbilityId, AiPlan, AiStep } from '../../core/shared/types';

const MAX_PLANNED_STEPS = 8;
const MAX_ATTACKS_PER_TURN = 2;

function getParam(ctx: AiContext, key: string, fallback: number): number {
  return ctx.effectiveAiParams?.[key] ?? ctx.selfDef.aiParams?.[key] ?? fallback;
}

function canMove(ctx: AiContext, apLeft: number): boolean {
  return !ctx.preventsMovement && apLeft >= 1 && ctx.selfDerived.movementPoints > 0;
}

function getAbilityTagSet(meta: AbilityDefinition | undefined): ReadonlySet<string> {
  return new Set(meta?.tags ?? []);
}

function isNonOffensiveMeta(meta: AbilityDefinition): boolean {
  const tags = getAbilityTagSet(meta);
  if (
    tags.has('heal') ||
    tags.has('support') ||
    tags.has('defense') ||
    tags.has('buff') ||
    tags.has('mobility')
  ) {
    return true;
  }
  return meta.targeting.kind === 'self';
}

function isSelfCenteredAoe(meta: AbilityDefinition): boolean {
  return meta.targeting.kind === 'aoe_radius' && meta.targeting.maxRange === 0;
}

function getOffensiveTargetPos(
  meta: AbilityDefinition,
  casterPos: GridPos,
  targetPos: GridPos,
): GridPos {
  return isSelfCenteredAoe(meta) ? casterPos : targetPos;
}

function canUseAbilityAtSimulatedPos(
  ctx: AiContext,
  abilityId: AbilityId,
  casterPos: GridPos,
  targetPos: GridPos,
): boolean {
  if (!ctx.availableAbilityIds.includes(abilityId)) return false;
  const meta = ctx.getAbilityMeta?.(abilityId);
  if (!meta) return false;

  const castTarget = getOffensiveTargetPos(meta, casterPos, targetPos);
  if (posEquals(casterPos, ctx.self.pos) && ctx.canCastAbilityAt) {
    if (isSelfCenteredAoe(meta) && meta.targeting.kind === 'aoe_radius') {
      if (manhattanDistance(casterPos, targetPos) > meta.targeting.radius) {
        return false;
      }
    }
    return ctx.canCastAbilityAt(abilityId, castTarget);
  }

  const targeting = meta.targeting;
  const dist = manhattanDistance(casterPos, targetPos);
  const shot = ctx.evaluateShotFrom(casterPos, targetPos);

  switch (targeting.kind) {
    case 'self':
      return posEquals(casterPos, targetPos);
    case 'single_enemy':
      return (
        dist >= targeting.minRange &&
        dist <= targeting.maxRange &&
        (!targeting.requiresLos || shot.isVisible)
      );
    case 'single_tile':
      return (
        dist >= targeting.minRange &&
        dist <= targeting.maxRange &&
        (!targeting.requiresLos || shot.isVisible)
      );
    case 'aoe_radius':
      if (targeting.maxRange === 0) {
        return dist <= targeting.radius;
      }
      return (
        dist >= targeting.minRange &&
        dist <= targeting.maxRange &&
        (!targeting.requiresLos || shot.isVisible)
      );
    case 'line': {
      if (posEquals(casterPos, targetPos) || dist > targeting.range || !shot.isVisible) {
        return false;
      }
      const lineTiles = getTilesInPattern(ctx.grid, casterPos, targetPos, {
        shape: 'line',
        length: targeting.range,
        stopAtWall: targeting.stopAtWall,
      });
      return lineTiles.some((p) => posEquals(p, targetPos));
    }
    case 'cone': {
      if (posEquals(casterPos, targetPos) || dist > targeting.range) {
        return false;
      }
      const coneTiles = getTilesInPattern(ctx.grid, casterPos, targetPos, {
        shape: 'cone',
        length: targeting.range,
        spread: targeting.spread,
      });
      return coneTiles.some((p) => posEquals(p, targetPos));
    }
  }
}

function getAbilityMaxRange(meta: AbilityDefinition): number {
  switch (meta.targeting.kind) {
    case 'self':
      return 0;
    case 'single_enemy':
    case 'single_tile':
    case 'aoe_radius':
      return meta.targeting.maxRange;
    case 'line':
    case 'cone':
      return meta.targeting.range;
  }
}

function scoreOffensiveAbility(
  meta: AbilityDefinition,
  preferredTags: readonly string[],
): number {
  const tags = getAbilityTagSet(meta);
  let score = 0;
  for (let i = 0; i < preferredTags.length; i += 1) {
    const tag = preferredTags[i];
    if (tag && tags.has(tag)) {
      score += (preferredTags.length - i) * 10;
    }
  }
  if (meta.targeting.kind === 'aoe_radius' || meta.targeting.kind === 'cone') {
    score += 3;
  }
  return score;
}

function pickUsableOffensiveAbility(
  ctx: AiContext,
  apLeft: number,
  casterPos: GridPos,
  targetPos: GridPos,
  preferredTags: readonly string[],
  filter?: (meta: AbilityDefinition) => boolean,
): { readonly abilityId: AbilityId; readonly meta: AbilityDefinition } | null {
  let best: { readonly abilityId: AbilityId; readonly meta: AbilityDefinition; readonly score: number } | null =
    null;

  for (const id of ctx.availableAbilityIds) {
    if (ctx.getAbilityApCost(id) > apLeft) continue;
    const meta = ctx.getAbilityMeta?.(id);
    if (!meta || isNonOffensiveMeta(meta)) continue;
    if (filter && !filter(meta)) continue;
    if (!canUseAbilityAtSimulatedPos(ctx, id, casterPos, targetPos)) continue;

    const score = scoreOffensiveAbility(meta, preferredTags);
    if (!best || score > best.score) {
      best = { abilityId: id, meta, score };
    }
  }

  return best ? { abilityId: best.abilityId, meta: best.meta } : null;
}

function findAvailableAbilityByTag(
  ctx: AiContext,
  predicate: (meta: AbilityDefinition, tags: ReadonlySet<string>) => boolean,
): { readonly abilityId: AbilityId; readonly meta: AbilityDefinition } | null {
  for (const id of ctx.availableAbilityIds) {
    const meta = ctx.getAbilityMeta?.(id);
    if (!meta) continue;
    const tags = getAbilityTagSet(meta);
    if (predicate(meta, tags)) {
      return { abilityId: id, meta };
    }
  }
  return null;
}

function tryPlanMove(
  ctx: AiContext,
  steps: AiStep[],
  fromPos: GridPos,
  targetPos: GridPos | null,
  apLeft: number,
  mpBank: number,
): { readonly moved: boolean; readonly pos: GridPos; readonly apLeft: number; readonly mpBank: number } {
  if (!targetPos || posEquals(targetPos, fromPos) || steps.length >= MAX_PLANNED_STEPS) {
    return { moved: false, pos: fromPos, apLeft, mpBank };
  }
  const evalRes = ctx.evaluateMoveFrom(fromPos, targetPos, apLeft, mpBank);
  if (!evalRes.reachable) {
    return { moved: false, pos: fromPos, apLeft, mpBank };
  }
  steps.push({ kind: 'move_to', targetPos });
  return {
    moved: true,
    pos: targetPos,
    apLeft: evalRes.nextAp,
    mpBank: evalRes.nextMpBank,
  };
}

function planPatrolTurn(ctx: AiContext): AiPlan {
  const patrol = ctx.computePatrolStep();
  const canPatrolMove =
    !ctx.preventsMovement &&
    ctx.selfDerived.actionPointsPerTurn >= 1 &&
    ctx.selfDerived.movementPoints > 0 &&
    patrol.targetPos !== null;

  return {
    steps:
      canPatrolMove && patrol.targetPos
        ? [{ kind: 'move_to', targetPos: patrol.targetPos }]
        : [{ kind: 'wait' }],
    updatedMemory: patrol.nextMemory,
    nextIntent: null,
  };
}

/**
 * Handlery Custom Level-1 dla 6 wbudowanych zachowań AI wrogów i bossów.
 * Wykorzystują wyłącznie metadane zdolności (`ctx.getAbilityMeta`), `ctx.canCastAbilityAt`
 * oraz `ctx.effectiveAiParams`, bez twardych `switch (abilityId)`.
 */
export const AI_CUSTOM_HANDLERS: Pick<CustomHandlerCatalog, 'aiBehaviors'> = {
  aiBehaviors: {
    'ai:melee_charger': {
      decideTurn(ctx: AiContext): AiPlan {
        const aggroRange = getParam(ctx, 'aggroRange', 9);
        const sees =
          ctx.canSeeHero(aggroRange) ||
          ctx.self.aiMemory.mode !== 'patrol' ||
          ctx.self.currentHp < ctx.self.maxHp;

        if (!sees) {
          return planPatrolTurn(ctx);
        }

        const nextMemory = {
          ...ctx.self.aiMemory,
          mode: 'alert' as const,
          lastKnownHeroPos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
        };

        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        const mpPerAp = ctx.selfDerived.movementPoints;

        if (manhattanDistance(currentPos, ctx.heroPos) > ctx.selfDef.attackRange && canMove(ctx, apLeft)) {
          const move1 = ctx.findApproachStep(ctx.heroPos, mpPerAp, currentPos);
          const move1Reaches =
            move1 !== null && manhattanDistance(move1, ctx.heroPos) <= ctx.selfDef.attackRange;

          if (move1Reaches) {
            const moved = tryPlanMove(ctx, steps, currentPos, move1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (apLeft >= 2) {
            const move2 = ctx.findApproachStep(ctx.heroPos, mpPerAp * 2, currentPos);
            const moved = tryPlanMove(ctx, steps, currentPos, move2 ?? move1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (move1) {
            const moved = tryPlanMove(ctx, steps, currentPos, move1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          }
        }

        let attacksDone = 0;
        let usedAbility = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const distAfter = manhattanDistance(currentPos, ctx.heroPos);
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);

          if (distAfter <= 1) {
            const meleeAbility = !usedAbility
              ? pickUsableOffensiveAbility(
                  ctx,
                  apLeft,
                  currentPos,
                  ctx.heroPos,
                  ['fire', 'melee', 'aoe', 'poison', 'metallurgy'],
                  (meta) =>
                    isSelfCenteredAoe(meta) ||
                    (meta.targeting.kind === 'single_enemy' && meta.targeting.maxRange <= 1) ||
                    meta.targeting.kind === 'aoe_radius',
                )
              : null;
            if (meleeAbility) {
              const cost = ctx.getAbilityApCost(meleeAbility.abilityId);
              steps.push({
                kind: 'use_ability',
                abilityId: meleeAbility.abilityId,
                targetPos: getOffensiveTargetPos(meleeAbility.meta, currentPos, ctx.heroPos),
              });
              apLeft -= cost;
              usedAbility = true;
              attacksDone += 1;
              continue;
            }
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          if (distAfter <= ctx.selfDef.attackRange && shot.canShoot) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          break;
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: nextMemory,
          nextIntent: null,
        };
      },
    },

    'ai:ranged_kiter': {
      decideTurn(ctx: AiContext): AiPlan {
        const aggroRange = getParam(ctx, 'aggroRange', 10);
        const minSafeDist = getParam(ctx, 'minSafeDist', 2);
        const maxPreferred = Math.max(ctx.selfDef.attackRange, getParam(ctx, 'maxPreferredDist', 5));

        if (!ctx.canSeeHero(aggroRange) && ctx.self.currentHp >= ctx.self.maxHp) {
          return planPatrolTurn(ctx);
        }

        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        const mpPerAp = ctx.selfDerived.movementPoints;
        const dist = manhattanDistance(currentPos, ctx.heroPos);
        const currentShot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);

        if ((dist < minSafeDist || !currentShot.canShoot) && canMove(ctx, apLeft)) {
          const opt1 = ctx.findOptimalRangeTile(
            minSafeDist,
            maxPreferred,
            ctx.selfDef.requiresLos,
            true,
            mpPerAp,
            currentPos,
          );
          if (opt1 && !posEquals(opt1, currentPos)) {
            const moved = tryPlanMove(ctx, steps, currentPos, opt1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (apLeft >= 2) {
            const opt2 = ctx.findOptimalRangeTile(
              minSafeDist,
              maxPreferred,
              ctx.selfDef.requiresLos,
              true,
              mpPerAp * 2,
              currentPos,
            );
            if (opt2 && !posEquals(opt2, currentPos)) {
              const moved = tryPlanMove(ctx, steps, currentPos, opt2, apLeft, mpBank);
              currentPos = moved.pos;
              apLeft = moved.apLeft;
              mpBank = moved.mpBank;
            } else if (!currentShot.canShoot) {
              const approach = ctx.findApproachStep(ctx.heroPos, mpPerAp, currentPos);
              const moved = tryPlanMove(ctx, steps, currentPos, approach, apLeft, mpBank);
              currentPos = moved.pos;
              apLeft = moved.apLeft;
              mpBank = moved.mpBank;
            }
          }
        }

        let attacksDone = 0;
        let usedAbility = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const postShot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
          const distAfter = manhattanDistance(currentPos, ctx.heroPos);

          if (attacksDone >= 1 && distAfter <= minSafeDist && canMove(ctx, apLeft)) {
            break;
          }

          const rangedAbility = !usedAbility
            ? pickUsableOffensiveAbility(
                ctx,
                apLeft,
                currentPos,
                ctx.heroPos,
                ['control', 'line', 'poison', 'aoe', 'magic'],
                (meta) => getAbilityMaxRange(meta) >= 2,
              )
            : null;

          if (rangedAbility) {
            const cost = ctx.getAbilityApCost(rangedAbility.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: rangedAbility.abilityId,
              targetPos: getOffensiveTargetPos(rangedAbility.meta, currentPos, ctx.heroPos),
            });
            apLeft -= cost;
            usedAbility = true;
            attacksDone += 1;
            continue;
          }

          if (postShot.canShoot) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          if (distAfter < minSafeDist && postShot.isVisible && distAfter <= ctx.selfDef.attackRange) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          break;
        }

        const distEnd = manhattanDistance(currentPos, ctx.heroPos);
        if (!ctx.preventsMovement && steps.length < MAX_PLANNED_STEPS) {
          if (distEnd <= minSafeDist && apLeft >= 1 && mpPerAp > 0) {
            const retreatTile = ctx.findOptimalRangeTile(
              minSafeDist + 1,
              maxPreferred,
              ctx.selfDef.requiresLos,
              true,
              mpBank + mpPerAp,
              currentPos,
            );
            const moved = tryPlanMove(ctx, steps, currentPos, retreatTile, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (mpBank > 0) {
            const freeCoverTile = ctx.findOptimalRangeTile(
              minSafeDist,
              maxPreferred,
              ctx.selfDef.requiresLos,
              true,
              mpBank,
              currentPos,
            );
            if (freeCoverTile && !posEquals(freeCoverTile, currentPos)) {
              const evalFree = ctx.evaluateMoveFrom(currentPos, freeCoverTile, apLeft, mpBank);
              if (evalFree.reachable && evalFree.apCost === 0) {
                steps.push({ kind: 'move_to', targetPos: freeCoverTile });
              }
            }
          }
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: {
            ...ctx.self.aiMemory,
            mode: 'alert',
            lastKnownHeroPos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
          },
          nextIntent: null,
        };
      },
    },

    'ai:ambush_flanker': {
      decideTurn(ctx: AiContext): AiPlan {
        const aggroRange = getParam(ctx, 'aggroRange', 9);
        const sees = ctx.canSeeHero(aggroRange) || ctx.self.aiMemory.mode === 'alert';
        if (!sees) {
          return planPatrolTurn(ctx);
        }

        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        let effMpPerAp = ctx.selfDerived.movementPoints;

        const mobilityAbility = findAvailableAbilityByTag(
          ctx,
          (meta, tags) => tags.has('mobility') && meta.targeting.kind === 'single_tile',
        );
        if (
          mobilityAbility &&
          apLeft >= ctx.getAbilityApCost(mobilityAbility.abilityId) &&
          manhattanDistance(currentPos, ctx.heroPos) > 1
        ) {
          const maxBlinkRange = getAbilityMaxRange(mobilityAbility.meta);
          const flankTarget = ctx.findFlankTile(maxBlinkRange, currentPos);
          if (
            flankTarget &&
            !posEquals(flankTarget, currentPos) &&
            canUseAbilityAtSimulatedPos(ctx, mobilityAbility.abilityId, currentPos, flankTarget)
          ) {
            const stepCost = ctx.getAbilityApCost(mobilityAbility.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: mobilityAbility.abilityId,
              targetPos: flankTarget,
            });
            apLeft -= stepCost;
            currentPos = flankTarget;
            if (!ctx.self.statuses.some((s) => s.statusId === 'status:haste')) {
              effMpPerAp += 2;
            }
          }
        }

        if (
          manhattanDistance(currentPos, ctx.heroPos) > ctx.selfDef.attackRange &&
          !ctx.preventsMovement &&
          apLeft >= 1 &&
          effMpPerAp > 0
        ) {
          const flank1 = ctx.findFlankTile(effMpPerAp, currentPos);
          const flank1Adj =
            flank1 !== null && manhattanDistance(flank1, ctx.heroPos) <= ctx.selfDef.attackRange;

          if (flank1Adj) {
            const moved = tryPlanMove(ctx, steps, currentPos, flank1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (apLeft >= 2) {
            const flank2 = ctx.findFlankTile(effMpPerAp * 2, currentPos);
            const fallback2 = flank2 ?? ctx.findApproachStep(ctx.heroPos, effMpPerAp * 2, currentPos);
            const moved = tryPlanMove(ctx, steps, currentPos, fallback2, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else {
            const fallback1 = flank1 ?? ctx.findApproachStep(ctx.heroPos, effMpPerAp, currentPos);
            const moved = tryPlanMove(ctx, steps, currentPos, fallback1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          }
        }

        let attacksDone = 0;
        let usedAbility = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const distNow = manhattanDistance(currentPos, ctx.heroPos);
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);

          if (distNow <= ctx.selfDef.attackRange && (ctx.selfDef.attackRange <= 1 || shot.canShoot)) {
            const closeBurst = !usedAbility
              ? pickUsableOffensiveAbility(
                  ctx,
                  apLeft,
                  currentPos,
                  ctx.heroPos,
                  ['cone', 'aoe', 'melee'],
                  (meta) => meta.targeting.kind === 'cone' || isSelfCenteredAoe(meta) || getAbilityMaxRange(meta) <= 2,
                )
              : null;
            if (closeBurst) {
              const cost = ctx.getAbilityApCost(closeBurst.abilityId);
              steps.push({
                kind: 'use_ability',
                abilityId: closeBurst.abilityId,
                targetPos: getOffensiveTargetPos(closeBurst.meta, currentPos, ctx.heroPos),
              });
              apLeft -= cost;
              usedAbility = true;
              attacksDone += 1;
              continue;
            }
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          const rangedFallback = !usedAbility
            ? pickUsableOffensiveAbility(ctx, apLeft, currentPos, ctx.heroPos, [
                'poison',
                'cone',
                'aoe',
                'magic',
              ])
            : null;
          if (rangedFallback) {
            const cost = ctx.getAbilityApCost(rangedFallback.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: rangedFallback.abilityId,
              targetPos: getOffensiveTargetPos(rangedFallback.meta, currentPos, ctx.heroPos),
            });
            apLeft -= cost;
            usedAbility = true;
            attacksDone += 1;
            continue;
          }

          break;
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: {
            ...ctx.self.aiMemory,
            mode: 'alert',
            lastKnownHeroPos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
          },
          nextIntent: null,
        };
      },
    },

    'ai:support_healer': {
      decideTurn(ctx: AiContext): AiPlan {
        const threshold = getParam(ctx, 'healHpThreshold', 0.72);
        const keepDist = getParam(ctx, 'keepDistMin', 3);
        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        const mpPerAp = ctx.selfDerived.movementPoints;

        const wounded = ctx.findWoundedAlly(6, threshold);
        const supportAbility = findAvailableAbilityByTag(
          ctx,
          (_meta, tags) => tags.has('heal') || tags.has('support'),
        );

        if (wounded && supportAbility) {
          const mendCost = ctx.getAbilityApCost(supportAbility.abilityId);
          const supportRange = Math.max(1, getAbilityMaxRange(supportAbility.meta));
          if (
            manhattanDistance(currentPos, wounded.pos) > supportRange &&
            canMove(ctx, apLeft) &&
            apLeft >= mendCost + 1
          ) {
            const approachAlly = ctx.findApproachStep(wounded.pos, mpPerAp, currentPos);
            const moved = tryPlanMove(ctx, steps, currentPos, approachAlly, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          }
          if (
            apLeft >= mendCost &&
            steps.length < MAX_PLANNED_STEPS &&
            canUseAbilityAtSimulatedPos(ctx, supportAbility.abilityId, currentPos, wounded.pos)
          ) {
            steps.push({
              kind: 'use_ability',
              abilityId: supportAbility.abilityId,
              targetPos: wounded.pos,
            });
            apLeft -= mendCost;
          }
        }

        if (manhattanDistance(currentPos, ctx.heroPos) < keepDist && canMove(ctx, apLeft)) {
          const safeTile = ctx.findOptimalRangeTile(
            keepDist,
            Math.max(4, ctx.selfDef.attackRange),
            true,
            true,
            mpPerAp,
            currentPos,
          );
          const moved = tryPlanMove(ctx, steps, currentPos, safeTile, apLeft, mpBank);
          currentPos = moved.pos;
          apLeft = moved.apLeft;
          mpBank = moved.mpBank;
        }

        let attacksDone = 0;
        let usedDebuff = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
          const debuffAbility = !usedDebuff
            ? pickUsableOffensiveAbility(ctx, apLeft, currentPos, ctx.heroPos, [
                'poison',
                'control',
                'aoe',
              ])
            : null;

          if (debuffAbility) {
            const cost = ctx.getAbilityApCost(debuffAbility.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: debuffAbility.abilityId,
              targetPos: getOffensiveTargetPos(debuffAbility.meta, currentPos, ctx.heroPos),
            });
            apLeft -= cost;
            usedDebuff = true;
            attacksDone += 1;
            continue;
          }

          if (shot.canShoot) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          break;
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: { ...ctx.self.aiMemory, mode: 'alert' },
          nextIntent: null,
        };
      },
    },

    'ai:zone_controller': {
      decideTurn(ctx: AiContext): AiPlan {
        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        const mpPerAp = ctx.selfDerived.movementPoints;
        const hasOwnTelegraph = ctx.activeTelegraphs.some(
          (t) => t.sourceEntityId === ctx.self.entityId,
        );
        let createdTelegraph = false;

        if (!hasOwnTelegraph && ctx.self.aiMemory.turnsSinceLastAbility >= 1 && apLeft >= 1) {
          const tiles = ctx.findBestTelegraphTiles(
            { shape: 'circle_manhattan', radius: 1, includeOrigin: true },
            ctx.heroPos,
          );
          if (tiles.length > 0) {
            const dmgRange = getScaledEnemyDamageRange(ctx.selfDef, ctx.self, 1.25);
            steps.push({
              kind: 'create_telegraph',
              delayTurns: getParam(ctx, 'telegraphDelay', 1),
              spec: {
                label: `Nawałnica ${ctx.self.name}`,
                tiles,
                damageMin: dmgRange.min,
                damageMax: dmgRange.max,
                damageType: ctx.selfDef.damageType,
                statusId: ctx.selfDef.damageType === 'fire' ? 'status:burning' : 'status:sundered',
                statusDuration: 2,
                statusStacks: 1,
              },
            });
            apLeft -= 1;
            createdTelegraph = true;
          }
        }

        const dist = manhattanDistance(currentPos, ctx.heroPos);
        const initialShot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
        if ((dist > Math.max(2, ctx.selfDef.attackRange) || !initialShot.canShoot) && canMove(ctx, apLeft)) {
          const opt1 = ctx.findOptimalRangeTile(
            2,
            Math.max(3, ctx.selfDef.attackRange),
            ctx.selfDef.requiresLos,
            true,
            mpPerAp,
            currentPos,
          );
          if (opt1 && !posEquals(opt1, currentPos)) {
            const moved = tryPlanMove(ctx, steps, currentPos, opt1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (apLeft >= 2) {
            const opt2 = ctx.findOptimalRangeTile(
              2,
              Math.max(3, ctx.selfDef.attackRange),
              ctx.selfDef.requiresLos,
              true,
              mpPerAp * 2,
              currentPos,
            );
            const moved = tryPlanMove(ctx, steps, currentPos, opt2, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          }
        }

        let attacksDone = 0;
        let usedAbility = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
          const zoneAbility = !usedAbility
            ? pickUsableOffensiveAbility(ctx, apLeft, currentPos, ctx.heroPos, [
                'alchemy',
                'aoe',
                'cone',
                'line',
                'poison',
                'fire',
              ])
            : null;

          if (zoneAbility) {
            const cost = ctx.getAbilityApCost(zoneAbility.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: zoneAbility.abilityId,
              targetPos: getOffensiveTargetPos(zoneAbility.meta, currentPos, ctx.heroPos),
            });
            apLeft -= cost;
            usedAbility = true;
            attacksDone += 1;
            continue;
          }

          if (shot.canShoot) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          break;
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: {
            ...ctx.self.aiMemory,
            mode: 'alert',
            turnsSinceLastAbility: createdTelegraph ? 0 : ctx.self.aiMemory.turnsSinceLastAbility,
          },
          nextIntent: null,
        };
      },
    },

    'ai:patrol_sentinel': {
      decideTurn(ctx: AiContext): AiPlan {
        const aggroRange = getParam(ctx, 'aggroRange', 6);
        const alerted =
          ctx.self.aiMemory.mode === 'alert' ||
          ctx.self.aiMemory.mode === 'enraged' ||
          ctx.self.currentHp < ctx.self.maxHp ||
          ctx.canSeeHero(aggroRange);

        if (!alerted) {
          return planPatrolTurn(ctx);
        }

        const steps: AiStep[] = [];
        let apLeft = ctx.selfDerived.actionPointsPerTurn;
        let mpBank = 0;
        let currentPos = ctx.self.pos;
        const mpPerAp = ctx.selfDerived.movementPoints;

        const defenseAbility = findAvailableAbilityByTag(
          ctx,
          (meta, tags) => meta.targeting.kind === 'self' && (tags.has('defense') || tags.has('buff')),
        );
        if (
          defenseAbility &&
          ctx.self.currentHp < ctx.self.maxHp * 0.75 &&
          apLeft >= ctx.getAbilityApCost(defenseAbility.abilityId) &&
          canUseAbilityAtSimulatedPos(ctx, defenseAbility.abilityId, currentPos, currentPos)
        ) {
          const wardCost = ctx.getAbilityApCost(defenseAbility.abilityId);
          steps.push({
            kind: 'use_ability',
            abilityId: defenseAbility.abilityId,
            targetPos: currentPos,
          });
          apLeft -= wardCost;
        }

        if (manhattanDistance(currentPos, ctx.heroPos) > ctx.selfDef.attackRange && canMove(ctx, apLeft)) {
          const step1 = ctx.findApproachStep(ctx.heroPos, mpPerAp, currentPos);
          const step1Reaches =
            step1 !== null && manhattanDistance(step1, ctx.heroPos) <= ctx.selfDef.attackRange;

          if (step1Reaches) {
            const moved = tryPlanMove(ctx, steps, currentPos, step1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (apLeft >= 2) {
            const step2 = ctx.findApproachStep(ctx.heroPos, mpPerAp * 2, currentPos);
            const moved = tryPlanMove(ctx, steps, currentPos, step2 ?? step1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          } else if (step1) {
            const moved = tryPlanMove(ctx, steps, currentPos, step1, apLeft, mpBank);
            currentPos = moved.pos;
            apLeft = moved.apLeft;
            mpBank = moved.mpBank;
          }
        }

        let attacksDone = 0;
        let usedAbility = false;

        while (attacksDone < MAX_ATTACKS_PER_TURN && apLeft >= 1 && steps.length < MAX_PLANNED_STEPS) {
          const distNow = manhattanDistance(currentPos, ctx.heroPos);
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
          const meleeAbility =
            !usedAbility && distNow <= 1
              ? pickUsableOffensiveAbility(ctx, apLeft, currentPos, ctx.heroPos, [
                  'fire',
                  'metallurgy',
                  'melee',
                ])
              : null;

          if (meleeAbility) {
            const cost = ctx.getAbilityApCost(meleeAbility.abilityId);
            steps.push({
              kind: 'use_ability',
              abilityId: meleeAbility.abilityId,
              targetPos: getOffensiveTargetPos(meleeAbility.meta, currentPos, ctx.heroPos),
            });
            apLeft -= cost;
            usedAbility = true;
            attacksDone += 1;
            continue;
          }

          if (distNow <= ctx.selfDef.attackRange && shot.canShoot) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            attacksDone += 1;
            continue;
          }

          break;
        }

        if (steps.length === 0) {
          steps.push({ kind: 'wait' });
        }

        return {
          steps,
          updatedMemory: {
            ...ctx.self.aiMemory,
            mode: 'alert',
            lastKnownHeroPos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
          },
          nextIntent: null,
        };
      },
    },
  },
};
