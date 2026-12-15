/**
 * Deterministyczny generator liczb pseudolosowych (Mulberry32).
 * Niezbędny w grach roguelite do powtarzalnych seedów map i zdarzeń.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Zwraca aktualny stan wewnętrzny generatora (do zapisu/wznowienia). */
  getState(): number {
    return this.state >>> 0;
  }

  /** Przywraca stan wewnętrzny generatora. */
  setState(state: number): void {
    this.state = state >>> 0;
  }

  /** Tworzy niezależny sub-generator ze zmiksowanym ziarnem (nie zmienia bieżącego stanu). */
  fork(salt = 0): SeededRng {
    const mixed = Math.imul(this.state ^ ((salt >>> 0) + 0x9e3779b9), 0x85ebca6b) >>> 0;
    return new SeededRng(mixed);
  }

  /** Zwraca liczbę z przedziału [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Zwraca liczbę zmiennoprzecinkową z przedziału [min, max). */
  nextFloat(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Zwraca liczbę całkowitą z przedziału [min, max] (włącznie). */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** Zwraca true z podanym prawdopodobieństwem (0..1). */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** Losuje jeden element z niepustej tablicy. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Nie można wylosować elementu z pustej tablicy.');
    }
    const index = this.nextInt(0, items.length - 1);
    const chosen = items[index];
    if (chosen === undefined && !(index in items)) {
      throw new Error(`Indeks poza zakresem podczas losowania: ${index}.`);
    }
    return chosen as T;
  }

  /** Losuje element proporcjonalnie do nieujemnych wag. */
  pickWeighted<T>(entries: readonly { readonly item: T; readonly weight: number }[]): T {
    if (entries.length === 0) {
      throw new Error('Nie można wylosować elementu z pustej listy wag.');
    }
    let totalWeight = 0;
    for (const entry of entries) {
      if (entry.weight > 0) {
        totalWeight += entry.weight;
      }
    }
    if (totalWeight <= 0) {
      throw new Error('Suma wag w pickWeighted musi być większa od zera.');
    }

    let roll = this.next() * totalWeight;
    let lastPositive: T | undefined;
    let hasPositive = false;

    for (const entry of entries) {
      if (entry.weight <= 0) continue;
      lastPositive = entry.item;
      hasPositive = true;
      roll -= entry.weight;
      if (roll < 0) {
        return entry.item;
      }
    }

    if (hasPositive) {
      return lastPositive as T;
    }
    throw new Error('Nie znaleziono elementu o dodatniej wadze.');
  }

  /** Zwraca nową tablicę przetasowaną algorytmem Fisher-Yates (nie mutuje wejścia). */
  shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = this.nextInt(0, i);
      const itemI = result[i];
      const itemJ = result[j];
      result[i] = itemJ as T;
      result[j] = itemI as T;
    }
    return result;
  }
}
