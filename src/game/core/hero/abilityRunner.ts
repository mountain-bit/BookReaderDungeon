import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import {
  classifyMissFromCoverReport,
  createGridCoverView,
  evaluateVisibilityAndCover,
  type VisibilityCoverParams,
} from '../coverLos';
import { inBounds, manhattanDistance, posEquals, type GridPos } from '../grid';
import { getTilesInPattern, type TargetPattern } from '../pathfinding';
import type { SeededRng } from '../rng';
import type {
  AbilityCheckContext,
  AbilityDefinition,
  CombatActorSnapshot,
  CombatEffect,
} from '../registry/definitions';
import type { AbilityTargetOutcome } from '../shared/domainEvents';
import type { AbilityApCost, AbilityId, AbilityVfxSpec, DomainId } from '../shared/types';

export type AbilityValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export type AbilityRunResult =
  | {
      readonly ok: true;
      readonly effects: readonly CombatEffect[];
      readonly apSpent: AbilityApCost;
      readonly manaSpent: number;
      readonly cooldownSet: number;
      readonly domainAffinity?: Partial<Record<DomainId, number>>;
      readonly telemetryScore: number;
      readonly affectedTiles: readonly GridPos[];
      readonly affectedTargets: readonly CombatActorSnapshot[];
      readonly hitTargets: readonly CombatActorSnapshot[];
      readonly missedTargets: readonly CombatActorSnapshot[];
      readonly targetOutcomes: readonly AbilityTargetOutcome[];
    }
  | { readonly ok: false; readonly reason: string };

/**
 * Wyznacza specyfikację efektu wizualnego zdolności (jawne `ability.vfx` lub polimorficzny fallback po `targeting.kind` i `visual`).
 */
export function inferAbilityVfx(ability: AbilityDefinition): AbilityVfxSpec {
  if (ability.vfx) {
    return ability.vfx;
  }
  const color = ability.visual?.primaryColor ?? 0x8b5cf6;
  const secondary = ability.visual?.accentColor;
  const withSecondary = (kind: AbilityVfxSpec['kind']): AbilityVfxSpec =>
    secondary !== undefined ? { kind, color, secondaryColor: secondary } : { kind, color };

  switch (ability.targeting.kind) {
    case 'self':
      return withSecondary('self_aura');
    case 'line':
      return withSecondary('beam');
    case 'cone':
      return withSecondary('cone');
    case 'aoe_radius':
      return withSecondary('aoe_burst');
    case 'single_enemy':
      return withSecondary(ability.targeting.maxRange <= 1 ? 'melee_strike' : 'projectile');
    case 'single_tile':
      if (ability.tags?.includes('heal')) return withSecondary('heal_pulse');
      if (ability.tags?.includes('mobility')) return withSecondary('shadow_blink');
      return withSecondary('aoe_burst');
  }
}

/**
 * Waliduje wszystkie warunki użycia umiejętności (posiadanie, CD, AP, Mana, zasięg, LOS, cel, canUse).
 */
export function validateAbilityUse(
  ctx: AbilityCheckContext,
  ability: AbilityDefinition,
  knownAbilityIds: readonly AbilityId[],
  cooldowns: Partial<Record<AbilityId, number>>,
): AbilityValidationResult {
  if (!knownAbilityIds.includes(ability.id)) {
    return { ok: false, reason: 'Postać nie posiada tej umiejętności.' };
  }

  const remainingCd = cooldowns[ability.id] ?? 0;
  if (remainingCd > 0) {
    return { ok: false, reason: `Umiejętność odnawia się jeszcze przez ${remainingCd} tur.` };
  }

  if (ctx.remainingAp < ability.apCost) {
    return { ok: false, reason: 'Za mało punktów akcji (AP).' };
  }

  const currentMana = ctx.caster.currentMana ?? 0;
  if (ability.manaCost > 0 && currentMana < ability.manaCost) {
    return { ok: false, reason: 'Za mało Many.' };
  }

  if (!inBounds(ctx.board.grid, ctx.targetPos.x, ctx.targetPos.y)) {
    return { ok: false, reason: 'Cel poza granicami areny.' };
  }

  const dist = manhattanDistance(ctx.caster.pos, ctx.targetPos);
  const targeting = ability.targeting;

  switch (targeting.kind) {
    case 'self': {
      if (!posEquals(ctx.caster.pos, ctx.targetPos)) {
        return { ok: false, reason: 'Ta umiejętność działa wyłącznie na samego rzucającego.' };
      }
      break;
    }
    case 'single_enemy': {
      if (dist < targeting.minRange || dist > targeting.maxRange) {
        return { ok: false, reason: 'Cel poza zasięgiem umiejętności.' };
      }
      if (targeting.requiresLos && !ctx.board.hasLineOfSight(ctx.caster.pos, ctx.targetPos)) {
        return { ok: false, reason: 'Brak linii widoczności do celu.' };
      }
      const enemyAtTarget = ctx.board.enemies.find(
        (e) => e.currentHp > 0 && posEquals(e.pos, ctx.targetPos),
      );
      if (!enemyAtTarget) {
        return { ok: false, reason: 'Na wskazanym polu nie ma żywego przeciwnika.' };
      }
      break;
    }
    case 'single_tile': {
      if (dist < targeting.minRange || dist > targeting.maxRange) {
        return { ok: false, reason: 'Pole poza zasięgiem umiejętności.' };
      }
      if (targeting.requiresLos && !ctx.board.hasLineOfSight(ctx.caster.pos, ctx.targetPos)) {
        return { ok: false, reason: 'Brak linii widoczności do pola.' };
      }
      if ((targeting.requireEmpty || targeting.requireWalkable) && !ctx.board.isWalkableAndEmpty(ctx.targetPos)) {
        return { ok: false, reason: 'Wybrane pole jest zajęte lub nieprzechodnie.' };
      }
      break;
    }
    case 'aoe_radius': {
      if (dist < targeting.minRange || dist > targeting.maxRange) {
        return { ok: false, reason: 'Obszar poza zasięgiem umiejętności.' };
      }
      if (targeting.requiresLos && !ctx.board.hasLineOfSight(ctx.caster.pos, ctx.targetPos)) {
        return { ok: false, reason: 'Brak linii widoczności do punktu rzutu.' };
      }
      break;
    }
    case 'line':
    case 'cone': {
      if (posEquals(ctx.caster.pos, ctx.targetPos)) {
        return { ok: false, reason: 'Wskaż kierunek użycia umiejętności.' };
      }
      break;
    }
  }

  if (ability.canUse) {
    const custom = ability.canUse(ctx);
    if (!custom.ok) {
      return custom;
    }
  }

  return { ok: true };
}

/**
 * Wyznacza pola i jednostki objęte działaniem umiejętności korzystając z getTilesInPattern.
 */
export function resolveAbilityTargetsAndTiles(
  ctx: AbilityCheckContext,
  ability: AbilityDefinition,
): { readonly affectedTiles: readonly GridPos[]; readonly affectedTargets: readonly CombatActorSnapshot[] } {
  const targeting = ability.targeting;
  let pattern: TargetPattern;

  switch (targeting.kind) {
    case 'self':
      return {
        affectedTiles: [ctx.caster.pos],
        affectedTargets: [ctx.caster],
      };
    case 'single_enemy':
    case 'single_tile':
      pattern = { shape: 'single' };
      break;
    case 'aoe_radius':
      pattern = {
        shape: 'circle_manhattan',
        radius: targeting.radius,
        includeOrigin: true,
      };
      break;
    case 'line':
      pattern = {
        shape: 'line',
        length: targeting.range,
        stopAtWall: targeting.stopAtWall,
      };
      break;
    case 'cone':
      pattern = {
        shape: 'cone',
        length: targeting.range,
        spread: targeting.spread,
      };
      break;
  }

  const affectedTiles = getTilesInPattern(ctx.board.grid, ctx.caster.pos, ctx.targetPos, pattern);
  const tileKeys = new Set(affectedTiles.map((p) => `${p.x},${p.y}`));

  const candidates: CombatActorSnapshot[] = [...ctx.board.enemies.filter((e) => e.currentHp > 0)];
  if (targeting.kind === 'aoe_radius' && targeting.includeSelf) {
    candidates.push(ctx.caster);
  }

  const affectedTargets = candidates.filter((actor) => tileKeys.has(`${actor.pos.x},${actor.pos.y}`));

  return { affectedTiles, affectedTargets };
}

/**
 * Czyste wykonanie polimorficznej umiejętności bez mutacji stanu gry.
 */
export function runAbility(
  ctx: AbilityCheckContext,
  ability: AbilityDefinition,
  knownAbilityIds: readonly AbilityId[],
  cooldowns: Partial<Record<AbilityId, number>>,
  rng: SeededRng,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): AbilityRunResult {
  const validation = validateAbilityUse(ctx, ability, knownAbilityIds, cooldowns);
  if (!validation.ok) {
    return validation;
  }

  const coverCfg = balance.combat.coverLos;
  const { affectedTiles, affectedTargets } = resolveAbilityTargetsAndTiles(ctx, ability);
  const hitTargets: CombatActorSnapshot[] = [];
  const missedTargets: CombatActorSnapshot[] = [];
  const targetOutcomes: AbilityTargetOutcome[] = [];

  for (const target of affectedTargets) {
    const autoHit =
      ability.unavoidable === true ||
      ability.targeting.kind === 'self' ||
      target.entityId === ctx.caster.entityId ||
      target.isHero === ctx.caster.isHero;

    if (autoHit) {
      hitTargets.push(target);
      targetOutcomes.push({
        targetId: target.entityId,
        targetPos: { x: target.pos.x, y: target.pos.y },
        hit: true,
        hitChance: 1,
        effectiveCover: 'none',
      });
      continue;
    }

    const coverParams: VisibilityCoverParams = {
      minRange: 0,
      maxRange: 99,
      requiresLineOfSight: false,
      baseAccuracy: ability.baseAccuracy ?? coverCfg.defaultAbilityAccuracy,
      defenderEvasion: Math.min(coverCfg.maxDefenderEvasion, Math.max(0, target.derived.evasionChance)),
      optimalRange: ability.optimalRange,
      rangeFalloffPerTile: ability.rangeFalloffPerTile ?? coverCfg.weaponFallbackRangeFalloff,
      ignoresHalfCover: ability.ignoresHalfCover ?? false,
      ignoresUnitCover: ability.ignoresUnitCover ?? false,
      bypassCoverCheck: ability.bypassCoverCheck ?? false,
      unavoidable: false,
      ignoreAttackerAdjacentHalfCover: coverCfg.ignoreAttackerAdjacentHalfCover,
    };

    const report = ctx.board.evaluateCover
      ? ctx.board.evaluateCover(ctx.caster.pos, target.pos, coverParams)
      : evaluateVisibilityAndCover(
          ctx.coverView ?? createGridCoverView(ctx.board.grid),
          ctx.caster.pos,
          target.pos,
          coverParams,
        );

    const roll = rng.next();
    const didHit = roll < report.computedHitChance;

    if (didHit) {
      hitTargets.push(target);
      targetOutcomes.push({
        targetId: target.entityId,
        targetPos: { x: target.pos.x, y: target.pos.y },
        hit: true,
        hitChance: report.computedHitChance,
        effectiveCover: report.effectiveCover,
      });
    } else {
      const miss = classifyMissFromCoverReport(report, roll);
      missedTargets.push(target);
      targetOutcomes.push({
        targetId: target.entityId,
        targetPos: { x: target.pos.x, y: target.pos.y },
        hit: false,
        hitChance: report.computedHitChance,
        effectiveCover: report.effectiveCover,
        missReason: miss.missReason,
        ...(miss.coverObstacleTile ? { coverObstacleTile: miss.coverObstacleTile } : {}),
        ...(miss.coverObstaclePoint ? { coverObstaclePoint: miss.coverObstaclePoint } : {}),
        missSide: miss.missSide,
      });
    }
  }

  const execResult = ability.execute({
    ...ctx,
    affectedTiles,
    affectedTargets: hitTargets,
    rng,
  });

  return {
    ok: true,
    effects: execResult.effects,
    apSpent: ability.apCost,
    manaSpent: ability.manaCost,
    cooldownSet: ability.cooldownTurns,
    domainAffinity: execResult.domainAffinity,
    telemetryScore: execResult.telemetryScore ?? 0,
    affectedTiles,
    affectedTargets,
    hitTargets,
    missedTargets,
    targetOutcomes,
  };
}
