import type {
  AbilityId,
  ArenaNodeId,
  ArmorId,
  BossId,
  DomainId,
  DreamItemId,
  FeatId,
  ShieldId,
  VendorId,
  WeaponId,
} from './ids';
import type {
  DreamItemCategory,
  DreamInventoryItem,
  WeaponSlotIndex,
} from './baseTypes';

export type DreamNodeType =
  | 'combat_arena'
  | 'resource_grove'
  | 'elite_arena'
  | 'vendor_camp'
  | 'boss_arena';

export type DreamNodeStatus = 'locked' | 'available' | 'active' | 'cleared' | 'skipped';

export interface DreamMapNode {
  readonly id: ArenaNodeId;
  readonly layer: number;
  readonly slotIndex: number;
  readonly type: DreamNodeType;
  readonly seed: number;
  readonly difficultyLevel: number;
  readonly themeDomainId: DomainId;
  readonly secondaryDomainId?: DomainId;
  readonly vendorIds?: readonly VendorId[];
  readonly bossId?: BossId;
  readonly presetId?: string;
  readonly nextNodeIds: readonly ArenaNodeId[];
  readonly status: DreamNodeStatus;
  readonly previewEnemyCount?: number;
  readonly previewInteractableTags?: readonly string[];
}

export interface DreamMapState {
  readonly mapSeed: number;
  readonly dreamDifficultyLevel: number;
  readonly primaryBiomeDomainId: DomainId;
  readonly targetBossId: BossId;
  readonly totalLayers: number;
  readonly nodesById: Record<ArenaNodeId, DreamMapNode>;
  readonly layerNodeIds: readonly (readonly ArenaNodeId[])[];
  readonly startNodeIds: readonly ArenaNodeId[];
  readonly bossNodeId: ArenaNodeId;
  readonly visitedNodeIds: readonly ArenaNodeId[];
}

export interface VendorPrice {
  readonly dreamEssence?: number;
  readonly items?: readonly DreamInventoryItem[];
  readonly anyCategoryItems?: readonly {
    readonly category: DreamItemCategory;
    readonly quantity: number;
  }[];
}

export type VendorOfferEffectKind =
  | 'craft_weapon'
  | 'craft_armor'
  | 'craft_shield'
  | 'upgrade_weapon'
  | 'upgrade_armor'
  | 'upgrade_shield'
  | 'enchant_weapon_domain'
  | 'learn_ability'
  | 'learn_feat'
  | 'restore_vitals'
  | 'buy_item'
  | 'sell_item_for_essence'
  | 'custom';

export interface VendorOfferPayload {
  readonly weaponId?: WeaponId;
  readonly armorId?: ArmorId;
  readonly shieldId?: ShieldId;
  readonly enhancementDelta?: number;
  readonly targetWeaponSlot?: WeaponSlotIndex;
  readonly enchantDomainId?: DomainId;
  readonly abilityId?: AbilityId;
  readonly featId?: FeatId;
  readonly itemId?: DreamItemId;
  readonly itemQuantity?: number;
  readonly essenceGained?: number;
  readonly healHpRatio?: number;
  readonly restoreManaRatio?: number;
  readonly customTag?: string;
}

export interface VendorOffer {
  readonly offerId: string;
  readonly vendorId: VendorId;
  readonly title: string;
  readonly description: string;
  readonly effectKind: VendorOfferEffectKind;
  readonly price: VendorPrice;
  readonly purchased: boolean;
  readonly domainAffinity: Partial<Record<DomainId, number>>;
  readonly scoreValue: number;
  readonly payload: VendorOfferPayload;
}

export interface ActiveVendorState {
  readonly arenaNodeId: ArenaNodeId;
  readonly availableVendorIds: readonly VendorId[];
  readonly selectedVendorId: VendorId;
  readonly offersByVendor: Partial<Record<VendorId, readonly VendorOffer[]>>;
  readonly tradesExecuted: number;
}

export interface DreamScoreBreakdown {
  readonly actionScore: number;
  readonly milestoneBonus: number;
  readonly remainingResourceScore: number;
  readonly consumedResonanceBonus: number;
  readonly rawSubtotal: number;
  readonly outcomeMultiplier: number;
  readonly totalScore: number;
  readonly activeDomainPointsTotal?: number;
  readonly specialBookChance?: number;
  readonly effectiveDomainScores: Partial<Record<DomainId, number>>;
  readonly domainProbabilities: Partial<Record<DomainId, number>>;
}
