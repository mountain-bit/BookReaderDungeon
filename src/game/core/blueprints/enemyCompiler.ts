import type { GameBalanceConfig } from '../balance/balanceConfig';
import { getTile, inBounds, posEquals, type GridPos } from '../grid';
import type {
  BossDefinition,
  BossPhaseCheckContext,
  BossPhaseDefinition,
  BossPhaseEnterContext,
  BossPhaseTransitionResult,
  CombatHookProvider,
  EnemyDefinition,
  EnemyDefinitionBase,
  GameRegistries,
} from '../registry/definitions';
import type { BossId, DomainId, EnemyId, StatusInstance } from '../shared/types';
import type {
  BossBlueprint,
  BossPhaseBlueprint,
  ContentPack,
  EnemyBlueprint,
  EnemyBlueprintBase,
  EnemyWeaponProfileBlueprint,
} from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import { compileCombatHookProvider, composeCombatHookProviders } from './dsl/combatHooks';
import type { ValidationIssue } from './validationTypes';

const ADJACENT_FALLBACK_OFFSETS: readonly GridPos[] = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
];

function isRelativeBossOffset(pos: GridPos): boolean {
  return pos.x <= 0 || pos.y <= 0 || (Math.abs(pos.x) <= 1 && Math.abs(pos.y) <= 1);
}

function isTileWalkableForBossEffect(
  ctx: BossPhaseEnterContext,
  pos: GridPos,
  extraOccupiedKeys: ReadonlySet<string>,
): boolean {
  if (!inBounds(ctx.grid, pos.x, pos.y)) return false;
  if (posEquals(pos, ctx.heroPos)) return false;
  if (posEquals(pos, ctx.boss.pos)) return false;
  if (extraOccupiedKeys.has(`${pos.x},${pos.y}`)) return false;
  if (ctx.allEnemies?.some((e) => e.currentHp > 0 && posEquals(e.pos, pos))) return false;
  const tile = getTile(ctx.grid, pos.x, pos.y);
  return tile !== undefined && tile !== 'wall' && tile !== 'water' && tile !== 'low_cover';
}

function resolveBossPhaseTilePos(
  ctx: BossPhaseEnterContext,
  rawPos: GridPos,
  extraOccupiedKeys: ReadonlySet<string>,
): GridPos | null {
  if (!isRelativeBossOffset(rawPos)) {
    return isTileWalkableForBossEffect(ctx, rawPos, extraOccupiedKeys) ? { ...rawPos } : null;
  }

  const preferred: GridPos = { x: ctx.boss.pos.x + rawPos.x, y: ctx.boss.pos.y + rawPos.y };
  if (isTileWalkableForBossEffect(ctx, preferred, extraOccupiedKeys)) {
    return preferred;
  }

  for (const off of ADJACENT_FALLBACK_OFFSETS) {
    const candidate: GridPos = { x: ctx.boss.pos.x + off.x, y: ctx.boss.pos.y + off.y };
    if (isTileWalkableForBossEffect(ctx, candidate, extraOccupiedKeys)) {
      return candidate;
    }
  }
  return null;
}

function resolveWeaponProfile(
  bp: EnemyBlueprintBase<EnemyId | BossId>,
  pack: ContentPack,
  registryKey: 'enemies' | 'bosses',
  issues: ValidationIssue[],
): EnemyWeaponProfileBlueprint | undefined {
  if (bp.weaponProfileId === undefined || bp.weaponProfileId.trim().length === 0) {
    return undefined;
  }
  const profile = pack.libraries.enemyWeaponProfiles.find((p) => p.id === bp.weaponProfileId);
  if (!profile) {
    issues.push({
      severity: 'error',
      code: 'MISSING_WEAPON_PROFILE',
      message: `[${registryKey}:${bp.id}] Nie znaleziono profilu broni "${bp.weaponProfileId}" w libraries.enemyWeaponProfiles.`,
      registryKey,
      sourceId: bp.id,
      path: 'weaponProfileId',
    });
  }
  return profile;
}

function buildEnemyBaseFromBlueprint<TId extends EnemyId | BossId>(
  bp: EnemyBlueprintBase<TId>,
  profile: EnemyWeaponProfileBlueprint | undefined,
  handlers: CustomHandlerCatalog,
): EnemyDefinitionBase<TId> {
  const hookProviders: CombatHookProvider[] = [];
  if (profile?.hooks) {
    hookProviders.push(compileCombatHookProvider(profile.id, profile.hooks, handlers));
  }
  if (bp.hooks) {
    hookProviders.push(compileCombatHookProvider(bp.id, bp.hooks, handlers));
  }
  const composedHooks = composeCombatHookProviders(hookProviders);

  const baseAccuracy = profile?.baseAccuracy ?? bp.baseAccuracy;
  const optimalRange = profile?.optimalRange ?? bp.optimalRange;
  const rangeFalloffPerTile = profile?.rangeFalloffPerTile ?? bp.rangeFalloffPerTile;
  const ignoresHalfCover = profile?.ignoresHalfCover ?? bp.ignoresHalfCover;
  const ignoresUnitCover = profile?.ignoresUnitCover ?? bp.ignoresUnitCover;
  const bypassCoverCheck = profile?.bypassCoverCheck ?? bp.bypassCoverCheck;
  const unavoidable = profile?.unavoidable ?? bp.unavoidable;
  const unblockable = profile?.unblockable ?? bp.unblockable;
  const armorPenetrationRatio = profile?.armorPenetrationRatio ?? bp.armorPenetrationRatio;
  const critChanceBonus = profile?.critChanceBonus ?? bp.critChanceBonus;
  const critMultiplierBonus = profile?.critMultiplierBonus ?? bp.critMultiplierBonus;

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    textureKey: bp.textureKey,
    weaponLabel: profile ? profile.weaponLabel : bp.weaponLabel,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: bp.visual } : {}),
    baseStats: { ...bp.baseStats },
    baseHp: bp.baseHp,
    baseArmor: bp.baseArmor,
    baseEvasion: bp.baseEvasion,
    attackCategory: profile ? profile.attackCategory : bp.attackCategory,
    damageType: profile ? profile.damageType : bp.damageType,
    attackRange: profile ? profile.attackRange : bp.attackRange,
    requiresLos: profile ? profile.requiresLos : bp.requiresLos,
    ...(baseAccuracy !== undefined ? { baseAccuracy } : {}),
    ...(optimalRange !== undefined ? { optimalRange } : {}),
    ...(rangeFalloffPerTile !== undefined ? { rangeFalloffPerTile } : {}),
    ...(ignoresHalfCover !== undefined ? { ignoresHalfCover } : {}),
    ...(ignoresUnitCover !== undefined ? { ignoresUnitCover } : {}),
    ...(bypassCoverCheck !== undefined ? { bypassCoverCheck } : {}),
    ...(unavoidable !== undefined ? { unavoidable } : {}),
    ...(unblockable !== undefined ? { unblockable } : {}),
    ...(armorPenetrationRatio !== undefined ? { armorPenetrationRatio } : {}),
    ...(critChanceBonus !== undefined ? { critChanceBonus } : {}),
    ...(critMultiplierBonus !== undefined ? { critMultiplierBonus } : {}),
    ...(bp.weaponProfileId !== undefined ? { weaponProfileId: bp.weaponProfileId } : {}),
    damageMin: profile ? profile.damageMin : bp.damageMin,
    damageMax: profile ? profile.damageMax : bp.damageMax,
    aiBehaviorId: bp.aiBehaviorId,
    ...(bp.aiParams !== undefined ? { aiParams: { ...bp.aiParams } } : {}),
    abilityIds: [...bp.abilityIds],
    xpReward: bp.xpReward,
    scoreValue: bp.scoreValue,
    domainAffinities: [...bp.domainAffinities],
    domainAffinity: { ...bp.domainAffinity },
    threatCost: bp.threatCost,
    minDifficulty: bp.minDifficulty,
    ...(bp.ignoreTerrainCost !== undefined ? { ignoreTerrainCost: bp.ignoreTerrainCost } : {}),
    lootTable: bp.lootTable.map((drop) => ({ ...drop })),
    essenceMin: bp.essenceMin,
    essenceMax: bp.essenceMax,
    ...composedHooks,
  };
}

function validateCommonEnemyRefs(
  entry: EnemyDefinitionBase<EnemyId | BossId>,
  regs: GameRegistries,
  entityLabel: 'Przeciwnik' | 'Boss',
): string[] {
  const errs: string[] = [];
  if (!regs.aiBehaviors.has(entry.aiBehaviorId)) {
    errs.push(`Brak zachowania AI ${entry.aiBehaviorId}`);
  }
  for (const abId of entry.abilityIds) {
    if (!regs.abilities.has(abId)) {
      errs.push(`Brak umiejętności ${abId}`);
    }
  }
  for (const domId of entry.domainAffinities) {
    if (!regs.domains.has(domId)) {
      errs.push(`Brak domeny ${domId}`);
    }
  }
  for (const domId of Object.keys(entry.domainAffinity)) {
    if (!regs.domains.has(domId as DomainId)) {
      errs.push(`Brak domeny affinity ${domId}`);
    }
  }
  if (regs.items.size > 0) {
    for (const drop of entry.lootTable) {
      if (!regs.items.has(drop.itemId)) {
        errs.push(`Brak przedmiotu łupu ${drop.itemId}`);
      }
    }
  }
  if (entry.essenceMin > entry.essenceMax) {
    errs.push(`essenceMin (${entry.essenceMin}) > essenceMax (${entry.essenceMax})`);
  }
  if (!entry.weaponLabel.trim()) {
    throw new Error(`${entityLabel} ${entry.id} musi posiadać niepusty weaponLabel.`);
  }
  if (!entry.visual?.character) {
    throw new Error(`${entityLabel} ${entry.id} musi posiadać specyfikację visual.character.`);
  }
  return errs;
}

function compileBossPhase(
  bossId: BossId,
  phaseBp: BossPhaseBlueprint,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
): BossPhaseDefinition {
  const compiledPhaseHooks = phaseBp.phaseHooks
    ? compileCombatHookProvider(`${bossId}:phase:${phaseBp.phaseIndex}`, phaseBp.phaseHooks, handlers)
    : undefined;
  const hasPhaseHooks =
    compiledPhaseHooks !== undefined && Object.keys(compiledPhaseHooks).length > 0;

  return {
    phaseIndex: phaseBp.phaseIndex,
    title: phaseBp.title,
    trigger(ctx: BossPhaseCheckContext): boolean {
      if (phaseBp.triggerHpRatioLte !== undefined && ctx.hpRatio > phaseBp.triggerHpRatioLte) {
        return false;
      }
      if (phaseBp.triggerTurnGte !== undefined && ctx.turn < phaseBp.triggerTurnGte) {
        return false;
      }
      if (phaseBp.triggerMinionsAliveLte !== undefined) {
        const livingMinions = (ctx.allEnemies ?? []).filter(
          (e) => e.currentHp > 0 && e.entityId !== ctx.boss.entityId && e.definitionKind !== 'boss',
        ).length;
        if (livingMinions > phaseBp.triggerMinionsAliveLte) {
          return false;
        }
      }
      return true;
    },
    aiBehaviorId: phaseBp.aiBehaviorId,
    ...(phaseBp.aiParamsOverride !== undefined
      ? { aiParamsOverride: { ...phaseBp.aiParamsOverride } }
      : {}),
    ...(phaseBp.unlockedAbilityIds !== undefined
      ? { unlockedAbilityIds: [...phaseBp.unlockedAbilityIds] }
      : {}),
    ...(phaseBp.statBonuses !== undefined ? { statBonuses: { ...phaseBp.statBonuses } } : {}),
    ...(phaseBp.damageMultiplier !== undefined ? { damageMultiplier: phaseBp.damageMultiplier } : {}),
    ...(hasPhaseHooks ? { phaseHooks: compiledPhaseHooks } : {}),
    onPhaseEnter(ctx: BossPhaseEnterContext): BossPhaseTransitionResult {
      const enterBp = phaseBp.onPhaseEnter;
      const occupiedKeys = new Set<string>();

      const mutatedTiles: Array<{ readonly pos: GridPos; readonly newTile: BossPhaseTransitionResult['mutatedTiles'] extends readonly (infer T)[] | undefined ? T extends { readonly newTile: infer K } ? K : never : never }> = [];
      for (const mut of enterBp.mutatedTiles ?? []) {
        const resolved = resolveBossPhaseTilePos(ctx, mut.pos, occupiedKeys);
        if (resolved) {
          occupiedKeys.add(`${resolved.x},${resolved.y}`);
          mutatedTiles.push({ pos: resolved, newTile: mut.newTile });
        }
      }

      const summonedEnemies: Array<{
        readonly enemyId: EnemyId;
        readonly pos: GridPos;
        readonly levelOffset?: number;
      }> = [];
      for (const sumBp of enterBp.summonedEnemies ?? []) {
        const resolved = resolveBossPhaseTilePos(ctx, sumBp.pos, occupiedKeys);
        if (resolved) {
          occupiedKeys.add(`${resolved.x},${resolved.y}`);
          summonedEnemies.push({
            enemyId: sumBp.enemyId,
            pos: resolved,
            ...(sumBp.levelOffset !== undefined ? { levelOffset: sumBp.levelOffset } : {}),
          });
        }
      }

      const addedTelegraphs: NonNullable<BossPhaseTransitionResult['addedTelegraphs']> extends readonly (infer T)[]
        ? T[]
        : never = [];
      for (const teleBp of enterBp.addedTelegraphs ?? []) {
        const tiles: GridPos[] = [];
        for (const off of teleBp.tileOffsets) {
          const p: GridPos = { x: ctx.heroPos.x + off.x, y: ctx.heroPos.y + off.y };
          if (!inBounds(ctx.grid, p.x, p.y)) continue;
          const tile = getTile(ctx.grid, p.x, p.y);
          if (tile && tile !== 'wall') {
            tiles.push(p);
          }
        }
        if (tiles.length > 0) {
          addedTelegraphs.push({
            label: teleBp.label,
            tiles,
            damageMin: teleBp.damageMin,
            damageMax: teleBp.damageMax,
            damageType: teleBp.damageType,
            delayTurns: teleBp.delayTurns ?? balance.bosses.phaseTelegraphDefaultDelay,
            ...(teleBp.statusId !== undefined ? { statusId: teleBp.statusId } : {}),
            ...(teleBp.statusDuration !== undefined ? { statusDuration: teleBp.statusDuration } : {}),
            ...(teleBp.statusStacks !== undefined ? { statusStacks: teleBp.statusStacks } : {}),
            ...(teleBp.affectEnemies !== undefined ? { affectEnemies: teleBp.affectEnemies } : {}),
            ...(teleBp.sourceAbilityId !== undefined
              ? { sourceAbilityId: teleBp.sourceAbilityId }
              : {}),
          });
        }
      }

      const appliedSelfStatuses: StatusInstance[] | undefined = enterBp.appliedSelfStatuses?.map(
        (st) => ({
          statusId: st.statusId,
          remainingTurns: st.remainingTurns,
          stacks: st.stacks,
          sourceEntityId: st.sourceEntityId ?? ctx.boss.entityId,
        }),
      );

      return {
        ...(mutatedTiles.length > 0 ? { mutatedTiles } : {}),
        ...(summonedEnemies.length > 0 ? { summonedEnemies } : {}),
        ...(addedTelegraphs.length > 0 ? { addedTelegraphs } : {}),
        ...(appliedSelfStatuses && appliedSelfStatuses.length > 0 ? { appliedSelfStatuses } : {}),
        ...(enterBp.cleanseNegativeStatuses !== undefined
          ? { cleanseNegativeStatuses: enterBp.cleanseNegativeStatuses }
          : {}),
        narrativeLog: enterBp.narrativeLog,
      };
    },
  };
}

/**
 * Kompiluje deklaratywny `EnemyBlueprint` do runtime'owej definicji `EnemyDefinition`.
 */
export function compileEnemyBlueprint(
  bp: EnemyBlueprint,
  pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): EnemyDefinition {
  const profile = resolveWeaponProfile(bp, pack, 'enemies', issues);
  const base = buildEnemyBaseFromBlueprint(bp, profile, handlers);

  return {
    ...base,
    validateReferences(regs) {
      return validateCommonEnemyRefs(this, regs, 'Przeciwnik');
    },
  };
}

/**
 * Kompiluje deklaratywny `BossBlueprint` wraz z fazami, przywołaniami i telegrafami do `BossDefinition`.
 */
export function compileBossBlueprint(
  bp: BossBlueprint,
  pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): BossDefinition {
  const profile = resolveWeaponProfile(bp, pack, 'bosses', issues);
  const base = buildEnemyBaseFromBlueprint(bp, profile, handlers);
  const phases = bp.phases.map((phaseBp) => compileBossPhase(bp.id, phaseBp, balance, handlers));

  const phaseExtraRefs = bp.phases.map((ph) => ({
    phaseIndex: ph.phaseIndex,
    summonEnemyIds: (ph.onPhaseEnter.summonedEnemies ?? []).map((s) => s.enemyId),
    statusIds: [
      ...(ph.onPhaseEnter.appliedSelfStatuses ?? []).map((st) => st.statusId),
      ...(ph.onPhaseEnter.addedTelegraphs ?? [])
        .map((t) => t.statusId)
        .filter((id): id is NonNullable<typeof id> => id !== undefined),
    ],
    telegraphAbilityIds: (ph.onPhaseEnter.addedTelegraphs ?? [])
      .map((t) => t.sourceAbilityId)
      .filter((id): id is NonNullable<typeof id> => id !== undefined),
  }));

  return {
    ...base,
    phases,
    clearsMinionsOnDeath: bp.clearsMinionsOnDeath,
    guaranteedDomainPoints: { ...bp.guaranteedDomainPoints },
    guaranteedLoot: bp.guaranteedLoot.map((gl) => ({ ...gl })),
    bossScoreValue: bp.bossScoreValue,
    validateReferences(regs) {
      const errs = validateCommonEnemyRefs(this, regs, 'Boss');
      for (const domId of Object.keys(this.guaranteedDomainPoints)) {
        if (!regs.domains.has(domId as DomainId)) {
          errs.push(`Brak gwarantowanej domeny ${domId}`);
        }
      }
      for (const phase of this.phases) {
        if (!regs.aiBehaviors.has(phase.aiBehaviorId)) {
          errs.push(`Faza ${phase.phaseIndex} wskazuje na brakujące AI ${phase.aiBehaviorId}`);
        }
        for (const uAb of phase.unlockedAbilityIds ?? []) {
          if (!regs.abilities.has(uAb)) {
            errs.push(`Faza ${phase.phaseIndex} odblokowuje nieznaną zdolność ${uAb}`);
          }
        }
      }
      for (const extra of phaseExtraRefs) {
        for (const sumId of extra.summonEnemyIds) {
          if (!regs.enemies.has(sumId)) {
            errs.push(`Faza ${extra.phaseIndex} przywołuje nieznanego wroga ${sumId}`);
          }
        }
        for (const stId of extra.statusIds) {
          if (!regs.statuses.has(stId)) {
            errs.push(`Faza ${extra.phaseIndex} nakłada nieznany status ${stId}`);
          }
        }
        for (const abId of extra.telegraphAbilityIds) {
          if (!regs.abilities.has(abId)) {
            errs.push(`Faza ${extra.phaseIndex} telegrafuje nieznaną zdolność ${abId}`);
          }
        }
      }
      if (regs.items.size > 0) {
        for (const gl of this.guaranteedLoot) {
          if (!regs.items.has(gl.itemId)) {
            errs.push(`Brak gwarantowanego łupu ${gl.itemId}`);
          }
        }
      }
      return errs;
    },
  };
}
