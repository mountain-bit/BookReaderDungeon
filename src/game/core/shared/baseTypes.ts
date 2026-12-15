import type { GridPos } from '../grid';
import type {
  AbilityId,
  BookInstanceId,
  BossId,
  CustomerArchetypeId,
  DecorationId,
  DomainId,
  DreamItemId,
  EntityInstanceId,
  FeatId,
  HeroClassId,
  MetaUpgradeId,
  ShelfId,
  ShopEventId,
  StatusId,
  WeaponId,
  ArmorId,
  ShieldId,
} from './ids';
import type { BookLevel } from './roman';

// ===== Prymitywy RPG i Wizualizacje (bez Phasera) =====
export type StatKey = 'speed' | 'reflex' | 'strength' | 'agility' | 'intelligence';
export type BaseStats = Record<StatKey, number>;

export type WeaponSlotIndex = 0 | 1 | 2;
export type ActionPointCost = 1 | 2;
export type AbilityApCost = 0 | 1 | 2;

export type DamageType = 'physical' | 'piercing' | 'fire' | 'poison' | 'arcane' | 'nature' | 'true';
export type AttackCategory = 'melee' | 'ranged' | 'magic';
export type AttackMissReason = 'cover' | 'evaded' | 'inaccurate';
export type MoveKind = 'walk' | 'push' | 'teleport';

export type AbilityVfxKind =
  | 'projectile'
  | 'beam'
  | 'cone'
  | 'aoe_burst'
  | 'melee_strike'
  | 'ground_snare'
  | 'self_aura'
  | 'heal_pulse'
  | 'shadow_blink';

export interface AbilityVfxSpec {
  readonly kind: AbilityVfxKind;
  readonly color: number;
  readonly secondaryColor?: number;
}

export type WeaponHandedness = 'one_handed' | 'two_handed';
export type ArmorWeightClass = 'robe' | 'light' | 'medium' | 'heavy';
export type StatusPolarity = 'buff' | 'debuff' | 'neutral';

export type VisualShape =
  | 'circle'
  | 'square'
  | 'diamond'
  | 'hex'
  | 'book'
  | 'tree'
  | 'ore'
  | 'herb'
  | 'shrine'
  | 'crate'
  | 'vat'
  | 'shelf'
  | 'decor'
  | 'customer'
  | 'npc'
  | 'boss';

export type WeaponVisualArchetype =
  | 'twin_daggers'
  | 'spore_club'
  | 'herbal_staff'
  | 'claws_fangs'
  | 'bow'
  | 'tome_wand'
  | 'sword_shield'
  | 'alchemical_vial'
  | 'thorn_staff'
  | 'colossus_hammer'
  | 'wyrm_scrolls';

export type CharacterBodyStyle =
  | 'agile'
  | 'hulking'
  | 'robed'
  | 'quadruped'
  | 'armored'
  | 'boss_nature'
  | 'boss_colossus'
  | 'boss_wyrm';

export type CharacterHeadgear =
  | 'none'
  | 'hood'
  | 'mushroom_cap'
  | 'wide_hat'
  | 'ears'
  | 'feather_cap'
  | 'pointed_hood'
  | 'knight_helm'
  | 'goggles'
  | 'antler_crown'
  | 'furnace_crown'
  | 'dragon_horns';

export interface CharacterVisualSpec {
  readonly bodyStyle: CharacterBodyStyle;
  readonly headgear: CharacterHeadgear;
  readonly weaponArchetype: WeaponVisualArchetype;
  readonly secondaryColor: number;
  readonly weaponColor: number;
  readonly eyeColor?: number;
  readonly isBoss?: boolean;
}

export interface VisualSpec {
  readonly textureKey?: string;
  readonly shape: VisualShape;
  readonly primaryColor: number;
  readonly accentColor?: number;
  readonly glyph?: string;
  readonly character?: CharacterVisualSpec;
}

// ===== Książki =====
export interface BookDomainTrait {
  readonly domainId: DomainId;
  readonly level: BookLevel;
}

export type RunOutcome = 'victory' | 'defeat';

export interface BookOriginMeta {
  readonly source: 'starter' | 'dream' | 'shop_purchase' | 'reward';
  readonly dayCreated: number;
  readonly dreamSeed?: number;
  readonly dreamOutcome?: RunOutcome;
  readonly heroClassId?: HeroClassId;
  readonly bossDefeatedId?: BossId;
  readonly totalDreamScore?: number;
}

export interface BookInstance {
  readonly id: BookInstanceId;
  readonly title: string;
  readonly level: BookLevel;
  /** null = zwykła książka bez oznaczenia specjalnego; DomainId = rzadka książka domenowa */
  readonly primaryDomainId: DomainId | null;
  /** 0 wpisów = zwykła książka; 1..3 unikalnych wpisów malejąco po level = rzadka książka domenowa */
  readonly traits: readonly BookDomainTrait[];
  readonly baseValue: number;
  readonly powerScore: number;
  readonly origin: BookOriginMeta;
}

// ===== Bohater i Ekwipunek =====
export interface DerivedCombatStats {
  readonly maxHp: number;
  readonly maxMana: number;
  readonly movementPoints: number;
  readonly actionPointsPerTurn: number;
  readonly meleeAttackBonus: number;
  readonly rangedAttackBonus: number;
  readonly spellPower: number;
  readonly armorRating: number;
  readonly evasionChance: number;
  readonly critChance: number;
  readonly critMultiplier: number;
  readonly blockChance: number;
  readonly blockDamageReduction: number;
  readonly manaRegenPerTurn: number;
}

export interface WeaponInstance {
  readonly instanceId: string;
  readonly weaponId: WeaponId;
  readonly enhancementLevel: number;
  readonly bonusDomainId?: DomainId;
}

export interface ArmorInstance {
  readonly instanceId: string;
  readonly armorId: ArmorId;
  readonly enhancementLevel: number;
}

export interface ShieldInstance {
  readonly instanceId: string;
  readonly shieldId: ShieldId;
  readonly enhancementLevel: number;
}

export interface StatusInstance {
  readonly statusId: StatusId;
  readonly remainingTurns: number;
  readonly stacks: number;
  readonly sourceEntityId?: EntityInstanceId;
}

export interface HeroLoadout {
  readonly weapons: readonly [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null];
  readonly activeWeaponSlot: WeaponSlotIndex;
  readonly armor: ArmorInstance | null;
  readonly shield: ShieldInstance | null;
}

export interface HeroState {
  readonly entityId: EntityInstanceId;
  readonly name: string;
  readonly classId: HeroClassId;
  readonly level: number;
  readonly xp: number;
  readonly xpToNextLevel: number;
  readonly baseStats: BaseStats;
  readonly domainLevels: Partial<Record<DomainId, BookLevel>>;
  readonly currentHp: number;
  readonly currentMana: number;
  readonly loadout: HeroLoadout;
  readonly featIds: readonly FeatId[];
  readonly abilityIds: readonly AbilityId[];
  readonly abilityCooldowns: Partial<Record<AbilityId, number>>;
  readonly statuses: readonly StatusInstance[];
}

// ===== Zasoby Snu i Telemetria =====
export type DreamItemCategory = 'ore' | 'herb' | 'wood' | 'essence' | 'trophy' | 'relic';
export type DreamItemRarity = 'common' | 'uncommon' | 'rare';

export interface DreamInventoryItem {
  readonly itemId: DreamItemId;
  readonly quantity: number;
}

export interface ResourceBag {
  readonly items: Partial<Record<DreamItemId, number>>;
  readonly dreamEssence: number;
}

export type DreamActionCategory =
  | 'combat_kill'
  | 'boss_kill'
  | 'interactable_harvest'
  | 'ability_cast'
  | 'vendor_trade'
  | 'arena_cleared'
  | 'status_applied';

export interface DreamActionLogEntry {
  readonly seq: number;
  readonly arenaNodeId: string;
  readonly turn: number;
  readonly category: DreamActionCategory;
  readonly sourceDefId: string;
  readonly domainAffinity: Partial<Record<DomainId, number>>;
  readonly scoreValue: number;
}

export type DreamActionLog = readonly DreamActionLogEntry[];

export interface DreamRunTelemetry {
  readonly dreamSeed: number;
  readonly consumedBookIds: readonly BookInstanceId[];
  readonly consumedBookPowerTotal: number;
  readonly consumedDomainWeights: Partial<Record<DomainId, number>>;
  readonly heroClassId: HeroClassId;
  readonly heroStartingLevel: number;
  readonly heroEndingLevel: number;
  readonly arenasCleared: number;
  readonly totalArenas: number;
  readonly enemiesDefeated: number;
  readonly bossesDefeated: readonly BossId[];
  readonly turnsElapsed: number;
  readonly interactablesUsed: number;
  readonly vendorTradesCount: number;
  readonly domainPoints: Partial<Record<DomainId, number>>;
  readonly actionScoreTotal: number;
  readonly remainingResources: ResourceBag;
  readonly actionLog: DreamActionLog;
  readonly elitesDefeated?: number;
  readonly damageDealtTotal?: number;
  readonly damageTakenTotal?: number;
}

// ===== Księgarnia i Meta-Progresja =====
export type ShopDayPhase = 'prep' | 'open_summary';
export type ShopPricePolicy = 'discount' | 'fair' | 'premium';

export interface BookCommissionState {
  readonly commissionId: string;
  readonly customerArchetypeId: CustomerArchetypeId;
  readonly requiredDomainId: DomainId | null;
  readonly minBookLevel: BookLevel;
  readonly minTraitLevel: BookLevel | 0;
  readonly createdOnDay: number;
  readonly expiresOnDay: number;
  readonly rewardGold: number;
  readonly rewardReputation: number;
}

export interface BookSaleRecord {
  readonly bookId: BookInstanceId;
  readonly bookTitle: string;
  readonly bookLevel: BookLevel;
  readonly primaryDomainId: DomainId | null;
  readonly shelfInstanceId: string;
  readonly customerVisitId: string;
  readonly customerArchetypeId: CustomerArchetypeId;
  readonly goldEarned: number;
  readonly reputationEarned: number;
}

export interface ShelfInstance {
  readonly instanceId: string;
  readonly shelfId: ShelfId;
  readonly gridPos: GridPos;
  readonly slotBookIds: readonly (BookInstanceId | null)[];
}

export interface DecorationInstance {
  readonly instanceId: string;
  readonly decorationId: DecorationId;
  readonly gridPos: GridPos;
}

export interface CustomerVisitState {
  readonly visitId: string;
  readonly archetypeId: CustomerArchetypeId;
  readonly preferredDomainIds: readonly DomainId[];
  readonly minBookLevel: BookLevel;
  readonly budgetGold: number;
  readonly patienceTurns: number;
  readonly targetBookId: BookInstanceId | null;
}

export interface MetaProgressionState {
  readonly maxDreamBookSlots: number;
  readonly heroCandidateCount: number;
  readonly rerollsPerDream: number;
  readonly startingHeroBonusLevels: number;
  readonly maxStorageBooks: number;
  readonly unlockedDomainIds: readonly DomainId[];
  readonly unlockedClassIds: readonly HeroClassId[];
  readonly upgradeLevels: Partial<Record<MetaUpgradeId, number>>;
  readonly totalDreamsCompleted: number;
  readonly highestBookLevelCrafted: BookLevel;
}

export interface BookshopState {
  readonly day: number;
  readonly dayPhase: ShopDayPhase;
  readonly gold: number;
  readonly reputation: number;
  readonly shopTier: number;
  readonly shopGridWidth: number;
  readonly shopGridHeight: number;
  readonly beautyScore: number;
  readonly pricePolicy: ShopPricePolicy;
  readonly dailyEventId: ShopEventId;
  readonly storageBookIds: readonly BookInstanceId[];
  readonly shelves: readonly ShelfInstance[];
  readonly decorations: readonly DecorationInstance[];
  readonly activeCustomers: readonly CustomerVisitState[];
  readonly activeCommissions: readonly BookCommissionState[];
  readonly dailySalesLog: readonly BookSaleRecord[];
  readonly dailySalesGold: number;
  readonly dailyBooksSold: number;
  readonly dailyReputationEarned: number;
  readonly emergencyBookGrantedToday: boolean;
}

export type GamePhase =
  | 'bookshop'
  | 'dream_ritual'
  | 'dream_map'
  | 'dream_arena'
  | 'dream_vendor'
  | 'dream_summary';
