import { evaluateCondition, type ConditionExpr } from './dsl/condition';
import {
  getBookRarity,
  type BookRarity,
} from '../shared/bookHelpers';
import type {
  BookCommissionState,
  BookInstance,
  BookLevel,
  DomainId,
} from '../shared/types';

export type BookDomainMatchKind = 'none' | 'primary' | 'secondary';

/**
 * Sprawdza, czy książka posiada główną domenę należącą do wskazanej listy domen.
 */
export function doesBookMatchPrimaryDomain(
  book: Pick<BookInstance, 'primaryDomainId'>,
  domains: readonly DomainId[],
): boolean {
  return (
    domains.length > 0 &&
    book.primaryDomainId !== null &&
    domains.includes(book.primaryDomainId)
  );
}

/**
 * Sprawdza, czy książka należy do którejkolwiek ze wskazanych domen (główna domena lub dowolna cecha).
 */
export function doesBookMatchAnyDomain(
  book: Pick<BookInstance, 'primaryDomainId' | 'traits'>,
  domains: readonly DomainId[],
): boolean {
  if (domains.length === 0) {
    return false;
  }
  if (doesBookMatchPrimaryDomain(book, domains)) {
    return true;
  }
  return book.traits.some((trait) => domains.includes(trait.domainId));
}

/**
 * Klasyfikuje dopasowanie książki do preferowanych domen: `'primary'`, `'secondary'` lub `'none'`.
 */
export function classifyBookDomainMatch(
  book: Pick<BookInstance, 'primaryDomainId' | 'traits'>,
  preferredDomains: readonly DomainId[],
): BookDomainMatchKind {
  if (doesBookMatchPrimaryDomain(book, preferredDomains)) {
    return 'primary';
  }
  if (doesBookMatchAnyDomain(book, preferredDomains)) {
    return 'secondary';
  }
  return 'none';
}

/**
 * Sprawdza, czy książka ma cechę wskazanej domeny na poziomie co najmniej `minTraitLevel`.
 */
export function hasBookTraitAtLeast(
  book: Pick<BookInstance, 'traits'>,
  domainId: DomainId,
  minTraitLevel: number,
): boolean {
  return book.traits.some(
    (trait) => trait.domainId === domainId && trait.level >= minTraitLevel,
  );
}

/**
 * Sprawdza, czy książka spełnia wymogi zlecenia specjalnego w księgarni.
 */
export function doesBookMatchCommission(
  book: Pick<BookInstance, 'level' | 'traits'>,
  commission: Pick<BookCommissionState, 'requiredDomainId' | 'minBookLevel' | 'minTraitLevel'>,
): boolean {
  if (book.level < commission.minBookLevel) {
    return false;
  }
  if (commission.requiredDomainId === null) {
    return true;
  }
  return hasBookTraitAtLeast(book, commission.requiredDomainId, commission.minTraitLevel);
}

/**
 * Sprawdza, czy poziom książki mieści się w przedziale `[minLevel, maxLevel]`.
 */
export function doesBookLevelMatchRange(
  book: Pick<BookInstance, 'level'>,
  minLevel: BookLevel | number,
  maxLevel: BookLevel | number,
): boolean {
  return book.level >= minLevel && book.level <= maxLevel;
}

/**
 * Sprawdza, czy rzadkość książki (`'common' | 'special' | 'masterwork'`) znajduje się na liście.
 */
export function isBookRarityIn(
  book: Pick<BookInstance, 'primaryDomainId' | 'traits'>,
  allowedRarities: readonly BookRarity[],
): boolean {
  return allowedRarities.includes(getBookRarity(book));
}

/**
 * Ewaluuje deklaratywne wyrażenie `ConditionExpr` względem podanej książki.
 */
export function doesBookMatchCondition(
  book: BookInstance,
  condition: ConditionExpr,
): boolean {
  return evaluateCondition(condition, { book });
}
