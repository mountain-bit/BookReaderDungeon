/**
 * Poziomy książek i cech domenowych (od I do XX).
 */
export type BookLevel =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20;

export const MIN_BOOK_LEVEL: BookLevel = 1;
export const MAX_BOOK_LEVEL: BookLevel = 20;

const ROMAN_LEVELS: readonly string[] = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
];

/**
 * Konwertuje poziom książki 1..20 na zapis rzymski I..XX.
 */
export function toRomanLevel(level: BookLevel): string {
  const roman = ROMAN_LEVELS[level - 1];
  return roman ?? 'I';
}

/**
 * Zaokrągla i przycina dowolną wartość liczbową do poprawnego BookLevel [1..20].
 */
export function clampBookLevel(value: number): BookLevel {
  if (!Number.isFinite(value)) {
    return MIN_BOOK_LEVEL;
  }
  const rounded = Math.round(value);
  const clamped = Math.max(MIN_BOOK_LEVEL, Math.min(MAX_BOOK_LEVEL, rounded));
  return clamped as BookLevel;
}
