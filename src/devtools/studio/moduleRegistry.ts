import type { NumericCurveSpec } from '../../game/core/balance/curves';
import type { CombatHookBlueprint } from '../../game/core/blueprints/dsl/combatHooks';
import type { ConditionExpr } from '../../game/core/blueprints/dsl/condition';
import type { FormulaValue } from '../../game/core/blueprints/dsl/formula';
import type { AbilityVfxSpec, VisualSpec } from '../../game/core/shared/baseTypes';
import type { DevApiClient } from '../api/devApiClient';
import type { DevSyncChannel } from '../api/devSyncChannel';
import type {
  BalanceSectionId,
  ContentEntryJson,
  GameBalanceConfig,
  LibraryKey,
  RegistryKey,
} from '../api/types';
import { createVfxPreviewWidget, type VfxPreviewWidget } from '../canvas/vfxPreviewCanvas';
import { renderCombatHookEditor } from '../components/CombatHookEditor';
import { renderConditionExprEditor } from '../components/ConditionExprEditor';
import { renderCurveEditorWidget } from '../components/CurveEditorWidget';
import { renderFormulaExprEditor } from '../components/FormulaExprEditor';
import {
  renderIdPicker,
  type IdPickerOptions,
  type MultiIdPickerOptions,
  type SingleIdPickerOptions,
} from '../components/IdPicker';
import { renderTagEditor } from '../components/TagEditor';
import { renderVisualSpecEditor } from '../components/VisualSpecEditor';
import type { StudioSectionRef, StudioStore } from '../state/StudioStore';

export type StudioToastKind = 'info' | 'success' | 'warning' | 'error';

export type StudioIdPickerOptions =
  | (Omit<SingleIdPickerOptions, 'entries' | 'onJumpToEntry'> & {
      readonly registryKey: RegistryKey;
    })
  | (Omit<MultiIdPickerOptions, 'entries' | 'onJumpToEntry'> & {
      readonly registryKey: RegistryKey;
    });

export interface StudioContext {
  readonly store: StudioStore;
  readonly api: DevApiClient;
  readonly sync: DevSyncChannel;
  navigateTo(section: StudioSectionRef, entryId?: string | null): void;
  jumpToEntry(registryKey: RegistryKey, entryId: string): void;
  notify(kind: StudioToastKind, message: string): void;
  renderIdPicker(options: StudioIdPickerOptions): HTMLElement;
  renderTagEditor(tags: readonly string[], onChange: (nextTags: readonly string[]) => void): HTMLElement;
  renderVisualSpecEditor(spec: VisualSpec | undefined, onChange: (next: VisualSpec, coalesceKey?: string) => void): HTMLElement;
  renderCurveEditor(
    label: string,
    curve: NumericCurveSpec,
    onChange: (next: NumericCurveSpec, coalesceKey?: string) => void,
    baselineCurve?: NumericCurveSpec,
  ): HTMLElement;
  renderFormulaEditor(
    label: string,
    value: FormulaValue,
    onChange: (next: FormulaValue, coalesceKey?: string) => void,
  ): HTMLElement;
  renderConditionEditor(condition: ConditionExpr, onChange: (next: ConditionExpr) => void): HTMLElement;
  renderCombatHookEditor(
    ownerId: string,
    hooks: CombatHookBlueprint | undefined,
    onChange: (next: CombatHookBlueprint) => void,
  ): HTMLElement;
  renderVfxPreview(spec: AbilityVfxSpec): VfxPreviewWidget;
}

export interface DevEditorModule<K extends RegistryKey = RegistryKey> {
  readonly registryKey: K;
  readonly title: string;
  createDefaultEntry?(id: string): ContentEntryJson;
  renderForm(
    container: HTMLElement,
    entry: ContentEntryJson,
    ctx: StudioContext,
    onChange: (next: ContentEntryJson, opts?: { readonly coalesceKey?: string }) => void,
  ): void;
  renderPreview?(container: HTMLElement, entry: ContentEntryJson, ctx: StudioContext): void;
}

export interface BalanceEditorSection {
  readonly sectionId: BalanceSectionId;
  readonly title: string;
  readonly description?: string;
  renderSection(
    container: HTMLElement,
    balance: GameBalanceConfig,
    ctx: StudioContext,
    onChange: (next: GameBalanceConfig, opts?: { readonly coalesceKey?: string }) => void,
  ): void;
}

export interface DevLibraryModule<K extends LibraryKey = LibraryKey> {
  readonly libraryKey: K;
  readonly title: string;
  renderLibrary(
    container: HTMLElement,
    items: readonly Record<string, unknown>[],
    ctx: StudioContext,
    onChange: (next: readonly Record<string, unknown>[], opts?: { readonly coalesceKey?: string }) => void,
  ): void;
}

export interface DevSimulatorModule {
  readonly simulatorId: string;
  readonly title: string;
  readonly description?: string;
  renderSimulator(container: HTMLElement, ctx: StudioContext): void;
}

/**
 * Rejestr modułów edytorów, sekcji balansu, bibliotek oraz symulatorów dla StudioShell.
 */
export class EditorModuleRegistry {
  private readonly editors = new Map<RegistryKey, DevEditorModule<RegistryKey>>();
  private readonly balanceSections = new Map<BalanceSectionId, BalanceEditorSection>();
  private readonly libraries = new Map<LibraryKey, DevLibraryModule<LibraryKey>>();
  private readonly simulators = new Map<string, DevSimulatorModule>();

  registerEditor<K extends RegistryKey>(module: DevEditorModule<K>): this {
    this.editors.set(module.registryKey, module as unknown as DevEditorModule<RegistryKey>);
    return this;
  }

  registerBalanceSection(section: BalanceEditorSection): this {
    this.balanceSections.set(section.sectionId, section);
    return this;
  }

  registerLibrary<K extends LibraryKey>(module: DevLibraryModule<K>): this {
    this.libraries.set(module.libraryKey, module as unknown as DevLibraryModule<LibraryKey>);
    return this;
  }

  registerSimulator(simulator: DevSimulatorModule): this {
    this.simulators.set(simulator.simulatorId, simulator);
    return this;
  }

  getEditor(key: RegistryKey): DevEditorModule<RegistryKey> | undefined {
    return this.editors.get(key);
  }

  getBalanceSection(id: BalanceSectionId): BalanceEditorSection | undefined {
    return this.balanceSections.get(id);
  }

  getLibrary(key: LibraryKey): DevLibraryModule<LibraryKey> | undefined {
    return this.libraries.get(key);
  }

  getSimulator(id: string): DevSimulatorModule | undefined {
    return this.simulators.get(id);
  }

  getSimulators(): readonly DevSimulatorModule[] {
    return [...this.simulators.values()];
  }
}

/**
 * Tworzy pusty rejestr modułów Studio gotowy do podpięcia wyspecjalizowanych edytorów i symulatorów.
 */
export function createEditorRegistry(): EditorModuleRegistry {
  return new EditorModuleRegistry();
}

/**
 * Buduje obiekt `StudioContext` udostępniany wszystkim modułom edytorów i symulatorów.
 */
export function createStudioContext(options: {
  readonly store: StudioStore;
  readonly api: DevApiClient;
  readonly sync: DevSyncChannel;
  readonly notify: (kind: StudioToastKind, message: string) => void;
}): StudioContext {
  const { store, api, sync, notify } = options;

  const navigateTo = (section: StudioSectionRef, entryId?: string | null): void => {
    store.setSection(section, entryId);
  };

  const jumpToEntry = (registryKey: RegistryKey, entryId: string): void => {
    store.setSection({ kind: 'registry', key: registryKey }, entryId);
  };

  return {
    store,
    api,
    sync,
    navigateTo,
    jumpToEntry,
    notify,
    renderIdPicker(opts) {
      const entries = store.getState().draftPack.registries[opts.registryKey] ?? [];
      return renderIdPicker({
        ...opts,
        entries,
        onJumpToEntry: jumpToEntry,
      } as IdPickerOptions);
    },
    renderTagEditor(tags, onChange) {
      return renderTagEditor({
        tags,
        suggestions: store.collectAllTags(),
        onChange,
      });
    },
    renderVisualSpecEditor(spec, onChange) {
      return renderVisualSpecEditor({ spec, onChange });
    },
    renderCurveEditor(label, curve, onChange, baselineCurve) {
      return renderCurveEditorWidget({
        label,
        curve,
        baselineCurve,
        onChange,
      });
    },
    renderFormulaEditor(label, value, onChange) {
      return renderFormulaExprEditor({ label, value, onChange });
    },
    renderConditionEditor(condition, onChange) {
      return renderConditionExprEditor({
        condition,
        pack: store.getState().draftPack,
        onChange,
      });
    },
    renderCombatHookEditor(ownerId, hooks, onChange) {
      return renderCombatHookEditor({
        ownerId,
        value: hooks,
        pack: store.getState().draftPack,
        onChange,
      });
    },
    renderVfxPreview(spec) {
      return createVfxPreviewWidget(spec);
    },
  };
}
