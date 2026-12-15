import {
  LIBRARY_META,
  PREFIX_TO_REGISTRY_KEY,
  REGISTRY_META,
  REGISTRY_META_BY_KEY,
  type BalanceSectionId,
  type ContentEntryJson,
  type ContentPackJson,
  type GameBalanceConfig,
  type LibraryKey,
  type ReferenceEdge,
  type ReferenceGraph,
  type RegistryKey,
  type ValidationIssue,
  type ValidationReport,
} from '../api/types';
import { computeStudioDiff, type StudioDiffReport } from './DiffService';
import { HistoryStack } from './HistoryStack';

export type StudioSectionRef =
  | { readonly kind: 'registry'; readonly key: RegistryKey }
  | { readonly kind: 'balance'; readonly sectionId: BalanceSectionId }
  | { readonly kind: 'library'; readonly key: LibraryKey }
  | { readonly kind: 'simulator'; readonly simulatorId: string };

export interface StudioState {
  readonly draftPack: ContentPackJson;
  readonly draftBalance: GameBalanceConfig;
  readonly baselinePack: ContentPackJson | null;
  readonly baselineBalance: GameBalanceConfig | null;
  readonly activeSection: StudioSectionRef;
  readonly selectedEntryId: string | null;
  readonly validationIssues: readonly ValidationIssue[];
  readonly referenceGraph: ReferenceGraph;
  readonly dirty: boolean;
  readonly revision: string;
  readonly lastSavedAtIso: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export type CompileAndValidateFn = (
  pack: ContentPackJson,
  balance: GameBalanceConfig,
) => ValidationReport;

export type BuildReferenceGraphFn = (pack: ContentPackJson) => ReferenceGraph;

export interface StudioStoreOptions {
  readonly initialPack: ContentPackJson;
  readonly initialBalance: GameBalanceConfig;
  readonly baselinePack?: ContentPackJson | null;
  readonly baselineBalance?: GameBalanceConfig | null;
  readonly revision?: string;
  readonly compileAndValidate?: CompileAndValidateFn;
  readonly buildRefGraph?: BuildReferenceGraphFn;
  readonly maxHistory?: number;
  readonly coalesceMs?: number;
}

interface DraftSnapshot {
  readonly pack: ContentPackJson;
  readonly balance: GameBalanceConfig;
}

const PREFIXED_ID_RE = /^([a-z_]+:)([a-z0-9_]+)$/;

function detectTargetRegistry(id: string): RegistryKey | undefined {
  const match = PREFIXED_ID_RE.exec(id);
  if (!match) return undefined;
  const prefix = match[1];
  return prefix ? PREFIX_TO_REGISTRY_KEY[prefix] : undefined;
}

function collectStringReferences(
  value: unknown,
  path: string,
  fromRegistry: RegistryKey | 'libraries',
  fromId: string,
  edges: ReferenceEdge[],
): void {
  if (typeof value === 'string') {
    const targetReg = detectTargetRegistry(value);
    if (targetReg && !(fromRegistry === targetReg && fromId === value && path === 'id')) {
      edges.push({
        fromRegistry,
        fromId,
        toRegistry: targetReg,
        toId: value,
        fieldPath: path,
      });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      collectStringReferences(value[i], `${path}[${i}]`, fromRegistry, fromId, edges);
    }
    return;
  }

  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if (path === '' && k === 'id') continue;
      const nextPath = path ? `${path}.${k}` : k;
      collectStringReferences(v, nextPath, fromRegistry, fromId, edges);
    }
  }
}

/**
 * Buduje graf referencji krzyżowych pomiędzy wpisami wszystkich 19 rejestrów i 4 bibliotek.
 */
export function buildPackReferenceGraph(pack: ContentPackJson): ReferenceGraph {
  const edges: ReferenceEdge[] = [];

  for (const meta of REGISTRY_META) {
    const list = pack.registries[meta.key] ?? [];
    for (const entry of list) {
      collectStringReferences(entry, '', meta.key, entry.id, edges);
    }
  }

  for (const libMeta of LIBRARY_META) {
    const items = pack.libraries[libMeta.key] ?? [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const itemId =
        item && typeof item.id === 'string' ? item.id : `${libMeta.key}#${i}`;
      collectStringReferences(item, '', 'libraries', itemId, edges);
    }
  }

  const outgoingByNode: Record<string, ReferenceEdge[]> = {};
  const incomingByNode: Record<string, ReferenceEdge[]> = {};

  for (const edge of edges) {
    const outList = outgoingByNode[edge.fromId] ?? (outgoingByNode[edge.fromId] = []);
    outList.push(edge);

    const inList = incomingByNode[edge.toId] ?? (incomingByNode[edge.toId] = []);
    inList.push(edge);
  }

  return {
    edges,
    outgoingByNode,
    incomingByNode,
  };
}

function replaceIdDeep(
  value: unknown,
  oldId: string,
  newId: string,
): { readonly next: unknown; readonly count: number } {
  if (typeof value === 'string') {
    if (value === oldId) {
      return { next: newId, count: 1 };
    }
    return { next: value, count: 0 };
  }

  if (Array.isArray(value)) {
    let total = 0;
    let changed = false;
    const mapped = value.map((item) => {
      const res = replaceIdDeep(item, oldId, newId);
      total += res.count;
      if (res.count > 0) changed = true;
      return res.next;
    });
    return { next: changed ? mapped : value, count: total };
  }

  if (typeof value === 'object' && value !== null) {
    let total = 0;
    let changed = false;
    const nextObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const res = replaceIdDeep(v, oldId, newId);
      nextObj[k] = res.next;
      total += res.count;
      if (res.count > 0) changed = true;
    }
    return { next: changed ? nextObj : value, count: total };
  }

  return { next: value, count: 0 };
}

/**
 * Bezpiecznie zmienia ID wpisu i aktualizuje wszystkie jego wystąpienia w całej paczce treści.
 */
export function renameIdAcrossPack(
  pack: ContentPackJson,
  registryKey: RegistryKey,
  oldId: string,
  newId: string,
): { readonly nextPack: ContentPackJson; readonly updatedReferencesCount: number } {
  let updatedReferencesCount = 0;

  const nextRegistries = { ...pack.registries };
  for (const meta of REGISTRY_META) {
    const list = pack.registries[meta.key] ?? [];
    nextRegistries[meta.key] = list.map((entry) => {
      const res = replaceIdDeep(entry, oldId, newId);
      if (res.count > 0) {
        const decremented = meta.key === registryKey && entry.id === oldId ? res.count - 1 : res.count;
        updatedReferencesCount += Math.max(0, decremented);
        return res.next as ContentEntryJson;
      }
      return entry;
    });
  }

  const nextLibraries = { ...pack.libraries };
  for (const libMeta of LIBRARY_META) {
    const list = pack.libraries[libMeta.key] ?? [];
    nextLibraries[libMeta.key] = list.map((item) => {
      const res = replaceIdDeep(item, oldId, newId);
      updatedReferencesCount += res.count;
      return res.next as Record<string, unknown>;
    });
  }

  return {
    nextPack: {
      ...pack,
      registries: nextRegistries,
      libraries: nextLibraries,
    },
    updatedReferencesCount,
  };
}

/**
 * Domyślny walidator strukturalny (używany gdy nie wstrzyknięto zewnętrznego compiler.ts).
 */
export function defaultCompileAndValidate(
  pack: ContentPackJson,
  _balance: GameBalanceConfig,
): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const existingIdsByRegistry = new Map<RegistryKey, Set<string>>();

  for (const meta of REGISTRY_META) {
    const list = pack.registries[meta.key] ?? [];
    const seen = new Set<string>();
    existingIdsByRegistry.set(meta.key, seen);

    for (const entry of list) {
      if (!entry.id.startsWith(meta.prefix) || entry.id.length <= meta.prefix.length) {
        errors.push({
          severity: 'error',
          registry: meta.key,
          entryId: entry.id,
          path: 'id',
          message: `Nieprawidłowy prefiks ID "${entry.id}" (wymagany "${meta.prefix}").`,
        });
      }
      if (seen.has(entry.id)) {
        errors.push({
          severity: 'error',
          registry: meta.key,
          entryId: entry.id,
          path: 'id',
          message: `Zduplikowane ID "${entry.id}" w rejestrze ${meta.label}.`,
        });
      }
      seen.add(entry.id);

      if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
        warnings.push({
          severity: 'warning',
          registry: meta.key,
          entryId: entry.id,
          path: 'name',
          message: `Wpis "${entry.id}" ma pustą nazwę.`,
        });
      }
    }
  }

  const graph = buildPackReferenceGraph(pack);
  for (const edge of graph.edges) {
    const targetSet = existingIdsByRegistry.get(edge.toRegistry);
    if (!targetSet || !targetSet.has(edge.toId)) {
      errors.push({
        severity: 'error',
        registry: edge.fromRegistry,
        entryId: edge.fromId,
        path: edge.fieldPath,
        message: `Brak docelowego wpisu "${edge.toId}" (pole "${edge.fieldPath}").`,
      });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

export type StudioStateListener = (state: StudioState) => void;

/**
 * Centralny magazyn stanu Dev Content & Balance Studio z Undo/Redo, walidacją DI, grafem referencji i diffem.
 */
export class StudioStore {
  private history: HistoryStack<DraftSnapshot>;
  private state: StudioState;
  private readonly listeners = new Set<StudioStateListener>();
  private readonly compileAndValidate: CompileAndValidateFn;
  private readonly buildRefGraph: BuildReferenceGraphFn;

  constructor(options: StudioStoreOptions) {
    this.compileAndValidate = options.compileAndValidate ?? defaultCompileAndValidate;
    this.buildRefGraph = options.buildRefGraph ?? buildPackReferenceGraph;

    const initialDraft: DraftSnapshot = {
      pack: options.initialPack,
      balance: options.initialBalance,
    };
    this.history = HistoryStack.create(initialDraft, {
      maxSize: options.maxHistory ?? 50,
      coalesceMs: options.coalesceMs ?? 400,
    });

    const baselinePack = options.baselinePack !== undefined ? options.baselinePack : options.initialPack;
    const baselineBalance =
      options.baselineBalance !== undefined ? options.baselineBalance : options.initialBalance;

    const firstId = options.initialPack.registries.domains[0]?.id ?? null;

    this.state = this.computeDerivedState({
      draftPack: initialDraft.pack,
      draftBalance: initialDraft.balance,
      baselinePack,
      baselineBalance,
      activeSection: { kind: 'registry', key: 'domains' },
      selectedEntryId: firstId,
      revision: options.revision ?? 'initial',
      lastSavedAtIso: null,
    });
  }

  private computeDerivedState(base: {
    draftPack: ContentPackJson;
    draftBalance: GameBalanceConfig;
    baselinePack: ContentPackJson | null;
    baselineBalance: GameBalanceConfig | null;
    activeSection: StudioSectionRef;
    selectedEntryId: string | null;
    revision: string;
    lastSavedAtIso: string | null;
  }): StudioState {
    const report = this.compileAndValidate(base.draftPack, base.draftBalance);
    const referenceGraph = this.buildRefGraph(base.draftPack);
    const diff = computeStudioDiff(
      base.baselinePack,
      base.draftPack,
      base.baselineBalance,
      base.draftBalance,
    );

    return {
      draftPack: base.draftPack,
      draftBalance: base.draftBalance,
      baselinePack: base.baselinePack,
      baselineBalance: base.baselineBalance,
      activeSection: base.activeSection,
      selectedEntryId: base.selectedEntryId,
      validationIssues: [...report.errors, ...report.warnings],
      referenceGraph,
      dirty: diff.hasChanges,
      revision: base.revision,
      lastSavedAtIso: base.lastSavedAtIso,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    };
  }

  private commitDraft(
    nextDraft: DraftSnapshot,
    options?: {
      readonly coalesceKey?: string;
      readonly label?: string;
      readonly nowMs?: number;
      readonly selectedEntryId?: string | null;
      readonly activeSection?: StudioSectionRef;
    },
  ): void {
    this.history = this.history.push(nextDraft, {
      coalesceKey: options?.coalesceKey,
      label: options?.label,
      nowMs: options?.nowMs,
    });

    this.state = this.computeDerivedState({
      draftPack: this.history.present.pack,
      draftBalance: this.history.present.balance,
      baselinePack: this.state.baselinePack,
      baselineBalance: this.state.baselineBalance,
      activeSection: options?.activeSection ?? this.state.activeSection,
      selectedEntryId:
        options?.selectedEntryId !== undefined
          ? options.selectedEntryId
          : this.state.selectedEntryId,
      revision: this.state.revision,
      lastSavedAtIso: this.state.lastSavedAtIso,
    });
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      listener(this.state);
    }
  }

  getState(): StudioState {
    return this.state;
  }

  subscribe(listener: StudioStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setSection(section: StudioSectionRef, selectedEntryId?: string | null): void {
    let nextSelected: string | null = selectedEntryId ?? null;
    if (selectedEntryId === undefined && section.kind === 'registry') {
      nextSelected = this.state.draftPack.registries[section.key][0]?.id ?? null;
    }

    this.state = {
      ...this.state,
      activeSection: section,
      selectedEntryId: nextSelected,
    };
    this.emit();
  }

  selectEntry(entryId: string | null): void {
    if (this.state.selectedEntryId === entryId) return;
    this.state = {
      ...this.state,
      selectedEntryId: entryId,
    };
    this.emit();
  }

  createEntry(registryKey: RegistryKey, entry: ContentEntryJson): { ok: boolean; error?: string } {
    const meta = REGISTRY_META_BY_KEY[registryKey];
    if (!entry.id.startsWith(meta.prefix) || entry.id.length <= meta.prefix.length) {
      return { ok: false, error: `ID musi zaczynać się prefiksem "${meta.prefix}".` };
    }
    const existing = this.state.draftPack.registries[registryKey];
    if (existing.some((e) => e.id === entry.id)) {
      return { ok: false, error: `Wpis o ID "${entry.id}" już istnieje.` };
    }

    const nextPack: ContentPackJson = {
      ...this.state.draftPack,
      registries: {
        ...this.state.draftPack.registries,
        [registryKey]: [...existing, entry],
      },
    };

    this.commitDraft(
      { pack: nextPack, balance: this.state.draftBalance },
      {
        label: `Dodaj ${entry.id}`,
        activeSection: { kind: 'registry', key: registryKey },
        selectedEntryId: entry.id,
      },
    );
    return { ok: true };
  }

  duplicateEntry(
    registryKey: RegistryKey,
    sourceId: string,
    newId: string,
  ): { ok: boolean; error?: string } {
    const existing = this.state.draftPack.registries[registryKey];
    const source = existing.find((e) => e.id === sourceId);
    if (!source) {
      return { ok: false, error: `Nie znaleziono wpisu "${sourceId}".` };
    }

    const cloned = JSON.parse(JSON.stringify(source)) as ContentEntryJson;
    return this.createEntry(registryKey, {
      ...cloned,
      id: newId,
      name: `${source.name} (Kopia)`,
    });
  }

  updateEntry(
    registryKey: RegistryKey,
    entryId: string,
    updater: ContentEntryJson | ((prev: ContentEntryJson) => ContentEntryJson),
    options?: { readonly coalesceKey?: string; readonly label?: string; readonly nowMs?: number },
  ): void {
    const list = this.state.draftPack.registries[registryKey];
    const idx = list.findIndex((e) => e.id === entryId);
    if (idx < 0) return;

    const current = list[idx];
    if (!current) return;
    const updated = typeof updater === 'function' ? updater(current) : updater;
    const nextList = [...list.slice(0, idx), updated, ...list.slice(idx + 1)];

    const nextPack: ContentPackJson = {
      ...this.state.draftPack,
      registries: {
        ...this.state.draftPack.registries,
        [registryKey]: nextList,
      },
    };

    this.commitDraft(
      { pack: nextPack, balance: this.state.draftBalance },
      {
        coalesceKey: options?.coalesceKey,
        label: options?.label ?? `Edycja ${entryId}`,
        nowMs: options?.nowMs,
      },
    );
  }

  deleteEntry(registryKey: RegistryKey, entryId: string): void {
    const list = this.state.draftPack.registries[registryKey];
    const nextList = list.filter((e) => e.id !== entryId);
    if (nextList.length === list.length) return;

    const nextPack: ContentPackJson = {
      ...this.state.draftPack,
      registries: {
        ...this.state.draftPack.registries,
        [registryKey]: nextList,
      },
    };

    const nextSelected =
      this.state.selectedEntryId === entryId ? (nextList[0]?.id ?? null) : this.state.selectedEntryId;

    this.commitDraft(
      { pack: nextPack, balance: this.state.draftBalance },
      {
        label: `Usuń ${entryId}`,
        selectedEntryId: nextSelected,
      },
    );
  }

  renameEntryId(
    registryKey: RegistryKey,
    oldId: string,
    newId: string,
  ): { readonly ok: boolean; readonly error?: string; readonly updatedReferencesCount: number } {
    const meta = REGISTRY_META_BY_KEY[registryKey];
    if (!newId.startsWith(meta.prefix) || newId.length <= meta.prefix.length) {
      return {
        ok: false,
        error: `Nowe ID musi zaczynać się prefiksem "${meta.prefix}".`,
        updatedReferencesCount: 0,
      };
    }

    const suffix = newId.slice(meta.prefix.length);
    if (!/^[a-z0-9_]+$/.test(suffix)) {
      return {
        ok: false,
        error: 'Końcówka ID może zawierać wyłącznie małe litery, cyfry i "_".',
        updatedReferencesCount: 0,
      };
    }

    const list = this.state.draftPack.registries[registryKey];
    if (!list.some((e) => e.id === oldId)) {
      return { ok: false, error: `Nie znaleziono wpisu "${oldId}".`, updatedReferencesCount: 0 };
    }
    if (oldId === newId) {
      return { ok: true, updatedReferencesCount: 0 };
    }
    if (list.some((e) => e.id === newId)) {
      return { ok: false, error: `ID "${newId}" już istnieje w tym rejestrze.`, updatedReferencesCount: 0 };
    }

    const { nextPack, updatedReferencesCount } = renameIdAcrossPack(
      this.state.draftPack,
      registryKey,
      oldId,
      newId,
    );

    this.commitDraft(
      { pack: nextPack, balance: this.state.draftBalance },
      {
        label: `Zmiana ID ${oldId} -> ${newId}`,
        selectedEntryId: this.state.selectedEntryId === oldId ? newId : this.state.selectedEntryId,
      },
    );

    return { ok: true, updatedReferencesCount };
  }

  updateBalance(
    updater: GameBalanceConfig | ((prev: GameBalanceConfig) => GameBalanceConfig),
    options?: { readonly coalesceKey?: string; readonly label?: string; readonly nowMs?: number },
  ): void {
    const nextBalance =
      typeof updater === 'function' ? updater(this.state.draftBalance) : updater;

    this.commitDraft(
      { pack: this.state.draftPack, balance: nextBalance },
      {
        coalesceKey: options?.coalesceKey,
        label: options?.label ?? 'Edycja balansu',
        nowMs: options?.nowMs,
      },
    );
  }

  updateLibrary(
    libraryKey: LibraryKey,
    items: readonly Record<string, unknown>[],
    options?: { readonly coalesceKey?: string; readonly label?: string; readonly nowMs?: number },
  ): void {
    const nextPack: ContentPackJson = {
      ...this.state.draftPack,
      libraries: {
        ...this.state.draftPack.libraries,
        [libraryKey]: items,
      },
    };

    this.commitDraft(
      { pack: nextPack, balance: this.state.draftBalance },
      {
        coalesceKey: options?.coalesceKey,
        label: options?.label ?? `Edycja biblioteki ${libraryKey}`,
        nowMs: options?.nowMs,
      },
    );
  }

  replaceAllDraft(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
    label = 'Import lub przywrócenie paczki',
  ): void {
    let nextSelected = this.state.selectedEntryId;
    if (this.state.activeSection.kind === 'registry') {
      const list = pack.registries[this.state.activeSection.key];
      if (!list.some((e) => e.id === nextSelected)) {
        nextSelected = list[0]?.id ?? null;
      }
    }

    this.commitDraft({ pack, balance }, { label, selectedEntryId: nextSelected });
  }

  markSavedAsBaseline(revision: string, savedAtIso = new Date().toISOString()): void {
    this.state = this.computeDerivedState({
      draftPack: this.state.draftPack,
      draftBalance: this.state.draftBalance,
      baselinePack: this.state.draftPack,
      baselineBalance: this.state.draftBalance,
      activeSection: this.state.activeSection,
      selectedEntryId: this.state.selectedEntryId,
      revision,
      lastSavedAtIso: savedAtIso,
    });
    this.emit();
  }

  resetToLoadedBaseline(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
    revision: string,
  ): void {
    this.history = this.history.reset({ pack, balance });
    const nextSelected =
      this.state.activeSection.kind === 'registry'
        ? (pack.registries[this.state.activeSection.key][0]?.id ?? null)
        : null;

    this.state = this.computeDerivedState({
      draftPack: pack,
      draftBalance: balance,
      baselinePack: pack,
      baselineBalance: balance,
      activeSection: this.state.activeSection,
      selectedEntryId: nextSelected,
      revision,
      lastSavedAtIso: this.state.lastSavedAtIso,
    });
    this.emit();
  }

  undo(): boolean {
    if (!this.history.canUndo) return false;
    this.history = this.history.undo();
    const present = this.history.present;

    let nextSelected = this.state.selectedEntryId;
    if (this.state.activeSection.kind === 'registry') {
      const list = present.pack.registries[this.state.activeSection.key];
      if (nextSelected && !list.some((e) => e.id === nextSelected)) {
        nextSelected = list[0]?.id ?? null;
      }
    }

    this.state = this.computeDerivedState({
      draftPack: present.pack,
      draftBalance: present.balance,
      baselinePack: this.state.baselinePack,
      baselineBalance: this.state.baselineBalance,
      activeSection: this.state.activeSection,
      selectedEntryId: nextSelected,
      revision: this.state.revision,
      lastSavedAtIso: this.state.lastSavedAtIso,
    });
    this.emit();
    return true;
  }

  redo(): boolean {
    if (!this.history.canRedo) return false;
    this.history = this.history.redo();
    const present = this.history.present;

    this.state = this.computeDerivedState({
      draftPack: present.pack,
      draftBalance: present.balance,
      baselinePack: this.state.baselinePack,
      baselineBalance: this.state.baselineBalance,
      activeSection: this.state.activeSection,
      selectedEntryId: this.state.selectedEntryId,
      revision: this.state.revision,
      lastSavedAtIso: this.state.lastSavedAtIso,
    });
    this.emit();
    return true;
  }

  getDiff(): StudioDiffReport {
    return computeStudioDiff(
      this.state.baselinePack,
      this.state.draftPack,
      this.state.baselineBalance,
      this.state.draftBalance,
    );
  }

  collectAllTags(): readonly string[] {
    const tags = new Set<string>();
    for (const meta of REGISTRY_META) {
      for (const entry of this.state.draftPack.registries[meta.key]) {
        if (Array.isArray(entry.tags)) {
          for (const t of entry.tags) {
            if (typeof t === 'string' && t.trim().length > 0) {
              tags.add(t.trim());
            }
          }
        }
      }
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }
}
