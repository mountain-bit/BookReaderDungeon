import type { GridPos } from '../grid';
import type { ShelfId, ShopPricePolicy } from '../shared/types';

export interface PolicyPricingModifierConfig {
  readonly priceMultiplier: number;
  readonly demandDelta: number;
}

export interface BookshopPricingBalanceConfig {
  readonly policyMultipliers: Readonly<Record<ShopPricePolicy, PolicyPricingModifierConfig>>;
  readonly beautyMultiplierPerPoint: number;
  readonly beautyMultiplierMaxBonus: number;
  readonly reputationMultiplierPerPoint: number;
  readonly reputationMultiplierMaxBonus: number;
  readonly minShelfMultiplier: number;
  readonly minAuraMultiplier: number;
  readonly minEventMultiplier: number;
  readonly minAskingPrice: number;
  readonly quickSellBaseValueRatio: number;
  readonly shopTierReputationThresholds: readonly number[];
}

export interface CustomerOfferEvaluationBalanceConfig {
  readonly specialWillingnessMultiplier: number;
  readonly minWillingToPayGold: number;
  readonly maxAskingToWillingRatio: number;
  readonly baseBuyProbability: number;
  readonly domainMatchBuyProbBonus: number;
  readonly levelRangeMatchBuyProbBonus: number;
  readonly overBudgetBuyProbPenalty: number;
  readonly specialWillingnessBuyProbBonus: number;
  readonly minBuyProbability: number;
  readonly maxBuyProbability: number;
  readonly utilityDomainMatchScore: number;
  readonly utilityDomainMismatchScore: number;
  readonly utilityLevelRangeMatchScore: number;
  readonly utilityLevelRangeMismatchScore: number;
  readonly utilityPriceWeight: number;
  readonly utilityDemandDeltaWeight: number;
  readonly utilitySpecialBoostScore: number;
  readonly specialBoostBonusReputation: number;
}

export interface BookshopEconomyBalanceConfig {
  readonly initialBookshop: {
    readonly startingGold: number;
    readonly startingReputation: number;
    readonly startingShopTier: number;
    readonly startingGridWidth: number;
    readonly startingGridHeight: number;
    readonly starterShelfId: ShelfId;
    readonly starterShelfPos: GridPos;
    readonly starterBookCount: number;
  };
  readonly initialMeta: {
    readonly maxDreamBookSlots: number;
    readonly heroCandidateCount: number;
    readonly rerollsPerDream: number;
    readonly startingHeroBonusLevels: number;
    readonly maxStorageBooks: number;
  };
  readonly visitors: {
    readonly baseVisitors: number;
    readonly visitorsPerShopTier: number;
    readonly beautyPerExtraVisitor: number;
    readonly reputationPerExtraVisitor: number;
    readonly minVisitors: number;
    readonly maxVisitors: number;
    readonly minBudgetMultiplier: number;
  };
  readonly commissions: {
    readonly maxActiveCommissions: number;
    readonly minDurationDays: number;
  };
  readonly shopEvents: {
    readonly minWeight: number;
    readonly defaultRequiredShopTier: number;
  };
  readonly customerOfferEvaluation: CustomerOfferEvaluationBalanceConfig;
}

export interface VendorEconomyBalanceConfig {
  readonly essencePriceScalePerDifficulty: number;
  readonly defaultMaxOffersPerVendor: number;
  readonly buyItemTradeValueMultiplier: number;
  readonly buyItemMinEssencePrice: number;
  readonly sellItemEssenceMultiplier: number;
  readonly defaultHealHpRatio: number;
  readonly defaultRestoreManaRatio: number;
}
