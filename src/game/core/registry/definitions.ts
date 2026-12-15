import type { CoverLevel, GridMap, GridPos, TileKind } from '../grid';
import type { CoverGridView, VisibilityCoverParams, VisibilityCoverReport } from '../coverLos';
import type { MoveCostEvaluation } from '../combat/movementEconomy';
import type { TargetPattern } from '../pathfinding';
import type { SeededRng } from '../rng';
import type { DomainEvent } from '../shared/domainEvents';
import type {
  AbilityApCost,
  AbilityId,
  AbilityVfxSpec,
  ActionPointCost,
  AiBehaviorId,
  AiPlan,
  ArenaInteractableState,
  ArmorId,
  ArmorWeightClass,
  AttackCategory,
  BaseStats,
  BookInstance,
  BookInstanceId,
  BookLevel,
  BookshopState,
  BossId,
  CustomerArchetypeId,
  CustomerVisitState,
  DamageType,
  DecorationId,
  DecorationInstance,
  DerivedCombatStats,
  DomainId,
  DreamItemCategory,
  DreamItemId,
  DreamItemRarity,
  DreamInventoryItem,
  DreamRunTelemetry,
  EnemyId,
  EnemyIntent,
  EnemyInstanceState,
  EntityInstanceId,
  FeatId,
  HeroClassId,
  HeroState,
  InteractableId,
  MetaProgressionState,
  MetaUpgradeId,
  ResourceBag,
  ShelfId,
  ShelfInstance,
  ShieldId,
  ShopEventId,
  StatKey,
  StatusId,
  StatusInstance,
  StatusPolarity,
  TelegraphZone,
  VendorId,
  VendorOffer,
  VisualSpec,
  WeaponHandedness,
  WeaponId,
  WeaponInstance,
  WeaponSlotIndex,
} from '../shared/types';
import type { ContentRegistry, RegistryEntry } from './ContentRegistry';

// ===== Hooki i Modyfikatory RPG =====
export type DerivedStatKey = keyof DerivedCombatStats;
export type ModifierOp = 'flat' | 'percent' | 'min_floor' | 'max_cap';

export interface StatModifier {
  readonly sourceId: string;
  readonly target: StatKey | DerivedStatKey;
  readonly op: ModifierOp;
  readonly value: number;
  readonly priority?: number;
}

export interface ProviderFlags {
  readonly allowShieldWithTwoHanded?: boolean;
  readonly freeWeaponSwitch?: boolean;
  readonly ignoreHeavyArmorMovementPenalty?: boolean;
  readonly canBlockMagic?: boolean;
  readonly preventsAction?: boolean;
  readonly preventsMovement?: boolean;
}

export type CombatEffect =
  | { readonly type: 'deal_damage'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly damageType: DamageType; readonly sourceId: string; readonly ignoreArmor?: boolean }
  | { readonly type: 'heal_hp'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly sourceId: string }
  | { readonly type: 'restore_mana'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly sourceId: string }
  | { readonly type: 'spend_mana'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly sourceId: string }
  | { readonly type: 'grant_ap'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly sourceId: string }
  | { readonly type: 'grant_mp'; readonly targetEntityId: EntityInstanceId; readonly amount: number; readonly sourceId: string }
  | { readonly type: 'apply_status'; readonly targetEntityId: EntityInstanceId; readonly statusId: StatusId; readonly durationTurns: number; readonly stacks?: number; readonly sourceEntityId?: EntityInstanceId }
  | { readonly type: 'remove_status'; readonly targetEntityId: EntityInstanceId; readonly statusId: StatusId; readonly stacksToRemove?: number }
  | { readonly type: 'dispel_statuses'; readonly targetEntityId: EntityInstanceId; readonly polarity: StatusPolarity; readonly maxCount: number }
  | { readonly type: 'push_entity'; readonly targetEntityId: EntityInstanceId; readonly fromPos: GridPos; readonly distance: number; readonly collisionDamage?: number }
  | { readonly type: 'teleport_entity'; readonly targetEntityId: EntityInstanceId; readonly targetPos: GridPos }
  | { readonly type: 'modify_cooldown'; readonly targetEntityId: EntityInstanceId; readonly abilityId: AbilityId | 'all'; readonly deltaTurns: number }
  | { readonly type: 'bonus_harvest_yield'; readonly bonusQuantity: number; readonly domainBonusPoints?: Partial<Record<DomainId, number>>; readonly sourceId: string }
  | { readonly type: 'log_message'; readonly text: string; readonly category: 'combat' | 'status' | 'ability' | 'feat' };

export interface CombatActorSnapshot {
  readonly entityId: EntityInstanceId;
  readonly isHero: boolean;
  readonly pos: GridPos;
  readonly level: number;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly maxMana?: number;
  readonly currentMana?: number;
  readonly baseStats: BaseStats;
  readonly derived: DerivedCombatStats;
  readonly statuses: readonly StatusInstance[];
}

export interface CombatBoardView {
  readonly grid: GridMap;
  readonly turn: number;
  readonly hero: CombatActorSnapshot;
  readonly enemies: readonly CombatActorSnapshot[];
  isWalkableAndEmpty(pos: GridPos): boolean;
  hasLineOfSight(from: GridPos, to: GridPos): boolean;
  evaluateCover?(from: GridPos, to: GridPos, params?: VisibilityCoverParams): VisibilityCoverReport;
}

export interface StatCalcContext {
  readonly hero: HeroState;
  readonly registries: HeroRegistries;
  readonly sourceMeta?: { readonly stacks?: number; readonly remainingTurns?: number };
  readonly rawDerived?: DerivedCombatStats;
}

export interface WeaponCostContext {
  readonly hero: HeroState;
  readonly weapon: WeaponInstance;
  readonly weaponDef: WeaponDefinition;
  readonly registries: HeroRegistries;
}

export interface TurnHookContext {
  readonly actor: CombatActorSnapshot;
  readonly board: CombatBoardView;
  readonly rng: SeededRng;
  readonly sourceMeta?: { readonly stacks?: number; readonly remainingTurns?: number };
}

export interface AttackDraft {
  bonusAccuracy: number;
  bonusCritChance: number;
  bonusCritMultiplier: number;
  ignoreArmorFlat: number;
  ignoreArmorRatio: number;
  unavoidable: boolean;
  unblockable: boolean;
  ignoresHalfCover: boolean;
  ignoresUnitCover: boolean;
  coverPenaltyMultiplier: number;
  optimalRangeBonus: number;
  bypassCoverCheck: boolean;
  cancelReason?: string;
}

export interface DamageDraft {
  flatBonus: number;
  multiplier: number;
  armorPenetrationFlat: number;
  armorPenetrationRatio: number;
  damageType: DamageType;
  lifestealRatio: number;
}

export interface IncomingDamageDraft {
  flatReduction: number;
  multiplier: number;
  damageAbsorbedByMana: number;
  wasBlocked: boolean;
  blockDamageReduction: number;
}

export interface AttackHookContext {
  readonly attacker: CombatActorSnapshot;
  readonly target: CombatActorSnapshot;
  readonly weapon?: WeaponInstance;
  readonly weaponDef?: WeaponDefinition;
  readonly abilityId?: AbilityId;
  readonly board: CombatBoardView;
  readonly rng: SeededRng;
}

export interface DamageHookContext extends AttackHookContext {
  readonly baseDamage: number;
}

export interface AfterHitHookContext extends AttackHookContext {
  readonly damageDealt: number;
  readonly wasCrit: boolean;
  readonly wasBlocked: boolean;
}

export interface TakeDamageHookContext {
  readonly defender: CombatActorSnapshot;
  readonly attacker: CombatActorSnapshot;
  readonly incomingDamage: number;
  readonly damageType: DamageType;
  readonly attackCategory: AttackCategory;
  readonly board: CombatBoardView;
  readonly rng: SeededRng;
}

export interface KillHookContext {
  readonly killer: CombatActorSnapshot;
  readonly victim: CombatActorSnapshot;
  readonly weaponDef?: WeaponDefinition;
  readonly board: CombatBoardView;
}

export interface WeaponSwitchHookContext {
  readonly hero: CombatActorSnapshot;
  readonly previousSlot: WeaponSlotIndex;
  readonly nextSlot: WeaponSlotIndex;
  readonly newWeapon: WeaponInstance | null;
  readonly board: CombatBoardView;
  readonly isFirstSwitchThisTurn: boolean;
}

export interface InteractHookContext {
  readonly hero: CombatActorSnapshot;
  readonly interactable: ArenaInteractableState;
  readonly interactableDef: InteractableDefinition;
  readonly board: CombatBoardView;
}

export interface CombatHookProvider {
  readonly staticModifiers?: readonly StatModifier[];
  readonly flags?: ProviderFlags;
  modifyBaseStats?(ctx: StatCalcContext, add: (mod: StatModifier) => void): void;
  modifyDerivedStats?(ctx: StatCalcContext, effectiveBase: BaseStats, add: (mod: StatModifier) => void): void;
  modifyWeaponApCost?(ctx: WeaponCostContext, currentApCost: ActionPointCost): AbilityApCost;
  onTurnStart?(ctx: TurnHookContext): readonly CombatEffect[];
  onTurnEnd?(ctx: TurnHookContext): readonly CombatEffect[];
  onBeforeAttack?(ctx: AttackHookContext, draft: AttackDraft): readonly CombatEffect[];
  onCalculateDamage?(ctx: DamageHookContext, draft: DamageDraft): readonly CombatEffect[];
  onAfterHit?(ctx: AfterHitHookContext): readonly CombatEffect[];
  onTakeDamage?(ctx: TakeDamageHookContext, draft: IncomingDamageDraft): readonly CombatEffect[];
  onKill?(ctx: KillHookContext): readonly CombatEffect[];
  onWeaponSwitch?(ctx: WeaponSwitchHookContext): readonly CombatEffect[];
  onInteract?(ctx: InteractHookContext): readonly CombatEffect[];
}

// ===== 1. Domeny i Książki =====
export interface BookTitleTemplate {
  readonly domainGenitive: string;
  readonly motifsGenitive: readonly string[];
  readonly motifsLocative: readonly string[];
  readonly secondarySuffixes: readonly string[];
  readonly customPatternsByTier?: Partial<Record<1 | 2 | 3 | 4 | 5, readonly string[]>>;
}

export interface DomainUnlockTier {
  readonly minLevel: BookLevel;
  readonly title: string;
  readonly description: string;
  readonly abilityIds?: readonly AbilityId[];
  readonly featIds?: readonly FeatId[];
  readonly flatStatBonuses?: Partial<Record<StatKey, number>>;
  readonly derivedBonuses?: Partial<
    Pick<
      DerivedCombatStats,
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

export interface DomainDefinition extends RegistryEntry<DomainId, GameRegistries> {
  readonly description: string;
  readonly colorHex: string;
  readonly iconKey: string;
  readonly statWeights: Partial<Record<StatKey, number>>;
  readonly preferredClassTags: readonly string[];
  readonly preferredWeaponTags: readonly string[];
  readonly preferredArmorTags: readonly string[];
  readonly preferredShieldTags: readonly string[];
  readonly preferredFeatTags: readonly string[];
  readonly unlockTiers: readonly DomainUnlockTier[];
  readonly actionCategoryWeights: Partial<Record<string, number>>;
  readonly preferredSourceTags: readonly string[];
  readonly biomeTerrainWeights?: Partial<Record<TileKind, number>>;
  readonly titleTemplate: BookTitleTemplate;
  computeBonusDreamPoints?(telemetry: DreamRunTelemetry, registries: GameRegistries): number;
}

// ===== 2–9. Bohater, Ekwipunek, Featy, Umiejętności, Statusy =====
export interface HeroClassDefinition extends RegistryEntry<HeroClassId, GameRegistries>, CombatHookProvider {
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
}

export interface WeaponDefinition extends RegistryEntry<WeaponId, GameRegistries>, CombatHookProvider {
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
}

export interface ArmorDefinition extends RegistryEntry<ArmorId, GameRegistries>, CombatHookProvider {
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
}

export interface ShieldDefinition extends RegistryEntry<ShieldId, GameRegistries>, CombatHookProvider {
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
  onRaiseShield?(ctx: TurnHookContext): readonly CombatEffect[];
}

export interface DreamItemDefinition extends RegistryEntry<DreamItemId, GameRegistries> {
  readonly description: string;
  readonly iconKey: string;
  readonly category: DreamItemCategory;
  readonly rarity: DreamItemRarity;
  readonly dreamScoreValue: number;
  readonly domainAffinity: Partial<Record<DomainId, number>>;
  readonly tradeValue: number;
}

export interface FeatRequirements {
  readonly minLevel?: number;
  readonly requiredClassIds?: readonly HeroClassId[];
  readonly requiredDomainId?: DomainId;
  readonly minDomainLevel?: BookLevel;
  readonly minStats?: Partial<BaseStats>;
  readonly requiredFeatIds?: readonly FeatId[];
}

export interface FeatDefinition extends RegistryEntry<FeatId, GameRegistries>, CombatHookProvider {
  readonly description: string;
  readonly iconKey: string;
  readonly source: 'general' | 'class' | 'domain';
  readonly requirements?: FeatRequirements;
  customRequirement?(hero: HeroState, registries: HeroRegistries): boolean;
}

export type AbilityTargeting =
  | { readonly kind: 'self' }
  | { readonly kind: 'single_enemy'; readonly minRange: number; readonly maxRange: number; readonly requiresLos: boolean }
  | { readonly kind: 'single_tile'; readonly minRange: number; readonly maxRange: number; readonly requiresLos: boolean; readonly requireEmpty?: boolean; readonly requireWalkable?: boolean }
  | { readonly kind: 'aoe_radius'; readonly minRange: number; readonly maxRange: number; readonly radius: number; readonly requiresLos: boolean; readonly includeSelf?: boolean }
  | { readonly kind: 'line'; readonly range: number; readonly stopAtWall: boolean }
  | { readonly kind: 'cone'; readonly range: number; readonly spread: 'narrow' | 'wide' };

export interface AbilityCheckContext {
  readonly caster: CombatActorSnapshot;
  readonly targetPos: GridPos;
  readonly board: CombatBoardView;
  readonly remainingAp: number;
  readonly registries: HeroRegistries;
  readonly coverView?: CoverGridView;
}

export interface AbilityExecutionContext extends AbilityCheckContext {
  readonly affectedTargets: readonly CombatActorSnapshot[];
  readonly affectedTiles: readonly GridPos[];
  readonly rng: SeededRng;
}

export interface AbilityExecutionResult {
  readonly effects: readonly CombatEffect[];
  readonly domainAffinity?: Partial<Record<DomainId, number>>;
  readonly telemetryScore?: number;
}

export interface AbilityDefinition extends RegistryEntry<AbilityId, GameRegistries> {
  readonly description: string;
  readonly iconKey: string;
  readonly source: 'class' | 'domain' | 'weapon';
  readonly domainId?: DomainId;
  readonly apCost: AbilityApCost;
  readonly manaCost: number;
  readonly cooldownTurns: number;
  readonly targeting: AbilityTargeting;
  readonly baseAccuracy?: number;
  readonly optimalRange?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly bypassCoverCheck?: boolean;
  readonly unavoidable?: boolean;
  readonly vfx?: AbilityVfxSpec;
  canUse?(ctx: AbilityCheckContext): { readonly ok: true } | { readonly ok: false; readonly reason: string };
  execute(ctx: AbilityExecutionContext): AbilityExecutionResult;
}

export type StatusStackPolicy = 'refresh' | 'stack_intensity' | 'stack_duration' | 'independent';
export type StatusTiming = 'turn_start' | 'turn_end' | 'none';

export interface StatusTickContext extends TurnHookContext {
  readonly status: StatusInstance;
}

export interface StatusDefinition extends RegistryEntry<StatusId, GameRegistries>, CombatHookProvider {
  readonly description: string;
  readonly iconKey: string;
  readonly color: string;
  readonly polarity: StatusPolarity;
  readonly stackPolicy: StatusStackPolicy;
  readonly maxStacks: number;
  readonly tickTiming: StatusTiming;
  readonly decrementTiming: 'turn_start' | 'turn_end';
  readonly persistsBetweenArenas?: boolean;
  onTick?(ctx: StatusTickContext): readonly CombatEffect[];
}

// ===== 10–12. Przeciwnicy, AI, Bossowie =====
export interface LootDropEntry {
  readonly itemId: DreamItemId;
  readonly minQty: number;
  readonly maxQty: number;
  readonly chance: number;
}

export interface EnemyDefinitionBase<TId extends EnemyId | BossId = EnemyId>
  extends RegistryEntry<TId, GameRegistries>,
  CombatHookProvider {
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
  readonly weaponProfileId?: string;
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
}

export type EnemyDefinition = EnemyDefinitionBase<EnemyId>;

export interface AiContext {
  readonly self: EnemyInstanceState;
  readonly selfDef: EnemyDefinitionBase<EnemyId | BossId>;
  readonly selfDerived: DerivedCombatStats;
  readonly availableAbilityIds: readonly AbilityId[];
  readonly effectiveAiParams?: Readonly<Record<string, number>>;
  readonly preventsMovement: boolean;
  readonly hero: HeroState;
  readonly heroPos: GridPos;
  readonly grid: GridMap;
  readonly allEnemies: readonly EnemyInstanceState[];
  readonly activeTelegraphs: readonly TelegraphZone[];
  readonly turn: number;
  readonly rng: SeededRng;
  canSeeHero(aggroRange: number): boolean;
  evaluateShotFrom(fromPos: GridPos, targetPos: GridPos): VisibilityCoverReport;
  evaluateDefenseAt(pos: GridPos, threatPos: GridPos): VisibilityCoverReport;
  getAbilityApCost(abilityId: AbilityId): AbilityApCost;
  canCastAbilityAt?(abilityId: AbilityId, targetPos: GridPos): boolean;
  getAbilityMeta?(abilityId: AbilityId): AbilityDefinition | undefined;
  evaluateMoveFrom(
    fromPos: GridPos,
    targetPos: GridPos,
    remainingAp: number,
    remainingMpBank?: number,
  ): MoveCostEvaluation;
  findApproachStep(targetPos: GridPos, maxMp: number, fromPos?: GridPos): GridPos | null;
  findOptimalRangeTile(
    minDist: number,
    maxDist: number,
    requireLos: boolean,
    preferCover: boolean,
    maxMpOverride?: number,
    fromPos?: GridPos,
  ): GridPos | null;
  findFlankTile(maxMpOverride?: number, fromPos?: GridPos): GridPos | null;
  findWoundedAlly(maxRange: number, hpRatioThreshold: number): EnemyInstanceState | null;
  findBestTelegraphTiles(pattern: TargetPattern, preferredCenter: GridPos): GridPos[];
  computePatrolStep(): { readonly targetPos: GridPos | null; readonly nextMemory: EnemyInstanceState['aiMemory'] };
}

export interface AiParamSchemaField {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

export interface AiBehaviorDefinition extends RegistryEntry<AiBehaviorId, GameRegistries> {
  readonly description: string;
  readonly defaultParams: Readonly<Record<string, number>>;
  readonly paramSchema?: readonly AiParamSchemaField[];
  readonly usesPatrolWaypoints?: boolean;
  decideTurn(ctx: AiContext): AiPlan;
  previewIntent?(ctx: AiContext): EnemyIntent;
}

export interface BossPhaseCheckContext {
  readonly boss: EnemyInstanceState;
  readonly turn: number;
  readonly hpRatio: number;
  readonly grid: GridMap;
  readonly heroPos: GridPos;
  readonly allEnemies?: readonly EnemyInstanceState[];
}

export interface BossPhaseEnterContext extends BossPhaseCheckContext {
  readonly rng: SeededRng;
  readonly nextUid: () => string;
}

export interface BossPhaseTransitionResult {
  readonly mutatedTiles?: readonly { readonly pos: GridPos; readonly newTile: TileKind }[];
  readonly summonedEnemies?: readonly {
    readonly enemyId: EnemyId;
    readonly pos: GridPos;
    readonly levelOffset?: number;
  }[];
  readonly addedTelegraphs?: readonly (Omit<TelegraphZone, 'id' | 'sourceEntityId' | 'triggersOnTurn'> & {
    readonly delayTurns?: number;
  })[];
  readonly appliedSelfStatuses?: readonly StatusInstance[];
  readonly cleanseNegativeStatuses?: boolean;
  readonly narrativeLog: string;
}

export interface BossPhaseDefinition {
  readonly phaseIndex: number;
  readonly title: string;
  readonly trigger: (ctx: BossPhaseCheckContext) => boolean;
  readonly aiBehaviorId: AiBehaviorId;
  readonly aiParamsOverride?: Readonly<Record<string, number>>;
  readonly unlockedAbilityIds?: readonly AbilityId[];
  readonly statBonuses?: Partial<Pick<DerivedCombatStats, 'movementPoints' | 'armorRating' | 'evasionChance'>>;
  readonly damageMultiplier?: number;
  readonly phaseHooks?: CombatHookProvider;
  readonly onPhaseEnter: (ctx: BossPhaseEnterContext) => BossPhaseTransitionResult;
}

export interface BossDefinition extends EnemyDefinitionBase<BossId> {
  readonly phases: readonly BossPhaseDefinition[];
  readonly clearsMinionsOnDeath: boolean;
  readonly guaranteedDomainPoints: Partial<Record<DomainId, number>>;
  readonly guaranteedLoot: readonly DreamInventoryItem[];
  readonly bossScoreValue: number;
}

// ===== 13–14. Obiekty Interaktywne i Vendorzy NPC =====
export interface InteractableContext {
  readonly grid: GridMap;
  readonly heroPos: GridPos;
  readonly interactable: ArenaInteractableState;
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly difficultyLevel: number;
  readonly isArenaCleared: boolean;
}

export interface InteractableCheckResult {
  readonly allowed: boolean;
  readonly reason?: string;
  readonly effectiveApCost: number;
}

export interface InteractableEffectResult {
  readonly updatedInteractable: ArenaInteractableState;
  readonly removeFromArena?: boolean;
  readonly tileChanges?: readonly { readonly pos: GridPos; readonly newTile: TileKind }[];
  readonly itemsGained?: readonly DreamInventoryItem[];
  readonly itemsConsumed?: readonly DreamInventoryItem[];
  readonly dreamEssenceGained?: number;
  readonly healHp?: number;
  readonly restoreMana?: number;
  readonly spendMana?: number;
  readonly statusesAppliedToHero?: readonly StatusInstance[];
  readonly domainRewards: Partial<Record<DomainId, number>>;
  readonly scoreValue: number;
  readonly logMessage: string;
  readonly floatingText?: { readonly text: string; readonly color: string };
}

export interface InteractableDefinition extends RegistryEntry<InteractableId, GameRegistries> {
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
  canInteract(ctx: InteractableContext): InteractableCheckResult;
  executeInteract(ctx: InteractableContext): InteractableEffectResult;
}

export interface VendorContext {
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly difficultyLevel: number;
  readonly themeDomainId: DomainId;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextUid: () => string;
}

export interface VendorExecutionResult {
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly domainEvents: readonly DomainEvent[];
  readonly logMessage: string;
  readonly telemetryDomainAffinity: Partial<Record<DomainId, number>>;
  readonly telemetryScoreValue: number;
}

export interface VendorDefinition extends RegistryEntry<VendorId, GameRegistries> {
  readonly title: string;
  readonly description: string;
  readonly portraitKey: string;
  readonly greeting: string;
  readonly primaryDomainId: DomainId;
  generateOffers(ctx: VendorContext): readonly VendorOffer[];
  canExecuteOffer(
    ctx: VendorContext,
    offer: VendorOffer,
    targetWeaponSlot?: WeaponSlotIndex,
  ): { readonly ok: boolean; readonly reason?: string };
  executeOffer(
    ctx: VendorContext,
    offer: VendorOffer,
    targetWeaponSlot?: WeaponSlotIndex,
  ): VendorExecutionResult;
}

// ===== 15–19. Księgarnia (Półki, Dekoracje, Klienci, Ulepszenia, Wydarzenia) =====
export interface BookPriceBreakdown {
  readonly baseValue: number;
  readonly shelfMultiplier: number;
  readonly auraMultiplier: number;
  readonly beautyMultiplier: number;
  readonly reputationMultiplier: number;
  readonly policyMultiplier: number;
  readonly eventMultiplier: number;
  readonly finalAskingPrice: number;
  readonly totalDemandDelta: number;
  readonly appliedSynergies: readonly string[];
}

export interface ShelfBookBonus {
  readonly priceMultiplier: number;
  readonly demandBonus: number;
  readonly reputationBonus: number;
  readonly appliedSynergies: readonly string[];
}

export interface ShelfPlacementContext {
  readonly book: BookInstance;
  readonly shelf: ShelfInstance;
  readonly bookshop: BookshopState;
  readonly registries: GameRegistries;
}

export interface ShelfDefinition extends RegistryEntry<ShelfId, GameRegistries> {
  readonly description: string;
  readonly slotCapacity: number;
  readonly preferredDomains: readonly DomainId[];
  readonly basePriceMultiplier: number;
  readonly baseDemandBonus: number;
  readonly domainMatchPriceMultiplier: number;
  readonly domainMatchDemandBonus: number;
  readonly purchaseCost: number;
  readonly requiredShopTier: number;
  evaluateBookPlacement(ctx: ShelfPlacementContext): ShelfBookBonus;
  onBookSold?(ctx: {
    readonly book: BookInstance;
    readonly shelf: ShelfInstance;
    readonly goldEarned: number;
  }): { readonly bonusReputation?: number; readonly bonusGold?: number };
}

export interface ShelfAuraBonus {
  readonly priceMultiplierDelta: number;
  readonly demandBonusDelta: number;
  readonly reputationPerSaleDelta: number;
  readonly sourceLabel: string;
}

export interface CustomerFlowModifier {
  readonly extraVisitors?: number;
  readonly archetypeWeightMultipliers?: Partial<Record<CustomerArchetypeId, number>>;
  readonly budgetMultiplierDelta?: number;
  readonly patienceBonus?: number;
}

export interface DecorationDefinition extends RegistryEntry<DecorationId, GameRegistries> {
  readonly description: string;
  readonly beautyContribution: number;
  readonly auraRadius: number;
  readonly purchaseCost: number;
  readonly requiredShopTier: number;
  readonly maxCount?: number;
  computeShelfAura?(ctx: {
    readonly decoration: DecorationInstance;
    readonly shelf: ShelfInstance;
    readonly book: BookInstance;
    readonly distance: number;
  }): ShelfAuraBonus | null;
  modifyCustomerFlow?(ctx: {
    readonly bookshop: BookshopState;
    readonly decoration: DecorationInstance;
  }): CustomerFlowModifier;
  onDayEnd?(ctx: {
    readonly bookshop: BookshopState;
    readonly decoration: DecorationInstance;
    readonly booksById: Readonly<Record<BookInstanceId, BookInstance>>;
  }): { readonly bonusReputation?: number; readonly bonusGold?: number };
}

export interface CustomerOfferDecision {
  readonly interested: boolean;
  readonly utilityScore: number;
  readonly buyProbability: number;
  readonly maxWillingToPay: number;
  readonly effectiveOfferPrice: number;
  readonly bonusReputation: number;
  readonly reasonTag: string;
}

export interface BookCommissionDraft {
  readonly requiredDomainId: DomainId | null;
  readonly minBookLevel: BookLevel;
  readonly minTraitLevel: BookLevel | 0;
  readonly durationDays: number;
  readonly rewardGold: number;
  readonly rewardReputation: number;
}

export interface CustomerArchetypeDefinition extends RegistryEntry<CustomerArchetypeId, GameRegistries> {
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
  rollVisitProfile(ctx: {
    readonly rng: SeededRng;
    readonly bookshop: BookshopState;
    readonly meta: MetaProgressionState;
    readonly budgetMultiplierBonus: number;
    readonly patienceBonus: number;
  }): Omit<CustomerVisitState, 'visitId' | 'targetBookId'>;
  evaluateBookOffer(ctx: {
    readonly visit: CustomerVisitState;
    readonly book: BookInstance;
    readonly shelf: ShelfInstance;
    readonly shelfDef: ShelfDefinition;
    readonly priceBreakdown: BookPriceBreakdown;
    readonly bookshop: BookshopState;
  }): CustomerOfferDecision;
  generateCommission?(ctx: {
    readonly rng: SeededRng;
    readonly bookshop: BookshopState;
    readonly meta: MetaProgressionState;
  }): BookCommissionDraft | null;
}

export interface MetaUpgradeDefinition extends RegistryEntry<MetaUpgradeId, GameRegistries> {
  readonly description: string;
  readonly maxLevel: number;
  readonly requiredShopTier?: number;
  readonly prerequisiteUpgrade?: { readonly upgradeId: MetaUpgradeId; readonly minLevel: number };
  getCost(nextLevel: number): number;
  getEffectSummary(level: number): string;
  applyToMeta(meta: MetaProgressionState, level: number): MetaProgressionState;
  applyToBookshop?(bookshop: BookshopState, level: number): BookshopState;
}

export interface ShopEventDefinition extends RegistryEntry<ShopEventId, GameRegistries> {
  readonly description: string;
  readonly weight: number;
  readonly minDay: number;
  readonly requiredShopTier?: number;
  canOccur?(ctx: { readonly bookshop: BookshopState; readonly meta: MetaProgressionState }): boolean;
  modifyCustomerFlow?(ctx: { readonly bookshop: BookshopState }): CustomerFlowModifier;
  modifyPricing?(ctx: { readonly book: BookInstance; readonly bookshop: BookshopState }): {
    readonly priceMultiplier: number;
    readonly demandBonus: number;
  };
  onDayEnd?(ctx: { readonly bookshop: BookshopState }): {
    readonly bonusReputation?: number;
    readonly bonusGold?: number;
  };
}

// ===== Kontenery Rejestrów =====
export interface HeroRegistries {
  readonly domains: ContentRegistry<DomainDefinition, DomainId>;
  readonly classes: ContentRegistry<HeroClassDefinition, HeroClassId>;
  readonly weapons: ContentRegistry<WeaponDefinition, WeaponId>;
  readonly armors: ContentRegistry<ArmorDefinition, ArmorId>;
  readonly shields: ContentRegistry<ShieldDefinition, ShieldId>;
  readonly feats: ContentRegistry<FeatDefinition, FeatId>;
  readonly abilities: ContentRegistry<AbilityDefinition, AbilityId>;
  readonly statuses: ContentRegistry<StatusDefinition, StatusId>;
}

export interface GameRegistries extends HeroRegistries {
  readonly items: ContentRegistry<DreamItemDefinition, DreamItemId>;
  readonly enemies: ContentRegistry<EnemyDefinition, EnemyId>;
  readonly aiBehaviors: ContentRegistry<AiBehaviorDefinition, AiBehaviorId>;
  readonly bosses: ContentRegistry<BossDefinition, BossId>;
  readonly interactables: ContentRegistry<InteractableDefinition, InteractableId>;
  readonly vendors: ContentRegistry<VendorDefinition, VendorId>;
  readonly shelves: ContentRegistry<ShelfDefinition, ShelfId>;
  readonly decorations: ContentRegistry<DecorationDefinition, DecorationId>;
  readonly upgrades: ContentRegistry<MetaUpgradeDefinition, MetaUpgradeId>;
  readonly customers: ContentRegistry<CustomerArchetypeDefinition, CustomerArchetypeId>;
  readonly shopEvents: ContentRegistry<ShopEventDefinition, ShopEventId>;
}
