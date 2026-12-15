import {
  LIBRARY_META,
  REGISTRY_META,
  type ContentEntryJson,
  type ContentPackJson,
  type GameBalanceConfig,
  type LibraryKey,
  type RegistryKey,
} from '../api/types';

export interface FieldDiff {
  readonly path: string;
  readonly before: unknown;
  readonly after: unknown;
}

export interface EntryDiff {
  readonly id: string;
  readonly name: string;
  readonly kind: 'added' | 'modified' | 'removed';
  readonly changedFields: readonly FieldDiff[];
}

export interface RegistryDiffSummary {
  readonly registryKey: RegistryKey;
  readonly label: string;
  readonly added: readonly EntryDiff[];
  readonly modified: readonly EntryDiff[];
  readonly removed: readonly EntryDiff[];
}

export interface LibraryDiffSummary {
  readonly libraryKey: LibraryKey;
  readonly label: string;
  readonly beforeCount: number;
  readonly afterCount: number;
  readonly changed: boolean;
}

export interface BalanceKeyDiff {
  readonly path: string;
  readonly before: unknown;
  readonly after: unknown;
}

export interface StudioDiffReport {
  readonly hasChanges: boolean;
  readonly manifestChanged: boolean;
  readonly manifestFieldDiffs: readonly FieldDiff[];
  readonly registries: readonly RegistryDiffSummary[];
  readonly libraries: readonly LibraryDiffSummary[];
  readonly balanceChanges: readonly BalanceKeyDiff[];
  readonly totalAdded: number;
  readonly totalModified: number;
  readonly totalRemoved: number;
  readonly totalBalanceChanges: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Kanoniczne głębokie porównanie wartości JSON bez względu na kolejność kluczy w obiektach.
 */
export function deepEqualJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualJson(a[i], b[i])) return false;
    }
    return true;
  }

  if (isPlainRecord(a) && isPlainRecord(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqualJson(a[k], b[k])) return false;
    }
    return true;
  }

  return false;
}

function collectObjectFieldDiffs(
  before: unknown,
  after: unknown,
  prefix: string,
  out: FieldDiff[],
): void {
  if (deepEqualJson(before, after)) {
    return;
  }

  if (isPlainRecord(before) && isPlainRecord(after)) {
    const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const sortedKeys = [...allKeys].sort((a, b) => a.localeCompare(b));
    for (const key of sortedKeys) {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      collectObjectFieldDiffs(before[key], after[key], nextPath, out);
    }
    return;
  }

  out.push({
    path: prefix || '(root)',
    before,
    after,
  });
}

/**
 * Wylicza czytelny diff JSON między stanem bazowym z dysku a bieżącym szkicem w Studio:
 * - dodane / zmodyfikowane / usunięte wpisy w 19 rejestrach,
 * - zmiany w bibliotekach i manifeście,
 * - zmienione klucze GameBalanceConfig z wartościami przed/po.
 */
export function computeStudioDiff(
  baselinePack: ContentPackJson | null,
  draftPack: ContentPackJson,
  baselineBalance: GameBalanceConfig | null,
  draftBalance: GameBalanceConfig,
): StudioDiffReport {
  const manifestFieldDiffs: FieldDiff[] = [];
  if (baselinePack) {
    collectObjectFieldDiffs(baselinePack.manifest, draftPack.manifest, '', manifestFieldDiffs);
  }
  const manifestChanged = manifestFieldDiffs.length > 0;

  const registries: RegistryDiffSummary[] = [];
  let totalAdded = 0;
  let totalModified = 0;
  let totalRemoved = 0;

  for (const meta of REGISTRY_META) {
    const baseList: readonly ContentEntryJson[] = baselinePack?.registries[meta.key] ?? [];
    const draftList: readonly ContentEntryJson[] = draftPack.registries[meta.key] ?? [];

    const baseById = new Map<string, ContentEntryJson>();
    for (const item of baseList) {
      baseById.set(item.id, item);
    }
    const draftById = new Map<string, ContentEntryJson>();
    for (const item of draftList) {
      draftById.set(item.id, item);
    }

    const added: EntryDiff[] = [];
    const modified: EntryDiff[] = [];
    const removed: EntryDiff[] = [];

    for (const draftItem of draftList) {
      const baseItem = baseById.get(draftItem.id);
      if (!baseItem) {
        added.push({
          id: draftItem.id,
          name: draftItem.name,
          kind: 'added',
          changedFields: [],
        });
      } else if (!deepEqualJson(baseItem, draftItem)) {
        const changedFields: FieldDiff[] = [];
        collectObjectFieldDiffs(baseItem, draftItem, '', changedFields);
        modified.push({
          id: draftItem.id,
          name: draftItem.name,
          kind: 'modified',
          changedFields,
        });
      }
    }

    for (const baseItem of baseList) {
      if (!draftById.has(baseItem.id)) {
        removed.push({
          id: baseItem.id,
          name: baseItem.name,
          kind: 'removed',
          changedFields: [],
        });
      }
    }

    if (added.length > 0 || modified.length > 0 || removed.length > 0) {
      registries.push({
        registryKey: meta.key,
        label: meta.label,
        added,
        modified,
        removed,
      });
      totalAdded += added.length;
      totalModified += modified.length;
      totalRemoved += removed.length;
    }
  }

  const libraries: LibraryDiffSummary[] = [];
  for (const libMeta of LIBRARY_META) {
    const baseItems = baselinePack?.libraries[libMeta.key] ?? [];
    const draftItems = draftPack.libraries[libMeta.key] ?? [];
    const changed = !deepEqualJson(baseItems, draftItems);
    if (changed) {
      libraries.push({
        libraryKey: libMeta.key,
        label: libMeta.label,
        beforeCount: baseItems.length,
        afterCount: draftItems.length,
        changed,
      });
    }
  }

  const balanceChanges: BalanceKeyDiff[] = [];
  if (baselineBalance) {
    collectObjectFieldDiffs(baselineBalance, draftBalance, '', balanceChanges);
  } else if (Object.keys(draftBalance).length > 0) {
    collectObjectFieldDiffs({}, draftBalance, '', balanceChanges);
  }

  const hasChanges =
    manifestChanged ||
    totalAdded > 0 ||
    totalModified > 0 ||
    totalRemoved > 0 ||
    libraries.length > 0 ||
    balanceChanges.length > 0;

  return {
    hasChanges,
    manifestChanged,
    manifestFieldDiffs,
    registries,
    libraries,
    balanceChanges,
    totalAdded,
    totalModified,
    totalRemoved,
    totalBalanceChanges: balanceChanges.length,
  };
}
