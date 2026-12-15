import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import { createStarterPamphlet } from '../books/bookFactory';
import type { SeededRng } from '../rng';
import type { GameRegistries } from '../registry/GameRegistries';
import type { DomainEvent } from '../shared/domainEvents';
import { InvalidActionError } from '../shared/errors';
import type {
  BookInstance,
  BookInstanceId,
  BookshopState,
  MetaProgressionState,
  ShelfInstance,
  ShopPricePolicy,
} from '../shared/types';
import { extractBookFromShop } from './bookshopLayout';
import { rollDailyShopEvent } from './customerSimulation';

export * from './bookshopPricing';
export * from './bookshopLayout';
export * from './customerSimulation';
export * from './metaUpgrades';

export interface CreateInitialBookshopInput {
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextUid: () => string;
  readonly nextBookId: () => BookInstanceId;
  readonly balance?: GameBalanceConfig;
}

export interface InitialBookshopStateBundle {
  readonly bookshop: BookshopState;
  readonly meta: MetaProgressionState;
  readonly booksById: Record<BookInstanceId, BookInstance>;
}

/**
 * Tworzy początkowy stan księgarni, meta-progresji oraz startowych książek Poziomu I.
 */
export function createInitialBookshopAndMeta(
  input: CreateInitialBookshopInput,
  balanceArg?: GameBalanceConfig,
): InitialBookshopStateBundle {
  const balance = balanceArg ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const initShopCfg = balance.bookshopEconomy.initialBookshop;
  const initMetaCfg = balance.bookshopEconomy.initialMeta;
  const { registries, rng, nextUid, nextBookId } = input;
  const unlockedDomains = registries.domains.ids();
  const unlockedClasses = registries.classes.ids();

  const booksById: Record<BookInstanceId, BookInstance> = {};
  const storageBookIds: BookInstanceId[] = [];
  const starterCount = Math.max(0, Math.floor(initShopCfg.starterBookCount));
  for (let i = 0; i < starterCount; i += 1) {
    const starter = createStarterPamphlet(
      {
        id: nextBookId(),
        day: 1,
        unlockedDomainIds: unlockedDomains,
        emergency: false,
      },
      registries,
      rng,
      balance.books,
    );
    booksById[starter.id] = starter;
    storageBookIds.push(starter.id);
  }

  const firstShelfDef =
    registries.shelves.tryGet(initShopCfg.starterShelfId) ?? registries.shelves.getAll()[0];
  if (!firstShelfDef) {
    throw new InvalidActionError('EMPTY_SHELF_REGISTRY', 'Brak zdefiniowanych półek w rejestrach gry.');
  }

  const starterShelf: ShelfInstance = {
    instanceId: nextUid(),
    shelfId: firstShelfDef.id,
    gridPos: {
      x: initShopCfg.starterShelfPos.x,
      y: initShopCfg.starterShelfPos.y,
    },
    slotBookIds: new Array<BookInstanceId | null>(firstShelfDef.slotCapacity).fill(null),
  };

  const meta: MetaProgressionState = {
    maxDreamBookSlots: initMetaCfg.maxDreamBookSlots,
    heroCandidateCount: initMetaCfg.heroCandidateCount,
    rerollsPerDream: initMetaCfg.rerollsPerDream,
    startingHeroBonusLevels: initMetaCfg.startingHeroBonusLevels,
    maxStorageBooks: initMetaCfg.maxStorageBooks,
    unlockedDomainIds: unlockedDomains,
    unlockedClassIds: unlockedClasses,
    upgradeLevels: {},
    totalDreamsCompleted: 0,
    highestBookLevelCrafted: 1,
  };

  const firstEventFallback = registries.shopEvents.ids()[0];
  if (!firstEventFallback) {
    throw new InvalidActionError('EMPTY_SHOP_EVENT_REGISTRY', 'Brak zdefiniowanych wydarzeń dnia księgarni.');
  }

  const draftShop: BookshopState = {
    day: 1,
    dayPhase: 'prep',
    gold: initShopCfg.startingGold,
    reputation: initShopCfg.startingReputation,
    shopTier: initShopCfg.startingShopTier,
    shopGridWidth: initShopCfg.startingGridWidth,
    shopGridHeight: initShopCfg.startingGridHeight,
    beautyScore: 0,
    pricePolicy: 'fair',
    dailyEventId: firstEventFallback,
    storageBookIds,
    shelves: [starterShelf],
    decorations: [],
    activeCustomers: [],
    activeCommissions: [],
    dailySalesLog: [],
    dailySalesGold: 0,
    dailyBooksSold: 0,
    dailyReputationEarned: 0,
    emergencyBookGrantedToday: false,
  };

  const dailyEventId = rollDailyShopEvent(draftShop, meta, registries, rng, balance);

  return {
    bookshop: { ...draftShop, dailyEventId },
    meta,
    booksById,
  };
}

/**
 * Zmienia aktywną politykę cenową księgarni.
 */
export function setPricePolicy(
  bookshop: BookshopState,
  policy: ShopPricePolicy,
): BookshopState {
  return {
    ...bookshop,
    pricePolicy: policy,
  };
}

/**
 * Szybka sprzedaż pojedynczej książki ze sklepu lub magazynu za ułamek baseValue (domyślnie 65%).
 */
export function quickSellBook(
  bookshop: BookshopState,
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  bookId: BookInstanceId,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): {
  readonly bookshop: BookshopState;
  readonly booksById: Record<BookInstanceId, BookInstance>;
  readonly events: readonly DomainEvent[];
} {
  const book = booksById[bookId];
  if (!book) {
    throw new InvalidActionError('BOOK_NOT_FOUND', `Książka "${bookId}" nie znajduje się w księgarni.`);
  }

  const goldEarned = Math.max(
    1,
    Math.round(book.baseValue * balance.bookshopPricing.quickSellBaseValueRatio),
  );
  const nextBooksById: Record<BookInstanceId, BookInstance> = { ...booksById };
  delete nextBooksById[bookId];

  const strippedShop = extractBookFromShop(bookshop, bookId);
  const nextBookshop: BookshopState = {
    ...strippedShop,
    gold: strippedShop.gold + goldEarned,
  };

  return {
    bookshop: nextBookshop,
    booksById: nextBooksById,
    events: [
      {
        type: 'BookSold',
        bookId,
        goldEarned,
        customerVisitId: 'quick_sell',
      },
    ],
  };
}

/**
 * Mechanizm anty-softlock: przyznaje darmową broszurę Poziomu I, gdy gracz nie ma ani jednej książki i jeszcze nie odebrał jej dzisiaj.
 */
export function claimEmergencyBook(
  bookshop: BookshopState,
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  meta: MetaProgressionState,
  registries: Pick<GameRegistries, 'domains'>,
  rng: SeededRng,
  nextBookId: () => BookInstanceId,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): {
  readonly bookshop: BookshopState;
  readonly booksById: Record<BookInstanceId, BookInstance>;
  readonly events: readonly DomainEvent[];
} {
  if (Object.keys(booksById).length > 0) {
    throw new InvalidActionError(
      'BOOKS_STILL_PRESENT',
      'Książka zapasowa przysługuje dopiero wtedy, gdy w księgarni nie ma żadnych książek.',
    );
  }
  if (bookshop.emergencyBookGrantedToday) {
    throw new InvalidActionError(
      'EMERGENCY_BOOK_ALREADY_CLAIMED',
      'Darmowa broszura zapasowa została już dzisiaj odebrana.',
    );
  }

  const emergencyBook = createStarterPamphlet(
    {
      id: nextBookId(),
      day: bookshop.day,
      unlockedDomainIds: meta.unlockedDomainIds,
      emergency: true,
    },
    registries,
    rng,
    balance.books,
  );

  const nextBooksById: Record<BookInstanceId, BookInstance> = {
    ...booksById,
    [emergencyBook.id]: emergencyBook,
  };

  return {
    bookshop: {
      ...bookshop,
      storageBookIds: [...bookshop.storageBookIds, emergencyBook.id],
      emergencyBookGrantedToday: true,
    },
    booksById: nextBooksById,
    events: [{ type: 'EmergencyBookGranted', book: emergencyBook }],
  };
}
