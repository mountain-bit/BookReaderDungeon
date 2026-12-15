import type { GameBalanceConfig } from '../balance/balanceConfig';
import { getScaledEnemyDamageRange } from '../combat/enemyFactory';
import { manhattanDistance, posEquals, type GridPos } from '../grid';
import { getTilesInPattern, type TargetPattern } from '../pathfinding';
import type {
  AiBehaviorDefinition,
  AiContext,
  CombatActorSnapshot,
  GameRegistries,
} from '../registry/definitions';
import type { AbilityId, AiPlan, AiStep } from '../shared/types';
import type { AiActionStepBlueprint, AiBehaviorBlueprint, ContentPack } from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import { evaluateCondition, type ConditionEvalScope } from './dsl/condition';
import type { ValidationIssue } from './validationTypes';

function buildAiSelfSnapshot(ctx: AiContext, currentPos: GridPos): CombatActorSnapshot {
  return {
    entityId: ctx.self.entityId,
    isHero: false,
    pos: { x: currentPos.x, y: currentPos.y },
    level: ctx.self.level,
    maxHp: ctx.self.maxHp,
    currentHp: ctx.self.currentHp,
    maxMana: 999,
    currentMana: 999,
    baseStats: ctx.self.baseStats,
    derived: ctx.selfDerived,
    statuses: ctx.self.statuses,
  };
}

function buildAiHeroSnapshot(ctx: AiContext): CombatActorSnapshot {
  return {
    entityId: ctx.hero.entityId,
    isHero: true,
    pos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
    level: ctx.hero.level,
    maxHp: Math.max(1, ctx.hero.currentHp),
    currentHp: ctx.hero.currentHp,
    maxMana: Math.max(0, ctx.hero.currentMana),
    currentMana: ctx.hero.currentMana,
    baseStats: ctx.hero.baseStats,
    derived: {
      maxHp: Math.max(1, ctx.hero.currentHp),
      maxMana: Math.max(0, ctx.hero.currentMana),
      movementPoints: 2 + Math.floor(ctx.hero.baseStats.speed / 3),
      actionPointsPerTurn: 2,
      meleeAttackBonus: Math.floor(ctx.hero.baseStats.strength * 0.5),
      rangedAttackBonus: Math.floor(ctx.hero.baseStats.agility * 0.5),
      spellPower: ctx.hero.baseStats.intelligence,
      armorRating: 0,
      evasionChance: 0,
      critChance: 0.05,
      critMultiplier: 1.5,
      blockChance: 0,
      blockDamageReduction: 0,
      manaRegenPerTurn: 0,
    },
    statuses: ctx.hero.statuses,
  };
}

function buildStepEvalScope(
  ctx: AiContext,
  currentPos: GridPos,
  apLeft: number,
  mpBank: number,
  params: Readonly<Record<string, number>>,
  mode: string,
): ConditionEvalScope {
  const selfSnap = buildAiSelfSnapshot(ctx, currentPos);
  const heroSnap = buildAiHeroSnapshot(ctx);
  const aggroRange = params.aggroRange ?? 9;
  const healThreshold = params.healHpThreshold ?? 0.72;
  const canSeeHero = ctx.canSeeHero(aggroRange);
  const hasWoundedAlly = ctx.findWoundedAlly(6, healThreshold) !== null;

  return {
    self: selfSnap,
    actor: selfSnap,
    target: heroSnap,
    hero: heroSnap,
    heroState: ctx.hero,
    turn: ctx.turn,
    distance: manhattanDistance(currentPos, ctx.heroPos),
    vars: {
      ...params,
      apLeft,
      mpBank,
      aggroRange,
      turnsSinceLastAbility: ctx.self.aiMemory.turnsSinceLastAbility,
      canSeeHero: canSeeHero ? 1 : 0,
    },
    flags: {
      canSeeHero,
      preventsMovement: ctx.preventsMovement,
      isPatrol: mode === 'patrol',
      isAlert: mode !== 'patrol',
      hasWoundedAlly,
    },
  };
}

function canCastFromSimulatedPos(
  ctx: AiContext,
  abilityId: AbilityId,
  casterPos: GridPos,
  targetPos: GridPos,
): boolean {
  if (posEquals(casterPos, ctx.self.pos) && ctx.canCastAbilityAt) {
    return ctx.canCastAbilityAt(abilityId, targetPos);
  }
  if (!ctx.availableAbilityIds.includes(abilityId)) return false;
  const meta = ctx.getAbilityMeta?.(abilityId);
  if (!meta) return false;
  const t = meta.targeting;
  const dist = manhattanDistance(casterPos, targetPos);
  const shot = ctx.evaluateShotFrom(casterPos, targetPos);

  switch (t.kind) {
    case 'self':
      return posEquals(casterPos, targetPos);
    case 'single_enemy':
      return dist >= t.minRange && dist <= t.maxRange && (!t.requiresLos || shot.isVisible);
    case 'single_tile':
      return dist >= t.minRange && dist <= t.maxRange && (!t.requiresLos || shot.isVisible);
    case 'aoe_radius':
      if (t.maxRange === 0) {
        return posEquals(casterPos, targetPos);
      }
      return dist >= t.minRange && dist <= t.maxRange && (!t.requiresLos || shot.isVisible);
    case 'line': {
      if (posEquals(casterPos, targetPos) || dist > t.range) return false;
      const tiles = getTilesInPattern(ctx.grid, casterPos, targetPos, {
        shape: 'line',
        length: t.range,
        stopAtWall: t.stopAtWall,
      });
      return tiles.some((p) => posEquals(p, targetPos));
    }
    case 'cone': {
      if (posEquals(casterPos, targetPos) || dist > t.range) return false;
      const tiles = getTilesInPattern(ctx.grid, casterPos, targetPos, {
        shape: 'cone',
        length: t.range,
        spread: t.spread,
      });
      return tiles.some((p) => posEquals(p, targetPos));
    }
  }
}

function resolveAbilityTargetForStep(
  ctx: AiContext,
  step: AiActionStepBlueprint,
  abilityId: AbilityId,
  currentPos: GridPos,
  params: Readonly<Record<string, number>>,
): GridPos | null {
  const meta = ctx.getAbilityMeta?.(abilityId);
  const mode = step.targetMode ?? 'hero';
  if (mode === 'self') {
    return currentPos;
  }
  if (mode === 'wounded_ally') {
    const ally = ctx.findWoundedAlly(step.maxDist ?? 6, params.healHpThreshold ?? 0.72);
    return ally ? ally.pos : null;
  }
  if (mode === 'flank_tile') {
    return ctx.findFlankTile(step.maxDist ?? 4, currentPos);
  }
  if (mode === 'optimal_tile') {
    return ctx.findOptimalRangeTile(
      step.minDist ?? params.minSafeDist ?? 2,
      step.maxDist ?? Math.max(ctx.selfDef.attackRange, params.maxPreferredDist ?? 5),
      step.requireLos ?? ctx.selfDef.requiresLos,
      step.preferCover ?? true,
      ctx.selfDerived.movementPoints,
      currentPos,
    );
  }
  if (
    meta?.targeting.kind === 'self' ||
    (meta?.targeting.kind === 'aoe_radius' && meta.targeting.maxRange === 0)
  ) {
    if (
      meta.targeting.kind === 'aoe_radius' &&
      manhattanDistance(currentPos, ctx.heroPos) > meta.targeting.radius
    ) {
      return null;
    }
    return currentPos;
  }
  return ctx.heroPos;
}

function buildDeclarativeDecideTurn(
  bp: AiBehaviorBlueprint,
  balance: GameBalanceConfig,
): AiBehaviorDefinition['decideTurn'] {
  const blueprintSteps = bp.steps ?? [];
  const maxSteps = Math.max(1, balance.combat.maxAiStepsPerTurn);
  const telegraphApCost = Math.max(0, balance.combat.enemyTelegraphApCost);

  return (ctx: AiContext): AiPlan => {
    const params: Readonly<Record<string, number>> = {
      ...bp.defaultParams,
      ...(ctx.effectiveAiParams ?? ctx.selfDef.aiParams ?? {}),
    };
    const steps: AiStep[] = [];
    let apLeft = ctx.selfDerived.actionPointsPerTurn;
    let mpBank = 0;
    let currentPos: GridPos = { x: ctx.self.pos.x, y: ctx.self.pos.y };
    const mpPerAp = ctx.selfDerived.movementPoints;
    let updatedMemory = {
      ...ctx.self.aiMemory,
      customFlags: { ...ctx.self.aiMemory.customFlags },
    };

    const tryMove = (targetPos: GridPos | null): boolean => {
      if (!targetPos || posEquals(targetPos, currentPos) || steps.length >= maxSteps) {
        return false;
      }
      const evalRes = ctx.evaluateMoveFrom(currentPos, targetPos, apLeft, mpBank);
      if (!evalRes.reachable) return false;
      steps.push({ kind: 'move_to', targetPos });
      currentPos = targetPos;
      apLeft = evalRes.nextAp;
      mpBank = evalRes.nextMpBank;
      return true;
    };

    for (let idx = 0; idx < blueprintSteps.length; idx += 1) {
      if (steps.length >= maxSteps) break;
      const stepBp = blueprintSteps[idx];
      if (!stepBp) continue;

      const onceKey = `once:${bp.id}:${idx}`;
      if (stepBp.onlyOnce && updatedMemory.customFlags[onceKey] === true) {
        continue;
      }

      if (stepBp.when) {
        const scope = buildStepEvalScope(
          ctx,
          currentPos,
          apLeft,
          mpBank,
          params,
          updatedMemory.mode,
        );
        if (!evaluateCondition(stepBp.when, scope)) {
          continue;
        }
      }

      let executed = false;

      switch (stepBp.action) {
        case 'move_patrol': {
          const patrol = ctx.computePatrolStep();
          updatedMemory = {
            ...patrol.nextMemory,
            customFlags: { ...updatedMemory.customFlags },
          };
          if (!ctx.preventsMovement && apLeft >= 1 && mpPerAp > 0 && patrol.targetPos) {
            executed = tryMove(patrol.targetPos);
          }
          break;
        }
        case 'move_approach': {
          if (ctx.preventsMovement || apLeft < 1 || mpPerAp <= 0) break;
          const dest =
            stepBp.targetMode === 'wounded_ally'
              ? (ctx.findWoundedAlly(stepBp.maxDist ?? 8, params.healHpThreshold ?? 0.72)?.pos ??
                null)
              : ctx.heroPos;
          if (!dest) break;
          const stopDist = stepBp.minDist ?? ctx.selfDef.attackRange;
          if (manhattanDistance(currentPos, dest) <= stopDist) break;

          const move1 = ctx.findApproachStep(dest, mpPerAp, currentPos);
          const move1Reaches = move1 !== null && manhattanDistance(move1, dest) <= stopDist;
          if (move1Reaches) {
            executed = tryMove(move1);
          } else if (apLeft >= 2) {
            const move2 = ctx.findApproachStep(dest, mpPerAp * 2, currentPos);
            executed = tryMove(move2 ?? move1);
          } else {
            executed = tryMove(move1);
          }
          break;
        }
        case 'move_optimal_range': {
          if (ctx.preventsMovement || apLeft < 1 || mpPerAp <= 0) break;
          const minDist = stepBp.minDist ?? params.minSafeDist ?? 2;
          const maxDist =
            stepBp.maxDist ?? Math.max(ctx.selfDef.attackRange, params.maxPreferredDist ?? 5);
          const reqLos = stepBp.requireLos ?? ctx.selfDef.requiresLos;
          const preferCover = stepBp.preferCover ?? true;
          const opt1 = ctx.findOptimalRangeTile(
            minDist,
            maxDist,
            reqLos,
            preferCover,
            mpPerAp,
            currentPos,
          );
          if (opt1 && !posEquals(opt1, currentPos)) {
            executed = tryMove(opt1);
          } else if (apLeft >= 2) {
            const opt2 = ctx.findOptimalRangeTile(
              minDist,
              maxDist,
              reqLos,
              preferCover,
              mpPerAp * 2,
              currentPos,
            );
            executed = tryMove(opt2);
          }
          break;
        }
        case 'move_flank': {
          if (ctx.preventsMovement || apLeft < 1 || mpPerAp <= 0) break;
          const flank1 = ctx.findFlankTile(mpPerAp, currentPos);
          if (flank1 && !posEquals(flank1, currentPos)) {
            executed = tryMove(flank1);
          } else if (apLeft >= 2) {
            const flank2 = ctx.findFlankTile(mpPerAp * 2, currentPos);
            executed = tryMove(flank2);
          }
          break;
        }
        case 'basic_attack': {
          if (apLeft < 1) break;
          const distNow = manhattanDistance(currentPos, ctx.heroPos);
          const shot = ctx.evaluateShotFrom(currentPos, ctx.heroPos);
          if (
            distNow <= ctx.selfDef.attackRange &&
            (ctx.selfDef.attackRange <= 1 || shot.canShoot)
          ) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
            updatedMemory = {
              ...updatedMemory,
              mode: 'alert',
              lastKnownHeroPos: { x: ctx.heroPos.x, y: ctx.heroPos.y },
            };
            executed = true;
          }
          break;
        }
        case 'cast_ability': {
          const candidates = stepBp.abilityId
            ? [stepBp.abilityId]
            : bp.preferredAbilityIds && bp.preferredAbilityIds.length > 0
              ? bp.preferredAbilityIds
              : ctx.availableAbilityIds;

          for (const abId of candidates) {
            if (!ctx.availableAbilityIds.includes(abId)) continue;
            const cost = ctx.getAbilityApCost(abId);
            if (cost > apLeft) continue;
            const targetPos = resolveAbilityTargetForStep(ctx, stepBp, abId, currentPos, params);
            if (!targetPos) continue;
            if (!canCastFromSimulatedPos(ctx, abId, currentPos, targetPos)) continue;

            steps.push({ kind: 'use_ability', abilityId: abId, targetPos });
            apLeft -= cost;
            const meta = ctx.getAbilityMeta?.(abId);
            if (meta?.targeting.kind === 'single_tile' && meta.tags?.includes('mobility')) {
              currentPos = targetPos;
            }
            updatedMemory = {
              ...updatedMemory,
              mode: 'alert',
              turnsSinceLastAbility: 0,
            };
            executed = true;
            break;
          }
          break;
        }
        case 'telegraph': {
          if (apLeft < telegraphApCost) break;
          const center = stepBp.targetMode === 'self' ? currentPos : ctx.heroPos;
          const pattern: TargetPattern = stepBp.telegraphPattern ?? {
            shape: 'circle_manhattan',
            radius: 1,
            includeOrigin: true,
          };
          const tiles = ctx.findBestTelegraphTiles(pattern, center);
          if (tiles.length === 0) break;

          const scaledDmg = getScaledEnemyDamageRange(ctx.selfDef, ctx.self, 1.25, balance);
          const delayTurns = stepBp.telegraphDelayTurns ?? params.telegraphDelay ?? 1;
          steps.push({
            kind: 'create_telegraph',
            delayTurns,
            spec: {
              label: stepBp.telegraphLabel ?? `Nawałnica ${ctx.self.name}`,
              tiles,
              damageMin: stepBp.telegraphDamageMin ?? scaledDmg.min,
              damageMax: stepBp.telegraphDamageMax ?? scaledDmg.max,
              damageType: stepBp.telegraphDamageType ?? ctx.selfDef.damageType,
              ...(stepBp.telegraphStatusId !== undefined
                ? {
                    statusId: stepBp.telegraphStatusId,
                    statusDuration: stepBp.telegraphStatusDuration ?? 2,
                    statusStacks: stepBp.telegraphStatusStacks ?? 1,
                  }
                : {}),
            },
          });
          apLeft -= telegraphApCost;
          updatedMemory = {
            ...updatedMemory,
            mode: 'alert',
            turnsSinceLastAbility: 0,
          };
          executed = true;
          break;
        }
        case 'wait': {
          steps.push({ kind: 'wait' });
          executed = true;
          break;
        }
      }

      if (executed && stepBp.onlyOnce) {
        updatedMemory = {
          ...updatedMemory,
          customFlags: {
            ...updatedMemory.customFlags,
            [onceKey]: true,
          },
        };
      }
    }

    if (steps.length === 0) {
      steps.push({ kind: 'wait' });
    }

    return {
      steps,
      updatedMemory,
      nextIntent: null,
    };
  };
}

/**
 * Kompiluje dwupoziomowy `AiBehaviorBlueprint` (Poziom 1: `customHandlerId`, Poziom 2: deklaratywne `steps[]`) do `AiBehaviorDefinition`.
 */
export function compileAiBehaviorBlueprint(
  bp: AiBehaviorBlueprint,
  _pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): AiBehaviorDefinition {
  let decideTurn: AiBehaviorDefinition['decideTurn'] | undefined;
  let previewIntent: AiBehaviorDefinition['previewIntent'] | undefined;

  if (bp.customHandlerId) {
    const custom = handlers.aiBehaviors?.[bp.customHandlerId];
    if (!custom) {
      issues.push({
        severity: 'error',
        code: 'MISSING_CUSTOM_HANDLER',
        message: `[aiBehaviors:${bp.id}] Nie znaleziono customHandlerId "${bp.customHandlerId}" w handlers.aiBehaviors.`,
        registryKey: 'aiBehaviors',
        sourceId: bp.id,
        path: 'customHandlerId',
      });
    } else {
      decideTurn = custom.decideTurn;
      previewIntent = custom.previewIntent;
    }
  }

  if (!decideTurn) {
    if (bp.steps && bp.steps.length > 0) {
      decideTurn = buildDeclarativeDecideTurn(bp, balance);
    } else {
      if (!bp.customHandlerId) {
        issues.push({
          severity: 'warning',
          code: 'EMPTY_AI_BEHAVIOR',
          message: `[aiBehaviors:${bp.id}] Brak zarówno customHandlerId, jak i kroków steps[] — użyto zachowania awaryjnego (wait).`,
          registryKey: 'aiBehaviors',
          sourceId: bp.id,
        });
      }
      decideTurn = (ctx) => ({
        steps: [{ kind: 'wait' }],
        updatedMemory: ctx.self.aiMemory,
        nextIntent: null,
      });
    }
  }

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    defaultParams: { ...bp.defaultParams },
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: bp.visual } : {}),
    ...(bp.paramSchema !== undefined
      ? { paramSchema: bp.paramSchema.map((f) => ({ ...f })) }
      : {}),
    ...(bp.usesPatrolWaypoints !== undefined
      ? { usesPatrolWaypoints: bp.usesPatrolWaypoints }
      : {}),
    decideTurn,
    ...(previewIntent !== undefined ? { previewIntent } : {}),
    validateReferences(regs: GameRegistries) {
      const errs: string[] = [];
      for (const abId of bp.preferredAbilityIds ?? []) {
        if (!regs.abilities.has(abId)) {
          errs.push(`Brak preferowanej umiejętności ${abId}`);
        }
      }
      for (const step of bp.steps ?? []) {
        if (step.abilityId && !regs.abilities.has(step.abilityId)) {
          errs.push(`Krok AI wskazuje na brakującą umiejętność ${step.abilityId}`);
        }
        if (step.telegraphStatusId && !regs.statuses.has(step.telegraphStatusId)) {
          errs.push(`Krok telegrafu AI wskazuje na brakujący status ${step.telegraphStatusId}`);
        }
      }
      return errs;
    },
  };
}
