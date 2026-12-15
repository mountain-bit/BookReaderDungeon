import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { GridPos } from '../grid';
import type { GameRegistries } from '../registry/GameRegistries';
import { InvalidActionError } from '../shared/errors';
import {
  isSpecialDomainBook,
  type BookInstance,
  type BookInstanceId,
  type BookshopState,
  type DecorationId,
  type DecorationInstance,
  type ShelfId,
  type ShelfInstance,
} from '../shared/types';
import { evaluateShelfBookPrice, recalculateBeautyScore } from './bookshopPricing';

export function isShopTileOccupied(
  bookshop: Pick<BookshopState, 'shelves' | 'decorations'>,
  pos: GridPos,
  excludeInstanceId?: string,
): boolean {
  for (const shelf of bookshop.shelves) {
    if (shelf.instanceId !== excludeInstanceId && shelf.gridPos.x === pos.x && shelf.gridPos.y === pos.y) {
      return true;
    }
  }
  for (const decor of bookshop.decorations) {
    if (decor.instanceId !== excludeInstanceId && decor.gridPos.x === pos.x && decor.gridPos.y === pos.y) {
      return true;
    }
  }
  return false;
}

export function assertValidShopPosition(
  bookshop: Pick<BookshopState, 'shopGridWidth' | 'shopGridHeight' | 'shelves' | 'decorations'>,
  pos: GridPos,
  excludeInstanceId?: string,
): void {
  if (
    pos.x < 0 ||
    pos.y < 0 ||
    pos.x >= bookshop.shopGridWidth ||
    pos.y >= bookshop.shopGridHeight
  ) {
    throw new InvalidActionError(
      'SHOP_TILE_OUT_OF_BOUNDS',
      `Pozycja (${pos.x}, ${pos.y}) wykracza poza siatkę księgarni (${bookshop.shopGridWidth}×${bookshop.shopGridHeight}).`,
    );
  }
  if (isShopTileOccupied(bookshop, pos, excludeInstanceId)) {
    throw new InvalidActionError(
      'SHOP_TILE_OCCUPIED',
      `Pole (${pos.x}, ${pos.y}) jest już zajęte przez inny mebel.`,
    );
  }
}

/**
 * Układa książkę na wskazanym slocie półki, zdejmując ją z magazynu lub poprzedniego slotu.
 * Jeśli docelowy slot jest zajęty, poprzednia książka bezpiecznie wraca do magazynu.
 */
export function placeBookOnShelf(
  bookshop: BookshopState,
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  bookId: BookInstanceId,
  shelfInstanceId: string,
  slotIndex: number,
): BookshopState {
  if (!booksById[bookId]) {
    throw new InvalidActionError('BOOK_NOT_FOUND', `Książka "${bookId}" nie istnieje w księgarni.`);
  }

  const targetShelf = bookshop.shelves.find((s) => s.instanceId === shelfInstanceId);
  if (!targetShelf) {
    throw new InvalidActionError('SHELF_NOT_FOUND', `Nie znaleziono półki "${shelfInstanceId}".`);
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= targetShelf.slotBookIds.length) {
    throw new InvalidActionError('INVALID_SHELF_SLOT', `Nieprawidłowy indeks slotu ${slotIndex} na półce.`);
  }

  const existingInTarget = targetShelf.slotBookIds[slotIndex] ?? null;
  if (existingInTarget === bookId) {
    return bookshop;
  }

  // Zdejmij bookId z magazynu i ewentualnie z poprzedniej półki
  let nextStorage = bookshop.storageBookIds.filter((id) => id !== bookId);
  const nextShelves = bookshop.shelves.map((shelf) => {
    const cleanedSlots = shelf.slotBookIds.map((slotBook) => (slotBook === bookId ? null : slotBook));
    if (shelf.instanceId !== shelfInstanceId) {
      return cleanedSlots.some((val, idx) => val !== shelf.slotBookIds[idx])
        ? { ...shelf, slotBookIds: cleanedSlots }
        : shelf;
    }
    const finalSlots = [...cleanedSlots];
    finalSlots[slotIndex] = bookId;
    return { ...shelf, slotBookIds: finalSlots };
  });

  if (existingInTarget !== null && !nextStorage.includes(existingInTarget)) {
    nextStorage = [...nextStorage, existingInTarget];
  }

  return {
    ...bookshop,
    storageBookIds: nextStorage,
    shelves: nextShelves,
  };
}

/**
 * Zdejmuje książkę ze wskazanego slotu półki z powrotem do magazynu.
 */
export function removeBookFromShelf(
  bookshop: BookshopState,
  shelfInstanceId: string,
  slotIndex: number,
): BookshopState {
  const shelf = bookshop.shelves.find((s) => s.instanceId === shelfInstanceId);
  if (!shelf) {
    throw new InvalidActionError('SHELF_NOT_FOUND', `Nie znaleziono półki "${shelfInstanceId}".`);
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= shelf.slotBookIds.length) {
    throw new InvalidActionError('INVALID_SHELF_SLOT', `Nieprawidłowy indeks slotu ${slotIndex}.`);
  }

  const removedId = shelf.slotBookIds[slotIndex] ?? null;
  if (removedId === null) {
    return bookshop;
  }

  const nextShelves = bookshop.shelves.map((s) => {
    if (s.instanceId !== shelfInstanceId) return s;
    const nextSlots = [...s.slotBookIds];
    nextSlots[slotIndex] = null;
    return { ...s, slotBookIds: nextSlots };
  });

  const nextStorage = bookshop.storageBookIds.includes(removedId)
    ? bookshop.storageBookIds
    : [...bookshop.storageBookIds, removedId];

  return {
    ...bookshop,
    storageBookIds: nextStorage,
    shelves: nextShelves,
  };
}

/**
 * Usuwa całkowicie książkę ze slotów półek lub magazynu (np. po sprzedaży lub realizacji zlecenia).
 */
export function extractBookFromShop(
  bookshop: BookshopState,
  bookId: BookInstanceId,
): BookshopState {
  return {
    ...bookshop,
    storageBookIds: bookshop.storageBookIds.filter((id) => id !== bookId),
    shelves: bookshop.shelves.map((shelf) =>
      shelf.slotBookIds.includes(bookId)
        ? {
            ...shelf,
            slotBookIds: shelf.slotBookIds.map((id) => (id === bookId ? null : id)),
          }
        : shelf,
    ),
  };
}

/**
 * Automatycznie wykłada książki z magazynu na wolne sloty półek, maksymalizując finalAskingPrice i popyt.
 */
export function autoStockShelves(
  bookshop: BookshopState,
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  registries: Pick<GameRegistries, 'shelves' | 'decorations' | 'shopEvents' | 'domains'>,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): BookshopState {
  const storageBooks = bookshop.storageBookIds
    .map((id) => booksById[id])
    .filter((b): b is BookInstance => b !== undefined)
    .sort(
      (a, b) =>
        Number(isSpecialDomainBook(b)) - Number(isSpecialDomainBook(a)) ||
        b.baseValue - a.baseValue ||
        a.id.localeCompare(b.id),
    );

  let nextBookshop = bookshop;

  for (const book of storageBooks) {
    let bestPlacement: {
      readonly shelfInstanceId: string;
      readonly slotIndex: number;
      readonly price: number;
      readonly demand: number;
    } | null = null;

    for (const shelf of nextBookshop.shelves) {
      const emptySlotIndex = shelf.slotBookIds.findIndex((id) => id === null);
      if (emptySlotIndex === -1) continue;

      const breakdown = evaluateShelfBookPrice(book, shelf, nextBookshop, registries, balance);
      if (
        !bestPlacement ||
        breakdown.finalAskingPrice > bestPlacement.price ||
        (breakdown.finalAskingPrice === bestPlacement.price &&
          breakdown.totalDemandDelta > bestPlacement.demand) ||
        (breakdown.finalAskingPrice === bestPlacement.price &&
          breakdown.totalDemandDelta === bestPlacement.demand &&
          (shelf.instanceId.localeCompare(bestPlacement.shelfInstanceId) < 0 ||
            (shelf.instanceId === bestPlacement.shelfInstanceId &&
              emptySlotIndex < bestPlacement.slotIndex)))
      ) {
        bestPlacement = {
          shelfInstanceId: shelf.instanceId,
          slotIndex: emptySlotIndex,
          price: breakdown.finalAskingPrice,
          demand: breakdown.totalDemandDelta,
        };
      }
    }

    if (!bestPlacement) break;
    nextBookshop = placeBookOnShelf(
      nextBookshop,
      booksById,
      book.id,
      bestPlacement.shelfInstanceId,
      bestPlacement.slotIndex,
    );
  }

  return nextBookshop;
}

/**
 * Kupuje i ustawia nowy mebel (półkę lub dekorację) na wolnym polu siatki księgarni.
 */
export function buyFurniture(
  bookshop: BookshopState,
  kind: 'shelf' | 'decor',
  defId: ShelfId | DecorationId,
  gridPos: GridPos,
  registries: Pick<GameRegistries, 'shelves' | 'decorations'>,
  nextUid: () => string,
): BookshopState {
  assertValidShopPosition(bookshop, gridPos);

  if (kind === 'shelf') {
    const def = registries.shelves.get(defId as ShelfId);
    if (bookshop.shopTier < def.requiredShopTier) {
      throw new InvalidActionError(
        'SHOP_TIER_TOO_LOW',
        `Półka "${def.name}" wymaga poziomu księgarni ${def.requiredShopTier}.`,
      );
    }
    if (bookshop.gold < def.purchaseCost) {
      throw new InvalidActionError(
        'INSUFFICIENT_GOLD',
        `Za mało złota (koszt: ${def.purchaseCost}, posiadane: ${bookshop.gold}).`,
      );
    }

    const newShelf: ShelfInstance = {
      instanceId: nextUid(),
      shelfId: def.id,
      gridPos: { x: gridPos.x, y: gridPos.y },
      slotBookIds: new Array<BookInstanceId | null>(def.slotCapacity).fill(null),
    };

    return {
      ...bookshop,
      gold: bookshop.gold - def.purchaseCost,
      shelves: [...bookshop.shelves, newShelf],
    };
  }

  const def = registries.decorations.get(defId as DecorationId);
  if (bookshop.shopTier < def.requiredShopTier) {
    throw new InvalidActionError(
      'SHOP_TIER_TOO_LOW',
      `Dekoracja "${def.name}" wymaga poziomu księgarni ${def.requiredShopTier}.`,
    );
  }
  if (def.maxCount !== undefined) {
    const existingCount = bookshop.decorations.filter((d) => d.decorationId === def.id).length;
    if (existingCount >= def.maxCount) {
      throw new InvalidActionError(
        'DECORATION_LIMIT_REACHED',
        `Osiągnięto maksymalną liczbę dekoracji "${def.name}" (${def.maxCount}).`,
      );
    }
  }
  if (bookshop.gold < def.purchaseCost) {
    throw new InvalidActionError(
      'INSUFFICIENT_GOLD',
      `Za mało złota (koszt: ${def.purchaseCost}, posiadane: ${bookshop.gold}).`,
    );
  }

  const newDecor: DecorationInstance = {
    instanceId: nextUid(),
    decorationId: def.id,
    gridPos: { x: gridPos.x, y: gridPos.y },
  };
  const updatedDecorations = [...bookshop.decorations, newDecor];
  const nextBookshop: BookshopState = {
    ...bookshop,
    gold: bookshop.gold - def.purchaseCost,
    decorations: updatedDecorations,
  };

  return {
    ...nextBookshop,
    beautyScore: recalculateBeautyScore(nextBookshop, registries),
  };
}

/**
 * Przestawia istniejącą półkę lub dekorację na wolne pole w obrębie siatki księgarni.
 */
export function moveFurniture(
  bookshop: BookshopState,
  kind: 'shelf' | 'decor',
  instanceId: string,
  gridPos: GridPos,
): BookshopState {
  assertValidShopPosition(bookshop, gridPos, instanceId);

  if (kind === 'shelf') {
    const exists = bookshop.shelves.some((s) => s.instanceId === instanceId);
    if (!exists) {
      throw new InvalidActionError('SHELF_NOT_FOUND', `Nie znaleziono półki "${instanceId}".`);
    }
    return {
      ...bookshop,
      shelves: bookshop.shelves.map((s) =>
        s.instanceId === instanceId ? { ...s, gridPos: { x: gridPos.x, y: gridPos.y } } : s,
      ),
    };
  }

  const exists = bookshop.decorations.some((d) => d.instanceId === instanceId);
  if (!exists) {
    throw new InvalidActionError('DECORATION_NOT_FOUND', `Nie znaleziono dekoracji "${instanceId}".`);
  }
  return {
    ...bookshop,
    decorations: bookshop.decorations.map((d) =>
      d.instanceId === instanceId ? { ...d, gridPos: { x: gridPos.x, y: gridPos.y } } : d,
    ),
  };
}
