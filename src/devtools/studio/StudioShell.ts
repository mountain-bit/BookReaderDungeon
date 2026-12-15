import type { NumericCurveSpec } from '../../game/core/balance/curves';
import type { CombatHookBlueprint } from '../../game/core/blueprints/dsl/combatHooks';
import type { AbilityVfxSpec, VisualSpec } from '../../game/core/shared/baseTypes';
import type { DevApiClient } from '../api/devApiClient';
import type { DevSyncChannel } from '../api/devSyncChannel';
import {
  BALANCE_SECTIONS_META,
  LIBRARY_META,
  REGISTRY_GROUPS,
  REGISTRY_META,
  REGISTRY_META_BY_KEY,
  type BalanceSectionId,
  type ContentEntryJson,
  type LibraryKey,
  type RegistryKey,
  type ValidationIssue,
} from '../api/types';
import { createVfxPreviewWidget, type VfxPreviewWidget } from '../canvas/vfxPreviewCanvas';
import { renderCombatHookEditor } from '../components/CombatHookEditor';
import { renderCurveEditorWidget } from '../components/CurveEditorWidget';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  textInput,
  textareaInput,
} from '../components/devDomHelpers';
import { openDiffModal } from '../components/DiffModal';
import { renderReferenceGraphPanel } from '../components/ReferenceGraphPanel';
import { renderTagEditor } from '../components/TagEditor';
import { isRegistryKeyString, ValidationPanel } from '../components/ValidationPanel';
import { renderVisualSpecEditor, renderVisualSpecPreviewCanvas } from '../components/VisualSpecEditor';
import type { StudioState, StudioStore } from '../state/StudioStore';
import {
  createStudioContext,
  type EditorModuleRegistry,
  type StudioContext,
  type StudioToastKind,
} from './moduleRegistry';

export interface StudioShellOptions {
  readonly root: HTMLElement;
  readonly store: StudioStore;
  readonly api: DevApiClient;
  readonly sync: DevSyncChannel;
  readonly moduleRegistry: EditorModuleRegistry;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumericCurveSpec(value: unknown): value is NumericCurveSpec {
  if (!isPlainRecord(value)) return false;
  return (
    value.kind === 'linear' ||
    value.kind === 'exponential' ||
    value.kind === 'polynomial' ||
    value.kind === 'table'
  );
}

function isAbilityVfxSpec(value: unknown): value is AbilityVfxSpec {
  return isPlainRecord(value) && typeof value.kind === 'string' && typeof value.color === 'number';
}

function isVisualSpec(value: unknown): value is VisualSpec {
  return isPlainRecord(value) && typeof value.shape === 'string' && typeof value.primaryColor === 'number';
}

type FocusScope = 'editor-pane' | 'list-pane' | 'workspace' | 'inspector-ref';

interface CapturedFocusControl {
  readonly scope: FocusScope;
  readonly focusKey: string | null;
  readonly controlIndex: number;
  readonly tagName: string;
  readonly inputType: string | null;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
}

interface CapturedWorkspaceUiState {
  readonly sidebarScrollTop: number;
  readonly workspaceScrollTop: number;
  readonly editorPaneScrollTop: number;
  readonly listItemsScrollTop: number;
  readonly focus: CapturedFocusControl | null;
}

const NON_SELECTABLE_INPUT_TYPES = new Set([
  'number',
  'checkbox',
  'radio',
  'color',
  'range',
  'file',
  'button',
  'submit',
  'reset',
]);

function getNormalizedControlType(el: HTMLElement): string | null {
  if (el.tagName !== 'INPUT') return null;
  const raw = (el as HTMLInputElement).type || el.getAttribute('type') || 'text';
  return raw.toLowerCase();
}

function canRestoreSelection(el: HTMLElement, inputType: string | null): boolean {
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return inputType === null || !NON_SELECTABLE_INPUT_TYPES.has(inputType);
}

/**
 * 3-kolumnowa powłoka UI Dev Content & Balance Studio (Topbar + Sidebar + Workspace + Inspector).
 */
export class StudioShell {
  private readonly ctx: StudioContext;
  private readonly topbarEl: HTMLElement;
  private readonly sidebarEl: HTMLElement;
  private readonly workspaceEl: HTMLElement;
  private readonly inspectorPreviewEl: HTMLElement;
  private readonly inspectorRefGraphEl: HTMLElement;
  private readonly inspectorValidationPanel: ValidationPanel;
  private readonly toastHostEl: HTMLElement;
  private readonly fileInputEl: HTMLInputElement;

  private entrySearchQuery = '';
  private activeWorkspaceTab: 'form' | 'json' = 'form';
  private lastRenderContextKey = '';
  private gameConnected = false;
  private gamePhaseLabel = '';
  private activeVfxWidget: VfxPreviewWidget | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private unsubscribeSync: (() => void) | null = null;

  constructor(private readonly options: StudioShellOptions) {
    this.ctx = createStudioContext({
      store: options.store,
      api: options.api,
      sync: options.sync,
      notify: (kind, msg) => this.showToast(kind, msg),
    });

    const shell = el('div', { className: 'dev-shell' });
    this.topbarEl = el('header', { className: 'dev-topbar' });
    const mainGrid = el('div', { className: 'dev-main-grid' });
    this.sidebarEl = el('aside', { className: 'dev-sidebar' });
    this.workspaceEl = el('main', { className: 'dev-workspace' });

    const inspectorEl = el('aside', { className: 'dev-inspector' });
    this.inspectorPreviewEl = el('div');
    this.inspectorRefGraphEl = el('div', { className: 'dev-field-row' });
    const validationHolder = el('div');
    this.inspectorValidationPanel = new ValidationPanel(validationHolder);
    inspectorEl.append(this.inspectorPreviewEl, this.inspectorRefGraphEl, validationHolder);

    mainGrid.append(this.sidebarEl, this.workspaceEl, inspectorEl);
    this.toastHostEl = el('div', { className: 'dev-toast-host' });

    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.accept = '.json,application/json';
    this.fileInputEl.style.display = 'none';
    this.fileInputEl.addEventListener('change', () => {
      const file = this.fileInputEl.files?.[0];
      this.fileInputEl.value = '';
      if (!file) return;
      void this.handleImportFile(file);
    });

    shell.append(this.topbarEl, mainGrid, this.toastHostEl, this.fileInputEl);
    clearChildren(options.root);
    options.root.appendChild(shell);

    this.unsubscribeStore = options.store.subscribe((state) => {
      this.render(state);
    });

    this.unsubscribeSync = options.sync.subscribe((msg) => {
      if (msg.type === 'game:status_ping') {
        this.gameConnected = true;
        this.gamePhaseLabel = msg.phase ?? 'aktywna';
        this.renderTopbar(options.store.getState());
      }
    });

    options.sync.pingStudio();
    this.render(options.store.getState());
  }

  dispose(): void {
    this.activeVfxWidget?.destroy();
    this.activeVfxWidget = null;
    this.unsubscribeStore?.();
    this.unsubscribeSync?.();
  }

  showToast(kind: StudioToastKind, message: string): void {
    const toast = el('div', {
      className: `dev-toast is-${kind}`,
      text: message,
    });
    this.toastHostEl.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  openSaveDiffModal(): void {
    const state = this.options.store.getState();
    const errorCount = state.validationIssues.filter((i) => i.severity === 'error').length;
    const warningCount = state.validationIssues.filter((i) => i.severity === 'warning').length;

    openDiffModal({
      diff: this.options.store.getDiff(),
      errorCount,
      warningCount,
      onConfirmSave: async () => {
        try {
          const res = await this.options.api.saveContent(state.draftPack, state.draftBalance);
          this.options.store.markSavedAsBaseline(res.revision);
          this.showToast(
            'success',
            res.changedFiles.length > 0
              ? `Zapisano ${res.changedFiles.length} plików (${res.revision}).`
              : 'Brak nowych zmian na dysku.',
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Błąd zapisu na dysk.';
          this.showToast('error', msg);
          throw err;
        }
      },
      onClose: () => undefined,
    });
  }

  private async openBackupsModal(): Promise<void> {
    const backdrop = el('div', { className: 'dev-modal-backdrop' });
    const modal = el('div', { className: 'dev-modal' });
    const closeModal = () => backdrop.remove();

    const header = el(
      'div',
      { className: 'dev-modal-header' },
      el('strong', { text: 'Snapshoty Backupów (.devtools-backups)' }),
      btn('Zamknij', closeModal, { size: 'sm', variant: 'ghost' }),
    );
    const body = el('div', { className: 'dev-modal-body' }, el('span', { text: 'Ładowanie listy backupów...' }));
    modal.append(header, body);
    backdrop.appendChild(modal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });
    document.body.appendChild(backdrop);

    try {
      const backups = await this.options.api.listBackups();
      clearChildren(body);
      if (backups.length === 0) {
        body.appendChild(el('div', { className: 'dev-empty-state', text: 'Brak zapisanych snapshotów backupów.' }));
        return;
      }

      for (const b of backups) {
        body.appendChild(
          el(
            'div',
            { className: 'dev-card' },
            el(
              'div',
              { className: 'dev-row-between' },
              el(
                'div',
                { className: 'dev-row' },
                el('code', { text: b.id }),
                badge(`${b.filesCount} plików`, 'accent'),
              ),
              btn(
                'Przywróć snapshot',
                () => {
                  void this.handleRestoreBackup(b.id, closeModal);
                },
                { size: 'sm', variant: 'gold' },
              ),
            ),
            el('div', {
              className: 'dev-field-hint',
              text: `Utworzono: ${b.createdAtIso} • Pliki: ${b.files.slice(0, 6).join(', ')}${b.files.length > 6 ? '...' : ''}`,
            }),
          ),
        );
      }
    } catch (err) {
      clearChildren(body);
      body.appendChild(
        badge(err instanceof Error ? err.message : 'Nie udało się pobrać listy backupów.', 'error'),
      );
    }
  }

  private async handleRestoreBackup(backupId: string, closeModal: () => void): Promise<void> {
    try {
      const restoreRes = await this.options.api.restoreBackup(backupId);
      const reloaded = await this.options.api.fetchContent();
      if (reloaded.pack && reloaded.balance) {
        this.options.store.resetToLoadedBaseline(
          reloaded.pack,
          reloaded.balance,
          restoreRes.revision,
        );
      }
      this.showToast('success', `Przywrócono snapshot "${backupId}".`);
      closeModal();
    } catch (err) {
      this.showToast('error', err instanceof Error ? err.message : 'Błąd przywracania backupu.');
    }
  }

  private async handleImportFile(file: File): Promise<void> {
    try {
      const imported = await this.options.api.readBundleFromFile(file);
      const state = this.options.store.getState();
      this.options.store.replaceAllDraft(
        imported.pack ?? state.draftPack,
        imported.balance ?? state.draftBalance,
        `Import z pliku ${file.name}`,
      );
      this.showToast('success', `Zaimportowano dane z pliku "${file.name}".`);
    } catch (err) {
      this.showToast('error', err instanceof Error ? err.message : 'Nie udało się zaimportować JSON.');
    }
  }

  private getRenderContextKey(state: StudioState): string {
    return `${JSON.stringify(state.activeSection)}|${state.selectedEntryId ?? ''}|${this.activeWorkspaceTab}`;
  }

  private resolveFocusScopeContainer(scope: FocusScope): HTMLElement | null {
    if (scope === 'editor-pane') {
      return this.workspaceEl.querySelector('.dev-editor-pane');
    }
    if (scope === 'list-pane') {
      return this.workspaceEl.querySelector('.dev-entry-list-pane');
    }
    if (scope === 'workspace') {
      return this.workspaceEl;
    }
    return this.inspectorRefGraphEl;
  }

  private captureWorkspaceUiState(): CapturedWorkspaceUiState {
    const editorPane = this.workspaceEl.querySelector('.dev-editor-pane') as HTMLElement | null;
    const listItems = this.workspaceEl.querySelector('.dev-entry-list-items') as HTMLElement | null;
    const listPane = this.workspaceEl.querySelector('.dev-entry-list-pane') as HTMLElement | null;

    let focus: CapturedFocusControl | null = null;
    const activeEl =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT')
    ) {
      let scope: FocusScope | null = null;
      let scopeContainer: HTMLElement | null = null;

      if (editorPane && editorPane.contains(activeEl)) {
        scope = 'editor-pane';
        scopeContainer = editorPane;
      } else if (listPane && listPane.contains(activeEl)) {
        scope = 'list-pane';
        scopeContainer = listPane;
      } else if (this.workspaceEl.contains(activeEl)) {
        scope = 'workspace';
        scopeContainer = this.workspaceEl;
      } else if (this.inspectorRefGraphEl.contains(activeEl)) {
        scope = 'inspector-ref';
        scopeContainer = this.inspectorRefGraphEl;
      }

      if (scope && scopeContainer) {
        const controls = Array.from(scopeContainer.querySelectorAll('input, textarea, select'));
        const controlIndex = controls.indexOf(activeEl);
        const inputType = getNormalizedControlType(activeEl);
        let selectionStart: number | null = null;
        let selectionEnd: number | null = null;

        if (canRestoreSelection(activeEl, inputType)) {
          try {
            const textControl = activeEl as HTMLInputElement | HTMLTextAreaElement;
            selectionStart = typeof textControl.selectionStart === 'number' ? textControl.selectionStart : null;
            selectionEnd = typeof textControl.selectionEnd === 'number' ? textControl.selectionEnd : null;
          } catch {
            selectionStart = null;
            selectionEnd = null;
          }
        }

        focus = {
          scope,
          focusKey: activeEl.getAttribute('data-dev-focus-key'),
          controlIndex,
          tagName: activeEl.tagName,
          inputType,
          selectionStart,
          selectionEnd,
        };
      }
    }

    return {
      sidebarScrollTop: this.sidebarEl.scrollTop ?? 0,
      workspaceScrollTop: this.workspaceEl.scrollTop ?? 0,
      editorPaneScrollTop: editorPane?.scrollTop ?? 0,
      listItemsScrollTop: listItems?.scrollTop ?? 0,
      focus,
    };
  }

  private restoreWorkspaceUiState(
    captured: CapturedWorkspaceUiState,
    sameContext: boolean,
  ): void {
    this.sidebarEl.scrollTop = captured.sidebarScrollTop;
    if (!sameContext) {
      return;
    }

    const editorPane = this.workspaceEl.querySelector('.dev-editor-pane') as HTMLElement | null;
    const listItems = this.workspaceEl.querySelector('.dev-entry-list-items') as HTMLElement | null;

    this.workspaceEl.scrollTop = captured.workspaceScrollTop;
    if (editorPane) editorPane.scrollTop = captured.editorPaneScrollTop;
    if (listItems) listItems.scrollTop = captured.listItemsScrollTop;

    if (!captured.focus) {
      return;
    }

    const scopeContainer = this.resolveFocusScopeContainer(captured.focus.scope);
    if (!scopeContainer) {
      return;
    }

    let target: HTMLElement | null = null;
    if (captured.focus.focusKey) {
      const escaped = captured.focus.focusKey.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      target = scopeContainer.querySelector(`[data-dev-focus-key="${escaped}"]`);
    }

    if (!target && captured.focus.controlIndex >= 0) {
      const controls = Array.from(scopeContainer.querySelectorAll('input, textarea, select')) as HTMLElement[];
      const candidate = controls[captured.focus.controlIndex] ?? null;
      if (
        candidate &&
        candidate.tagName === captured.focus.tagName &&
        getNormalizedControlType(candidate) === captured.focus.inputType
      ) {
        target = candidate;
      }
    }

    if (!target) {
      return;
    }

    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }

    if (
      canRestoreSelection(target, getNormalizedControlType(target)) &&
      captured.focus.selectionStart !== null &&
      captured.focus.selectionEnd !== null
    ) {
      try {
        (target as HTMLInputElement | HTMLTextAreaElement).setSelectionRange(
          captured.focus.selectionStart,
          captured.focus.selectionEnd,
        );
      } catch {
        // Ignoruj typy kontrolek nieobsługujące zakresu selekcji
      }
    }

    // Upewnij się, że pozycja scrolla nie przesunęła się przy focusie
    this.workspaceEl.scrollTop = captured.workspaceScrollTop;
    if (editorPane) editorPane.scrollTop = captured.editorPaneScrollTop;
    if (listItems) listItems.scrollTop = captured.listItemsScrollTop;
  }

  private render(state: StudioState): void {
    const nextContextKey = this.getRenderContextKey(state);
    const sameContext = this.lastRenderContextKey === nextContextKey;
    const captured = this.captureWorkspaceUiState();

    this.renderTopbar(state);
    this.renderSidebar(state);
    this.renderWorkspace(state);
    this.renderInspector(state);

    this.restoreWorkspaceUiState(captured, sameContext);
    this.lastRenderContextKey = nextContextKey;
  }

  private renderTopbar(state: StudioState): void {
    clearChildren(this.topbarEl);

    const statusDot = el('span', {
      className: this.gameConnected ? 'dev-status-dot is-online' : 'dev-status-dot',
    });

    const left = el(
      'div',
      { className: 'dev-topbar-group' },
      el('span', { className: 'dev-brand', text: 'GraBookReaders Studio' }),
      badge(`rev: ${state.revision}`, 'default'),
      state.dirty ? badge('Niezapisane zmiany', 'warn') : badge('Czysty stan', 'ok'),
      el(
        'span',
        { className: 'dev-badge', title: 'Status synchronizacji przez BroadcastChannel' },
        statusDot,
        this.gameConnected ? `Gra online (${this.gamePhaseLabel})` : 'Gra offline',
      ),
      btn(
        'Ping',
        () => {
          this.options.sync.pingStudio();
          this.showToast('info', 'Wysłano ping do okna gry.');
        },
        { size: 'sm', variant: 'ghost' },
      ),
    );

    const right = el(
      'div',
      { className: 'dev-topbar-group' },
      btn('Cofnij', () => this.options.store.undo(), {
        size: 'sm',
        disabled: !state.canUndo,
        title: 'Ctrl+Z',
      }),
      btn('Ponów', () => this.options.store.redo(), {
        size: 'sm',
        disabled: !state.canRedo,
        title: 'Ctrl+Y / Ctrl+Shift+Z',
      }),
      btn(
        'Podgląd na żywo (Push)',
        () => {
          this.options.sync.pushPreview(state.draftPack, state.draftBalance);
          this.showToast('info', 'Wypchnięto podgląd paczki na żywo przez BroadcastChannel.');
        },
        { size: 'sm', variant: 'primary' },
      ),
      btn(
        'Diff & Zapisz',
        () => this.openSaveDiffModal(),
        {
          size: 'sm',
          variant: state.dirty ? 'success' : 'default',
          title: 'Ctrl+S',
        },
      ),
      btn('Backupy', () => void this.openBackupsModal(), { size: 'sm' }),
      btn(
        'Eksport JSON',
        () => {
          this.options.api.downloadBundleJson(state.draftPack, state.draftBalance);
          this.showToast('success', 'Wyeksportowano pełny pakiet JSON.');
        },
        { size: 'sm', variant: 'ghost' },
      ),
      btn('Import JSON', () => this.fileInputEl.click(), { size: 'sm', variant: 'ghost' }),
    );

    this.topbarEl.append(left, right);
  }

  private renderSidebar(state: StudioState): void {
    clearChildren(this.sidebarEl);

    const errorCountByRegistry = new Map<string, number>();
    for (const issue of state.validationIssues) {
      if (issue.severity === 'error' && issue.registry) {
        errorCountByRegistry.set(
          issue.registry,
          (errorCountByRegistry.get(issue.registry) ?? 0) + 1,
        );
      }
    }

    // 4 grupy 19 rejestrów
    for (const group of REGISTRY_GROUPS) {
      const groupEl = el('div', { className: 'dev-nav-group' });
      groupEl.appendChild(el('div', { className: 'dev-nav-group-title', text: group.label }));

      for (const meta of REGISTRY_META.filter((m) => m.group === group.id)) {
        const isActive =
          state.activeSection.kind === 'registry' && state.activeSection.key === meta.key;
        const count = state.draftPack.registries[meta.key].length;
        const errCount = errorCountByRegistry.get(meta.key) ?? 0;

        const navBtn = el(
          'button',
          {
            className: isActive ? 'dev-nav-item is-active' : 'dev-nav-item',
            attrs: { type: 'button' },
            onClick: () => this.options.store.setSection({ kind: 'registry', key: meta.key }),
          },
          el('span', { text: meta.label }),
          el(
            'span',
            { className: 'dev-nav-meta' },
            errCount > 0 ? badge(String(errCount), 'error') : null,
            badge(String(count), 'default'),
          ),
        );
        groupEl.appendChild(navBtn);
      }

      this.sidebarEl.appendChild(groupEl);
    }

    // 12 sekcji balansu
    const balanceErrCount = errorCountByRegistry.get('balance') ?? 0;
    const balanceGroup = el(
      'div',
      { className: 'dev-nav-group' },
      el(
        'div',
        { className: 'dev-nav-group-title' },
        `Balans (12 sekcji)${balanceErrCount > 0 ? ` • ${balanceErrCount} bł.` : ''}`,
      ),
    );
    for (const sec of BALANCE_SECTIONS_META) {
      const isActive =
        state.activeSection.kind === 'balance' && state.activeSection.sectionId === sec.id;
      balanceGroup.appendChild(
        el(
          'button',
          {
            className: isActive ? 'dev-nav-item is-active' : 'dev-nav-item',
            attrs: { type: 'button' },
            onClick: () =>
              this.options.store.setSection({ kind: 'balance', sectionId: sec.id }, null),
          },
          el('span', { text: sec.label }),
        ),
      );
    }
    this.sidebarEl.appendChild(balanceGroup);

    // 4 biblioteki
    const libsGroup = el(
      'div',
      { className: 'dev-nav-group' },
      el('div', { className: 'dev-nav-group-title', text: 'Biblioteki Presetów' }),
    );
    for (const lib of LIBRARY_META) {
      const isActive =
        state.activeSection.kind === 'library' && state.activeSection.key === lib.key;
      const count = state.draftPack.libraries[lib.key].length;
      libsGroup.appendChild(
        el(
          'button',
          {
            className: isActive ? 'dev-nav-item is-active' : 'dev-nav-item',
            attrs: { type: 'button' },
            onClick: () => this.options.store.setSection({ kind: 'library', key: lib.key }, null),
          },
          el('span', { text: lib.label }),
          badge(String(count), 'default'),
        ),
      );
    }
    this.sidebarEl.appendChild(libsGroup);

    // Symulatory
    const sims = this.options.moduleRegistry.getSimulators();
    const simGroup = el(
      'div',
      { className: 'dev-nav-group' },
      el('div', { className: 'dev-nav-group-title', text: 'Symulatory Balansu' }),
    );
    if (sims.length === 0) {
      simGroup.appendChild(
        el(
          'button',
          {
            className:
              state.activeSection.kind === 'simulator' ? 'dev-nav-item is-active' : 'dev-nav-item',
            attrs: { type: 'button' },
            onClick: () =>
              this.options.store.setSection({ kind: 'simulator', simulatorId: 'default' }, null),
          },
          el('span', { text: 'Sandbox & Symulacje' }),
          badge('Wkrótce', 'accent'),
        ),
      );
    } else {
      for (const sim of sims) {
        const isActive =
          state.activeSection.kind === 'simulator' &&
          state.activeSection.simulatorId === sim.simulatorId;
        simGroup.appendChild(
          el(
            'button',
            {
              className: isActive ? 'dev-nav-item is-active' : 'dev-nav-item',
              attrs: { type: 'button' },
              onClick: () =>
                this.options.store.setSection(
                  { kind: 'simulator', simulatorId: sim.simulatorId },
                  null,
                ),
            },
            el('span', { text: sim.title }),
          ),
        );
      }
    }
    this.sidebarEl.appendChild(simGroup);
  }

  private renderWorkspace(state: StudioState): void {
    clearChildren(this.workspaceEl);

    if (state.activeSection.kind === 'registry') {
      this.renderRegistryWorkspace(state, state.activeSection.key);
      return;
    }
    if (state.activeSection.kind === 'balance') {
      this.renderBalanceWorkspace(state, state.activeSection.sectionId);
      return;
    }
    if (state.activeSection.kind === 'library') {
      this.renderLibraryWorkspace(state, state.activeSection.key);
      return;
    }
    this.renderSimulatorWorkspace(state.activeSection.simulatorId);
  }

  private renderRegistryWorkspace(state: StudioState, regKey: RegistryKey): void {
    const meta = REGISTRY_META_BY_KEY[regKey];
    const entries = state.draftPack.registries[regKey];
    const selectedEntry = entries.find((e) => e.id === state.selectedEntryId) ?? entries[0] ?? null;

    const header = el(
      'div',
      { className: 'dev-workspace-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'dev-workspace-title', text: `${meta.label} (${entries.length})` }),
        el('div', {
          className: 'dev-workspace-subtitle',
          text: `Plik: src/game/content/data/${meta.fileName} • Prefiks: ${meta.prefix}`,
        }),
      ),
      el(
        'div',
        { className: 'dev-tabs' },
        btn(
          'Formularz',
          () => {
            this.activeWorkspaceTab = 'form';
            this.renderWorkspace(this.options.store.getState());
          },
          { size: 'sm', active: this.activeWorkspaceTab === 'form' },
        ),
        btn(
          'JSON',
          () => {
            this.activeWorkspaceTab = 'json';
            this.renderWorkspace(this.options.store.getState());
          },
          { size: 'sm', active: this.activeWorkspaceTab === 'json' },
        ),
      ),
    );

    const split = el('div', { className: 'dev-registry-split' });

    // Lewa kolumna: lista wpisów
    const listPane = el('div', { className: 'dev-entry-list-pane' });
    const searchBox = document.createElement('input');
    searchBox.type = 'search';
    searchBox.className = 'dev-input';
    searchBox.placeholder = 'Filtruj po ID lub nazwie...';
    searchBox.value = this.entrySearchQuery;

    const toolbar = el(
      'div',
      { className: 'dev-entry-list-toolbar' },
      searchBox,
      el(
        'div',
        { className: 'dev-row' },
        btn(
          '+ Nowy',
          () => {
            const mod = this.options.moduleRegistry.getEditor(regKey);
            let idx = entries.length + 1;
            let newId = `${meta.prefix}nowy_${idx}`;
            while (entries.some((e) => e.id === newId)) {
              idx += 1;
              newId = `${meta.prefix}nowy_${idx}`;
            }
            const created: ContentEntryJson = mod?.createDefaultEntry?.(newId) ?? {
              id: newId,
              name: `Nowy wpis (${meta.label})`,
              description: '',
              tags: [],
            };
            this.options.store.createEntry(regKey, created);
          },
          { size: 'sm', variant: 'primary' },
        ),
        btn(
          'Duplikuj',
          () => {
            if (!selectedEntry) return;
            let idx = 1;
            let copyId = `${selectedEntry.id}_copy`;
            while (entries.some((e) => e.id === copyId)) {
              idx += 1;
              copyId = `${selectedEntry.id}_copy_${idx}`;
            }
            this.options.store.duplicateEntry(regKey, selectedEntry.id, copyId);
          },
          { size: 'sm', disabled: !selectedEntry },
        ),
        btn(
          'Usuń',
          () => {
            if (!selectedEntry) return;
            this.options.store.deleteEntry(regKey, selectedEntry.id);
          },
          { size: 'sm', variant: 'danger', disabled: !selectedEntry },
        ),
      ),
    );

    const listItemsEl = el('div', { className: 'dev-entry-list-items' });
    const errorEntryIds = new Set(
      state.validationIssues
        .filter((i) => i.severity === 'error' && i.entryId)
        .map((i) => i.entryId as string),
    );

    const renderListItems = () => {
      clearChildren(listItemsEl);
      const q = this.entrySearchQuery.trim().toLowerCase();
      const filtered = q
        ? entries.filter(
            (e) => e.id.toLowerCase().includes(q) || e.name.toLowerCase().includes(q),
          )
        : entries;

      if (filtered.length === 0) {
        listItemsEl.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak wpisów w tej liście.' }),
        );
        return;
      }

      for (const entry of filtered) {
        const isSelected = selectedEntry?.id === entry.id;
        const hasError = errorEntryIds.has(entry.id);
        listItemsEl.appendChild(
          el(
            'button',
            {
              className: isSelected ? 'dev-entry-row is-active' : 'dev-entry-row',
              attrs: { type: 'button' },
              onClick: () => this.options.store.selectEntry(entry.id),
            },
            el(
              'div',
              { className: 'dev-entry-row-title' },
              el('span', { text: entry.name || '(bez nazwy)' }),
              hasError ? badge('!', 'error') : null,
            ),
            el('div', { className: 'dev-entry-row-id', text: entry.id }),
          ),
        );
      }
    };

    searchBox.addEventListener('input', () => {
      this.entrySearchQuery = searchBox.value;
      renderListItems();
    });
    renderListItems();
    listPane.append(toolbar, listItemsEl);

    // Prawa kolumna: formularz lub JSON
    const editorPane = el('div', { className: 'dev-editor-pane' });
    if (!selectedEntry) {
      editorPane.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Wybierz wpis z listy lub kliknij "+ Nowy", aby utworzyć definicję.',
        }),
      );
    } else if (this.activeWorkspaceTab === 'json') {
      this.renderEntryJsonTab(editorPane, regKey, selectedEntry);
    } else {
      const customModule = this.options.moduleRegistry.getEditor(regKey);
      if (customModule) {
        customModule.renderForm(editorPane, selectedEntry, this.ctx, (next, opts) => {
          this.options.store.updateEntry(regKey, selectedEntry.id, next, {
            coalesceKey: opts?.coalesceKey,
          });
        });
      } else {
        this.renderGenericEntryForm(editorPane, regKey, selectedEntry);
      }
    }

    split.append(listPane, editorPane);
    this.workspaceEl.append(header, split);
  }

  private renderEntryJsonTab(
    container: HTMLElement,
    regKey: RegistryKey,
    entry: ContentEntryJson,
  ): void {
    let rawJson = JSON.stringify(entry, null, 2);
    const statusBox = el('div', { className: 'dev-row' }, badge('JSON OK', 'ok'));

    const area = textareaInput(
      rawJson,
      (next) => {
        rawJson = next;
        clearChildren(statusBox);
        try {
          const parsed = JSON.parse(next) as unknown;
          if (!isPlainRecord(parsed) || typeof parsed.id !== 'string') {
            statusBox.appendChild(badge('Wymagany obiekt z polem "id"', 'error'));
          } else {
            statusBox.appendChild(badge('JSON poprawny (kliknij Zastosuj)', 'accent'));
          }
        } catch (err) {
          statusBox.appendChild(
            badge(err instanceof Error ? err.message : 'Błąd składni JSON', 'error'),
          );
        }
      },
      { mono: true, rows: 22 },
    );
    area.style.minHeight = '420px';

    container.appendChild(
      sectionCard(
        `Surowy JSON: ${entry.id}`,
        btn(
          'Zastosuj JSON',
          () => {
            try {
              const parsed = JSON.parse(rawJson) as ContentEntryJson;
              if (!isPlainRecord(parsed) || typeof parsed.id !== 'string') {
                this.showToast('error', 'Wpis JSON musi posiadać pole "id".');
                return;
              }
              this.options.store.updateEntry(regKey, entry.id, parsed);
              this.showToast('success', 'Zaktualizowano wpis z JSON.');
            } catch (err) {
              this.showToast('error', err instanceof Error ? err.message : 'Błąd JSON.');
            }
          },
          { size: 'sm', variant: 'primary' },
        ),
        statusBox,
        area,
      ),
    );
  }

  private renderGenericEntryForm(
    container: HTMLElement,
    regKey: RegistryKey,
    entry: ContentEntryJson,
  ): void {
    const updateField = (key: string, value: unknown, coalesceKey?: string) => {
      this.options.store.updateEntry(
        regKey,
        entry.id,
        (prev) => ({ ...prev, [key]: value }),
        { coalesceKey },
      );
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i opis (Edytor generyczny)',
        badge('Fallback Form', 'accent'),
        fieldRow('ID wpisu (zmiana po prawej w Grafie Referencji)', textInput(entry.id, () => undefined, { mono: true, disabled: true }), { inline: true }),
        fieldRow(
          'Nazwa (name)',
          textInput(entry.name ?? '', (name) => updateField('name', name, `${entry.id}.name`)),
          { inline: true },
        ),
        typeof entry.description === 'string' || entry.description === undefined
          ? fieldRow(
              'Opis (description)',
              textareaInput(
                typeof entry.description === 'string' ? entry.description : '',
                (desc) => updateField('description', desc, `${entry.id}.description`),
                { rows: 2 },
              ),
            )
          : null,
        fieldRow(
          'Tagi (tags)',
          renderTagEditor({
            tags: Array.isArray(entry.tags)
              ? entry.tags.filter((t): t is string => typeof t === 'string')
              : [],
            suggestions: this.options.store.collectAllTags(),
            onChange: (nextTags) => updateField('tags', nextTags),
          }),
        ),
      ),
    );

    // VisualSpec (jeśli istnieje lub użytkownik chce włączyć)
    const visualCard = sectionCard(
      'Wygląd (VisualSpec)',
      checkboxInput(Boolean(entry.visual), 'Aktywny', (enabled) => {
        if (enabled) {
          updateField('visual', {
            shape: 'circle',
            primaryColor: 0x38bdf8,
            accentColor: 0xf8fafc,
          } satisfies VisualSpec);
        } else {
          const { visual: _removed, ...rest } = entry;
          this.options.store.updateEntry(regKey, entry.id, rest as ContentEntryJson);
        }
      }),
    );
    if (entry.visual) {
      visualCard.appendChild(
        renderVisualSpecEditor({
          spec: entry.visual,
          onChange: (nextSpec, coalesceKey) => updateField('visual', nextSpec, coalesceKey),
        }),
      );
    }
    container.appendChild(visualCard);

    // Automatyczne pola dla pozostałych kluczy wpisu
    const handledKeys = new Set(['id', 'name', 'description', 'tags', 'visual', 'hooks']);
    const extraFieldsCard = sectionCard('Właściwości wpisu', null);
    let hasExtra = false;

    for (const [k, v] of Object.entries(entry)) {
      if (handledKeys.has(k)) continue;
      hasExtra = true;
      if (typeof v === 'number') {
        extraFieldsCard.appendChild(
          fieldRow(
            k,
            numberInput(v, (num) => updateField(k, num, `${entry.id}.${k}`), { step: 0.1 }),
            { inline: true },
          ),
        );
      } else if (typeof v === 'boolean') {
        extraFieldsCard.appendChild(
          checkboxInput(v, k, (bool) => updateField(k, bool)),
        );
      } else if (typeof v === 'string') {
        extraFieldsCard.appendChild(
          fieldRow(
            k,
            textInput(v, (str) => updateField(k, str, `${entry.id}.${k}`)),
            { inline: true },
          ),
        );
      } else if (isNumericCurveSpec(v)) {
        extraFieldsCard.appendChild(
          renderCurveEditorWidget({
            label: k,
            curve: v,
            onChange: (nextCurve, ck) => updateField(k, nextCurve, ck),
          }),
        );
      } else {
        extraFieldsCard.appendChild(
          fieldRow(
            `${k} (JSON)`,
            textareaInput(
              JSON.stringify(v, null, 2),
              (raw) => {
                try {
                  updateField(k, JSON.parse(raw), `${entry.id}.${k}`);
                } catch {
                  // Ignoruj niekompletny JSON podczas edycji
                }
              },
              { mono: true, rows: 3 },
            ),
          ),
        );
      }
    }

    if (hasExtra) {
      container.appendChild(extraFieldsCard);
    }

    if ('hooks' in entry && isPlainRecord(entry.hooks)) {
      container.appendChild(
        sectionCard(
          'CombatHookBlueprint (hooks)',
          null,
          renderCombatHookEditor({
            ownerId: entry.id,
            value: entry.hooks as CombatHookBlueprint,
            pack: this.options.store.getState().draftPack,
            onChange: (nextHooks) => updateField('hooks', nextHooks),
          }),
        ),
      );
    }
  }

  private renderBalanceWorkspace(state: StudioState, sectionId: BalanceSectionId): void {
    const meta = BALANCE_SECTIONS_META.find((s) => s.id === sectionId) ?? BALANCE_SECTIONS_META[0]!;
    const header = el(
      'div',
      { className: 'dev-workspace-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'dev-workspace-title', text: `Balans: ${meta.label}` }),
        el('div', { className: 'dev-workspace-subtitle', text: meta.description }),
      ),
      el(
        'div',
        { className: 'dev-tabs' },
        btn(
          'Formularz',
          () => {
            this.activeWorkspaceTab = 'form';
            this.renderWorkspace(this.options.store.getState());
          },
          { size: 'sm', active: this.activeWorkspaceTab === 'form' },
        ),
        btn(
          'JSON',
          () => {
            this.activeWorkspaceTab = 'json';
            this.renderWorkspace(this.options.store.getState());
          },
          { size: 'sm', active: this.activeWorkspaceTab === 'json' },
        ),
      ),
    );

    const body = el('div', { className: 'dev-editor-pane' });
    const sectionData = state.draftBalance[sectionId] ?? {};
    const baselineSectionData = state.baselineBalance?.[sectionId] ?? {};

    if (this.activeWorkspaceTab === 'json') {
      let raw = JSON.stringify(sectionData, null, 2);
      const area = textareaInput(raw, (next) => { raw = next; }, { mono: true, rows: 22 });
      area.style.minHeight = '420px';
      body.appendChild(
        sectionCard(
          `JSON sekcji balance.${sectionId}`,
          btn(
            'Zastosuj JSON',
            () => {
              try {
                const parsed = JSON.parse(raw) as unknown;
                if (!isPlainRecord(parsed)) {
                  this.showToast('error', 'Sekcja balansu musi być obiektem JSON.');
                  return;
                }
                this.options.store.updateBalance((prev) => ({
                  ...prev,
                  [sectionId]: parsed,
                }));
                this.showToast('success', `Zaktualizowano sekcję ${sectionId}.`);
              } catch (err) {
                this.showToast('error', err instanceof Error ? err.message : 'Błąd JSON.');
              }
            },
            { size: 'sm', variant: 'primary' },
          ),
          area,
        ),
      );
      this.workspaceEl.append(header, body);
      return;
    }

    const customSection = this.options.moduleRegistry.getBalanceSection(sectionId);
    if (customSection) {
      customSection.renderSection(body, state.draftBalance, this.ctx, (nextBalance, opts) => {
        this.options.store.updateBalance(nextBalance, { coalesceKey: opts?.coalesceKey });
      });
    } else {
      this.renderGenericBalanceSection(
        body,
        sectionId,
        sectionData,
        baselineSectionData,
        (nextSection, coalesceKey) => {
          this.options.store.updateBalance(
            (prev) => ({ ...prev, [sectionId]: nextSection }),
            { coalesceKey },
          );
        },
      );
    }

    this.workspaceEl.append(header, body);
  }

  private renderGenericBalanceSection(
    container: HTMLElement,
    pathPrefix: string,
    obj: Record<string, unknown>,
    baselineObj: Record<string, unknown>,
    onChange: (nextObj: Record<string, unknown>, coalesceKey?: string) => void,
  ): void {
    const flatFields = el('div', { className: 'dev-field-row' });
    const nestedCards: HTMLElement[] = [];

    for (const [k, v] of Object.entries(obj)) {
      const fullPath = `${pathPrefix}.${k}`;
      if (typeof v === 'number') {
        flatFields.appendChild(
          fieldRow(
            k,
            numberInput(v, (num) => onChange({ ...obj, [k]: num }, fullPath), { step: 0.05 }),
            { inline: true },
          ),
        );
      } else if (typeof v === 'boolean') {
        flatFields.appendChild(
          checkboxInput(v, k, (bool) => onChange({ ...obj, [k]: bool })),
        );
      } else if (typeof v === 'string') {
        flatFields.appendChild(
          fieldRow(
            k,
            textInput(v, (str) => onChange({ ...obj, [k]: str }, fullPath)),
            { inline: true },
          ),
        );
      } else if (isNumericCurveSpec(v)) {
        const baseCurve = isNumericCurveSpec(baselineObj[k]) ? (baselineObj[k] as NumericCurveSpec) : undefined;
        nestedCards.push(
          renderCurveEditorWidget({
            label: fullPath,
            curve: v,
            baselineCurve: baseCurve,
            onChange: (nextCurve, ck) => onChange({ ...obj, [k]: nextCurve }, ck ?? fullPath),
          }),
        );
      } else if (isPlainRecord(v)) {
        const subCard = sectionCard(k, null);
        const subBase = isPlainRecord(baselineObj[k]) ? baselineObj[k] : {};
        this.renderGenericBalanceSection(subCard, fullPath, v, subBase, (nextSub, ck) => {
          onChange({ ...obj, [k]: nextSub }, ck);
        });
        nestedCards.push(subCard);
      } else {
        flatFields.appendChild(
          fieldRow(
            `${k} (JSON)`,
            textareaInput(
              JSON.stringify(v, null, 2),
              (raw) => {
                try {
                  onChange({ ...obj, [k]: JSON.parse(raw) }, fullPath);
                } catch {
                  // Ignoruj niepoprawny JSON w trakcie pisania
                }
              },
              { mono: true, rows: 2 },
            ),
          ),
        );
      }
    }

    if (flatFields.childNodes.length > 0) {
      container.appendChild(flatFields);
    }
    for (const nc of nestedCards) {
      container.appendChild(nc);
    }
  }

  private renderLibraryWorkspace(state: StudioState, libraryKey: LibraryKey): void {
    const meta = LIBRARY_META.find((l) => l.key === libraryKey) ?? LIBRARY_META[0]!;
    const items = state.draftPack.libraries[libraryKey];

    const header = el(
      'div',
      { className: 'dev-workspace-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'dev-workspace-title', text: `${meta.label} (${items.length})` }),
        el('div', { className: 'dev-workspace-subtitle', text: `Plik: src/game/content/data/${meta.fileName}` }),
      ),
    );

    const body = el('div', { className: 'dev-editor-pane' });
    const customLib = this.options.moduleRegistry.getLibrary(libraryKey);
    if (customLib) {
      customLib.renderLibrary(body, items, this.ctx, (next, opts) => {
        this.options.store.updateLibrary(libraryKey, next, { coalesceKey: opts?.coalesceKey });
      });
    } else {
      let rawJson = JSON.stringify(items, null, 2);
      const area = textareaInput(rawJson, (next) => { rawJson = next; }, { mono: true, rows: 20 });
      area.style.minHeight = '400px';
      body.appendChild(
        sectionCard(
          `Zawartość biblioteki (${meta.label})`,
          btn(
            'Zastosuj JSON biblioteki',
            () => {
              try {
                const parsed = JSON.parse(rawJson) as unknown;
                if (!Array.isArray(parsed)) {
                  this.showToast('error', 'Biblioteka musi być tablicą obiektów JSON.');
                  return;
                }
                this.options.store.updateLibrary(libraryKey, parsed as Record<string, unknown>[]);
                this.showToast('success', 'Zaktualizowano bibliotekę.');
              } catch (err) {
                this.showToast('error', err instanceof Error ? err.message : 'Błąd JSON.');
              }
            },
            { size: 'sm', variant: 'primary' },
          ),
          area,
        ),
      );
    }

    this.workspaceEl.append(header, body);
  }

  private renderSimulatorWorkspace(simulatorId: string): void {
    const sim = this.options.moduleRegistry.getSimulator(simulatorId);
    const header = el(
      'div',
      { className: 'dev-workspace-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'dev-workspace-title', text: sim?.title ?? 'Symulatory & Sandbox' }),
        el('div', {
          className: 'dev-workspace-subtitle',
          text: sim?.description ?? 'Miejsce na symulatory balansu księgarni, walki i syntezy ksiąg.',
        }),
      ),
    );

    const body = el('div', { className: 'dev-editor-pane' });
    if (sim) {
      sim.renderSimulator(body, this.ctx);
    } else {
      body.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Zarejestruj moduły DevSimulatorModule w EditorModuleRegistry, aby uruchamiać symulacje balansu bezpośrednio na aktualnym szkicu paczki.',
        }),
      );
    }

    this.workspaceEl.append(header, body);
  }

  private renderInspector(state: StudioState): void {
    this.activeVfxWidget?.destroy();
    this.activeVfxWidget = null;
    clearChildren(this.inspectorPreviewEl);

    const activeRegKey =
      state.activeSection.kind === 'registry' ? state.activeSection.key : null;
    const selectedEntry =
      activeRegKey && state.selectedEntryId
        ? state.draftPack.registries[activeRegKey].find((e) => e.id === state.selectedEntryId) ?? null
        : null;

    if (activeRegKey && selectedEntry) {
      const mod = this.options.moduleRegistry.getEditor(activeRegKey);
      if (mod?.renderPreview) {
        const previewHost = el('div');
        mod.renderPreview(previewHost, selectedEntry, this.ctx);
        this.inspectorPreviewEl.appendChild(previewHost);
      } else {
        if (isVisualSpec(selectedEntry.visual)) {
          const previewCanvas = renderVisualSpecPreviewCanvas(selectedEntry.visual, 96);
          this.inspectorPreviewEl.appendChild(
            sectionCard(
              'Podgląd VisualSpec',
              badge(selectedEntry.visual.shape, 'accent'),
              el('div', { className: 'dev-canvas-stage' }, previewCanvas),
            ),
          );
        }
        if ('vfx' in selectedEntry && isAbilityVfxSpec(selectedEntry.vfx)) {
          this.activeVfxWidget = createVfxPreviewWidget(selectedEntry.vfx);
          this.inspectorPreviewEl.appendChild(this.activeVfxWidget.element);
        }
      }
    }

    renderReferenceGraphPanel(this.inspectorRefGraphEl, {
      activeRegistryKey: activeRegKey,
      selectedEntryId: selectedEntry?.id ?? null,
      existingIdsInActiveRegistry: activeRegKey
        ? state.draftPack.registries[activeRegKey].map((e) => e.id)
        : [],
      graph: state.referenceGraph,
      onNavigateTo: (regKey, id) => {
        this.options.store.setSection({ kind: 'registry', key: regKey }, id);
      },
      onRenameId: (regKey, oldId, newId) => {
        const res = this.options.store.renameEntryId(regKey, oldId, newId);
        if (res.ok) {
          this.showToast(
            'success',
            `Zmieniono ID na "${newId}" (zaktualizowano ${res.updatedReferencesCount} referencji).`,
          );
        }
        return res;
      },
    });

    this.inspectorValidationPanel.render({
      issues: state.validationIssues,
      onSelectIssue: (issue: ValidationIssue) => {
        if (issue.registry && isRegistryKeyString(issue.registry)) {
          this.options.store.setSection(
            { kind: 'registry', key: issue.registry },
            issue.entryId ?? null,
          );
        } else if (issue.registry === 'balance') {
          const secPrefix = issue.path?.split('.')[0];
          const secMatch = BALANCE_SECTIONS_META.find((s) => s.id === secPrefix);
          this.options.store.setSection(
            { kind: 'balance', sectionId: secMatch?.id ?? 'combat' },
            null,
          );
        }
      },
    });
  }
}
