import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import {
  compileMetaUpgradeBlueprint,
  evaluateDefaultShelfPlacement,
} from '../../../game/core/blueprints/bookshopCompiler';
import type {
  CustomerArchetypeBlueprint,
  DecorationBlueprint,
  MetaUpgradeBlueprint,
  ShelfBlueprint,
  ShopEventBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../../../game/core/blueprints/customHandlers';
import type { FormulaValue } from '../../../game/core/blueprints/dsl/formula';
import { clampBookLevel, toRomanLevel } from '../../../game/core/shared/roman';
import type {
  BookLevel,
  CustomerArchetypeId,
  DomainId,
  MetaUpgradeId,
  VisualSpec,
} from '../../../game/core/shared/types';
import { toCoreContentPack, type ContentEntryJson, type RegistryKey } from '../../api/types';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  textInput,
  textareaInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import { renderVisualSpecPreviewCanvas } from '../../components/VisualSpecEditor';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

// ===== Współdzielone helpery formularzy dla edytorów księgarni i handlarzy =====

interface PendingFocusState {
  readonly doc: Document;
  readonly key: string;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
}

let pendingFocusState: PendingFocusState | null = null;
let focusMicrotaskQueued = false;

/**
 * Planuje przywrócenie fokusu po synchronicznym przerysowaniu `StudioShell` w kolejnym mikrotasku.
 */
export function scheduleFocusRestore(
  focusKey: string,
  input: HTMLInputElement | HTMLTextAreaElement,
): void {
  let selectionStart: number | null = null;
  let selectionEnd: number | null = null;
  if (!(input instanceof HTMLInputElement && input.type === 'number')) {
    try {
      selectionStart = input.selectionStart;
      selectionEnd = input.selectionEnd;
    } catch {
      selectionStart = null;
      selectionEnd = null;
    }
  }

  pendingFocusState = {
    doc: input.ownerDocument,
    key: focusKey,
    selectionStart,
    selectionEnd,
  };
  if (focusMicrotaskQueued) return;
  focusMicrotaskQueued = true;

  queueMicrotask(() => {
    focusMicrotaskQueued = false;
    const state = pendingFocusState;
    pendingFocusState = null;
    if (!state) return;
    const escaped = state.key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const target = state.doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-dev-focus-key="${escaped}"]`,
    );
    if (!target || !target.isConnected) return;
    target.focus({ preventScroll: true });
    if (
      state.selectionStart !== null &&
      state.selectionEnd !== null &&
      !(target instanceof HTMLInputElement && target.type === 'number')
    ) {
      try {
        target.setSelectionRange(state.selectionStart, state.selectionEnd);
      } catch {
        // Ignoruj typy kontrolek bez zakresu selekcji
      }
    }
  });
}

export function focusTextInput(
  focusKey: string,
  value: string,
  onChange: (next: string) => void,
  options: { readonly placeholder?: string; readonly mono?: boolean; readonly disabled?: boolean } = {},
): HTMLInputElement {
  const input = textInput(
    value,
    (next) => {
      scheduleFocusRestore(focusKey, input);
      onChange(next);
    },
    options,
  );
  input.dataset.devFocusKey = focusKey;
  return input;
}

export function focusTextareaInput(
  focusKey: string,
  value: string,
  onChange: (next: string) => void,
  options: { readonly placeholder?: string; readonly mono?: boolean; readonly rows?: number } = {},
): HTMLTextAreaElement {
  const area = textareaInput(
    value,
    (next) => {
      scheduleFocusRestore(focusKey, area);
      onChange(next);
    },
    options,
  );
  area.dataset.devFocusKey = focusKey;
  return area;
}

export function focusNumberInput(
  focusKey: string,
  value: number,
  onChange: (next: number) => void,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly integer?: boolean;
    readonly disabled?: boolean;
  } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = Number.isFinite(value) ? String(value) : '0';
  input.dataset.devFocusKey = focusKey;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  if (options.disabled) input.disabled = true;

  const commit = (raw: number) => {
    let normalized = options.integer ? Math.round(raw) : raw;
    if (options.min !== undefined) normalized = Math.max(options.min, normalized);
    if (options.max !== undefined) normalized = Math.min(options.max, normalized);
    scheduleFocusRestore(focusKey, input);
    onChange(normalized);
  };

  input.addEventListener('input', () => {
    const trimmed = input.value.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      commit(parsed);
    }
  });

  input.addEventListener('change', () => {
    const trimmed = input.value.trim();
    const parsed = trimmed === '' ? (options.min ?? 0) : Number(trimmed);
    if (Number.isFinite(parsed)) {
      commit(parsed);
    }
  });

  return input;
}

export function focusOptionalNumberInput(
  focusKey: string,
  value: number | undefined,
  onChange: (next: number | undefined) => void,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly integer?: boolean;
    readonly placeholder?: string;
  } = {},
): HTMLElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = value !== undefined && Number.isFinite(value) ? String(value) : '';
  input.placeholder = options.placeholder ?? 'opcjonalne';
  input.dataset.devFocusKey = focusKey;
  input.style.flex = '1';
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);

  const normalize = (raw: number): number => {
    let val = options.integer ? Math.round(raw) : raw;
    if (options.min !== undefined) val = Math.max(options.min, val);
    if (options.max !== undefined) val = Math.min(options.max, val);
    return val;
  };

  input.addEventListener('input', () => {
    const trimmed = input.value.trim();
    if (trimmed === '') {
      scheduleFocusRestore(focusKey, input);
      onChange(undefined);
      return;
    }
    if (trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      scheduleFocusRestore(focusKey, input);
      onChange(normalize(parsed));
    }
  });

  const row = el('div', { className: 'dev-row' }, input);
  if (value !== undefined) {
    row.appendChild(
      btn(
        '×',
        () => onChange(undefined),
        { size: 'sm', variant: 'ghost', title: 'Wyczyść wartość opcjonalną' },
      ),
    );
  }
  return row;
}

/**
 * Edytor mapy `Partial<Record<string, number>>` z wyszukiwaniem/wyborem kluczy z zadanego rejestru.
 */
export function renderRegistryWeightMapEditor(options: {
  readonly focusPrefix: string;
  readonly registryKey: RegistryKey;
  readonly ctx: StudioContext;
  readonly map: Readonly<Record<string, number | undefined>> | undefined;
  readonly defaultWeight: number;
  readonly step?: number;
  readonly min?: number;
  readonly emptyLabel?: string;
  readonly onChange: (next: Readonly<Record<string, number>> | undefined, coalesceKey?: string) => void;
}): HTMLElement {
  const entries = options.ctx.store.getState().draftPack.registries[options.registryKey] ?? [];
  const nameById = new Map(entries.map((e) => [e.id, e.name]));
  const current: Record<string, number> = {};
  for (const [k, v] of Object.entries(options.map ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      current[k] = v;
    }
  }

  const root = el('div', { className: 'dev-field-row' });
  const keys = Object.keys(current);

  if (keys.length === 0) {
    root.appendChild(
      el('div', {
        className: 'dev-field-hint',
        text: options.emptyLabel ?? 'Brak przypisanych wag.',
      }),
    );
  } else {
    for (const key of keys) {
      const val = current[key] ?? options.defaultWeight;
      const labelName = nameById.get(key);
      const row = el(
        'div',
        { className: 'dev-row' },
        el('div', {
          style: { flex: '1', minWidth: '140px' },
          text: labelName ? `${labelName} (${key})` : `⚠ ${key}`,
        }),
        el(
          'div',
          { style: { width: '104px' } },
          focusNumberInput(
            `${options.focusPrefix}.${key}`,
            val,
            (nextVal) => {
              options.onChange({ ...current, [key]: nextVal }, `${options.focusPrefix}.${key}`);
            },
            { step: options.step ?? 0.1, min: options.min },
          ),
        ),
        btn(
          'Usuń',
          () => {
            const nextCopy = { ...current };
            delete nextCopy[key];
            options.onChange(Object.keys(nextCopy).length > 0 ? nextCopy : undefined);
          },
          { size: 'sm', variant: 'danger' },
        ),
      );
      root.appendChild(row);
    }
  }

  const available = entries.filter((e) => current[e.id] === undefined);
  if (available.length > 0) {
    const selectOpts: SelectOption[] = [
      { value: '', label: '+ Dodaj wpis do mapy...' },
      ...available.map((e) => ({ value: e.id, label: `${e.name} (${e.id})` })),
    ];
    const addSelect = selectInput('', selectOpts, (pickedId) => {
      if (!pickedId) return;
      options.onChange({ ...current, [pickedId]: options.defaultWeight });
    });
    root.appendChild(addSelect);
  }

  return root;
}

export function renderVisualAndTagsCards(
  entryId: string,
  visual: VisualSpec | undefined,
  tags: readonly string[] | undefined,
  defaultVisual: VisualSpec,
  ctx: StudioContext,
  onVisualChange: (next: VisualSpec | undefined, coalesceKey?: string) => void,
  onTagsChange: (next: readonly string[]) => void,
  extraVisualToolbar?: HTMLElement | null,
): HTMLElement[] {
  const tagsCard = sectionCard(
    'Tagi (tags)',
    null,
    ctx.renderTagEditor(tags ?? [], onTagsChange),
  );

  const headerActions = el(
    'div',
    { className: 'dev-row' },
    extraVisualToolbar ?? null,
    checkboxInput(Boolean(visual), 'Aktywny VisualSpec', (enabled) => {
      onVisualChange(enabled ? (visual ?? defaultVisual) : undefined);
    }),
  );

  const visualCard = sectionCard('Wygląd (VisualSpec)', headerActions);
  if (visual) {
    visualCard.appendChild(
      ctx.renderVisualSpecEditor(visual, (next, ck) =>
        onVisualChange(next, ck ?? `${entryId}.visual`),
      ),
    );
  } else {
    visualCard.appendChild(
      el('div', {
        className: 'dev-field-hint',
        text: 'VisualSpec wyłączony — włącz checkbox powyżej, aby skonfigurować kształt/ikonę/sprite.',
      }),
    );
  }

  return [tagsCard, visualCard];
}

export function renderCustomHandlerNotice(
  customHandlerId: string | undefined,
  focusKey: string,
  onChange: (next: string | undefined) => void,
  hintText: string,
): HTMLElement {
  return sectionCard(
    'Handler TypeScript (escape hatch)',
    customHandlerId ? badge('customHandlerId aktywny', 'warn') : badge('Deklaratywny', 'ok'),
    fieldRow(
      'customHandlerId',
      focusTextInput(
        focusKey,
        customHandlerId ?? '',
        (val) => {
          const clean = val.trim();
          onChange(clean.length > 0 ? clean : undefined);
        },
        { mono: true, placeholder: 'np. shelf:oak_general (opcjonalne)' },
      ),
      { inline: true, hint: hintText },
    ),
  );
}

function renderOptionalFormulaCard(
  title: string,
  label: string,
  value: FormulaValue | undefined,
  defaultFormula: FormulaValue,
  ctx: StudioContext,
  onChange: (next: FormulaValue | undefined, coalesceKey?: string) => void,
  hint?: string,
): HTMLElement {
  const card = sectionCard(
    title,
    checkboxInput(value !== undefined, 'Użyj formuły AST', (enabled) => {
      onChange(enabled ? (value ?? defaultFormula) : undefined);
    }),
  );
  if (hint) {
    card.appendChild(el('div', { className: 'dev-field-hint', text: hint }));
  }
  if (value !== undefined) {
    card.appendChild(
      ctx.renderFormulaEditor(label, value, (next, ck) => onChange(next, ck)),
    );
  }
  return card;
}

function renderEntryPreviewShell(
  visual: VisualSpec | undefined,
  title: string,
  badgesRow: HTMLElement | null,
  bodyNodes: readonly HTMLElement[],
): HTMLElement {
  const card = sectionCard('Podgląd definicji', badgesRow);
  if (visual) {
    card.appendChild(
      el('div', { className: 'dev-canvas-stage' }, renderVisualSpecPreviewCanvas(visual, 80)),
    );
  }
  card.appendChild(el('div', { style: { fontWeight: '700' }, text: title }));
  for (const node of bodyNodes) {
    card.appendChild(node);
  }
  return card;
}

// ===== 1. ShelfEditor (`shelves`) =====

export const shelfEditor: DevEditorModule<'shelves'> = {
  registryKey: 'shelves',
  title: 'Półki Księgarni',
  createDefaultEntry(id) {
    const bp: ShelfBlueprint = {
      id: id as ShelfBlueprint['id'],
      name: 'Nowa Półka',
      description: 'Półka ekspozycyjna na książki w księgarni.',
      slotCapacity: 3,
      preferredDomains: [],
      basePriceMultiplier: 1.0,
      baseDemandBonus: 0,
      domainMatchPriceMultiplier: 1.25,
      domainMatchDemandBonus: 0.15,
      purchaseCost: 80,
      requiredShopTier: 1,
      visual: { shape: 'shelf', primaryColor: 0x92400e, glyph: 'Pół' },
      tags: ['shelf'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as ShelfBlueprint;
    const patch = (partial: Partial<ShelfBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i pojemność półki',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Liczba slotów (slotCapacity)',
            focusNumberInput(
              `${bp.id}.slotCapacity`,
              bp.slotCapacity ?? 3,
              (slotCapacity) => patch({ slotCapacity }, `${bp.id}.slotCapacity`),
              { min: 1, max: 12, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Koszt zakupu (purchaseCost)',
            focusNumberInput(
              `${bp.id}.purchaseCost`,
              bp.purchaseCost ?? 50,
              (purchaseCost) => patch({ purchaseCost }, `${bp.id}.purchaseCost`),
              { min: 0, step: 5, integer: true },
            ),
          ),
          fieldRow(
            'Wymagany Tier (requiredShopTier)',
            focusNumberInput(
              `${bp.id}.requiredShopTier`,
              bp.requiredShopTier ?? 1,
              (requiredShopTier) => patch({ requiredShopTier }, `${bp.id}.requiredShopTier`),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Domeny i mnożniki wyceny',
        null,
        fieldRow(
          'Preferowane domeny (preferredDomains)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.preferredDomains ?? [],
            onChange: (next) => patch({ preferredDomains: next as DomainId[] }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Bazowy mnożnik ceny (basePriceMultiplier)',
            focusNumberInput(
              `${bp.id}.basePriceMultiplier`,
              bp.basePriceMultiplier ?? 1,
              (basePriceMultiplier) => patch({ basePriceMultiplier }, `${bp.id}.basePriceMultiplier`),
              { min: 0.1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Bazowy bonus popytu (baseDemandBonus)',
            focusNumberInput(
              `${bp.id}.baseDemandBonus`,
              bp.baseDemandBonus ?? 0,
              (baseDemandBonus) => patch({ baseDemandBonus }, `${bp.id}.baseDemandBonus`),
              { step: 0.01 },
            ),
          ),
          fieldRow(
            'Mnożnik dopasowania domeny',
            focusNumberInput(
              `${bp.id}.domainMatchPriceMultiplier`,
              bp.domainMatchPriceMultiplier ?? 1.2,
              (domainMatchPriceMultiplier) =>
                patch({ domainMatchPriceMultiplier }, `${bp.id}.domainMatchPriceMultiplier`),
              { min: 0.1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Bonus popytu dopasowania domeny',
            focusNumberInput(
              `${bp.id}.domainMatchDemandBonus`,
              bp.domainMatchDemandBonus ?? 0.15,
              (domainMatchDemandBonus) =>
                patch({ domainMatchDemandBonus }, `${bp.id}.domainMatchDemandBonus`),
              { step: 0.01 },
            ),
          ),
          fieldRow(
            'Mnożnik dla rzadkich ksiąg (opcjonalny)',
            focusOptionalNumberInput(
              `${bp.id}.domainMatchSpecialPriceMultiplier`,
              bp.domainMatchSpecialPriceMultiplier,
              (domainMatchSpecialPriceMultiplier) =>
                patch({ domainMatchSpecialPriceMultiplier }, `${bp.id}.domainMatchSpecialPriceMultiplier`),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus popytu rzadkich ksiąg (opcjonalny)',
            focusOptionalNumberInput(
              `${bp.id}.domainMatchSpecialDemandBonus`,
              bp.domainMatchSpecialDemandBonus,
              (domainMatchSpecialDemandBonus) =>
                patch({ domainMatchSpecialDemandBonus }, `${bp.id}.domainMatchSpecialDemandBonus`),
              { step: 0.02 },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Premie przy sprzedaży z półki',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Bonus reputacji przy sprzedaży (onSaleReputationBonus)',
            focusOptionalNumberInput(
              `${bp.id}.onSaleReputationBonus`,
              bp.onSaleReputationBonus,
              (onSaleReputationBonus) =>
                patch({ onSaleReputationBonus }, `${bp.id}.onSaleReputationBonus`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Bonus złota przy sprzedaży (onSaleGoldBonus)',
            focusOptionalNumberInput(
              `${bp.id}.onSaleGoldBonus`,
              bp.onSaleGoldBonus,
              (onSaleGoldBonus) => patch({ onSaleGoldBonus }, `${bp.id}.onSaleGoldBonus`),
              { min: 0, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w katalogu handlers.shelves, zastępuje domyślną ewaluację ceny i sprzedaży.',
      ),
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'shelf', primaryColor: 0x92400e, glyph: 'Pół' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
    )) {
      container.appendChild(card);
    }
  },
  renderPreview(container, entry, ctx) {
    const bp = entry as unknown as ShelfBlueprint;
    const sampleCommon = evaluateDefaultShelfPlacement(
      bp,
      { primaryDomainId: null, traits: [], level: 5 },
      (id) => id,
    );
    const matchedDomain = bp.preferredDomains?.[0] ?? null;
    const sampleMatch = matchedDomain
      ? evaluateDefaultShelfPlacement(
          bp,
          { primaryDomainId: matchedDomain, traits: [{ domainId: matchedDomain, level: 5 }], level: 5 },
          (id) =>
            ctx.store.getState().draftPack.registries.domains.find((d) => d.id === id)?.name ?? id,
        )
      : null;

    container.appendChild(
      renderEntryPreviewShell(
        bp.visual,
        `${bp.name} (${bp.slotCapacity} sloty)`,
        badge(`Tier ${bp.requiredShopTier} • ${bp.purchaseCost}g`, 'accent'),
        [
          el('div', {
            className: 'dev-field-hint',
            text: `Zwykła książka: ×${sampleCommon.priceMultiplier.toFixed(2)}, popyt ${(sampleCommon.demandBonus * 100).toFixed(0)}%`,
          }),
          sampleMatch
            ? el('div', {
                className: 'dev-field-hint',
                text: `Zgodna domena: ×${sampleMatch.priceMultiplier.toFixed(2)}, popyt ${(sampleMatch.demandBonus * 100).toFixed(0)}%`,
              })
            : el('div', { className: 'dev-field-hint', text: 'Uniwersalna ekspozycja (wszystkie domeny).' }),
        ],
      ),
    );
  },
};

// ===== 2. DecorationEditor (`decorations`) =====

export const decorationEditor: DevEditorModule<'decorations'> = {
  registryKey: 'decorations',
  title: 'Dekoracje Księgarni',
  createDefaultEntry(id) {
    const bp: DecorationBlueprint = {
      id: id as DecorationBlueprint['id'],
      name: 'Nowa Dekoracja',
      description: 'Ozdoba zwiększająca piękno sklepu i wzmacniająca pobliskie półki.',
      beautyContribution: 10,
      auraRadius: 2,
      purchaseCost: 60,
      requiredShopTier: 1,
      auraPriceMultiplierDelta: 0.08,
      auraDemandBonusDelta: 0.05,
      auraReputationPerSaleDelta: 0,
      auraSourceLabel: 'Aura dekoracji',
      visual: { shape: 'decor', primaryColor: 0xf59e0b, glyph: 'Dek' },
      tags: ['decor'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as DecorationBlueprint;
    const patch = (partial: Partial<DecorationBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    container.appendChild(
      sectionCard(
        'Podstawowe parametry dekoracji',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Piękno (beautyContribution)',
            focusNumberInput(
              `${bp.id}.beautyContribution`,
              bp.beautyContribution ?? 0,
              (beautyContribution) => patch({ beautyContribution }, `${bp.id}.beautyContribution`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Promień aury (auraRadius)',
            focusNumberInput(
              `${bp.id}.auraRadius`,
              bp.auraRadius ?? 0,
              (auraRadius) => patch({ auraRadius }, `${bp.id}.auraRadius`),
              { min: 0, max: 12, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Koszt zakupu (purchaseCost)',
            focusNumberInput(
              `${bp.id}.purchaseCost`,
              bp.purchaseCost ?? 40,
              (purchaseCost) => patch({ purchaseCost }, `${bp.id}.purchaseCost`),
              { min: 0, step: 5, integer: true },
            ),
          ),
          fieldRow(
            'Wymagany Tier (requiredShopTier)',
            focusNumberInput(
              `${bp.id}.requiredShopTier`,
              bp.requiredShopTier ?? 1,
              (requiredShopTier) => patch({ requiredShopTier }, `${bp.id}.requiredShopTier`),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Limit sztuk (maxCount)',
            focusOptionalNumberInput(
              `${bp.id}.maxCount`,
              bp.maxCount,
              (maxCount) => patch({ maxCount }, `${bp.id}.maxCount`),
              { min: 1, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Aura na pobliskie półki',
        null,
        fieldRow(
          'Preferowane domeny aury (preferredDomains)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.preferredDomains ?? [],
            onChange: (next) =>
              patch({ preferredDomains: next.length > 0 ? (next as DomainId[]) : undefined }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Delta mnożnika ceny',
            focusOptionalNumberInput(
              `${bp.id}.auraPriceMultiplierDelta`,
              bp.auraPriceMultiplierDelta,
              (auraPriceMultiplierDelta) =>
                patch({ auraPriceMultiplierDelta }, `${bp.id}.auraPriceMultiplierDelta`),
              { step: 0.01 },
            ),
          ),
          fieldRow(
            'Delta bonusu popytu',
            focusOptionalNumberInput(
              `${bp.id}.auraDemandBonusDelta`,
              bp.auraDemandBonusDelta,
              (auraDemandBonusDelta) =>
                patch({ auraDemandBonusDelta }, `${bp.id}.auraDemandBonusDelta`),
              { step: 0.01 },
            ),
          ),
          fieldRow(
            'Reputacja za sprzedaż w aurze',
            focusOptionalNumberInput(
              `${bp.id}.auraReputationPerSaleDelta`,
              bp.auraReputationPerSaleDelta,
              (auraReputationPerSaleDelta) =>
                patch({ auraReputationPerSaleDelta }, `${bp.id}.auraReputationPerSaleDelta`),
              { min: 0, step: 1, integer: true },
            ),
          ),
        ),
        fieldRow(
          'Etykieta aury (auraSourceLabel)',
          focusTextInput(
            `${bp.id}.auraSourceLabel`,
            bp.auraSourceLabel ?? '',
            (val) => patch({ auraSourceLabel: val.length > 0 ? val : undefined }, `${bp.id}.auraSourceLabel`),
            { placeholder: 'np. Aura Latarni (+8% ceny)' },
          ),
          { inline: true },
        ),
        checkboxInput(
          Boolean(bp.auraDomainMatchOnly),
          'Aura działa wyłącznie dla książek z preferredDomains (auraDomainMatchOnly)',
          (auraDomainMatchOnly) => patch({ auraDomainMatchOnly }),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Wpływ na przepływ klientów',
        null,
        fieldRow(
          'Faworyzowani klienci (favoredCustomerIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'customers',
            value: bp.favoredCustomerIds ?? [],
            onChange: (next) =>
              patch({
                favoredCustomerIds: next.length > 0 ? (next as CustomerArchetypeId[]) : undefined,
              }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Dodatkowi goście (flowExtraVisitors)',
            focusOptionalNumberInput(
              `${bp.id}.flowExtraVisitors`,
              bp.flowExtraVisitors,
              (flowExtraVisitors) => patch({ flowExtraVisitors }, `${bp.id}.flowExtraVisitors`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Delta budżetu gości (flowBudgetMultiplierDelta)',
            focusOptionalNumberInput(
              `${bp.id}.flowBudgetMultiplierDelta`,
              bp.flowBudgetMultiplierDelta,
              (flowBudgetMultiplierDelta) =>
                patch({ flowBudgetMultiplierDelta }, `${bp.id}.flowBudgetMultiplierDelta`),
              { step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus cierpliwości (flowPatienceBonus)',
            focusOptionalNumberInput(
              `${bp.id}.flowPatienceBonus`,
              bp.flowPatienceBonus,
              (flowPatienceBonus) => patch({ flowPatienceBonus }, `${bp.id}.flowPatienceBonus`),
              { step: 1, integer: true },
            ),
          ),
        ),
        fieldRow(
          'Mnożniki wag archetypów klientów (archetypeWeightMultipliers)',
          renderRegistryWeightMapEditor({
            focusPrefix: `${bp.id}.archetypeWeightMultipliers`,
            registryKey: 'customers',
            ctx,
            map: bp.archetypeWeightMultipliers,
            defaultWeight: 1.25,
            step: 0.05,
            min: 0,
            emptyLabel: 'Brak niestandardowych mnożników wag klientów.',
            onChange: (next, ck) =>
              patch(
                { archetypeWeightMultipliers: next as Partial<Record<CustomerArchetypeId, number>> | undefined },
                ck,
              ),
          }),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Efekty końca dnia',
        null,
        fieldRow(
          'Reputacja na koniec dnia (onDayEndBonusReputation)',
          focusOptionalNumberInput(
            `${bp.id}.onDayEndBonusReputation`,
            bp.onDayEndBonusReputation,
            (onDayEndBonusReputation) =>
              patch({ onDayEndBonusReputation }, `${bp.id}.onDayEndBonusReputation`),
            { min: 0, step: 1, integer: true },
          ),
          { inline: true },
        ),
        renderOptionalFormulaCard(
          'Formuła złota za półkę na koniec dnia (onDayEndBonusGoldPerShelfFormula)',
          'Złoto na koniec dnia za każdą półkę',
          bp.onDayEndBonusGoldPerShelfFormula,
          4,
          ctx,
          (next, ck) => patch({ onDayEndBonusGoldPerShelfFormula: next }, ck),
          'Dostępne zmienne w formule: shelvesCount, decorationsCount, beautyScore, reputation, shopTier, day.',
        ),
      ),
    );

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w handlers.decorations, nadpisuje wyliczanie aury, przepływu i efektu końca dnia.',
      ),
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'decor', primaryColor: 0xf59e0b, glyph: 'Dek' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
    )) {
      container.appendChild(card);
    }
  },
};

// ===== 3. MetaUpgradeEditor (`upgrades`) =====

const UPGRADE_TEMPLATE_VARS: readonly string[] = [
  '{level}',
  '{value}',
  '{maxDreamBookSlots}',
  '{heroCandidateCount}',
  '{rerollsPerDream}',
  '{startingHeroBonusLevels}',
  '{maxStorageBooks}',
  '{shopGridWidth}',
  '{shopGridHeight}',
];

function renderUpgradePreviewTable(
  bp: MetaUpgradeBlueprint,
  ctx: StudioContext,
): HTMLElement {
  const corePack = toCoreContentPack(ctx.store.getState().draftPack);
  const rawBalance = ctx.store.getState().draftBalance;
  const balance: CoreGameBalanceConfig = {
    ...DEFAULT_BALANCE_CONFIG,
    ...(rawBalance as unknown as Partial<CoreGameBalanceConfig>),
  };

  const compiled = compileMetaUpgradeBlueprint(
    bp,
    corePack,
    balance,
    EMPTY_CUSTOM_HANDLERS,
    [],
  );

  const maxLvl = Math.max(1, Math.min(20, Math.floor(bp.maxLevel || 1)));
  const table = el('table', { className: 'dev-table' });
  const thead = el(
    'thead',
    undefined,
    el(
      'tr',
      undefined,
      el('th', { text: 'Poziom' }),
      el('th', { text: 'Koszt (g)' }),
      el('th', { text: 'Suma (g)' }),
      el('th', { text: 'Podsumowanie efektu (getEffectSummary)' }),
    ),
  );
  const tbody = el('tbody');

  let cumulative = 0;
  for (let lvl = 1; lvl <= maxLvl; lvl += 1) {
    const cost = compiled.getCost(lvl);
    cumulative += cost;
    const summary = compiled.getEffectSummary(lvl);
    tbody.appendChild(
      el(
        'tr',
        undefined,
        el('td', { text: `Lv ${lvl}` }),
        el('td', { text: `${cost}g`, style: { fontFamily: 'var(--dev-font-mono)' } }),
        el('td', { text: `${cumulative}g`, style: { fontFamily: 'var(--dev-font-mono)' } }),
        el('td', { text: summary }),
      ),
    );
  }
  table.append(thead, tbody);

  return sectionCard(
    `Tabela podglądu Lv 1..${maxLvl} (Koszt i Efekt)`,
    badge(`Łącznie: ${cumulative}g`, 'accent'),
    el('div', { className: 'dev-table-wrap' }, table),
  );
}

export const metaUpgradeEditor: DevEditorModule<'upgrades'> = {
  registryKey: 'upgrades',
  title: 'Meta-Ulepszenia Księgarni',
  createDefaultEntry(id) {
    const bp: MetaUpgradeBlueprint = {
      id: id as MetaUpgradeBlueprint['id'],
      name: 'Nowe Meta-Ulepszenie',
      description: 'Trwałe ulepszenie możliwości księgarni i rytuału snu.',
      maxLevel: 3,
      requiredShopTier: 1,
      baseCost: 60,
      costStep: 60,
      effectSummaryTemplate: 'Poziom ulepszenia: {level}',
      visual: { shape: 'book', primaryColor: 0x38bdf8, glyph: 'Up' },
      tags: ['meta'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as MetaUpgradeBlueprint;
    const patch = (partial: Partial<MetaUpgradeBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    const mb = bp.metaBonuses ?? {};
    const patchMetaBonuses = (partial: Partial<NonNullable<MetaUpgradeBlueprint['metaBonuses']>>, coalesceKey?: string) => {
      const next = { ...mb, ...partial };
      for (const k of Object.keys(next) as (keyof typeof next)[]) {
        if (next[k] === undefined) delete next[k];
      }
      patch({ metaBonuses: Object.keys(next).length > 0 ? next : undefined }, coalesceKey);
    };

    const bb = bp.bookshopBonuses ?? {};
    const patchShopBonuses = (partial: Partial<NonNullable<MetaUpgradeBlueprint['bookshopBonuses']>>, coalesceKey?: string) => {
      const next = { ...bb, ...partial };
      for (const k of Object.keys(next) as (keyof typeof next)[]) {
        if (next[k] === undefined) delete next[k];
      }
      patch({ bookshopBonuses: Object.keys(next).length > 0 ? next : undefined }, coalesceKey);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i wymagania odblokowania',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Maksymalny poziom (maxLevel)',
            focusNumberInput(
              `${bp.id}.maxLevel`,
              bp.maxLevel ?? 3,
              (maxLevel) => patch({ maxLevel }, `${bp.id}.maxLevel`),
              { min: 1, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Wymagany Tier sklepu (requiredShopTier)',
            focusOptionalNumberInput(
              `${bp.id}.requiredShopTier`,
              bp.requiredShopTier,
              (requiredShopTier) => patch({ requiredShopTier }, `${bp.id}.requiredShopTier`),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    const hasPrereq = Boolean(bp.prerequisiteUpgrade);
    const prereqCard = sectionCard(
      'Wymagane ulepszenie nadrzędne (prerequisiteUpgrade)',
      checkboxInput(hasPrereq, 'Wymagaj innego ulepszenia', (enabled) => {
        if (!enabled) {
          patch({ prerequisiteUpgrade: undefined });
          return;
        }
        const firstOther =
          ctx.store.getState().draftPack.registries.upgrades.find((u) => u.id !== bp.id)?.id ??
          bp.id;
        patch({
          prerequisiteUpgrade: { upgradeId: firstOther as MetaUpgradeId, minLevel: 1 },
        });
      }),
    );
    if (bp.prerequisiteUpgrade) {
      const prereq = bp.prerequisiteUpgrade;
      prereqCard.append(
        fieldRow(
          'Wymagane ulepszenie (upgradeId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'upgrades',
            value: prereq.upgradeId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (!nextId) return;
              patch({
                prerequisiteUpgrade: { ...prereq, upgradeId: nextId as MetaUpgradeId },
              });
            },
          }),
        ),
        fieldRow(
          'Minimalny poziom wymagany (minLevel)',
          focusNumberInput(
            `${bp.id}.prerequisiteUpgrade.minLevel`,
            prereq.minLevel,
            (minLevel) =>
              patch(
                { prerequisiteUpgrade: { ...prereq, minLevel } },
                `${bp.id}.prerequisiteUpgrade.minLevel`,
              ),
            { min: 1, max: 20, step: 1, integer: true },
          ),
          { inline: true },
        ),
      );
    }
    container.appendChild(prereqCard);

    container.appendChild(
      sectionCard(
        'Model kosztu i szablon opisu efektu',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Koszt bazowy (baseCost)',
            focusOptionalNumberInput(
              `${bp.id}.baseCost`,
              bp.baseCost,
              (baseCost) => patch({ baseCost }, `${bp.id}.baseCost`),
              { min: 1, step: 5, integer: true, placeholder: '50' },
            ),
          ),
          fieldRow(
            'Krok na poziom (costStep)',
            focusOptionalNumberInput(
              `${bp.id}.costStep`,
              bp.costStep,
              (costStep) => patch({ costStep }, `${bp.id}.costStep`),
              { min: 0, step: 5, integer: true, placeholder: '= baseCost' },
            ),
          ),
          fieldRow(
            'Mnożnik wykładniczy (costMultiplier)',
            focusOptionalNumberInput(
              `${bp.id}.costMultiplier`,
              bp.costMultiplier,
              (costMultiplier) => patch({ costMultiplier }, `${bp.id}.costMultiplier`),
              { min: 0.1, step: 0.05, placeholder: '1.0' },
            ),
          ),
        ),
        renderOptionalFormulaCard(
          'Niestandardowa formuła kosztu (costFormula)',
          'Formuła kosztu kolejnego poziomu',
          bp.costFormula,
          { kind: 'bin', op: '*', left: { kind: 'var', path: 'nextLevel' }, right: 50 },
          ctx,
          (costFormula, ck) => patch({ costFormula }, ck),
          'Dostępne zmienne: level, nextLevel, baseCost, costStep, costMultiplier. Nadpisuje baseCost/costStep.',
        ),
        fieldRow(
          'Szablon efektu (effectSummaryTemplate)',
          focusTextInput(
            `${bp.id}.effectSummaryTemplate`,
            bp.effectSummaryTemplate ?? '',
            (val) =>
              patch(
                { effectSummaryTemplate: val.length > 0 ? val : undefined },
                `${bp.id}.effectSummaryTemplate`,
              ),
            { placeholder: 'np. Pojemność magazynu: {maxStorageBooks}' },
          ),
        ),
        el(
          'div',
          { className: 'dev-chip-list' },
          ...UPGRADE_TEMPLATE_VARS.map((token) =>
            btn(
              `+ ${token}`,
              () => {
                const base = bp.effectSummaryTemplate ?? '';
                const nextTpl = base.length > 0 ? `${base} ${token}` : token;
                patch({ effectSummaryTemplate: nextTpl });
              },
              { size: 'sm', variant: 'ghost' },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Bonusy Meta-Progresji (metaBonuses) i Sali Księgarni (bookshopBonuses)',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'maxDreamBookSlotsBase',
            focusOptionalNumberInput(
              `${bp.id}.mb.slotsBase`,
              mb.maxDreamBookSlotsBase,
              (v) => patchMetaBonuses({ maxDreamBookSlotsBase: v }, `${bp.id}.mb.slotsBase`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'maxDreamBookSlotsPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.mb.slotsPer`,
              mb.maxDreamBookSlotsPerLevel,
              (v) => patchMetaBonuses({ maxDreamBookSlotsPerLevel: v }, `${bp.id}.mb.slotsPer`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'heroCandidateCountBase',
            focusOptionalNumberInput(
              `${bp.id}.mb.candBase`,
              mb.heroCandidateCountBase,
              (v) => patchMetaBonuses({ heroCandidateCountBase: v }, `${bp.id}.mb.candBase`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'heroCandidateCountPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.mb.candPer`,
              mb.heroCandidateCountPerLevel,
              (v) => patchMetaBonuses({ heroCandidateCountPerLevel: v }, `${bp.id}.mb.candPer`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'rerollsPerDreamBase',
            focusOptionalNumberInput(
              `${bp.id}.mb.rerollBase`,
              mb.rerollsPerDreamBase,
              (v) => patchMetaBonuses({ rerollsPerDreamBase: v }, `${bp.id}.mb.rerollBase`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'rerollsPerDreamPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.mb.rerollPer`,
              mb.rerollsPerDreamPerLevel,
              (v) => patchMetaBonuses({ rerollsPerDreamPerLevel: v }, `${bp.id}.mb.rerollPer`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'startingHeroBonusLevelsBase',
            focusOptionalNumberInput(
              `${bp.id}.mb.heroLvlBase`,
              mb.startingHeroBonusLevelsBase,
              (v) => patchMetaBonuses({ startingHeroBonusLevelsBase: v }, `${bp.id}.mb.heroLvlBase`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'startingHeroBonusLevelsPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.mb.heroLvlPer`,
              mb.startingHeroBonusLevelsPerLevel,
              (v) => patchMetaBonuses({ startingHeroBonusLevelsPerLevel: v }, `${bp.id}.mb.heroLvlPer`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'maxStorageBooksBase',
            focusOptionalNumberInput(
              `${bp.id}.mb.storBase`,
              mb.maxStorageBooksBase,
              (v) => patchMetaBonuses({ maxStorageBooksBase: v }, `${bp.id}.mb.storBase`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'maxStorageBooksPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.mb.storPer`,
              mb.maxStorageBooksPerLevel,
              (v) => patchMetaBonuses({ maxStorageBooksPerLevel: v }, `${bp.id}.mb.storPer`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'shopGridWidthDeltaPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.bb.widthPer`,
              bb.shopGridWidthDeltaPerLevel,
              (v) => patchShopBonuses({ shopGridWidthDeltaPerLevel: v }, `${bp.id}.bb.widthPer`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'shopGridHeightDeltaPerLevel',
            focusOptionalNumberInput(
              `${bp.id}.bb.heightPer`,
              bb.shopGridHeightDeltaPerLevel,
              (v) => patchShopBonuses({ shopGridHeightDeltaPerLevel: v }, `${bp.id}.bb.heightPer`),
              { min: 0, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(renderUpgradePreviewTable(bp, ctx));

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w handlers.upgrades, nadpisuje koszt i aplikowanie ulepszenia.',
      ),
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'book', primaryColor: 0x38bdf8, glyph: 'Up' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
    )) {
      container.appendChild(card);
    }
  },
  renderPreview(container, entry, ctx) {
    const bp = entry as unknown as MetaUpgradeBlueprint;
    container.appendChild(
      renderEntryPreviewShell(
        bp.visual,
        `${bp.name} (maks. Lv ${bp.maxLevel})`,
        bp.requiredShopTier ? badge(`Tier ${bp.requiredShopTier}+`, 'accent') : null,
        [renderUpgradePreviewTable(bp, ctx)],
      ),
    );
  },
};

// ===== 4. CustomerEditor (`customers`) =====

export const customerEditor: DevEditorModule<'customers'> = {
  registryKey: 'customers',
  title: 'Archetypy Klientów',
  createDefaultEntry(id) {
    const bp: CustomerArchetypeBlueprint = {
      id: id as CustomerArchetypeBlueprint['id'],
      name: 'Nowy Klient',
      description: 'Odwiedzający księgarnię poszukujący interesujących woluminów.',
      preferredDomains: [],
      spawnWeight: 20,
      requiredReputation: 0,
      requiredShopTier: 1,
      preferredLevelRange: { min: 1, max: 8 },
      budgetMultiplier: 1.1,
      basePatienceTurns: 3,
      commissionChance: 0.25,
      reputationOnSale: 4,
      prefersSpecialBooks: false,
      specialWillingnessBoost: false,
      visual: {
        shape: 'customer',
        primaryColor: 0x38bdf8,
        glyph: 'Kl',
        character: {
          bodyStyle: 'robed',
          headgear: 'wide_hat',
          weaponArchetype: 'tome_wand',
          secondaryColor: 0x334155,
          weaponColor: 0xfbbf24,
          eyeColor: 0xfef08a,
        },
      },
      tags: ['customer'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as CustomerArchetypeBlueprint;
    const range = bp.preferredLevelRange ?? { min: 1 as BookLevel, max: 10 as BookLevel };
    const patch = (partial: Partial<CustomerArchetypeBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i pojawianie się (Spawn)',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        fieldRow(
          'Preferowane domeny (preferredDomains)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.preferredDomains ?? [],
            onChange: (next) => patch({ preferredDomains: next as DomainId[] }),
          }),
          { hint: 'Pusta lista oznacza klienta ogólnego (akceptuje wszystkie domeny).' },
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Waga losowania (spawnWeight)',
            focusNumberInput(
              `${bp.id}.spawnWeight`,
              bp.spawnWeight ?? 20,
              (spawnWeight) => patch({ spawnWeight }, `${bp.id}.spawnWeight`),
              { min: 0.1, step: 1 },
            ),
          ),
          fieldRow(
            'Wymagana reputacja',
            focusNumberInput(
              `${bp.id}.requiredReputation`,
              bp.requiredReputation ?? 0,
              (requiredReputation) => patch({ requiredReputation }, `${bp.id}.requiredReputation`),
              { min: 0, step: 5, integer: true },
            ),
          ),
          fieldRow(
            'Wymagany Tier sklepu',
            focusNumberInput(
              `${bp.id}.requiredShopTier`,
              bp.requiredShopTier ?? 1,
              (requiredShopTier) => patch({ requiredShopTier }, `${bp.id}.requiredShopTier`),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Preferencje książek, budżet i ocena oferty',
        badge(`${toRomanLevel(range.min)}–${toRomanLevel(range.max)}`, 'accent'),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            `Min poziom książki (1..20, akt. ${toRomanLevel(range.min)})`,
            focusNumberInput(
              `${bp.id}.rangeMin`,
              range.min,
              (val) => {
                const min = clampBookLevel(val);
                const max = clampBookLevel(Math.max(min, range.max));
                patch({ preferredLevelRange: { min, max } }, `${bp.id}.rangeMin`);
              },
              { min: 1, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            `Max poziom książki (1..20, akt. ${toRomanLevel(range.max)})`,
            focusNumberInput(
              `${bp.id}.rangeMax`,
              range.max,
              (val) => {
                const max = clampBookLevel(val);
                const min = clampBookLevel(Math.min(range.min, max));
                patch({ preferredLevelRange: { min, max } }, `${bp.id}.rangeMax`);
              },
              { min: 1, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Mnożnik budżetu (budgetMultiplier)',
            focusNumberInput(
              `${bp.id}.budgetMultiplier`,
              bp.budgetMultiplier ?? 1,
              (budgetMultiplier) => patch({ budgetMultiplier }, `${bp.id}.budgetMultiplier`),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Cierpliwość (basePatienceTurns)',
            focusNumberInput(
              `${bp.id}.basePatienceTurns`,
              bp.basePatienceTurns ?? 2,
              (basePatienceTurns) => patch({ basePatienceTurns }, `${bp.id}.basePatienceTurns`),
              { min: 1, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Min złota bazowego (budgetGoldMin)',
            focusOptionalNumberInput(
              `${bp.id}.budgetGoldMin`,
              bp.budgetGoldMin,
              (budgetGoldMin) => patch({ budgetGoldMin }, `${bp.id}.budgetGoldMin`),
              { min: 1, step: 2, integer: true },
            ),
          ),
          fieldRow(
            'Max złota bazowego (budgetGoldMax)',
            focusOptionalNumberInput(
              `${bp.id}.budgetGoldMax`,
              bp.budgetGoldMax,
              (budgetGoldMax) => patch({ budgetGoldMax }, `${bp.id}.budgetGoldMax`),
              { min: 1, step: 2, integer: true },
            ),
          ),
          fieldRow(
            'Reputacja za sprzedaż (reputationOnSale)',
            focusNumberInput(
              `${bp.id}.reputationOnSale`,
              bp.reputationOnSale ?? 3,
              (reputationOnSale) => patch({ reputationOnSale }, `${bp.id}.reputationOnSale`),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Bonus szansy zakupu (domena)',
            focusOptionalNumberInput(
              `${bp.id}.domainMatchBuyProbBonus`,
              bp.domainMatchBuyProbBonus,
              (domainMatchBuyProbBonus) =>
                patch({ domainMatchBuyProbBonus }, `${bp.id}.domainMatchBuyProbBonus`),
              { min: -1, max: 1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Bonus szansy zakupu (zakres poziomu)',
            focusOptionalNumberInput(
              `${bp.id}.levelRangeMatchBuyProbBonus`,
              bp.levelRangeMatchBuyProbBonus,
              (levelRangeMatchBuyProbBonus) =>
                patch({ levelRangeMatchBuyProbBonus }, `${bp.id}.levelRangeMatchBuyProbBonus`),
              { min: -1, max: 1, step: 0.02 },
            ),
          ),
        ),
        checkboxInput(
          Boolean(bp.prefersSpecialBooks),
          'Preferuje rzadkie księgi domenowe (prefersSpecialBooks)',
          (prefersSpecialBooks) => patch({ prefersSpecialBooks }),
        ),
        checkboxInput(
          Boolean(bp.specialWillingnessBoost),
          'Zwiększa maksymalną akceptowaną cenę za rzadkie księgi (specialWillingnessBoost)',
          (specialWillingnessBoost) => patch({ specialWillingnessBoost }),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Zlecenia specjalne (Commissions)',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Szansa zlecenia (commissionChance 0..1)',
            focusNumberInput(
              `${bp.id}.commissionChance`,
              bp.commissionChance ?? 0.25,
              (commissionChance) => patch({ commissionChance }, `${bp.id}.commissionChance`),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Czas trwania w dniach (commissionDurationDays)',
            focusOptionalNumberInput(
              `${bp.id}.commissionDurationDays`,
              bp.commissionDurationDays,
              (commissionDurationDays) =>
                patch({ commissionDurationDays }, `${bp.id}.commissionDurationDays`),
              { min: 1, max: 30, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Mnożnik nagrody złota (commissionRewardGoldMultiplier)',
            focusOptionalNumberInput(
              `${bp.id}.commissionRewardGoldMultiplier`,
              bp.commissionRewardGoldMultiplier,
              (commissionRewardGoldMultiplier) =>
                patch({ commissionRewardGoldMultiplier }, `${bp.id}.commissionRewardGoldMultiplier`),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus reputacji zlecenia (commissionRewardReputationBonus)',
            focusOptionalNumberInput(
              `${bp.id}.commissionRewardReputationBonus`,
              bp.commissionRewardReputationBonus,
              (commissionRewardReputationBonus) =>
                patch({ commissionRewardReputationBonus }, `${bp.id}.commissionRewardReputationBonus`),
              { step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w handlers.customers, nadpisuje profil wizyty, ocenę ofert i generowanie zleceń.',
      ),
    );

    const spriteQuickBtn = btn(
      bp.visual?.character ? 'Resetuj Sprite Postaci' : '+ Dodaj Sprite Postaci (64×64)',
      () => {
        const baseVis: VisualSpec = bp.visual ?? {
          shape: 'customer',
          primaryColor: 0x38bdf8,
          glyph: 'Kl',
        };
        patch({
          visual: {
            ...baseVis,
            shape: 'customer',
            character: baseVis.character ?? {
              bodyStyle: 'robed',
              headgear: 'wide_hat',
              weaponArchetype: 'tome_wand',
              secondaryColor: 0x334155,
              weaponColor: 0xfbbf24,
              eyeColor: 0xfef08a,
            },
          },
        });
      },
      { size: 'sm', variant: 'primary' },
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'customer', primaryColor: 0x38bdf8, glyph: 'Kl' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
      spriteQuickBtn,
    )) {
      container.appendChild(card);
    }
  },
};

// ===== 5. ShopEventEditor (`shopEvents`) =====

export const shopEventEditor: DevEditorModule<'shopEvents'> = {
  registryKey: 'shopEvents',
  title: 'Wydarzenia Dnia Księgarni',
  createDefaultEntry(id) {
    const bp: ShopEventBlueprint = {
      id: id as ShopEventBlueprint['id'],
      name: 'Nowe Wydarzenie Dnia',
      description: 'Specjalne wydarzenie wpływające na ruch klientów i ceny książek.',
      weight: 20,
      minDay: 1,
      requiredShopTier: 1,
      pricingMultiplier: 1.0,
      pricingDemandBonus: 0.05,
      visual: { shape: 'circle', primaryColor: 0x38bdf8, glyph: 'Ev' },
      tags: ['event'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as ShopEventBlueprint;
    const patch = (partial: Partial<ShopEventBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    container.appendChild(
      sectionCard(
        'Parametry i warunki wystąpienia',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Waga losowania (weight)',
            focusNumberInput(
              `${bp.id}.weight`,
              bp.weight ?? 20,
              (weight) => patch({ weight }, `${bp.id}.weight`),
              { min: 0.1, step: 1 },
            ),
          ),
          fieldRow(
            'Minimalny dzień (minDay)',
            focusNumberInput(
              `${bp.id}.minDay`,
              bp.minDay ?? 1,
              (minDay) => patch({ minDay }, `${bp.id}.minDay`),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Wymagany Tier sklepu (requiredShopTier)',
            focusOptionalNumberInput(
              `${bp.id}.requiredShopTier`,
              bp.requiredShopTier,
              (requiredShopTier) => patch({ requiredShopTier }, `${bp.id}.requiredShopTier`),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Min książek w magazynie (requiresStorageBooksMin)',
            focusOptionalNumberInput(
              `${bp.id}.requiresStorageBooksMin`,
              bp.requiresStorageBooksMin,
              (requiresStorageBooksMin) =>
                patch({ requiresStorageBooksMin }, `${bp.id}.requiresStorageBooksMin`),
              { min: 0, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Domeny i faworyzowani klienci',
        null,
        fieldRow(
          'Domeny objęte wydarzeniem (affectedDomains)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.affectedDomains ?? [],
            onChange: (next) =>
              patch({ affectedDomains: next.length > 0 ? (next as DomainId[]) : undefined }),
          }),
        ),
        fieldRow(
          'Faworyzowani klienci (favoredCustomerIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'customers',
            value: bp.favoredCustomerIds ?? [],
            onChange: (next) =>
              patch({
                favoredCustomerIds: next.length > 0 ? (next as CustomerArchetypeId[]) : undefined,
              }),
          }),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Modyfikatory ruchu, wyceny i końca dnia',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Dodatkowi goście (flowExtraVisitors)',
            focusOptionalNumberInput(
              `${bp.id}.flowExtraVisitors`,
              bp.flowExtraVisitors,
              (flowExtraVisitors) => patch({ flowExtraVisitors }, `${bp.id}.flowExtraVisitors`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Delta budżetu gości (flowBudgetMultiplierDelta)',
            focusOptionalNumberInput(
              `${bp.id}.flowBudgetMultiplierDelta`,
              bp.flowBudgetMultiplierDelta,
              (flowBudgetMultiplierDelta) =>
                patch({ flowBudgetMultiplierDelta }, `${bp.id}.flowBudgetMultiplierDelta`),
              { step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus cierpliwości (flowPatienceBonus)',
            focusOptionalNumberInput(
              `${bp.id}.flowPatienceBonus`,
              bp.flowPatienceBonus,
              (flowPatienceBonus) => patch({ flowPatienceBonus }, `${bp.id}.flowPatienceBonus`),
              { step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Ogólny mnożnik cen (pricingMultiplier)',
            focusOptionalNumberInput(
              `${bp.id}.pricingMultiplier`,
              bp.pricingMultiplier,
              (pricingMultiplier) => patch({ pricingMultiplier }, `${bp.id}.pricingMultiplier`),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Mnożnik zgodnej domeny (pricingDomainMatchMultiplier)',
            focusOptionalNumberInput(
              `${bp.id}.pricingDomainMatchMultiplier`,
              bp.pricingDomainMatchMultiplier,
              (pricingDomainMatchMultiplier) =>
                patch({ pricingDomainMatchMultiplier }, `${bp.id}.pricingDomainMatchMultiplier`),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus popytu (pricingDemandBonus)',
            focusOptionalNumberInput(
              `${bp.id}.pricingDemandBonus`,
              bp.pricingDemandBonus,
              (pricingDemandBonus) => patch({ pricingDemandBonus }, `${bp.id}.pricingDemandBonus`),
              { step: 0.02 },
            ),
          ),
          fieldRow(
            'Złoto na koniec dnia (onDayEndBonusGold)',
            focusOptionalNumberInput(
              `${bp.id}.onDayEndBonusGold`,
              bp.onDayEndBonusGold,
              (onDayEndBonusGold) => patch({ onDayEndBonusGold }, `${bp.id}.onDayEndBonusGold`),
              { step: 5, integer: true },
            ),
          ),
          fieldRow(
            'Reputacja na koniec dnia (onDayEndBonusReputation)',
            focusOptionalNumberInput(
              `${bp.id}.onDayEndBonusReputation`,
              bp.onDayEndBonusReputation,
              (onDayEndBonusReputation) =>
                patch({ onDayEndBonusReputation }, `${bp.id}.onDayEndBonusReputation`),
              { step: 1, integer: true },
            ),
          ),
        ),
        fieldRow(
          'Mnożniki wag archetypów klientów (archetypeWeightMultipliers)',
          renderRegistryWeightMapEditor({
            focusPrefix: `${bp.id}.archetypeWeightMultipliers`,
            registryKey: 'customers',
            ctx,
            map: bp.archetypeWeightMultipliers,
            defaultWeight: 2.0,
            step: 0.1,
            min: 0,
            emptyLabel: 'Brak niestandardowych mnożników wag klientów.',
            onChange: (next, ck) =>
              patch(
                { archetypeWeightMultipliers: next as Partial<Record<CustomerArchetypeId, number>> | undefined },
                ck,
              ),
          }),
        ),
      ),
    );

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w handlers.shopEvents, zastępuje logikę warunku, przepływu, cen i końca dnia.',
      ),
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'circle', primaryColor: 0x38bdf8, glyph: 'Ev' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
    )) {
      container.appendChild(card);
    }
  },
};

export const BOOKSHOP_CONTENT_EDITORS = {
  shelves: shelfEditor,
  decorations: decorationEditor,
  upgrades: metaUpgradeEditor,
  customers: customerEditor,
  shopEvents: shopEventEditor,
} as const;
