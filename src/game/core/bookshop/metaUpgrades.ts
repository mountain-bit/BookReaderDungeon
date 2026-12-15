import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { GameRegistries } from '../registry/GameRegistries';
import type { DomainEvent } from '../shared/domainEvents';
import { InvalidActionError } from '../shared/errors';
import type { BookshopState, MetaProgressionState, MetaUpgradeId } from '../shared/types';
import { recalculateBeautyScore } from './bookshopPricing';

export interface UpgradePurchaseCheck {
  readonly ok: boolean;
  readonly reason?: string;
  readonly nextLevel: number;
  readonly cost: number;
}

export interface PurchaseMetaUpgradeResult {
  readonly bookshop: BookshopState;
  readonly meta: MetaProgressionState;
  readonly events: readonly DomainEvent[];
}

/**
 * Sprawdza warunki zakupu kolejnego poziomu meta-ulepszenia w księgarni.
 */
export function canPurchaseMetaUpgrade(
  bookshop: BookshopState,
  meta: MetaProgressionState,
  upgradeId: MetaUpgradeId,
  registries: Pick<GameRegistries, 'upgrades'>,
): UpgradePurchaseCheck {
  const def = registries.upgrades.get(upgradeId);
  const currentLevel = meta.upgradeLevels[upgradeId] ?? 0;
  const nextLevel = currentLevel + 1;

  if (currentLevel >= def.maxLevel) {
    return {
      ok: false,
      reason: `Ulepszenie "${def.name}" osiągnęło już maksymalny poziom (${def.maxLevel}).`,
      nextLevel: currentLevel,
      cost: 0,
    };
  }
  if (def.requiredShopTier !== undefined && bookshop.shopTier < def.requiredShopTier) {
    return {
      ok: false,
      reason: `Wymaga poziomu księgarni ${def.requiredShopTier}.`,
      nextLevel,
      cost: def.getCost(nextLevel),
    };
  }
  if (def.prerequisiteUpgrade) {
    const prereqLvl = meta.upgradeLevels[def.prerequisiteUpgrade.upgradeId] ?? 0;
    if (prereqLvl < def.prerequisiteUpgrade.minLevel) {
      const prereqName =
        registries.upgrades.tryGet(def.prerequisiteUpgrade.upgradeId)?.name ??
        def.prerequisiteUpgrade.upgradeId;
      return {
        ok: false,
        reason: `Wymaga ulepszenia "${prereqName}" na poziomie ${def.prerequisiteUpgrade.minLevel}.`,
        nextLevel,
        cost: def.getCost(nextLevel),
      };
    }
  }

  const cost = def.getCost(nextLevel);
  if (bookshop.gold < cost) {
    return {
      ok: false,
      reason: `Za mało złota (wymagane ${cost}, posiadane ${bookshop.gold}).`,
      nextLevel,
      cost,
    };
  }

  return { ok: true, nextLevel, cost };
}

/**
 * Kupuje meta-ulepszenie i aplikuje je idempotentnie na MetaProgressionState oraz BookshopState.
 */
export function purchaseMetaUpgrade(
  bookshop: BookshopState,
  meta: MetaProgressionState,
  upgradeId: MetaUpgradeId,
  registries: Pick<GameRegistries, 'upgrades' | 'decorations'>,
): PurchaseMetaUpgradeResult {
  const check = canPurchaseMetaUpgrade(bookshop, meta, upgradeId, registries);
  if (!check.ok) {
    throw new InvalidActionError(
      'META_UPGRADE_REJECTED',
      check.reason ?? 'Nie można kupić tego ulepszenia.',
    );
  }

  const def = registries.upgrades.get(upgradeId);
  const updatedMetaBase: MetaProgressionState = {
    ...meta,
    upgradeLevels: {
      ...meta.upgradeLevels,
      [upgradeId]: check.nextLevel,
    },
  };
  const nextMeta = def.applyToMeta(updatedMetaBase, check.nextLevel);

  let nextBookshop: BookshopState = {
    ...bookshop,
    gold: bookshop.gold - check.cost,
  };
  if (def.applyToBookshop) {
    nextBookshop = def.applyToBookshop(nextBookshop, check.nextLevel);
  }
  nextBookshop = {
    ...nextBookshop,
    beautyScore: recalculateBeautyScore(nextBookshop, registries),
  };

  return {
    bookshop: nextBookshop,
    meta: nextMeta,
    events: [
      {
        type: 'MetaUpgradePurchased',
        upgradeId,
        newLevel: check.nextLevel,
        goldSpent: check.cost,
      },
    ],
  };
}

/**
 * Przelicza idempotentnie wszystkie limity `MetaProgressionState` oraz wymiary `BookshopState`
 * od wartości startowych z balansu na podstawie aktualnej mapy `meta.upgradeLevels`.
 */
export function recomputeProgressionFromUpgradeLevels(
  meta: MetaProgressionState,
  bookshop: BookshopState,
  registries: Pick<GameRegistries, 'upgrades' | 'decorations'>,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): { readonly meta: MetaProgressionState; readonly bookshop: BookshopState } {
  const initMeta = balance.bookshopEconomy.initialMeta;
  const initShop = balance.bookshopEconomy.initialBookshop;

  let nextMeta: MetaProgressionState = {
    ...meta,
    maxDreamBookSlots: initMeta.maxDreamBookSlots,
    heroCandidateCount: initMeta.heroCandidateCount,
    rerollsPerDream: initMeta.rerollsPerDream,
    startingHeroBonusLevels: initMeta.startingHeroBonusLevels,
    maxStorageBooks: initMeta.maxStorageBooks,
  };
  let nextBookshop: BookshopState = {
    ...bookshop,
    shopGridWidth: initShop.startingGridWidth,
    shopGridHeight: initShop.startingGridHeight,
  };

  for (const def of registries.upgrades.getAll()) {
    const rawLevel = nextMeta.upgradeLevels[def.id];
    if (rawLevel === undefined || rawLevel <= 0) continue;
    const clampedLevel = Math.max(0, Math.min(def.maxLevel, Math.floor(rawLevel)));
    if (clampedLevel <= 0) continue;
    nextMeta = def.applyToMeta(nextMeta, clampedLevel);
    if (def.applyToBookshop) {
      nextBookshop = def.applyToBookshop(nextBookshop, clampedLevel);
    }
  }

  return {
    meta: nextMeta,
    bookshop: {
      ...nextBookshop,
      beautyScore: recalculateBeautyScore(nextBookshop, registries),
    },
  };
}
