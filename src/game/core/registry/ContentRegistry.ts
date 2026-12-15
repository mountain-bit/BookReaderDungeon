import {
  DuplicateRegistryIdError,
  FrozenRegistryError,
  InvalidRegistryPrefixError,
  UnknownRegistryIdError,
} from '../shared/errors';
import { hasIdPrefix } from '../shared/ids';
import type { VisualSpec } from '../shared/baseTypes';

export interface RegistryEntry<TId extends string = string, TContext = never> {
  readonly id: TId;
  readonly name: string;
  readonly tags?: readonly string[];
  readonly visual?: VisualSpec;
  validateReferences?(registries: TContext): string[];
}

/**
 * Generyczny rejestr polimorficznych definicji treści.
 * Wymusza unikalność ID, poprawność prefiksu oraz zamrożenie po fazie rejestracji.
 */
export class ContentRegistry<
  T extends RegistryEntry<TId, unknown>,
  TId extends string = string,
> {
  private readonly entries = new Map<TId, T>();
  private frozen = false;

  constructor(
    public readonly registryName: string,
    public readonly expectedPrefix: `${string}:`,
  ) {}

  register(entry: T): void {
    if (this.frozen) {
      throw new FrozenRegistryError(this.registryName);
    }
    if (!hasIdPrefix(entry.id, this.expectedPrefix)) {
      throw new InvalidRegistryPrefixError(
        this.registryName,
        entry.id,
        this.expectedPrefix,
      );
    }
    if (this.entries.has(entry.id)) {
      throw new DuplicateRegistryIdError(this.registryName, entry.id);
    }
    this.entries.set(entry.id, entry);
  }

  registerMany(entries: readonly T[]): void {
    for (const entry of entries) {
      this.register(entry);
    }
  }

  /** Zwraca wpis lub rzuca UnknownRegistryIdError (eliminuje null-checki pod noUncheckedIndexedAccess). */
  get(id: TId): T {
    const found = this.entries.get(id);
    if (found === undefined) {
      throw new UnknownRegistryIdError(this.registryName, id);
    }
    return found;
  }

  /** Bezpieczne wyszukiwanie (np. podczas sanitizacji zapisów gry po zmianach treści). */
  tryGet(id: string): T | undefined {
    return this.entries.get(id as TId);
  }

  has(id: string): boolean {
    return this.entries.has(id as TId);
  }

  getAll(): readonly T[] {
    return [...this.entries.values()];
  }

  filter(predicate: (entry: T) => boolean): T[] {
    const result: T[] = [];
    for (const entry of this.entries.values()) {
      if (predicate(entry)) {
        result.push(entry);
      }
    }
    return result;
  }

  ids(): readonly TId[] {
    return [...this.entries.keys()];
  }

  get size(): number {
    return this.entries.size;
  }

  freeze(): void {
    this.frozen = true;
  }

  isFrozen(): boolean {
    return this.frozen;
  }
}
