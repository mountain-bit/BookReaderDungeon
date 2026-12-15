import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import { createBookInstance } from '../books/bookFactory';
import type { GridPos } from '../grid';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import { formatInstanceId } from '../shared/ids';
import type {
  BookDomainTrait,
  BookInstance,
  BookInstanceId,
  BookLevel,
  BookshopState,
  DecorationId,
  DecorationInstance,
  MetaProgressionState,
  MetaUpgradeId,
  ShelfId,
  ShelfInstance,
  ShopEventId,
  ShopPricePolicy,
} from '../shared/types';
import { createInitialBookshopAndMeta } from './bookshopEngine';
import { autoStockShelves } from './bookshopLayout';
import { computeShopTier, recalculateBeautyScore } from './bookshopPricing';
import { rollDailyShopEvent, simulateShopDay } from './customerSimulation';
import { recomputeProgressionFromUpgradeLevels } from './metaUpgrades';

export interface SimulateBookshopStockSpec {
  readonly level: BookLevel;
  readonly traits: readonly BookDomainTrait[];
  readonly count?: number;
  readonly title?: string;
}

export interface SimulateBookshopDaysInput {
  readonly days: number;
  readonly seed?: number;
  readonly pricePolicy?: ShopPricePolicy;
  readonly policy?: ShopPricePolicy;
  readonly startingGold?: number;
  readonly startingReputation?: number;
  readonly shelves?: readonly {
    readonly shelfId: ShelfId;
    readonly gridPos: GridPos;
  }[];
  readonly decorations?: readonly {
    readonly decorationId: DecorationId;
    readonly gridPos: GridPos;
  }[];
  readonly stockBooks?: readonly SimulateBookshopStockSpec[];
  readonly replenishSoldBooks?: boolean;
  readonly autoRestockDaily?: boolean;
  readonly upgradeLevels?: Partial<Record<MetaUpgradeId, number>>;
  readonly initialBookshop?: BookshopState;
  readonly initialBooksById?: Readonly<Record<BookInstanceId, BookInstance>>;
  readonly initialMeta?: MetaProgressionState;
}

export interface SimulatedShopDaySummary {
  readonly day: number;
  readonly dailyEventId: ShopEventId;
  readonly booksSold: number;
  readonly goldEarned: number;
  readonly reputationEarned: number;
  readonly visitorsTotal: number;
  readonly visitorsUnsatisfied: number;
}

export interface BookshopSimulationResult {
  readonly daysSimulated: number;
  readonly totalGoldEarned: number;
  readonly totalBooksSold: number;
  readonly totalReputationEarned: number;
  readonly endGold: number;
  readonly endReputation: number;
  readonly endShopTier: number;
  readonly avgBooksSoldPerDay: number;
  readonly goldByDay: readonly number[];
  readonly dailySummaries: readonly SimulatedShopDaySummary[];
  readonly salesByDomain: Readonly<
    Record<string, { readonly booksSold: number; readonly goldEarned: number }>
  >;
  readonly unsatisfiedRate: number;
  readonly finalBookshop: BookshopState;
  readonly finalBooksById: Readonly<Record<BookInstanceId, BookInstance>>;
}

function appendStockBooks(
  specs: readonly SimulateBookshopStockSpec[],
  day: number,
  targetBooksById: Record<BookInstanceId, BookInstance>,
  targetStorageIds: BookInstanceId[],
  registries: GameRegistries,
  rng: SeededRng,
  nextBookId: () => BookInstanceId,
  balance: GameBalanceConfig,
): void {
  for (const spec of specs) {
    const count = Math.max(1, Math.floor(spec.count ?? 1));
    for (let i = 0; i < count; i += 1) {
      const book = createBookInstance(
        {
          id: nextBookId(),
          level: spec.level,
          traits: spec.traits,
          origin: { source: 'dream', dayCreated: day },
          title: spec.title,
        },
        registries,
        rng,
        balance.books,
      );
      targetBooksById[book.id] = book;
      targetStorageIds.push(book.id);
    }
  }
}

/**
 * Uruchamia wielodniową, deterministyczną symulację ekonomii księgarni na bazie prawdziwego `simulateShopDay`.
 */
export function simulateBookshopDays(
  input: SimulateBookshopDaysInput,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): BookshopSimulationResult {
  const days = Math.max(0, Math.floor(input.days));
  const rng = new SeededRng(input.seed ?? 1337);
  let uidSeq = 1;
  let bookSeq = 1;
  const nextUid = (): string => formatInstanceId('sim', uidSeq++);
  const nextBookId = (): BookInstanceId => formatInstanceId('book', bookSeq++);

  let currentShop: BookshopState;
  let currentBooks: Record<BookInstanceId, BookInstance>;
  let currentMeta: MetaProgressionState;

  if (input.initialBookshop && input.initialBooksById && input.initialMeta) {
    currentShop = input.initialBookshop;
    currentBooks = { ...input.initialBooksById };
    currentMeta = input.initialMeta;
  } else {
    const init = createInitialBookshopAndMeta(
      {
        registries,
        rng,
        nextUid,
        nextBookId,
        balance,
      },
      balance,
    );
    currentShop = init.bookshop;
    currentBooks = { ...init.booksById };
    currentMeta = init.meta;
  }

  if (input.upgradeLevels) {
    const progressed = recomputeProgressionFromUpgradeLevels(
      {
        ...currentMeta,
        upgradeLevels: { ...currentMeta.upgradeLevels, ...input.upgradeLevels },
      },
      currentShop,
      registries,
      balance,
    );
    currentMeta = progressed.meta;
    currentShop = progressed.bookshop;
  }

  if (input.shelves) {
    const shelves: ShelfInstance[] = [];
    for (const s of input.shelves) {
      const def = registries.shelves.tryGet(s.shelfId);
      if (!def) continue;
      shelves.push({
        instanceId: nextUid(),
        shelfId: def.id,
        gridPos: { x: s.gridPos.x, y: s.gridPos.y },
        slotBookIds: new Array<BookInstanceId | null>(def.slotCapacity).fill(null),
      });
    }
    currentShop = { ...currentShop, shelves };
  }

  if (input.decorations) {
    const decorations: DecorationInstance[] = [];
    for (const d of input.decorations) {
      const def = registries.decorations.tryGet(d.decorationId);
      if (!def) continue;
      decorations.push({
        instanceId: nextUid(),
        decorationId: def.id,
        gridPos: { x: d.gridPos.x, y: d.gridPos.y },
      });
    }
    currentShop = { ...currentShop, decorations };
  }

  const nextRep = input.startingReputation ?? currentShop.reputation;
  currentShop = {
    ...currentShop,
    gold: input.startingGold ?? currentShop.gold,
    reputation: nextRep,
    shopTier: computeShopTier(nextRep, balance),
    pricePolicy: input.pricePolicy ?? input.policy ?? currentShop.pricePolicy,
    beautyScore: recalculateBeautyScore(currentShop, registries),
  };

  if (input.stockBooks !== undefined && !input.initialBooksById) {
    currentBooks = {};
    const storageBookIds: BookInstanceId[] = [];
    currentShop = {
      ...currentShop,
      storageBookIds,
      shelves: currentShop.shelves.map((s) => ({
        ...s,
        slotBookIds: s.slotBookIds.map(() => null),
      })),
    };
    appendStockBooks(
      input.stockBooks,
      currentShop.day,
      currentBooks,
      storageBookIds,
      registries,
      rng,
      nextBookId,
      balance,
    );
    currentShop = { ...currentShop, storageBookIds };
  }

  currentShop = autoStockShelves(currentShop, currentBooks, registries, balance);
  currentShop = {
    ...currentShop,
    dailyEventId: rollDailyShopEvent(currentShop, currentMeta, registries, rng, balance),
  };

  const goldByDay: number[] = [];
  const dailySummaries: SimulatedShopDaySummary[] = [];
  const salesByDomain: Record<string, { booksSold: number; goldEarned: number }> = {};

  let totalGoldEarned = 0;
  let totalBooksSold = 0;
  let totalReputationEarned = 0;
  let visitorsTotal = 0;
  let visitorsUnsatisfied = 0;

  for (let d = 0; d < days; d += 1) {
    if (d > 0) {
      if (input.replenishSoldBooks && input.stockBooks && input.stockBooks.length > 0) {
        const hasAnyBooks = Object.keys(currentBooks).length > 0;
        const emptySlots = currentShop.shelves.reduce(
          (acc, s) => acc + s.slotBookIds.filter((id) => id === null).length,
          0,
        );
        if (!hasAnyBooks || (emptySlots > 0 && currentShop.storageBookIds.length === 0)) {
          const addedStorage = [...currentShop.storageBookIds];
          appendStockBooks(
            input.stockBooks,
            currentShop.day,
            currentBooks,
            addedStorage,
            registries,
            rng,
            nextBookId,
            balance,
          );
          currentShop = { ...currentShop, storageBookIds: addedStorage };
        }
        currentShop = autoStockShelves(currentShop, currentBooks, registries, balance);
      } else if (input.autoRestockDaily !== false) {
        currentShop = autoStockShelves(currentShop, currentBooks, registries, balance);
      }
    }

    const simulatedDay = currentShop.day;
    const simulatedEventId = currentShop.dailyEventId;
    const dayResult = simulateShopDay(
      {
        bookshop: currentShop,
        booksById: currentBooks,
        meta: currentMeta,
        registries,
        rng,
        nextUid,
        balance,
      },
      balance,
    );

    const dayGold = dayResult.bookshop.dailySalesGold;
    const daySold = dayResult.bookshop.dailyBooksSold;
    const dayRep = dayResult.bookshop.dailyReputationEarned;
    const dayVisitors = dayResult.bookshop.activeCustomers.length;
    const dayUnsatisfied = dayResult.bookshop.activeCustomers.filter(
      (c) => c.targetBookId === null,
    ).length;

    goldByDay.push(dayGold);
    dailySummaries.push({
      day: simulatedDay,
      dailyEventId: simulatedEventId,
      booksSold: daySold,
      goldEarned: dayGold,
      reputationEarned: dayRep,
      visitorsTotal: dayVisitors,
      visitorsUnsatisfied: dayUnsatisfied,
    });

    totalGoldEarned += dayGold;
    totalBooksSold += daySold;
    totalReputationEarned += dayRep;
    visitorsTotal += dayVisitors;
    visitorsUnsatisfied += dayUnsatisfied;

    for (const sale of dayResult.bookshop.dailySalesLog) {
      const domKey = sale.primaryDomainId ?? 'common';
      const existing = salesByDomain[domKey] ?? { booksSold: 0, goldEarned: 0 };
      salesByDomain[domKey] = {
        booksSold: existing.booksSold + 1,
        goldEarned: existing.goldEarned + sale.goldEarned,
      };
    }

    currentShop = { ...dayResult.bookshop, dayPhase: 'prep' };
    currentBooks = dayResult.booksById;
  }

  return {
    daysSimulated: days,
    totalGoldEarned,
    totalBooksSold,
    totalReputationEarned,
    endGold: currentShop.gold,
    endReputation: currentShop.reputation,
    endShopTier: currentShop.shopTier,
    avgBooksSoldPerDay: days > 0 ? Number((totalBooksSold / days).toFixed(4)) : 0,
    goldByDay,
    dailySummaries,
    salesByDomain,
    unsatisfiedRate:
      visitorsTotal > 0 ? Number((visitorsUnsatisfied / visitorsTotal).toFixed(4)) : 0,
    finalBookshop: currentShop,
    finalBooksById: currentBooks,
  };
}
