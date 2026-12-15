import type { CoverLevel, TileKind } from '../grid';
import type { DreamNodeType, StatKey, StatusId } from '../shared/types';
import type { NumericCurveSpec } from './curves';

export interface CoverLosBalanceConfig {
  readonly cornerEpsilon: number;
  readonly unitProvidesCover: boolean;
  readonly ignoreAttackerAdjacentHalfCover: boolean;
  readonly diagonalPinchBlocksFull: boolean;
  readonly minVisibleRaysToSee: number;
  readonly rayWeights: readonly [number, number, number, number];
  readonly halfCoverBaseWeight: number;
  readonly halfCoverStackDecay: number;
  readonly halfCoverMinBaseWeight: number;
  readonly halfCoverMinClampedWeight: number;
  readonly coverPenaltyMultiplierMax: number;
  readonly defaultOptimalRangeRatio: number;
  readonly fallbackOptimalRangeInfinite: number;
  readonly defaultRangeFalloffPerTile: number;
  readonly weaponFallbackRangeFalloff: number;
  readonly minDistanceWeight: number;
  readonly maxDefenderEvasion: number;
  readonly minBaseCombatAccuracy: number;
  readonly minFinalHitChance: number;
  readonly defaultWeaponAccuracy: number;
  readonly defaultEnemyAccuracy: number;
  readonly defaultAbilityAccuracy: number;
}

export interface CombatBalanceConfig {
  readonly armorMitigationBase: number;
  readonly armorMitigationFactor: number;
  readonly attackCritChanceCap: number;
  readonly enemyCritChanceCap: number;
  readonly raiseShieldBlockChanceCap: number;
  readonly arenaClearedBonusScore: number;
  readonly maxAiStepsPerTurn: number;
  readonly enemyTelegraphApCost: number;
  readonly defaultTileStatusDuration: number;
  readonly coverLos: CoverLosBalanceConfig;
}

export interface TilePropertyBlueprint {
  readonly walkable: boolean;
  readonly coverLevel: CoverLevel;
  readonly blocksLos: boolean;
  /** null oznacza koszt nieskończony (pole nieprzechodnie). */
  readonly moveCost: number | null;
  readonly defenseBonus: number;
  readonly onStepStatusId?: StatusId;
  readonly onStepDamage?: number;
}

export interface TerrainBalanceConfig {
  readonly tiles: Readonly<Record<TileKind, TilePropertyBlueprint>>;
  readonly impassableWhenIgnoringTerrain: readonly TileKind[];
}

export interface EnemyScalingConfig {
  readonly hpCurve: NumericCurveSpec;
  readonly damageCurve: NumericCurveSpec;
  readonly xpCurve: NumericCurveSpec;
  readonly essenceCurve: NumericCurveSpec;
  readonly statBonusPerLevel: number;
  readonly statGrowthMultipliers: Readonly<Record<StatKey, number>>;
  readonly armorPerLevel: number;
  readonly evasionPerLevel: number;
  readonly accuracyBonusPerLevel: number;
  readonly apBase: number;
  readonly apReflexThresholds: readonly number[];
  readonly mpBase: number;
  readonly mpSpeedDivisor: number;
  readonly baseCritChance: number;
  readonly baseCritMultiplier: number;
  readonly meleeAttackBonusPerStrength: number;
  readonly rangedAttackBonusPerAgility: number;
  readonly spellPowerPerIntelligence: number;
  readonly caps: {
    readonly minStat: number;
    readonly maxStat: number;
    readonly maxHp: number;
    readonly maxArmor: number;
    readonly maxMovementPoints: number;
    readonly maxActionPoints: number;
    readonly maxEvasion: number;
    readonly maxCritChance: number;
    readonly maxCritMultiplier: number;
    readonly maxBlockChance: number;
    readonly maxBlockDamageReduction: number;
  };
  readonly eliteModifiers: {
    readonly hpMultiplier: number;
    readonly damageMultiplier: number;
    readonly armorBonus: number;
    readonly xpMultiplier: number;
    readonly essenceMultiplier: number;
  };
}

export interface BossScalingConfig {
  readonly hpCurve: NumericCurveSpec;
  readonly damageCurve: NumericCurveSpec;
  readonly xpCurve: NumericCurveSpec;
  readonly essenceCurve: NumericCurveSpec;
  readonly statBonusPerLevel: number;
  readonly armorPerLevel: number;
  readonly evasionPerLevel: number;
  readonly summonedMinionLevelOffset: number;
  readonly allowMultiPhaseTransitionPerHit: boolean;
  readonly phaseTelegraphDefaultDelay: number;
}

export type ArenaNodeType = Exclude<DreamNodeType, 'vendor_camp'>;

export interface ArenaDimensionsConfig {
  readonly width: number;
  readonly height: number;
}

export interface EncounterBudgetConfig {
  readonly baseBudget: number;
  readonly perDifficulty: number;
  readonly minBudget: number;
  readonly maxEnemies: number;
}

export interface MinMaxRangeConfig {
  readonly min: number;
  readonly max: number;
}

export interface ArenaGenBalanceConfig {
  readonly dimensionsByNodeType: Readonly<Record<ArenaNodeType, ArenaDimensionsConfig>>;
  readonly heroStartSafeRadius: number;
  readonly exitPortalSafeRadius: number;
  readonly fallbackBiomeTerrainWeights: Readonly<Record<Exclude<TileKind, 'exit_portal'>, number>>;
  readonly maxBlockedTileRatio: number;
  readonly maxHazardTileRatio: number;
  readonly corridorHorizontalBias: number;
  readonly minReachableInteriorRatio: number;
  readonly repairStripHalfHeight: number;
  readonly encounterBudgets: Readonly<Record<Exclude<ArenaNodeType, 'boss_arena'>, EncounterBudgetConfig>>;
  readonly minEnemyBudgetRemainder: number;
  readonly domainAffinitySpawnWeight: number;
  readonly nonAffinitySpawnWeight: number;
  readonly minHeroSpawnDistancePrimary: number;
  readonly minHeroSpawnDistanceFallback: number;
  readonly bossArena: {
    readonly bossMinHeroDist: number;
    readonly bossPreferRightSideXRatio: number;
    readonly escortMinDifficulty: number;
    readonly escortCount: number;
    readonly escortLevelDelta: number;
    readonly escortMinHeroDist: number;
  };
  readonly interactableCountRangeByNodeType: Readonly<Record<ArenaNodeType, MinMaxRangeConfig>>;
  readonly interactableMinHeroDist: number;
  readonly interactableDomainAffinityWeight: number;
  readonly patrolDistanceMin: number;
  readonly patrolDistanceMax: number;
  readonly presetSelectionChanceByNodeType: Readonly<Record<ArenaNodeType, number>>;
}

export interface DreamMapBalanceConfig {
  readonly minLayers: number;
  readonly maxLayers: number;
  readonly baseLayers: number;
  readonly difficultyLevelsPerExtraLayer: number;
  readonly midLayerWidthMin: number;
  readonly midLayerWidthMax: number;
  readonly midLayerNodeWeights: {
    readonly combat_arena: number;
    readonly resource_grove: number;
    readonly elite_arena: number;
    readonly vendor_camp: number;
  };
  readonly eliteMinLayer: number;
  readonly extraBranchChance: number;
  readonly primaryBiomeNodeChance: number;
  readonly bossMatchingDomainWeight: number;
  readonly bossOtherDomainWeight: number;
  readonly bossAffordableDifficultyWeight: number;
  readonly bossHighDifficultyWeight: number;
  readonly difficultyCurve: {
    readonly layerStepSize: number;
    readonly layerGainPerStep: number;
    readonly nodeTypeOffset: Readonly<Record<DreamNodeType, number>>;
  };
  readonly previewEnemyCountRanges: Readonly<Record<DreamNodeType, MinMaxRangeConfig>>;
}
