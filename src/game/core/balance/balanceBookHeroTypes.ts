import type { NumericCurveSpec } from './curves';

export type TitleTierKey = 1 | 2 | 3 | 4 | 5;

export interface BooksBalanceConfig {
  readonly maxTraitsPerBook: number;
  readonly powerCurve: {
    readonly levelBaseCurve: NumericCurveSpec;
    readonly traitPowerWeights: readonly [number, number, number];
    readonly specialResonanceBase: number;
    readonly specialResonancePerLevel: number;
    readonly multiTraitSynergyPerExtraTraitPerLevel: number;
  };
  readonly baseValueCurve: {
    readonly commonCurve: NumericCurveSpec;
    readonly specialBookValueMultiplier: number;
    readonly specialTraitLevelMultiplierBonus: number;
    readonly specialExtraTraitMultiplierBonus: number;
    readonly minBaseValue: number;
  };
  readonly titles: {
    readonly tier1MaxLevel: number;
    readonly tier2MaxLevel: number;
    readonly tier3MaxLevel: number;
    readonly tier4MaxLevel: number;
    readonly commonTitlePatterns: Readonly<Record<TitleTierKey, readonly string[]>>;
    readonly defaultTitlePatterns: Readonly<Record<TitleTierKey, readonly string[]>>;
  };
  readonly starterPamphlet: {
    readonly emergencyTitle: string;
    readonly emergencyLevel: number;
    readonly emergencyBaseValue: number;
  };
}

export interface TraitRatioBandConfig {
  readonly base: number;
  readonly probSlope: number;
  readonly jitter: number;
  readonly min: number;
  readonly max: number;
}

export interface DreamSynthesisBalanceConfig {
  readonly scoring: {
    readonly minDreamScore: number;
    readonly victoryScoreMultiplier: number;
    readonly defeatScoreMultiplier: number;
    readonly dreamEssenceScoreRate: number;
    readonly levelGainScoreBonus: number;
    readonly bossDefeatedScoreBonus: number;
    readonly fullClearBonus: number;
    readonly resourceDomainWeight: number;
    readonly consumedResonanceRate: number;
    readonly echoBudgetMin: number;
    readonly echoBudgetActiveRate: number;
    readonly echoFallbackMultiplier: number;
  };
  readonly levelThresholds: {
    readonly formulaCoefficient: number;
    readonly formulaExponent: number;
    readonly formulaLinear: number;
    readonly overrideCurve?: NumericCurveSpec;
  };
  readonly progressionCap: {
    readonly victoryLevelStepCap: number;
    readonly defeatLevelStepCap: number;
    readonly multiBookBonusThreshold: number;
    readonly multiBookLevelStepBonus: number;
  };
  readonly commonBooks: {
    readonly minCount: number;
    readonly maxCount: number;
    readonly levelOffsetPerPrimaryLevel: number;
    readonly thirdBookScoreThreshold: number;
    readonly thirdBookArenaClearMin: number;
    readonly thirdBookArenaClearScoreMin: number;
    readonly fourthBookScoreThreshold: number;
    readonly fourthBookLevelOffsetMultiplier: number;
    readonly fourthBookVictoryScoreThreshold: number;
    readonly fifthBookScoreThreshold: number;
    readonly fifthBookLevelOffsetMultiplier: number;
    readonly fifthBookMinArenasCleared: number;
    readonly secondBookVictoryMaxDrop: number;
    readonly secondBookDefeatDrop: number;
    readonly extraBookRandomDropChance: number;
    readonly extraBookRandomDropAmount: number;
  };
  readonly specialBooks: {
    readonly maxPerDream: number;
    readonly minActiveDomainPoints: number;
    readonly baseChance: number;
    readonly activityScaleDivisor: number;
    readonly maxActivityBonus: number;
    readonly concentrationThreshold: number;
    readonly concentrationSlope: number;
    readonly bossDefeatedBonus: number;
    readonly victoryBonus: number;
    readonly consumedSpecialBonusEach: number;
    readonly maxConsumedSpecialBonus: number;
    readonly maxFirstSpecialChance: number;
    readonly secondSpecialMinScore: number;
    readonly secondSpecialMinSecondDomainPts: number;
    readonly secondSpecialChanceScoreOffset: number;
    readonly secondSpecialChanceDivisor: number;
    readonly secondSpecialChanceMin: number;
    readonly secondSpecialChanceMax: number;
    readonly secondSpecialLevelDrop: number;
  };
  readonly traitDistribution: {
    readonly lowTierMaxBookLevel: number;
    readonly lowTierOneTraitChance: number;
    readonly midTierMaxBookLevel: number;
    readonly midTierOneTraitChance: number;
    readonly midTierTwoTraitsCumulativeChance: number;
    readonly highTierOneTraitChance: number;
    readonly highTierTwoTraitsCumulativeChance: number;
    readonly primaryFirstTraitWeightExponent: number;
    readonly traitLevelRatios: {
      readonly slot0: TraitRatioBandConfig;
      readonly slot1: TraitRatioBandConfig;
      readonly slot2: TraitRatioBandConfig;
    };
  };
}

export type InRunFeatSelectionMode = 'none' | 'auto_random' | 'player_choice';

export interface HeroProgressionBalanceConfig {
  readonly xpToNextLevelCurve: NumericCurveSpec;
  readonly maxEnhancementLevel: number;
  readonly levelUpStatPoints: number;
  readonly minGrowthWeight: number;
  readonly inRunFeatEveryNLevels: number | null;
  readonly inRunFeatSelectionMode: InRunFeatSelectionMode;
  readonly generator: {
    readonly bookPowerDivisor: number;
    readonly bookPowerExponent: number;
    readonly minStartingLevel: number;
    readonly statPointsPerStartingLevel: number;
    readonly generatorBonusStatEveryNLevels: number;
    readonly domainStatBlendWeight: number;
    readonly classStatBlendWeightWithDomains: number;
    readonly classStatBlendWeightNoDomains: number;
    readonly uniformStatBlendWeightNoDomains: number;
    readonly minBlendedStatWeight: number;
    readonly candidateVarianceMinStatFloor: number;
    readonly classBaseScore: number;
    readonly classAffinityDomainWeight: number;
    readonly classTagOverlapWeight: number;
    readonly weaponCountThreshold3: number;
    readonly weaponCountThreshold2: number;
    readonly weaponCountLevel2SecondChance: number;
    readonly weaponWeightBase: number;
    readonly weaponPrimaryClassTagWeight: number;
    readonly weaponPrimaryDomainTagWeight: number;
    readonly weaponSecondaryDomainTagWeight: number;
    readonly weaponSecondaryClassTagWeight: number;
    readonly weaponDiversityApBonus: number;
    readonly weaponDiversityRangeBonus: number;
    readonly weaponDomainMatchBonus: number;
    readonly enhancementLevelStepDivisor: number;
    readonly bonusDomainMinPrimaryDomainLevel: number;
    readonly armorWeightBase: number;
    readonly armorPreferredWeightBonus: number;
    readonly armorDomainMatchBonus: number;
    readonly shieldWeightBase: number;
    readonly shieldDomainMatchBonus: number;
    readonly featRollBaseCount: number;
    readonly featRollEveryNLevels: number;
    readonly featRollMaxCount: number;
    readonly featWeightBase: number;
    readonly featClassPoolBonus: number;
    readonly featDomainTagWeight: number;
    readonly featRequiredDomainBonus: number;
    readonly firstNames: readonly string[];
  };
}

export interface StatRangeClamp {
  readonly min: number;
  readonly max: number;
}

export interface StatFormulasBalanceConfig {
  readonly minBaseStat: number;
  readonly hpBase: number;
  readonly hpPerLevel: number;
  readonly hpPerStrength: number;
  readonly manaBase: number;
  readonly manaPerLevel: number;
  readonly manaPerIntelligence: number;
  readonly movementPointsBase: number;
  readonly movementPointsSpeedDivisor: number;
  readonly baseActionPoints: number;
  readonly apReflexThresholds: readonly number[];
  readonly meleeAttackBonusPerStrength: number;
  readonly rangedAttackBonusPerAgility: number;
  readonly spellPowerPerIntelligence: number;
  readonly weaponSpellPowerCoeff: number;
  readonly evasionPerAgility: number;
  readonly evasionPerSpeed: number;
  readonly critChanceBase: number;
  readonly critChancePerAgility: number;
  readonly critChancePerReflex: number;
  readonly critMultiplierBase: number;
  readonly manaRegenBase: number;
  readonly manaRegenIntelligenceDivisor: number;
  readonly initiativeReflexWeight: number;
  readonly initiativeSpeedWeight: number;
  readonly derivedClamps: {
    readonly maxHpMin: number;
    readonly maxManaMin: number;
    readonly movementPoints: StatRangeClamp;
    readonly actionPointsPerTurn: StatRangeClamp;
    readonly evasionChance: StatRangeClamp;
    readonly critChance: StatRangeClamp;
    readonly critMultiplier: StatRangeClamp;
    readonly blockChance: StatRangeClamp;
    readonly blockDamageReduction: StatRangeClamp;
  };
  readonly equipment: {
    readonly unarmedBaseDamageMin: number;
    readonly unarmedBaseDamageMax: number;
    readonly unarmedStrengthScaling: number;
    readonly unarmedApCost: 1 | 2;
    readonly defendNoShieldMinArmorBonus: number;
    readonly defendNoShieldArmorRatio: number;
    readonly firstWeaponSwitchApCost: 0 | 1;
    readonly subsequentWeaponSwitchApCost: 0 | 1;
  };
}

export interface HeroBalanceConfig {
  readonly progression: HeroProgressionBalanceConfig;
  readonly statFormulas: StatFormulasBalanceConfig;
}
