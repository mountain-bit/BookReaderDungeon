import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import { manhattanDistance } from '../grid';
import type { BookPriceBreakdown } from '../registry/definitions';
import type { GameRegistries } from '../registry/GameRegistries';
import type {
  BookInstance,
  BookshopState,
  ShelfInstance,
  ShopPricePolicy,
} from '../shared/types';

export const POLICY_MULTIPLIERS: Readonly<
  Record<ShopPricePolicy, { readonly priceMultiplier: number; readonly demandDelta: number }>
> = DEFAULT_BALANCE_CONFIG.bookshopPricing.policyMultipliers;

/**
 * Sumuje punkty piękna wszystkich dekoracji ustawionych w księgarni.
 */
export function recalculateBeautyScore(
  bookshop: Pick<BookshopState, 'decorations'>,
  registries: Pick<GameRegistries, 'decorations'>,
): number {
  let total = 0;
  for (const decor of bookshop.decorations) {
    const def = registries.decorations.tryGet(decor.decorationId);
    if (def) {
      total += def.beautyContribution;
    }
  }
  return Math.max(0, Math.round(total));
}

/**
 * Wylicza poziom prestiżu (Shop Tier) na podstawie reputacji księgarni oraz progów w konfiguracji balansu.
 */
export function computeShopTier(
  reputation: number,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const thresholds = balance.bookshopPricing.shopTierReputationThresholds;
  let tier = 1;
  for (let i = 0; i < thresholds.length; i += 1) {
    const threshold = thresholds[i];
    if (threshold !== undefined && reputation >= threshold) {
      tier = i + 1;
    }
  }
  return tier;
}

/**
 * Wylicza pełne rozbicie ceny i delta popytu dla książki wyłożonej na konkretnej półce.
 */
export function evaluateShelfBookPrice(
  book: BookInstance,
  shelf: ShelfInstance,
  bookshop: BookshopState,
  registries: Pick<GameRegistries, 'shelves' | 'decorations' | 'shopEvents' | 'domains'>,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): BookPriceBreakdown {
  const pricingCfg = balance.bookshopPricing;
  const shelfDef = registries.shelves.get(shelf.shelfId);
  const shelfBonus = shelfDef.evaluateBookPlacement({
    book,
    shelf,
    bookshop,
    registries: registries as GameRegistries,
  });

  const synergies = [...shelfBonus.appliedSynergies];
  let auraPriceDelta = 0;
  let auraDemandDelta = 0;

  for (const decor of bookshop.decorations) {
    const decorDef = registries.decorations.tryGet(decor.decorationId);
    if (!decorDef?.computeShelfAura) continue;
    const distance = manhattanDistance(decor.gridPos, shelf.gridPos);
    if (distance > decorDef.auraRadius) continue;
    const aura = decorDef.computeShelfAura({
      decoration: decor,
      shelf,
      book,
      distance,
    });
    if (!aura) continue;
    auraPriceDelta += aura.priceMultiplierDelta;
    auraDemandDelta += aura.demandBonusDelta;
    if (aura.sourceLabel) {
      synergies.push(aura.sourceLabel);
    }
  }

  const shelfMultiplier = Math.max(pricingCfg.minShelfMultiplier, shelfBonus.priceMultiplier);
  const auraMultiplier = Math.max(pricingCfg.minAuraMultiplier, 1 + auraPriceDelta);
  const beautyMultiplier = Number(
    (
      1 +
      Math.min(
        pricingCfg.beautyMultiplierMaxBonus,
        Math.max(0, bookshop.beautyScore) * pricingCfg.beautyMultiplierPerPoint,
      )
    ).toFixed(4),
  );
  const reputationMultiplier = Number(
    (
      1 +
      Math.min(
        pricingCfg.reputationMultiplierMaxBonus,
        Math.max(0, bookshop.reputation) * pricingCfg.reputationMultiplierPerPoint,
      )
    ).toFixed(4),
  );

  const policy = pricingCfg.policyMultipliers[bookshop.pricePolicy];
  const policyMultiplier = policy.priceMultiplier;

  const eventDef = registries.shopEvents.tryGet(bookshop.dailyEventId);
  const eventMod = eventDef?.modifyPricing?.({ book, bookshop });
  const eventMultiplier = eventMod
    ? Math.max(pricingCfg.minEventMultiplier, eventMod.priceMultiplier)
    : 1.0;
  const eventDemand = eventMod ? eventMod.demandBonus : 0;

  const finalAskingPrice = Math.max(
    pricingCfg.minAskingPrice,
    Math.round(
      book.baseValue *
        shelfMultiplier *
        auraMultiplier *
        beautyMultiplier *
        reputationMultiplier *
        policyMultiplier *
        eventMultiplier,
    ),
  );

  const totalDemandDelta = Number(
    (shelfBonus.demandBonus + auraDemandDelta + policy.demandDelta + eventDemand).toFixed(4),
  );

  return {
    baseValue: book.baseValue,
    shelfMultiplier,
    auraMultiplier,
    beautyMultiplier,
    reputationMultiplier,
    policyMultiplier,
    eventMultiplier,
    finalAskingPrice,
    totalDemandDelta,
    appliedSynergies: synergies,
  };
}

/**
 * Sumuje bonus reputacji za sprzedaż z dekoracji obejmujących aurą daną półkę.
 */
export function computeShelfAuraReputationBonus(
  book: BookInstance,
  shelf: ShelfInstance,
  bookshop: BookshopState,
  registries: Pick<GameRegistries, 'decorations'>,
): number {
  let bonusRep = 0;
  for (const decor of bookshop.decorations) {
    const decorDef = registries.decorations.tryGet(decor.decorationId);
    if (!decorDef?.computeShelfAura) continue;
    const distance = manhattanDistance(decor.gridPos, shelf.gridPos);
    if (distance > decorDef.auraRadius) continue;
    const aura = decorDef.computeShelfAura({
      decoration: decor,
      shelf,
      book,
      distance,
    });
    if (aura) {
      bonusRep += aura.reputationPerSaleDelta;
    }
  }
  return Math.max(0, Math.round(bonusRep));
}
