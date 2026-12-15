import type { BookDomainTrait, BookInstance } from './baseTypes';
import type { DomainId } from './ids';

export type BookRarity = 'common' | 'special' | 'masterwork';

export type SpecialDomainBook = BookInstance & {
  readonly primaryDomainId: DomainId;
  readonly traits: readonly [BookDomainTrait, ...BookDomainTrait[]];
};

/**
 * Type guard sprawdzający, czy książka jest rzadką książką domenową (ma przypisaną domenę i ≥ 1 cechę).
 */
export function isSpecialDomainBook(book: BookInstance): book is SpecialDomainBook {
  return book.primaryDomainId !== null && book.traits.length > 0;
}

/**
 * Określa rzadkość książki: 'common' (zwykła), 'special' (1 cecha domenowa) lub 'masterwork' (2–3 cechy).
 */
export function getBookRarity(
  book: Pick<BookInstance, 'primaryDomainId' | 'traits'>,
): BookRarity {
  if (book.primaryDomainId === null || book.traits.length === 0) {
    return 'common';
  }
  if (book.traits.length >= 2) {
    return 'masterwork';
  }
  return 'special';
}
