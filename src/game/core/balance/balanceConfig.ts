import type { ValidationIssue } from '../blueprints/validationTypes';
import type { TileKind, TilePropertyDef } from '../grid';
import type { GameRegistries } from '../registry/definitions';
import type {
  BooksBalanceConfig,
  DreamSynthesisBalanceConfig,
  HeroBalanceConfig,
} from './balanceBookHeroTypes';
import type {
  ArenaGenBalanceConfig,
  ArenaNodeType,
  BossScalingConfig,
  CombatBalanceConfig,
  DreamMapBalanceConfig,
  EnemyScalingConfig,
  TerrainBalanceConfig,
  TilePropertyBlueprint,
} from './balanceCombatWorldTypes';
import type {
  BookshopEconomyBalanceConfig,
  BookshopPricingBalanceConfig,
  VendorEconomyBalanceConfig,
} from './balanceShopVendorTypes';
import { validateNumericCurve, type NumericCurveSpec } from './curves';

export * from './balanceBookHeroTypes';
export * from './balanceCombatWorldTypes';
export * from './balanceShopVendorTypes';

export const BALANCE_SCHEMA_VERSION = 1 as const;

export type BalanceSectionKey =
  | 'books'
  | 'dreamSynthesis'
  | 'hero'
  | 'combat'
  | 'terrain'
  | 'enemies'
  | 'bosses'
  | 'arenaGen'
  | 'dreamMap'
  | 'bookshopPricing'
  | 'bookshopEconomy'
  | 'vendors';

export interface GameBalanceConfig {
  readonly books: BooksBalanceConfig;
  readonly dreamSynthesis: DreamSynthesisBalanceConfig;
  readonly hero: HeroBalanceConfig;
  readonly combat: CombatBalanceConfig;
  readonly terrain: TerrainBalanceConfig;
  readonly enemies: EnemyScalingConfig;
  readonly bosses: BossScalingConfig;
  readonly arenaGen: ArenaGenBalanceConfig;
  readonly dreamMap: DreamMapBalanceConfig;
  readonly bookshopPricing: BookshopPricingBalanceConfig;
  readonly bookshopEconomy: BookshopEconomyBalanceConfig;
  readonly vendors: VendorEconomyBalanceConfig;
}

/**
 * Rekurencyjnie zamraża konfigurację balansu (ochrona przed mutacją w czasie działania gry).
 */
export function deepFreezeBalanceConfig<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreezeBalanceConfig(item);
    }
    return Object.freeze(value);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    deepFreezeBalanceConfig(record[key]);
  }
  return Object.freeze(value);
}

const RAW_DEFAULT_BALANCE_CONFIG: GameBalanceConfig = {
  books: {
    maxTraitsPerBook: 3,
    powerCurve: {
      levelBaseCurve: { kind: 'polynomial', base: 12, linear: 14, quadratic: 2 },
      traitPowerWeights: [6, 4, 3],
      specialResonanceBase: 4,
      specialResonancePerLevel: 1.5,
      multiTraitSynergyPerExtraTraitPerLevel: 1,
    },
    baseValueCurve: {
      commonCurve: { kind: 'polynomial', base: 19.5, linear: 12, quadratic: 2.5 },
      specialBookValueMultiplier: 1.55,
      specialTraitLevelMultiplierBonus: 0.06,
      specialExtraTraitMultiplierBonus: 0.16,
      minBaseValue: 1,
    },
    titles: {
      tier1MaxLevel: 3,
      tier2MaxLevel: 7,
      tier3MaxLevel: 12,
      tier4MaxLevel: 17,
      commonTitlePatterns: {
        1: [
          'Zapiski ze Snu {R}',
          'Zwykły Pamiętnik {R}',
          'Szkicownik Wędrowca {R}',
          'Zeszyt Opowieści {R}',
          'Krótka Kronika {R}',
        ],
        2: [
          'Opowieści Wędrowca {R}',
          'Dziennik Śniącego {R}',
          'Zbiór Baśni {R}',
          'Podręcznik Podróżnika {R}',
          'Almanach Snów {R}',
        ],
        3: [
          'Księga Opowieści {R}',
          'Wielki Dziennik Snu {R}',
          'Kronika Dawnych Dni {R}',
          'Antologia Wędrówek {R}',
        ],
        4: [
          'Obszerna Kronika Snów {R}',
          'Złoty Zbiór Opowieści {R}',
          'Monumentalny Almanach {R}',
        ],
        5: [
          'Wielka Księga Snów {R}',
          'Epos Śniących {R}',
          'Arcydzieło Kronikarza {R}',
        ],
      },
      defaultTitlePatterns: {
        1: ['Notatki o {motifLoc} {R}', 'Szkice z {domGen} {R}'],
        2: ['Traktat {domGen} {R}', 'Poradnik {motifGen} {R}'],
        3: ['Kronika {motifGen}{secSuf} {R}', 'Kodeks {domGen} {R}'],
        4: ['Wielki Grymuar {domGen}{secSuf} {R}', 'Kompendium {motifGen}{secSuf} {R}'],
        5: ['Arcydzieło {domGen} {R}', 'Wieczna Księga {motifGen}{secSuf} {R}'],
      },
    },
    starterPamphlet: {
      emergencyTitle: 'Zniszczona Broszura Zakładowa I',
      emergencyLevel: 1,
      emergencyBaseValue: 8,
    },
  },
  dreamSynthesis: {
    scoring: {
      minDreamScore: 30,
      victoryScoreMultiplier: 1.35,
      defeatScoreMultiplier: 0.85,
      dreamEssenceScoreRate: 0.75,
      levelGainScoreBonus: 25,
      bossDefeatedScoreBonus: 180,
      fullClearBonus: 120,
      resourceDomainWeight: 0.8,
      consumedResonanceRate: 0.2,
      echoBudgetMin: 15,
      echoBudgetActiveRate: 0.25,
      echoFallbackMultiplier: 100,
    },
    levelThresholds: {
      formulaCoefficient: 35,
      formulaExponent: 1.58,
      formulaLinear: 25,
    },
    progressionCap: {
      victoryLevelStepCap: 3,
      defeatLevelStepCap: 1,
      multiBookBonusThreshold: 3,
      multiBookLevelStepBonus: 1,
    },
    commonBooks: {
      minCount: 2,
      maxCount: 5,
      levelOffsetPerPrimaryLevel: 35,
      thirdBookScoreThreshold: 160,
      thirdBookArenaClearMin: 2,
      thirdBookArenaClearScoreMin: 110,
      fourthBookScoreThreshold: 480,
      fourthBookLevelOffsetMultiplier: 1.8,
      fourthBookVictoryScoreThreshold: 320,
      fifthBookScoreThreshold: 1100,
      fifthBookLevelOffsetMultiplier: 2.5,
      fifthBookMinArenasCleared: 4,
      secondBookVictoryMaxDrop: 1,
      secondBookDefeatDrop: 1,
      extraBookRandomDropChance: 0.35,
      extraBookRandomDropAmount: 1,
    },
    specialBooks: {
      maxPerDream: 2,
      minActiveDomainPoints: 20,
      baseChance: 0.06,
      activityScaleDivisor: 500,
      maxActivityBonus: 0.24,
      concentrationThreshold: 0.45,
      concentrationSlope: 0.2,
      bossDefeatedBonus: 0.12,
      victoryBonus: 0.06,
      consumedSpecialBonusEach: 0.04,
      maxConsumedSpecialBonus: 0.08,
      maxFirstSpecialChance: 0.55,
      secondSpecialMinScore: 1200,
      secondSpecialMinSecondDomainPts: 40,
      secondSpecialChanceScoreOffset: 1000,
      secondSpecialChanceDivisor: 8000,
      secondSpecialChanceMin: 0.04,
      secondSpecialChanceMax: 0.15,
      secondSpecialLevelDrop: 1,
    },
    traitDistribution: {
      lowTierMaxBookLevel: 4,
      lowTierOneTraitChance: 0.85,
      midTierMaxBookLevel: 11,
      midTierOneTraitChance: 0.45,
      midTierTwoTraitsCumulativeChance: 0.9,
      highTierOneTraitChance: 0.15,
      highTierTwoTraitsCumulativeChance: 0.7,
      primaryFirstTraitWeightExponent: 1.25,
      traitLevelRatios: {
        slot0: { base: 0.65, probSlope: 0.35, jitter: 0.08, min: 0.55, max: 1.0 },
        slot1: { base: 0.35, probSlope: 0.45, jitter: 0.08, min: 0.25, max: 0.85 },
        slot2: { base: 0.2, probSlope: 0.35, jitter: 0.05, min: 0.15, max: 0.65 },
      },
    },
  },
  hero: {
    progression: {
      xpToNextLevelCurve: { kind: 'linear', base: 40, perLevel: 35 },
      maxEnhancementLevel: 5,
      levelUpStatPoints: 3,
      minGrowthWeight: 0.1,
      inRunFeatEveryNLevels: null,
      inRunFeatSelectionMode: 'none',
      generator: {
        bookPowerDivisor: 8,
        bookPowerExponent: 0.5,
        minStartingLevel: 1,
        statPointsPerStartingLevel: 3,
        generatorBonusStatEveryNLevels: 4,
        domainStatBlendWeight: 0.45,
        classStatBlendWeightWithDomains: 0.55,
        classStatBlendWeightNoDomains: 0.85,
        uniformStatBlendWeightNoDomains: 0.15,
        minBlendedStatWeight: 0.05,
        candidateVarianceMinStatFloor: 3,
        classBaseScore: 1.0,
        classAffinityDomainWeight: 3.0,
        classTagOverlapWeight: 1.2,
        weaponCountThreshold3: 7,
        weaponCountThreshold2: 3,
        weaponCountLevel2SecondChance: 0.45,
        weaponWeightBase: 0.5,
        weaponPrimaryClassTagWeight: 3.0,
        weaponPrimaryDomainTagWeight: 1.2,
        weaponSecondaryDomainTagWeight: 2.5,
        weaponSecondaryClassTagWeight: 1.5,
        weaponDiversityApBonus: 1.2,
        weaponDiversityRangeBonus: 1.5,
        weaponDomainMatchBonus: 1.5,
        enhancementLevelStepDivisor: 3,
        bonusDomainMinPrimaryDomainLevel: 3,
        armorWeightBase: 0.5,
        armorPreferredWeightBonus: 3.5,
        armorDomainMatchBonus: 1.2,
        shieldWeightBase: 1.0,
        shieldDomainMatchBonus: 1.5,
        featRollBaseCount: 1,
        featRollEveryNLevels: 3,
        featRollMaxCount: 6,
        featWeightBase: 0.5,
        featClassPoolBonus: 3.0,
        featDomainTagWeight: 2.5,
        featRequiredDomainBonus: 2.0,
        firstNames: [
          'Aelira',
          'Bram',
          'Cyra',
          'Dorian',
          'Elara',
          'Fenris',
          'Galdor',
          'Hilda',
          'Iven',
          'Jora',
          'Kael',
          'Lyra',
          'Marek',
          'Nadia',
          'Orin',
          'Sera',
          'Torin',
          'Vesper',
        ],
      },
    },
    statFormulas: {
      minBaseStat: 1,
      hpBase: 30,
      hpPerLevel: 8,
      hpPerStrength: 4,
      manaBase: 10,
      manaPerLevel: 2,
      manaPerIntelligence: 3,
      movementPointsBase: 2,
      movementPointsSpeedDivisor: 3,
      baseActionPoints: 2,
      apReflexThresholds: [10, 18, 28],
      meleeAttackBonusPerStrength: 0.5,
      rangedAttackBonusPerAgility: 0.5,
      spellPowerPerIntelligence: 1.0,
      weaponSpellPowerCoeff: 0.5,
      evasionPerAgility: 0.012,
      evasionPerSpeed: 0.005,
      critChanceBase: 0.05,
      critChancePerAgility: 0.01,
      critChancePerReflex: 0.008,
      critMultiplierBase: 1.5,
      manaRegenBase: 2,
      manaRegenIntelligenceDivisor: 3,
      initiativeReflexWeight: 2,
      initiativeSpeedWeight: 1,
      derivedClamps: {
        maxHpMin: 1,
        maxManaMin: 0,
        movementPoints: { min: 0, max: 12 },
        actionPointsPerTurn: { min: 0, max: 6 },
        evasionChance: { min: 0, max: 0.75 },
        critChance: { min: 0, max: 1.0 },
        critMultiplier: { min: 1.0, max: 4.0 },
        blockChance: { min: 0, max: 0.75 },
        blockDamageReduction: { min: 0, max: 0.85 },
      },
      equipment: {
        unarmedBaseDamageMin: 2,
        unarmedBaseDamageMax: 4,
        unarmedStrengthScaling: 0.5,
        unarmedApCost: 1,
        defendNoShieldMinArmorBonus: 3,
        defendNoShieldArmorRatio: 0.5,
        firstWeaponSwitchApCost: 0,
        subsequentWeaponSwitchApCost: 1,
      },
    },
  },
  combat: {
    armorMitigationBase: 100,
    armorMitigationFactor: 4,
    attackCritChanceCap: 0.95,
    enemyCritChanceCap: 0.75,
    raiseShieldBlockChanceCap: 0.9,
    arenaClearedBonusScore: 25,
    maxAiStepsPerTurn: 8,
    enemyTelegraphApCost: 1,
    defaultTileStatusDuration: 2,
    coverLos: {
      cornerEpsilon: 0.02,
      unitProvidesCover: true,
      ignoreAttackerAdjacentHalfCover: true,
      diagonalPinchBlocksFull: true,
      minVisibleRaysToSee: 1,
      rayWeights: [1, 1, 1, 1],
      halfCoverBaseWeight: 0.65,
      halfCoverStackDecay: 0.8,
      halfCoverMinBaseWeight: 0.25,
      halfCoverMinClampedWeight: 0.1,
      coverPenaltyMultiplierMax: 2.0,
      defaultOptimalRangeRatio: 0.6,
      fallbackOptimalRangeInfinite: 4,
      defaultRangeFalloffPerTile: 0.06,
      weaponFallbackRangeFalloff: 0.05,
      minDistanceWeight: 0.35,
      maxDefenderEvasion: 0.75,
      minBaseCombatAccuracy: 0.15,
      minFinalHitChance: 0.05,
      defaultWeaponAccuracy: 0.95,
      defaultEnemyAccuracy: 0.9,
      defaultAbilityAccuracy: 0.92,
    },
  },
  terrain: {
    tiles: {
      floor: {
        walkable: true,
        coverLevel: 'none',
        blocksLos: false,
        moveCost: 1,
        defenseBonus: 0,
      },
      wall: {
        walkable: false,
        coverLevel: 'full',
        blocksLos: true,
        moveCost: null,
        defenseBonus: 0,
      },
      low_cover: {
        walkable: false,
        coverLevel: 'half',
        blocksLos: false,
        moveCost: null,
        defenseBonus: 0,
      },
      water: {
        walkable: false,
        coverLevel: 'none',
        blocksLos: false,
        moveCost: null,
        defenseBonus: 0,
      },
      brush: {
        walkable: true,
        coverLevel: 'half',
        blocksLos: false,
        moveCost: 2,
        defenseBonus: 1,
      },
      hazard: {
        walkable: true,
        coverLevel: 'none',
        blocksLos: false,
        moveCost: 2,
        defenseBonus: 0,
        onStepDamage: 4,
      },
      exit_portal: {
        walkable: true,
        coverLevel: 'none',
        blocksLos: false,
        moveCost: 1,
        defenseBonus: 0,
      },
    },
    impassableWhenIgnoringTerrain: ['wall'],
  },
  enemies: {
    hpCurve: { kind: 'linear', base: 1, perLevel: 0.14 },
    damageCurve: { kind: 'linear', base: 1, perLevel: 0.1 },
    xpCurve: { kind: 'linear', base: 1, perLevel: 0 },
    essenceCurve: { kind: 'linear', base: 1, perLevel: 0 },
    statBonusPerLevel: 0.5,
    statGrowthMultipliers: {
      speed: 0.4,
      reflex: 0.3,
      strength: 1.0,
      agility: 0.6,
      intelligence: 0.6,
    },
    armorPerLevel: 0.5,
    evasionPerLevel: 0,
    accuracyBonusPerLevel: 0,
    apBase: 2,
    apReflexThresholds: [10, 18, 28],
    mpBase: 2,
    mpSpeedDivisor: 3,
    baseCritChance: 0.05,
    baseCritMultiplier: 1.5,
    meleeAttackBonusPerStrength: 0.5,
    rangedAttackBonusPerAgility: 0.5,
    spellPowerPerIntelligence: 1.0,
    caps: {
      minStat: 1,
      maxStat: 999,
      maxHp: 9999,
      maxArmor: 200,
      maxMovementPoints: 20,
      maxActionPoints: 6,
      maxEvasion: 0.75,
      maxCritChance: 0.75,
      maxCritMultiplier: 4.0,
      maxBlockChance: 0.85,
      maxBlockDamageReduction: 0.85,
    },
    eliteModifiers: {
      hpMultiplier: 1,
      damageMultiplier: 1,
      armorBonus: 0,
      xpMultiplier: 1,
      essenceMultiplier: 1,
    },
  },
  bosses: {
    hpCurve: { kind: 'linear', base: 1, perLevel: 0.14 },
    damageCurve: { kind: 'linear', base: 1, perLevel: 0.1 },
    xpCurve: { kind: 'linear', base: 1, perLevel: 0 },
    essenceCurve: { kind: 'linear', base: 1, perLevel: 0 },
    statBonusPerLevel: 0.5,
    armorPerLevel: 0.5,
    evasionPerLevel: 0,
    summonedMinionLevelOffset: 0,
    allowMultiPhaseTransitionPerHit: false,
    phaseTelegraphDefaultDelay: 1,
  },
  arenaGen: {
    dimensionsByNodeType: {
      resource_grove: { width: 11, height: 8 },
      combat_arena: { width: 12, height: 9 },
      elite_arena: { width: 13, height: 9 },
      boss_arena: { width: 14, height: 10 },
    },
    heroStartSafeRadius: 1,
    exitPortalSafeRadius: 1,
    fallbackBiomeTerrainWeights: {
      floor: 62,
      brush: 14,
      low_cover: 11,
      wall: 7,
      water: 3,
      hazard: 3,
    },
    maxBlockedTileRatio: 0.25,
    maxHazardTileRatio: 0.1,
    corridorHorizontalBias: 0.55,
    minReachableInteriorRatio: 0.45,
    repairStripHalfHeight: 1,
    encounterBudgets: {
      resource_grove: { baseBudget: 0, perDifficulty: 2, minBudget: 2, maxEnemies: 2 },
      combat_arena: { baseBudget: 3, perDifficulty: 2, minBudget: 0, maxEnemies: 4 },
      elite_arena: { baseBudget: 5, perDifficulty: 3, minBudget: 0, maxEnemies: 5 },
    },
    minEnemyBudgetRemainder: 2,
    domainAffinitySpawnWeight: 3,
    nonAffinitySpawnWeight: 1,
    minHeroSpawnDistancePrimary: 4,
    minHeroSpawnDistanceFallback: 3,
    bossArena: {
      bossMinHeroDist: 5,
      bossPreferRightSideXRatio: 0.6,
      escortMinDifficulty: 3,
      escortCount: 1,
      escortLevelDelta: -1,
      escortMinHeroDist: 4,
    },
    interactableCountRangeByNodeType: {
      resource_grove: { min: 4, max: 6 },
      combat_arena: { min: 2, max: 4 },
      elite_arena: { min: 2, max: 3 },
      boss_arena: { min: 2, max: 3 },
    },
    interactableMinHeroDist: 2,
    interactableDomainAffinityWeight: 3,
    patrolDistanceMin: 2,
    patrolDistanceMax: 4,
    presetSelectionChanceByNodeType: {
      resource_grove: 0,
      combat_arena: 0,
      elite_arena: 0,
      boss_arena: 0,
    },
  },
  dreamMap: {
    minLayers: 5,
    maxLayers: 7,
    baseLayers: 5,
    difficultyLevelsPerExtraLayer: 4,
    midLayerWidthMin: 2,
    midLayerWidthMax: 3,
    midLayerNodeWeights: {
      combat_arena: 50,
      resource_grove: 25,
      elite_arena: 20,
      vendor_camp: 15,
    },
    eliteMinLayer: 2,
    extraBranchChance: 0.45,
    primaryBiomeNodeChance: 0.6,
    bossMatchingDomainWeight: 3,
    bossOtherDomainWeight: 1,
    bossAffordableDifficultyWeight: 1.5,
    bossHighDifficultyWeight: 0.6,
    difficultyCurve: {
      layerStepSize: 2,
      layerGainPerStep: 1,
      nodeTypeOffset: {
        combat_arena: 0,
        resource_grove: 0,
        elite_arena: 0,
        vendor_camp: 0,
        boss_arena: 1,
      },
    },
    previewEnemyCountRanges: {
      vendor_camp: { min: 0, max: 0 },
      boss_arena: { min: 1, max: 1 },
      resource_grove: { min: 1, max: 2 },
      combat_arena: { min: 2, max: 4 },
      elite_arena: { min: 3, max: 5 },
    },
  },
  bookshopPricing: {
    policyMultipliers: {
      discount: { priceMultiplier: 0.85, demandDelta: 0.16 },
      fair: { priceMultiplier: 1.0, demandDelta: 0 },
      premium: { priceMultiplier: 1.25, demandDelta: -0.14 },
    },
    beautyMultiplierPerPoint: 0.008,
    beautyMultiplierMaxBonus: 0.45,
    reputationMultiplierPerPoint: 0.001,
    reputationMultiplierMaxBonus: 0.4,
    minShelfMultiplier: 0.25,
    minAuraMultiplier: 0.5,
    minEventMultiplier: 0.4,
    minAskingPrice: 1,
    quickSellBaseValueRatio: 0.65,
    shopTierReputationThresholds: [0, 50, 150, 300, 500],
  },
  bookshopEconomy: {
    initialBookshop: {
      startingGold: 60,
      startingReputation: 0,
      startingShopTier: 1,
      startingGridWidth: 8,
      startingGridHeight: 6,
      starterShelfId: 'shelf:oak_general',
      starterShelfPos: { x: 2, y: 1 },
      starterBookCount: 2,
    },
    initialMeta: {
      maxDreamBookSlots: 2,
      heroCandidateCount: 3,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 0,
      maxStorageBooks: 12,
    },
    visitors: {
      baseVisitors: 3,
      visitorsPerShopTier: 1,
      beautyPerExtraVisitor: 15,
      reputationPerExtraVisitor: 60,
      minVisitors: 2,
      maxVisitors: 16,
      minBudgetMultiplier: 0.5,
    },
    commissions: {
      maxActiveCommissions: 3,
      minDurationDays: 1,
    },
    shopEvents: {
      minWeight: 0.1,
      defaultRequiredShopTier: 1,
    },
    customerOfferEvaluation: {
      specialWillingnessMultiplier: 1.25,
      minWillingToPayGold: 10,
      maxAskingToWillingRatio: 1.15,
      baseBuyProbability: 0.52,
      domainMatchBuyProbBonus: 0.22,
      levelRangeMatchBuyProbBonus: 0.1,
      overBudgetBuyProbPenalty: 0.18,
      specialWillingnessBuyProbBonus: 0.1,
      minBuyProbability: 0.15,
      maxBuyProbability: 0.97,
      utilityDomainMatchScore: 40,
      utilityDomainMismatchScore: 10,
      utilityLevelRangeMatchScore: 20,
      utilityLevelRangeMismatchScore: 5,
      utilityPriceWeight: 0.4,
      utilityDemandDeltaWeight: 25,
      utilitySpecialBoostScore: 30,
      specialBoostBonusReputation: 3,
    },
  },
  vendors: {
    essencePriceScalePerDifficulty: 0,
    defaultMaxOffersPerVendor: 4,
    buyItemTradeValueMultiplier: 0.9,
    buyItemMinEssencePrice: 8,
    sellItemEssenceMultiplier: 1.0,
    defaultHealHpRatio: 0.5,
    defaultRestoreManaRatio: 0.6,
  },
};

export const DEFAULT_BALANCE_CONFIG: GameBalanceConfig = deepFreezeBalanceConfig(
  RAW_DEFAULT_BALANCE_CONFIG,
);

const ALL_TILE_KINDS: readonly TileKind[] = [
  'floor',
  'wall',
  'low_cover',
  'water',
  'brush',
  'hazard',
  'exit_portal',
];

function compileTileBlueprint(bp: TilePropertyBlueprint): TilePropertyDef {
  return {
    walkable: bp.walkable,
    coverLevel: bp.coverLevel,
    blocksLos: bp.blocksLos,
    moveCost: bp.moveCost === null ? Number.POSITIVE_INFINITY : bp.moveCost,
    defenseBonus: bp.defenseBonus,
    ...(bp.onStepStatusId !== undefined ? { onStepStatusId: bp.onStepStatusId } : {}),
    ...(bp.onStepDamage !== undefined ? { onStepDamage: bp.onStepDamage } : {}),
  };
}

/**
 * Kompiluje JSON-ową konfigurację terenu na runtime'ową tabelę `TilePropertyDef` (zamieniając `null` na `Infinity`).
 */
export function compileTerrainTable(
  cfg: TerrainBalanceConfig,
): Readonly<Record<TileKind, TilePropertyDef>> {
  return {
    floor: compileTileBlueprint(cfg.tiles.floor),
    wall: compileTileBlueprint(cfg.tiles.wall),
    low_cover: compileTileBlueprint(cfg.tiles.low_cover),
    water: compileTileBlueprint(cfg.tiles.water),
    brush: compileTileBlueprint(cfg.tiles.brush),
    hazard: compileTileBlueprint(cfg.tiles.hazard),
    exit_portal: compileTileBlueprint(cfg.tiles.exit_portal),
  };
}

function pushBalanceError(
  issues: ValidationIssue[],
  code: string,
  path: string,
  message: string,
  extra?: Pick<ValidationIssue, 'registryKey' | 'sourceId'>,
): void {
  issues.push({
    severity: 'error',
    code,
    message,
    registryKey: extra?.registryKey ?? 'balance',
    ...(extra?.sourceId !== undefined ? { sourceId: extra.sourceId } : {}),
    path,
  });
}

function validateCurveField(
  issues: ValidationIssue[],
  spec: NumericCurveSpec,
  path: string,
): void {
  for (const err of validateNumericCurve(spec, path)) {
    pushBalanceError(issues, 'BALANCE_INVALID_CURVE', path, err);
  }
}

function checkUnitRatio(
  issues: ValidationIssue[],
  value: number,
  path: string,
): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    pushBalanceError(
      issues,
      'BALANCE_OUT_OF_RANGE',
      path,
      `${path} musi należeć do przedziału [0, 1] (otrzymano ${value}).`,
    );
  }
}

function checkMinMax(
  issues: ValidationIssue[],
  min: number,
  max: number,
  path: string,
): void {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    pushBalanceError(
      issues,
      'BALANCE_INVALID_RANGE',
      path,
      `${path}: wartość min (${min}) nie może być większa od max (${max}).`,
    );
  }
}

/**
 * Waliduje wszystkie sekcje `GameBalanceConfig` oraz spójność z opcjonalnymi rejestrami (w tym strażnik K-14).
 */
export function validateBalanceConfig(
  cfg: GameBalanceConfig,
  registries?: GameRegistries,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // 1. Krzywe skalowania
  validateCurveField(issues, cfg.books.powerCurve.levelBaseCurve, 'books.powerCurve.levelBaseCurve');
  validateCurveField(issues, cfg.books.baseValueCurve.commonCurve, 'books.baseValueCurve.commonCurve');
  if (cfg.dreamSynthesis.levelThresholds.overrideCurve) {
    validateCurveField(
      issues,
      cfg.dreamSynthesis.levelThresholds.overrideCurve,
      'dreamSynthesis.levelThresholds.overrideCurve',
    );
  }
  validateCurveField(issues, cfg.hero.progression.xpToNextLevelCurve, 'hero.progression.xpToNextLevelCurve');
  validateCurveField(issues, cfg.enemies.hpCurve, 'enemies.hpCurve');
  validateCurveField(issues, cfg.enemies.damageCurve, 'enemies.damageCurve');
  validateCurveField(issues, cfg.enemies.xpCurve, 'enemies.xpCurve');
  validateCurveField(issues, cfg.enemies.essenceCurve, 'enemies.essenceCurve');
  validateCurveField(issues, cfg.bosses.hpCurve, 'bosses.hpCurve');
  validateCurveField(issues, cfg.bosses.damageCurve, 'bosses.damageCurve');
  validateCurveField(issues, cfg.bosses.xpCurve, 'bosses.xpCurve');
  validateCurveField(issues, cfg.bosses.essenceCurve, 'bosses.essenceCurve');

  // 2. Książki i synteza snu
  if (cfg.books.maxTraitsPerBook < 1) {
    pushBalanceError(issues, 'BALANCE_OUT_OF_RANGE', 'books.maxTraitsPerBook', 'maxTraitsPerBook musi być >= 1.');
  }
  if (!Number.isFinite(cfg.dreamSynthesis.scoring.dreamEssenceScoreRate) || cfg.dreamSynthesis.scoring.dreamEssenceScoreRate < 0) {
    pushBalanceError(
      issues,
      'BALANCE_OUT_OF_RANGE',
      'dreamSynthesis.scoring.dreamEssenceScoreRate',
      'dreamEssenceScoreRate musi być nieujemną liczbą skończoną.',
    );
  }
  checkMinMax(
    issues,
    cfg.dreamSynthesis.commonBooks.minCount,
    cfg.dreamSynthesis.commonBooks.maxCount,
    'dreamSynthesis.commonBooks',
  );
  checkUnitRatio(issues, cfg.dreamSynthesis.specialBooks.maxFirstSpecialChance, 'dreamSynthesis.specialBooks.maxFirstSpecialChance');
  checkMinMax(
    issues,
    cfg.dreamSynthesis.specialBooks.secondSpecialChanceMin,
    cfg.dreamSynthesis.specialBooks.secondSpecialChanceMax,
    'dreamSynthesis.specialBooks.secondSpecialChance',
  );

  // 3. Walka i LOS
  if (cfg.combat.armorMitigationBase <= 0 || cfg.combat.armorMitigationFactor < 0) {
    pushBalanceError(
      issues,
      'BALANCE_OUT_OF_RANGE',
      'combat.armorMitigationBase',
      'armorMitigationBase musi być > 0, a armorMitigationFactor >= 0.',
    );
  }
  checkUnitRatio(issues, cfg.combat.attackCritChanceCap, 'combat.attackCritChanceCap');
  checkUnitRatio(issues, cfg.combat.enemyCritChanceCap, 'combat.enemyCritChanceCap');
  checkUnitRatio(issues, cfg.combat.raiseShieldBlockChanceCap, 'combat.raiseShieldBlockChanceCap');
  checkUnitRatio(issues, cfg.combat.coverLos.defaultWeaponAccuracy, 'combat.coverLos.defaultWeaponAccuracy');
  checkUnitRatio(issues, cfg.combat.coverLos.defaultEnemyAccuracy, 'combat.coverLos.defaultEnemyAccuracy');
  checkUnitRatio(issues, cfg.combat.coverLos.defaultAbilityAccuracy, 'combat.coverLos.defaultAbilityAccuracy');
  checkUnitRatio(issues, cfg.combat.coverLos.minFinalHitChance, 'combat.coverLos.minFinalHitChance');
  checkUnitRatio(issues, cfg.combat.coverLos.maxDefenderEvasion, 'combat.coverLos.maxDefenderEvasion');

  // 4. Teren
  for (const kind of ALL_TILE_KINDS) {
    const bp = cfg.terrain.tiles[kind];
    if (bp.walkable && (bp.moveCost === null || bp.moveCost <= 0)) {
      pushBalanceError(
        issues,
        'BALANCE_INVALID_TERRAIN',
        `terrain.tiles.${kind}.moveCost`,
        `Przechodni kafelek "${kind}" musi mieć dodatni koszt ruchu moveCost.`,
      );
    }
    if (registries && registries.statuses.size > 0 && bp.onStepStatusId && !registries.statuses.has(bp.onStepStatusId)) {
      pushBalanceError(
        issues,
        'BALANCE_MISSING_REF',
        `terrain.tiles.${kind}.onStepStatusId`,
        `Kafelek "${kind}" wskazuje na nieistniejący status "${bp.onStepStatusId}".`,
      );
    }
  }

  // 5. Generacja areny i mapy snu
  const arenaNodeTypes: readonly ArenaNodeType[] = [
    'resource_grove',
    'combat_arena',
    'elite_arena',
    'boss_arena',
  ];
  for (const nt of arenaNodeTypes) {
    const dims = cfg.arenaGen.dimensionsByNodeType[nt];
    if (dims.width < 5 || dims.height < 5) {
      pushBalanceError(
        issues,
        'BALANCE_OUT_OF_RANGE',
        `arenaGen.dimensionsByNodeType.${nt}`,
        `Wymiary areny "${nt}" muszą wynosić co najmniej 5×5.`,
      );
    }
    const interRange = cfg.arenaGen.interactableCountRangeByNodeType[nt];
    checkMinMax(issues, interRange.min, interRange.max, `arenaGen.interactableCountRangeByNodeType.${nt}`);
    checkUnitRatio(issues, cfg.arenaGen.presetSelectionChanceByNodeType[nt], `arenaGen.presetSelectionChanceByNodeType.${nt}`);
  }
  checkUnitRatio(issues, cfg.arenaGen.maxBlockedTileRatio, 'arenaGen.maxBlockedTileRatio');
  checkUnitRatio(issues, cfg.arenaGen.maxHazardTileRatio, 'arenaGen.maxHazardTileRatio');
  checkMinMax(issues, cfg.arenaGen.patrolDistanceMin, cfg.arenaGen.patrolDistanceMax, 'arenaGen.patrolDistance');
  checkMinMax(issues, cfg.dreamMap.minLayers, cfg.dreamMap.maxLayers, 'dreamMap.layers');
  checkMinMax(issues, cfg.dreamMap.midLayerWidthMin, cfg.dreamMap.midLayerWidthMax, 'dreamMap.midLayerWidth');

  // 6. Księgarnia i vendorzy
  const thresholds = cfg.bookshopPricing.shopTierReputationThresholds;
  for (let i = 1; i < thresholds.length; i += 1) {
    const prev = thresholds[i - 1] ?? 0;
    const cur = thresholds[i] ?? 0;
    if (cur < prev) {
      pushBalanceError(
        issues,
        'BALANCE_INVALID_RANGE',
        `bookshopPricing.shopTierReputationThresholds[${i}]`,
        'Progi reputacji dla poziomów księgarni muszą być niemalejące.',
      );
    }
  }
  checkMinMax(
    issues,
    cfg.bookshopEconomy.visitors.minVisitors,
    cfg.bookshopEconomy.visitors.maxVisitors,
    'bookshopEconomy.visitors',
  );
  checkMinMax(
    issues,
    cfg.bookshopEconomy.customerOfferEvaluation.minBuyProbability,
    cfg.bookshopEconomy.customerOfferEvaluation.maxBuyProbability,
    'bookshopEconomy.customerOfferEvaluation.buyProbability',
  );
  if (cfg.bookshopEconomy.initialBookshop.startingGridWidth < 2 || cfg.bookshopEconomy.initialBookshop.startingGridHeight < 2) {
    pushBalanceError(
      issues,
      'BALANCE_OUT_OF_RANGE',
      'bookshopEconomy.initialBookshop',
      'Początkowa siatka księgarni musi mieć co najmniej 2×2 pola.',
    );
  }

  // 7. Walidacje krzyżowe z rejestrami + strażnik K-14
  if (registries) {
    if (
      registries.shelves.size > 0 &&
      !registries.shelves.has(cfg.bookshopEconomy.initialBookshop.starterShelfId)
    ) {
      pushBalanceError(
        issues,
        'BALANCE_MISSING_REF',
        'bookshopEconomy.initialBookshop.starterShelfId',
        `Półka startowa "${cfg.bookshopEconomy.initialBookshop.starterShelfId}" nie istnieje w rejestrze shelves.`,
      );
    }

    const rate = cfg.dreamSynthesis.scoring.dreamEssenceScoreRate;
    for (const item of registries.items.getAll()) {
      const essenceScoreEquivalent = item.tradeValue * rate;
      if (essenceScoreEquivalent > item.dreamScoreValue) {
        pushBalanceError(
          issues,
          'K14_ESSENCE_ARBITRAGE',
          'dreamSynthesis.scoring.dreamEssenceScoreRate',
          `Naruszenie niezmiennika K-14 dla "${item.id}": tradeValue (${item.tradeValue}) × dreamEssenceScoreRate (${rate}) = ${essenceScoreEquivalent} > dreamScoreValue (${item.dreamScoreValue}).`,
          { registryKey: 'items', sourceId: item.id },
        );
      }
    }
  }

  return issues;
}
