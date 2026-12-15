import type { GameBalanceConfig } from '../balance/balanceConfig';
import type { CoverLevel, GridPos, TileKind } from '../grid';
import type { TargetPattern } from '../pathfinding';
import type {
  AiParamSchemaField,
  BookTitleTemplate,
  DerivedStatKey,
  FeatRequirements,
  LootDropEntry,
  StatusStackPolicy,
  StatusTiming,
} from '../registry/definitions';
import type {
  AbilityApCost,
  AbilityId,
  AbilityVfxSpec,
  ActionPointCost,
  AiBehaviorId,
  ArmorId,
  ArmorWeightClass,
  AttackCategory,
  BaseStats,
  BookDomainTrait,
  BookLevel,
  BossId,
  CustomerArchetypeId,
  DamageType,
  DecorationId,
  DomainId,
  DreamInventoryItem,
  DreamItemCategory,
  DreamItemId,
  DreamItemRarity,
  DreamNodeType,
  EnemyId,
  FeatId,
  HeroClassId,
  InteractableId,
  MetaUpgradeId,
  ShelfId,
  ShieldId,
  ShopEventId,
  StatKey,
  StatusId,
  StatusInstance,
  StatusPolarity,
  VendorId,
  VendorOfferEffectKind,
  VendorOfferPayload,
  VendorPrice,
  VisualSpec,
  WeaponHandedness,
  WeaponId,
} from '../shared/types';
import type {
  CombatHookBlueprint,
  EffectTemplate,
  HookRuleBlueprint,
} from './dsl/combatHooks';
import type { ConditionExpr } from './dsl/condition';
import type { FormulaValue } from './dsl/formula';

export type { RegistryKey } from './validationTypes';

export const CONTENT_PACK_SCHEMA_VERSION = 1 as const;

export interface ContentPackManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly author?: string;
  readonly description?: string;
}

export interface BlueprintBase<TId extends string = string> {
  readonly id: TId;
  readonly name: string;
  readonly tags?: readonly string[];
  readonly visual?: VisualSpec;
}

export interface DomainUnlockTierBlueprint {
  readonly minLevel: BookLevel;
  readonly title: string;
  readonly description: string;
  readonly abilityIds?: readonly AbilityId[];
  readonly featIds?: readonly FeatId[];
  readonly flatStatBonuses?: Partial<Record<StatKey, number>>;
  readonly derivedBonuses?: Partial<
    Pick<
      Record<DerivedStatKey, number>,
      | 'maxHp'
      | 'maxMana'
      | 'movementPoints'
      | 'armorRating'
      | 'evasionChance'
      | 'critChance'
      | 'critMultiplier'
      | 'manaRegenPerTurn'
      | 'spellPower'
    >
  >;
}

export interface DomainBlueprint extends BlueprintBase<DomainId> {
  readonly description: string;
  readonly colorHex: string;
  readonly iconKey: string;
  readonly statWeights: Partial<Record<StatKey, number>>;
  readonly preferredClassTags: readonly string[];
  readonly preferredWeaponTags: readonly string[];
  readonly preferredArmorTags: readonly string[];
  readonly preferredShieldTags: readonly string[];
  readonly preferredFeatTags: readonly string[];
  readonly unlockTiers: readonly DomainUnlockTierBlueprint[];
  readonly actionCategoryWeights: Partial<Record<string, number>>;
  readonly preferredSourceTags: readonly string[];
  readonly biomeTerrainWeights?: Partial<Record<TileKind, number>>;
  readonly titleTemplate: BookTitleTemplate;
  readonly customHandlerId?: string;
}

export interface HeroClassBlueprint extends BlueprintBase<HeroClassId> {
  readonly description: string;
  readonly iconKey: string;
  readonly startingStats: BaseStats;
  readonly statGrowthWeights: BaseStats;
  readonly affinityDomains: readonly DomainId[];
  readonly preferredWeaponTags: readonly string[];
  readonly preferredArmorWeights: readonly ArmorWeightClass[];
  readonly prefersShield: boolean;
  readonly startingAbilityIds: readonly AbilityId[];
  readonly abilityMilestones: readonly { readonly minLevel: number; readonly abilityId: AbilityId }[];
  readonly classFeatPoolIds: readonly FeatId[];
  readonly passiveName: string;
  readonly passiveDescription: string;
  readonly hooks?: CombatHookBlueprint;
}

export interface WeaponBlueprint extends BlueprintBase<WeaponId> {
  readonly description: string;
  readonly attackCategory: AttackCategory;
  readonly damageType: DamageType;
  readonly handedness: WeaponHandedness;
  readonly apCost: ActionPointCost;
  readonly manaCost: number;
  readonly baseDamageMin: number;
  readonly baseDamageMax: number;
  readonly scaling: Partial<Record<StatKey, number>>;
  readonly minRange: number;
  readonly maxRange: number;
  readonly requiresLineOfSight: boolean;
  readonly baseAccuracy?: number;
  readonly optimalRange?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly bypassCoverCheck?: boolean;
  readonly armorPenetrationRatio?: number;
  readonly critChanceBonus?: number;
  readonly critMultiplierBonus?: number;
  readonly enhancementScaling: number;
  readonly passiveScope?: 'active_only' | 'equipped_any_slot';
  readonly grantedAbilityId?: AbilityId;
  readonly domainId?: DomainId;
  readonly tier: 1 | 2 | 3 | 4 | 5;
  readonly minHeroLevel: number;
  readonly iconKey: string;
  readonly hooks?: CombatHookBlueprint;
}

export interface ArmorBlueprint extends BlueprintBase<ArmorId> {
  readonly description: string;
  readonly weightClass: ArmorWeightClass;
  readonly armorRating: number;
  readonly armorPerEnhancement: number;
  readonly maxHpBonus: number;
  readonly maxManaBonus: number;
  readonly movementPenalty: number;
  readonly evasionModifier: number;
  readonly domainId?: DomainId;
  readonly tier: 1 | 2 | 3 | 4 | 5;
  readonly minHeroLevel: number;
  readonly iconKey: string;
  readonly hooks?: CombatHookBlueprint;
}

export interface ShieldBlueprint extends BlueprintBase<ShieldId> {
  readonly description: string;
  readonly armorRating: number;
  readonly armorPerEnhancement: number;
  readonly blockChance: number;
  readonly blockChancePerEnhancement: number;
  readonly blockDamageReduction: number;
  readonly raiseShieldBonusBlock: number;
  readonly raiseShieldBonusArmor: number;
  readonly domainId?: DomainId;
  readonly tier: 1 | 2 | 3 | 4 | 5;
  readonly minHeroLevel: number;
  readonly iconKey: string;
  readonly hooks?: CombatHookBlueprint;
  readonly onRaiseShield?: readonly HookRuleBlueprint[];
}

export interface DreamItemBlueprint extends BlueprintBase<DreamItemId> {
  readonly description: string;
  readonly iconKey: string;
  readonly category: DreamItemCategory;
  readonly rarity: DreamItemRarity;
  readonly dreamScoreValue: number;
  readonly domainAffinity: Partial<Record<DomainId, number>>;
  readonly tradeValue: number;
}

export interface FeatBlueprint extends BlueprintBase<FeatId> {
  readonly description: string;
  readonly iconKey: string;
  readonly source: 'general' | 'class' | 'domain';
  readonly requirements?: FeatRequirements;
  readonly hooks?: CombatHookBlueprint;
  readonly customHandlerId?: string;
}

export type AbilityTargetingBlueprint =
  | { readonly kind: 'self' }
  | { readonly kind: 'single_enemy'; readonly minRange: number; readonly maxRange: number; readonly requiresLos: boolean }
  | {
      readonly kind: 'single_tile';
      readonly minRange: number;
      readonly maxRange: number;
      readonly requiresLos: boolean;
      readonly requireEmpty?: boolean;
      readonly requireWalkable?: boolean;
    }
  | {
      readonly kind: 'aoe_radius';
      readonly minRange: number;
      readonly maxRange: number;
      readonly radius: number;
      readonly requiresLos: boolean;
      readonly includeSelf?: boolean;
    }
  | { readonly kind: 'line'; readonly range: number; readonly stopAtWall: boolean }
  | { readonly kind: 'cone'; readonly range: number; readonly spread: 'narrow' | 'wide' };

export interface AbilityAppliedStatusBlueprint {
  readonly statusId: StatusId;
  readonly durationTurns: FormulaValue;
  readonly stacks?: FormulaValue;
  readonly target?: 'target' | 'self';
}

export interface AbilityBlueprint extends BlueprintBase<AbilityId> {
  readonly description: string;
  readonly iconKey: string;
  readonly source: 'class' | 'domain' | 'weapon';
  readonly domainId?: DomainId;
  readonly apCost: AbilityApCost;
  readonly manaCost: number;
  readonly cooldownTurns: number;
  readonly targeting: AbilityTargetingBlueprint;
  readonly baseAccuracy?: number;
  readonly optimalRange?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly bypassCoverCheck?: boolean;
  readonly unavoidable?: boolean;
  readonly vfx?: AbilityVfxSpec;
  readonly damageFormula?: FormulaValue;
  readonly damageType?: DamageType;
  readonly healFormula?: FormulaValue;
  readonly appliedStatuses?: readonly AbilityAppliedStatusBlueprint[];
  readonly dispelPolarity?: StatusPolarity;
  readonly dispelMaxCount?: number;
  readonly grantAp?: number;
  readonly domainAffinity?: Partial<Record<DomainId, number>>;
  readonly telemetryScore?: number;
  readonly effects?: readonly EffectTemplate[];
  readonly customHandlerId?: string;
}

export interface StatusBlueprint extends BlueprintBase<StatusId> {
  readonly description: string;
  readonly iconKey: string;
  readonly color: string;
  readonly polarity: StatusPolarity;
  readonly stackPolicy: StatusStackPolicy;
  readonly maxStacks: number;
  readonly tickTiming: StatusTiming;
  readonly decrementTiming: 'turn_start' | 'turn_end';
  readonly persistsBetweenArenas?: boolean;
  readonly hooks?: CombatHookBlueprint;
  readonly onTickEffects?: readonly EffectTemplate[];
}

export interface EnemyBlueprintBase<TId extends EnemyId | BossId = EnemyId>
  extends BlueprintBase<TId> {
  readonly description: string;
  readonly textureKey: string;
  readonly weaponLabel: string;
  readonly baseStats: BaseStats;
  readonly baseHp: number;
  readonly baseArmor: number;
  readonly baseEvasion: number;
  readonly attackCategory: AttackCategory;
  readonly damageType: DamageType;
  readonly attackRange: number;
  readonly requiresLos: boolean;
  readonly baseAccuracy?: number;
  readonly optimalRange?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly bypassCoverCheck?: boolean;
  readonly unavoidable?: boolean;
  readonly unblockable?: boolean;
  readonly armorPenetrationRatio?: number;
  readonly critChanceBonus?: number;
  readonly critMultiplierBonus?: number;
  readonly damageMin: number;
  readonly damageMax: number;
  readonly aiBehaviorId: AiBehaviorId;
  readonly aiParams?: Readonly<Record<string, number>>;
  readonly abilityIds: readonly AbilityId[];
  readonly xpReward: number;
  readonly scoreValue: number;
  readonly domainAffinities: readonly DomainId[];
  readonly domainAffinity: Partial<Record<DomainId, number>>;
  readonly threatCost: number;
  readonly minDifficulty: number;
  readonly ignoreTerrainCost?: boolean;
  readonly lootTable: readonly LootDropEntry[];
  readonly essenceMin: number;
  readonly essenceMax: number;
  readonly weaponProfileId?: string;
  readonly hooks?: CombatHookBlueprint;
}

export type EnemyBlueprint = EnemyBlueprintBase<EnemyId>;

export interface AiActionStepBlueprint {
  readonly when?: ConditionExpr;
  readonly action:
    | 'move_approach'
    | 'move_optimal_range'
    | 'move_flank'
    | 'move_patrol'
    | 'basic_attack'
    | 'cast_ability'
    | 'telegraph'
    | 'wait';
  readonly abilityId?: AbilityId;
  readonly targetMode?: 'hero' | 'wounded_ally' | 'self' | 'optimal_tile' | 'flank_tile';
  readonly preferCover?: boolean;
  readonly minDist?: number;
  readonly maxDist?: number;
  readonly requireLos?: boolean;
  readonly telegraphLabel?: string;
  readonly telegraphPattern?: TargetPattern;
  readonly telegraphDamageMin?: number;
  readonly telegraphDamageMax?: number;
  readonly telegraphDamageType?: DamageType;
  readonly telegraphDelayTurns?: number;
  readonly telegraphStatusId?: StatusId;
  readonly telegraphStatusDuration?: number;
  readonly telegraphStatusStacks?: number;
  readonly onlyOnce?: boolean;
}

export interface AiBehaviorBlueprint extends BlueprintBase<AiBehaviorId> {
  readonly description: string;
  readonly defaultParams: Readonly<Record<string, number>>;
  readonly paramSchema?: readonly AiParamSchemaField[];
  readonly usesPatrolWaypoints?: boolean;
  readonly preferredAbilityIds?: readonly AbilityId[];
  readonly steps?: readonly AiActionStepBlueprint[];
  readonly customHandlerId?: string;
}

export interface BossPhaseTelegraphBlueprint {
  readonly label: string;
  readonly tileOffsets: readonly GridPos[];
  readonly damageMin: number;
  readonly damageMax: number;
  readonly damageType: DamageType;
  readonly delayTurns?: number;
  readonly statusId?: StatusId;
  readonly statusDuration?: number;
  readonly statusStacks?: number;
  readonly affectEnemies?: boolean;
  readonly sourceAbilityId?: AbilityId;
}

export interface BossPhaseEnterBlueprint {
  readonly mutatedTiles?: readonly { readonly pos: GridPos; readonly newTile: TileKind }[];
  readonly summonedEnemies?: readonly {
    readonly enemyId: EnemyId;
    readonly pos: GridPos;
    readonly levelOffset?: number;
  }[];
  readonly addedTelegraphs?: readonly BossPhaseTelegraphBlueprint[];
  readonly appliedSelfStatuses?: readonly StatusInstance[];
  readonly cleanseNegativeStatuses?: boolean;
  readonly narrativeLog: string;
}

export interface BossPhaseBlueprint {
  readonly phaseIndex: number;
  readonly title: string;
  readonly triggerHpRatioLte?: number;
  readonly triggerTurnGte?: number;
  readonly triggerMinionsAliveLte?: number;
  readonly aiBehaviorId: AiBehaviorId;
  readonly aiParamsOverride?: Readonly<Record<string, number>>;
  readonly unlockedAbilityIds?: readonly AbilityId[];
  readonly statBonuses?: {
    readonly movementPoints?: number;
    readonly armorRating?: number;
    readonly evasionChance?: number;
  };
  readonly damageMultiplier?: number;
  readonly phaseHooks?: CombatHookBlueprint;
  readonly onPhaseEnter: BossPhaseEnterBlueprint;
}

export interface BossBlueprint extends EnemyBlueprintBase<BossId> {
  readonly phases: readonly BossPhaseBlueprint[];
  readonly clearsMinionsOnDeath: boolean;
  readonly guaranteedDomainPoints: Partial<Record<DomainId, number>>;
  readonly guaranteedLoot: readonly DreamInventoryItem[];
  readonly bossScoreValue: number;
}

export interface InteractableBlueprint extends BlueprintBase<InteractableId> {
  readonly description: string;
  readonly textureKey: string;
  readonly depletedTextureKey?: string;
  readonly depletedVisual?: VisualSpec;
  readonly keepCoverWhenDepleted?: boolean;
  readonly apCost: AbilityApCost;
  readonly maxUses: number;
  readonly blocksMovement: boolean;
  readonly coverLevel: CoverLevel;
  readonly removeOnDeplete: boolean;
  readonly interactionRange: number;
  readonly spawnWeight: number;
  readonly domainAffinities: readonly DomainId[];
  readonly domainRewards: Partial<Record<DomainId, number>>;
  readonly scoreValue: number;
  readonly requireCombatCleared?: boolean;
  readonly requireNotCleared?: boolean;
  readonly guaranteedItems?: readonly DreamInventoryItem[];
  readonly bonusItems?: readonly LootDropEntry[];
  readonly itemsConsumed?: readonly DreamInventoryItem[];
  readonly statusesAppliedToHero?: readonly StatusInstance[];
  readonly dreamEssenceGained?: number;
  readonly healHp?: number;
  readonly restoreMana?: number;
  readonly spendMana?: number;
  readonly floatingText?: { readonly text: string; readonly color: string };
  readonly changeSelfTileTo?: TileKind;
  readonly customHandlerId?: string;
}

export interface VendorOfferTemplateBlueprint {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly effectKind: VendorOfferEffectKind;
  readonly price: VendorPrice;
  readonly payload: VendorOfferPayload;
  readonly domainAffinity?: Partial<Record<DomainId, number>>;
  readonly scoreValue?: number;
  readonly minDifficulty?: number;
  readonly maxDifficulty?: number;
}

export interface VendorBlueprint extends BlueprintBase<VendorId> {
  readonly title: string;
  readonly description: string;
  readonly portraitKey: string;
  readonly greeting: string;
  readonly primaryDomainId: DomainId;
  readonly offers?: readonly VendorOfferTemplateBlueprint[];
  readonly customHandlerId?: string;
}

export interface ShelfBlueprint extends BlueprintBase<ShelfId> {
  readonly description: string;
  readonly slotCapacity: number;
  readonly preferredDomains: readonly DomainId[];
  readonly basePriceMultiplier: number;
  readonly baseDemandBonus: number;
  readonly domainMatchPriceMultiplier: number;
  readonly domainMatchDemandBonus: number;
  readonly domainMatchSpecialPriceMultiplier?: number;
  readonly domainMatchSpecialDemandBonus?: number;
  readonly onSaleReputationBonus?: number;
  readonly onSaleGoldBonus?: number;
  readonly purchaseCost: number;
  readonly requiredShopTier: number;
  readonly customHandlerId?: string;
}

export interface DecorationBlueprint extends BlueprintBase<DecorationId> {
  readonly description: string;
  readonly beautyContribution: number;
  readonly auraRadius: number;
  readonly purchaseCost: number;
  readonly requiredShopTier: number;
  readonly maxCount?: number;
  readonly preferredDomains?: readonly DomainId[];
  readonly favoredCustomerIds?: readonly CustomerArchetypeId[];
  readonly auraPriceMultiplierDelta?: number;
  readonly auraDemandBonusDelta?: number;
  readonly auraReputationPerSaleDelta?: number;
  readonly auraDomainMatchOnly?: boolean;
  readonly auraSourceLabel?: string;
  readonly flowExtraVisitors?: number;
  readonly flowBudgetMultiplierDelta?: number;
  readonly flowPatienceBonus?: number;
  readonly archetypeWeightMultipliers?: Partial<Record<CustomerArchetypeId, number>>;
  readonly onDayEndBonusGoldPerShelfFormula?: FormulaValue;
  readonly onDayEndBonusReputation?: number;
  readonly customHandlerId?: string;
}

export interface MetaUpgradeBlueprint extends BlueprintBase<MetaUpgradeId> {
  readonly description: string;
  readonly maxLevel: number;
  readonly requiredShopTier?: number;
  readonly prerequisiteUpgrade?: { readonly upgradeId: MetaUpgradeId; readonly minLevel: number };
  readonly baseCost?: number;
  readonly costStep?: number;
  readonly costMultiplier?: number;
  readonly costFormula?: FormulaValue;
  readonly effectSummaryTemplate?: string;
  readonly metaBonuses?: {
    readonly maxDreamBookSlotsBase?: number;
    readonly maxDreamBookSlotsPerLevel?: number;
    readonly heroCandidateCountBase?: number;
    readonly heroCandidateCountPerLevel?: number;
    readonly rerollsPerDreamBase?: number;
    readonly rerollsPerDreamPerLevel?: number;
    readonly startingHeroBonusLevelsBase?: number;
    readonly startingHeroBonusLevelsPerLevel?: number;
    readonly maxStorageBooksBase?: number;
    readonly maxStorageBooksPerLevel?: number;
  };
  readonly bookshopBonuses?: {
    readonly shopGridWidthDeltaPerLevel?: number;
    readonly shopGridHeightDeltaPerLevel?: number;
  };
  readonly customHandlerId?: string;
}

export interface CustomerArchetypeBlueprint extends BlueprintBase<CustomerArchetypeId> {
  readonly description: string;
  readonly preferredDomains: readonly DomainId[];
  readonly spawnWeight: number;
  readonly requiredReputation: number;
  readonly requiredShopTier: number;
  readonly preferredLevelRange: { readonly min: BookLevel; readonly max: BookLevel };
  readonly budgetMultiplier: number;
  readonly basePatienceTurns: number;
  readonly commissionChance: number;
  readonly reputationOnSale: number;
  readonly prefersSpecialBooks?: boolean;
  readonly specialWillingnessBoost?: boolean;
  readonly domainMatchBuyProbBonus?: number;
  readonly levelRangeMatchBuyProbBonus?: number;
  readonly budgetGoldMin?: number;
  readonly budgetGoldMax?: number;
  readonly commissionDurationDays?: number;
  readonly commissionRewardGoldMultiplier?: number;
  readonly commissionRewardReputationBonus?: number;
  readonly customHandlerId?: string;
}

export interface ShopEventBlueprint extends BlueprintBase<ShopEventId> {
  readonly description: string;
  readonly weight: number;
  readonly minDay: number;
  readonly requiredShopTier?: number;
  readonly requiresStorageBooksMin?: number;
  readonly affectedDomains?: readonly DomainId[];
  readonly favoredCustomerIds?: readonly CustomerArchetypeId[];
  readonly flowExtraVisitors?: number;
  readonly flowBudgetMultiplierDelta?: number;
  readonly flowPatienceBonus?: number;
  readonly archetypeWeightMultipliers?: Partial<Record<CustomerArchetypeId, number>>;
  readonly pricingMultiplier?: number;
  readonly pricingDomainMatchMultiplier?: number;
  readonly pricingDemandBonus?: number;
  readonly onDayEndBonusGold?: number;
  readonly onDayEndBonusReputation?: number;
  readonly customHandlerId?: string;
}

// ===== Biblioteki pomocnicze (4) =====
export interface BookPresetBlueprint {
  readonly id: string;
  readonly name: string;
  readonly level: BookLevel;
  readonly traits: readonly BookDomainTrait[];
  readonly titleOverride?: string;
  readonly baseValueOverride?: number;
}

export interface EnemyWeaponProfileBlueprint {
  readonly id: string;
  readonly name: string;
  readonly weaponLabel: string;
  readonly attackCategory: AttackCategory;
  readonly damageType: DamageType;
  readonly attackRange: number;
  readonly requiresLos: boolean;
  readonly baseAccuracy?: number;
  readonly optimalRange?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly bypassCoverCheck?: boolean;
  readonly unavoidable?: boolean;
  readonly unblockable?: boolean;
  readonly armorPenetrationRatio?: number;
  readonly critChanceBonus?: number;
  readonly critMultiplierBonus?: number;
  readonly damageMin: number;
  readonly damageMax: number;
  readonly hooks?: CombatHookBlueprint;
}

export interface ArenaPresetBlueprint {
  readonly id: string;
  readonly name: string;
  readonly nodeType: Exclude<DreamNodeType, 'vendor_camp'>;
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly TileKind[];
  readonly heroStartPos: GridPos;
  readonly exitPortalPos: GridPos;
  readonly enemies?: readonly {
    readonly definitionKind: 'enemy' | 'boss';
    readonly definitionId: EnemyId | BossId;
    readonly pos: GridPos;
  }[];
  readonly interactables?: readonly {
    readonly interactableId: InteractableId;
    readonly pos: GridPos;
  }[];
}

export interface HeroBuildPresetBlueprint {
  readonly id: string;
  readonly name: string;
  readonly classId: HeroClassId;
  readonly level: number;
  readonly domainLevels?: Partial<Record<DomainId, BookLevel>>;
  readonly weaponIds?: readonly WeaponId[];
  readonly armorId?: ArmorId;
  readonly shieldId?: ShieldId;
  readonly featIds?: readonly FeatId[];
  readonly abilityIds?: readonly AbilityId[];
}

export interface ContentPackLibraries {
  readonly bookPresets: readonly BookPresetBlueprint[];
  readonly enemyWeaponProfiles: readonly EnemyWeaponProfileBlueprint[];
  readonly arenaPresets: readonly ArenaPresetBlueprint[];
  readonly heroBuildPresets: readonly HeroBuildPresetBlueprint[];
}

export interface ContentPack {
  readonly schemaVersion: typeof CONTENT_PACK_SCHEMA_VERSION;
  readonly manifest: ContentPackManifest;
  readonly balanceOverrides?: Partial<GameBalanceConfig>;
  readonly domains: readonly DomainBlueprint[];
  readonly classes: readonly HeroClassBlueprint[];
  readonly weapons: readonly WeaponBlueprint[];
  readonly armors: readonly ArmorBlueprint[];
  readonly shields: readonly ShieldBlueprint[];
  readonly items: readonly DreamItemBlueprint[];
  readonly feats: readonly FeatBlueprint[];
  readonly abilities: readonly AbilityBlueprint[];
  readonly statuses: readonly StatusBlueprint[];
  readonly enemies: readonly EnemyBlueprint[];
  readonly aiBehaviors: readonly AiBehaviorBlueprint[];
  readonly bosses: readonly BossBlueprint[];
  readonly interactables: readonly InteractableBlueprint[];
  readonly vendors: readonly VendorBlueprint[];
  readonly shelves: readonly ShelfBlueprint[];
  readonly decorations: readonly DecorationBlueprint[];
  readonly upgrades: readonly MetaUpgradeBlueprint[];
  readonly customers: readonly CustomerArchetypeBlueprint[];
  readonly shopEvents: readonly ShopEventBlueprint[];
  readonly libraries: ContentPackLibraries;
}

/**
 * Tworzy pusty, poprawny strukturalnie `ContentPack` gotowy do wypełnienia lub edycji.
 */
export function createEmptyContentPack(
  manifestOverrides: Partial<ContentPackManifest> = {},
): ContentPack {
  return {
    schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
    manifest: {
      id: manifestOverrides.id ?? 'pack:custom',
      name: manifestOverrides.name ?? 'Custom Content Pack',
      version: manifestOverrides.version ?? '1.0.0',
      ...(manifestOverrides.author !== undefined ? { author: manifestOverrides.author } : {}),
      ...(manifestOverrides.description !== undefined
        ? { description: manifestOverrides.description }
        : {}),
    },
    domains: [],
    classes: [],
    weapons: [],
    armors: [],
    shields: [],
    items: [],
    feats: [],
    abilities: [],
    statuses: [],
    enemies: [],
    aiBehaviors: [],
    bosses: [],
    interactables: [],
    vendors: [],
    shelves: [],
    decorations: [],
    upgrades: [],
    customers: [],
    shopEvents: [],
    libraries: {
      bookPresets: [],
      enemyWeaponProfiles: [],
      arenaPresets: [],
      heroBuildPresets: [],
    },
  };
}
