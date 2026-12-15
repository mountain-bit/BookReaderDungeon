import type {
  InteractableBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type { CoverLevel, TileKind } from '../../../game/core/grid';
import type { LootDropEntry } from '../../../game/core/registry/definitions';
import type {
  AbilityApCost,
  DreamInventoryItem,
  StatusInstance,
  VisualSpec,
} from '../../../game/core/shared/baseTypes';
import type { DomainId, DreamItemId, InteractableId, StatusId } from '../../../game/core/shared/ids';
import { drawTileToSurface, drawVisualSpecToSurface } from '../../../game/visual/visualSpecDrawer';
import type { ContentEntryJson } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textareaInput,
  textInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

const AP_COST_OPTIONS: readonly SelectOption<'0' | '1' | '2'>[] = [
  { value: '0', label: '0 AP (Darmowe)' },
  { value: '1', label: '1 AP' },
  { value: '2', label: '2 AP' },
];

const COVER_LEVEL_OPTIONS: readonly SelectOption<CoverLevel>[] = [
  { value: 'none', label: 'Brak (none)' },
  { value: 'half', label: 'Półosłona (half)' },
  { value: 'full', label: 'Pełna osłona (full)' },
];

const TILE_CHANGE_OPTIONS: readonly SelectOption<'' | TileKind>[] = [
  { value: '', label: '— bez zmiany kafelka —' },
  { value: 'floor', label: 'Podłoga (floor)' },
  { value: 'wall', label: 'Ściana (wall)' },
  { value: 'low_cover', label: 'Niska osłona (low_cover)' },
  { value: 'water', label: 'Woda (water)' },
  { value: 'brush', label: 'Zarośla (brush)' },
  { value: 'hazard', label: 'Zagrożenie (hazard)' },
  { value: 'exit_portal', label: 'Portal wyjścia (exit_portal)' },
];

const DEFAULT_ACTIVE_VISUAL: VisualSpec = {
  shape: 'shrine',
  primaryColor: 0x38bdf8,
  accentColor: 0xf8fafc,
};

const DEFAULT_DEPLETED_VISUAL: VisualSpec = {
  shape: 'shrine',
  primaryColor: 0x475569,
  accentColor: 0x94a3b8,
  glyph: 'Pst',
};

function renderInteractablePreviewCanvas(
  spec: VisualSpec | undefined,
  dimmedFallbackSpec?: VisualSpec,
  size = 72,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const surface = createCanvas2dDrawSurface(ctx);
  drawTileToSurface(surface, 'floor', size);

  if (spec) {
    drawVisualSpecToSurface(surface, spec, size);
  } else if (dimmedFallbackSpec) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    drawVisualSpecToSurface(surface, dimmedFallbackSpec, size);
    ctx.restore();
  }
  return canvas;
}

function buildSideBySidePreviewBox(bp: InteractableBlueprint): HTMLElement {
  const activeCanvas = renderInteractablePreviewCanvas(bp.visual, undefined, 72);
  const depletedCanvas = renderInteractablePreviewCanvas(bp.depletedVisual, bp.visual, 72);

  const activeCol = el(
    'div',
    { className: 'dev-field-row', style: { alignItems: 'center' } },
    el('span', { className: 'dev-field-label', text: 'Stan aktywny (visual)' }),
    el('div', { className: 'dev-canvas-stage' }, activeCanvas),
    bp.visual?.glyph
      ? badge(`Glif: ${bp.visual.glyph}`, 'accent')
      : badge(bp.visual ? bp.visual.shape : 'Brak VisualSpec', bp.visual ? 'ok' : 'warn'),
  );

  const depletedHint = bp.depletedVisual
    ? badge(bp.depletedVisual.glyph ? `Glif: ${bp.depletedVisual.glyph}` : bp.depletedVisual.shape, 'accent')
    : bp.removeOnDeplete
      ? badge('Usuwany po zużyciu', 'default')
      : badge('Dziedziczy przygaszony visual', 'warn');

  const depletedCol = el(
    'div',
    { className: 'dev-field-row', style: { alignItems: 'center' } },
    el('span', { className: 'dev-field-label', text: 'Stan wyczerpany (depletedVisual)' }),
    el('div', { className: 'dev-canvas-stage' }, depletedCanvas),
    depletedHint,
  );

  return el('div', { className: 'dev-grid-2' }, activeCol, depletedCol);
}

function optionalNumberInput(
  value: number | undefined,
  placeholder: string,
  onChange: (next: number | undefined) => void,
  options: { readonly min?: number; readonly step?: number } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.placeholder = placeholder;
  input.value = value !== undefined && Number.isFinite(value) ? String(value) : '';
  if (options.min !== undefined) input.min = String(options.min);
  if (options.step !== undefined) input.step = String(options.step);

  input.addEventListener('change', () => {
    const raw = input.value.trim();
    if (raw === '') {
      onChange(undefined);
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  });
  return input;
}

function renderDreamItemListSection(
  title: string,
  items: readonly DreamInventoryItem[],
  emptyText: string,
  addLabel: string,
  ctx: StudioContext,
  onUpdate: (nextItems: readonly DreamInventoryItem[] | undefined) => void,
): HTMLElement {
  const availableItems = ctx.store.getState().draftPack.registries.items;
  const fallbackItemId = (availableItems[0]?.id ?? 'item:dream_timber') as DreamItemId;

  const listWrap = el('div', { className: 'dev-field-row' });
  if (items.length === 0) {
    listWrap.appendChild(el('span', { className: 'dev-field-hint', text: emptyText }));
  } else {
    items.forEach((item, idx) => {
      const picker = ctx.renderIdPicker({
        mode: 'single',
        registryKey: 'items',
        value: item.itemId,
        onChange: (nextId) => {
          if (typeof nextId !== 'string' || nextId.length === 0) return;
          const next = items.map((row, i) =>
            i === idx ? { ...row, itemId: nextId as DreamItemId } : row,
          );
          onUpdate(next);
        },
      });
      picker.style.flex = '1';

      const qtyInput = numberInput(
        item.quantity,
        (qty) => {
          const safeQty = Math.max(1, Math.round(qty));
          const next = items.map((row, i) => (i === idx ? { ...row, quantity: safeQty } : row));
          onUpdate(next);
        },
        { min: 1, step: 1 },
      );
      qtyInput.style.width = '76px';

      const row = el(
        'div',
        { className: 'dev-hook-item' },
        el(
          'div',
          { className: 'dev-row', style: { alignItems: 'flex-start' } },
          el('div', { style: { flex: '1', minWidth: '180px' } }, picker),
          el('div', { style: { width: '80px' } }, fieldRow('Ilość', qtyInput)),
          btn(
            'Usuń',
            () => {
              const next = items.filter((_, i) => i !== idx);
              onUpdate(next.length > 0 ? next : undefined);
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
      listWrap.appendChild(row);
    });
  }

  return sectionCard(
    title,
    btn(
      addLabel,
      () => {
        onUpdate([...items, { itemId: fallbackItemId, quantity: 1 }]);
      },
      { size: 'sm', variant: 'primary' },
    ),
    listWrap,
  );
}

function normalizeInteractable(entry: ContentEntryJson): InteractableBlueprint {
  const raw = entry as unknown as Partial<InteractableBlueprint>;
  return {
    id: (raw.id ?? entry.id) as InteractableId,
    name: typeof raw.name === 'string' ? raw.name : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    textureKey: typeof raw.textureKey === 'string' ? raw.textureKey : 'inter_custom',
    ...(typeof raw.depletedTextureKey === 'string' && raw.depletedTextureKey.length > 0
      ? { depletedTextureKey: raw.depletedTextureKey }
      : {}),
    ...(raw.depletedVisual ? { depletedVisual: raw.depletedVisual } : {}),
    ...(raw.keepCoverWhenDepleted !== undefined
      ? { keepCoverWhenDepleted: Boolean(raw.keepCoverWhenDepleted) }
      : {}),
    apCost: raw.apCost === 0 || raw.apCost === 1 || raw.apCost === 2 ? raw.apCost : 1,
    maxUses: typeof raw.maxUses === 'number' ? raw.maxUses : 1,
    blocksMovement: Boolean(raw.blocksMovement ?? true),
    coverLevel:
      raw.coverLevel === 'none' || raw.coverLevel === 'half' || raw.coverLevel === 'full'
        ? raw.coverLevel
        : 'none',
    removeOnDeplete: Boolean(raw.removeOnDeplete ?? true),
    interactionRange: typeof raw.interactionRange === 'number' ? raw.interactionRange : 1,
    spawnWeight: typeof raw.spawnWeight === 'number' ? raw.spawnWeight : 10,
    domainAffinities: Array.isArray(raw.domainAffinities) ? raw.domainAffinities : [],
    domainRewards:
      raw.domainRewards && typeof raw.domainRewards === 'object' ? raw.domainRewards : {},
    scoreValue: typeof raw.scoreValue === 'number' ? raw.scoreValue : 0,
    ...(raw.requireCombatCleared !== undefined
      ? { requireCombatCleared: Boolean(raw.requireCombatCleared) }
      : {}),
    ...(raw.requireNotCleared !== undefined
      ? { requireNotCleared: Boolean(raw.requireNotCleared) }
      : {}),
    ...(Array.isArray(raw.guaranteedItems) ? { guaranteedItems: raw.guaranteedItems } : {}),
    ...(Array.isArray(raw.bonusItems) ? { bonusItems: raw.bonusItems } : {}),
    ...(Array.isArray(raw.itemsConsumed) ? { itemsConsumed: raw.itemsConsumed } : {}),
    ...(Array.isArray(raw.statusesAppliedToHero)
      ? { statusesAppliedToHero: raw.statusesAppliedToHero }
      : {}),
    ...(typeof raw.dreamEssenceGained === 'number'
      ? { dreamEssenceGained: raw.dreamEssenceGained }
      : {}),
    ...(typeof raw.healHp === 'number' ? { healHp: raw.healHp } : {}),
    ...(typeof raw.restoreMana === 'number' ? { restoreMana: raw.restoreMana } : {}),
    ...(typeof raw.spendMana === 'number' ? { spendMana: raw.spendMana } : {}),
    ...(raw.floatingText ? { floatingText: raw.floatingText } : {}),
    ...(raw.changeSelfTileTo ? { changeSelfTileTo: raw.changeSelfTileTo } : {}),
    ...(typeof raw.customHandlerId === 'string' && raw.customHandlerId.length > 0
      ? { customHandlerId: raw.customHandlerId }
      : {}),
    ...(raw.visual ? { visual: raw.visual } : {}),
    ...(Array.isArray(raw.tags) ? { tags: raw.tags } : {}),
  };
}

/**
 * Dedykowany edytor obiektów interaktywnych areny (`InteractableBlueprint`)
 * z obsługą wszystkich nagród, dropów, statusów oraz podwójnego podglądu `visual` / `depletedVisual`.
 */
export const InteractableEditor: DevEditorModule<'interactables'> = {
  registryKey: 'interactables',
  title: 'Obiekty Interaktywne Areny',

  createDefaultEntry(id: string): ContentEntryJson {
    const bp: InteractableBlueprint = {
      id: id as InteractableId,
      name: 'Nowy obiekt interaktywny',
      description: 'Opis interakcji obiektu na arenie.',
      textureKey: 'inter_custom',
      apCost: 1,
      maxUses: 1,
      blocksMovement: true,
      coverLevel: 'half',
      removeOnDeplete: true,
      interactionRange: 1,
      spawnWeight: 10,
      domainAffinities: [],
      domainRewards: {},
      scoreValue: 10,
      visual: { ...DEFAULT_ACTIVE_VISUAL },
      tags: [],
    };
    return bp as unknown as ContentEntryJson;
  },

  renderPreview(container: HTMLElement, entry: ContentEntryJson): void {
    const bp = normalizeInteractable(entry);
    container.appendChild(
      sectionCard(
        'Podgląd Interakcji (Aktywny vs Wyczerpany)',
        badge(`AP: ${bp.apCost}`, 'accent'),
        buildSideBySidePreviewBox(bp),
        el(
          'div',
          { className: 'dev-row' },
          badge(`Użycia: ${bp.maxUses}`, 'default'),
          badge(`Osłona: ${bp.coverLevel}`, bp.coverLevel === 'none' ? 'default' : 'ok'),
          badge(bp.blocksMovement ? 'Blokuje ruch' : 'Przechodni', 'default'),
          badge(`Wynik: +${bp.scoreValue}`, 'accent'),
        ),
      ),
    );
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = normalizeInteractable(entry);

    const emit = (next: InteractableBlueprint, coalesceKey?: string) => {
      onChange(next as unknown as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
    };

    const patch = (partial: Partial<InteractableBlueprint>, coalesceKey?: string) => {
      emit({ ...bp, ...partial }, coalesceKey);
    };

    const omitKey = <K extends keyof InteractableBlueprint>(
      key: K,
      coalesceKey?: string,
    ) => {
      const clone = { ...bp };
      delete clone[key];
      emit(clone, coalesceKey);
    };

    // 1. Tożsamość i tekstury
    container.appendChild(
      sectionCard(
        'Tożsamość i Tekstury',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          textInput(bp.name, (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          textareaInput(
            bp.description,
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Klucz tekstury (textureKey)',
            textInput(
              bp.textureKey,
              (textureKey) => patch({ textureKey }, `${bp.id}.textureKey`),
              { mono: true },
            ),
          ),
          fieldRow(
            'Tekstura wyczerpana (depletedTextureKey)',
            textInput(
              bp.depletedTextureKey ?? '',
              (val) => {
                const clean = val.trim();
                if (clean.length === 0) omitKey('depletedTextureKey', `${bp.id}.depletedTextureKey`);
                else patch({ depletedTextureKey: clean }, `${bp.id}.depletedTextureKey`);
              },
              { mono: true, placeholder: 'opcjonalne' },
            ),
          ),
        ),
        fieldRow(
          'Custom Handler ID (customHandlerId)',
          textInput(
            bp.customHandlerId ?? '',
            (val) => {
              const clean = val.trim();
              if (clean.length === 0) omitKey('customHandlerId', `${bp.id}.customHandlerId`);
              else patch({ customHandlerId: clean }, `${bp.id}.customHandlerId`);
            },
            { mono: true, placeholder: 'np. custom_shrine_handler (opcjonalne)' },
          ),
          { inline: true },
        ),
        fieldRow(
          'Tagi (tags)',
          ctx.renderTagEditor(bp.tags ?? [], (tags) => patch({ tags })),
        ),
      ),
    );

    // 2. Mechanika interakcji, ruchu i osłony
    container.appendChild(
      sectionCard(
        'Mechanika Interakcji, Ruchu i Osłony',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Koszt AP (apCost)',
            selectInput(String(bp.apCost) as '0' | '1' | '2', AP_COST_OPTIONS, (val) =>
              patch({ apCost: Number(val) as AbilityApCost }),
            ),
          ),
          fieldRow(
            'Maks. użyć (maxUses)',
            numberInput(
              bp.maxUses,
              (val) => patch({ maxUses: Math.max(1, Math.round(val)) }, `${bp.id}.maxUses`),
              { min: 1, step: 1 },
            ),
          ),
          fieldRow(
            'Zasięg (interactionRange)',
            numberInput(
              bp.interactionRange,
              (val) =>
                patch(
                  { interactionRange: Math.max(0, Math.round(val)) },
                  `${bp.id}.interactionRange`,
                ),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Waga spawnu (spawnWeight)',
            numberInput(
              bp.spawnWeight,
              (val) => patch({ spawnWeight: Math.max(0, val) }, `${bp.id}.spawnWeight`),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Poziom osłony (coverLevel)',
            selectInput(bp.coverLevel, COVER_LEVEL_OPTIONS, (coverLevel) => patch({ coverLevel })),
          ),
          fieldRow(
            'Zmień kafelek na (changeSelfTileTo)',
            selectInput(bp.changeSelfTileTo ?? '', TILE_CHANGE_OPTIONS, (val) => {
              if (!val) omitKey('changeSelfTileTo');
              else patch({ changeSelfTileTo: val });
            }),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          checkboxInput(bp.blocksMovement, 'Blokuje ruch (blocksMovement)', (blocksMovement) =>
            patch({ blocksMovement }),
          ),
          checkboxInput(bp.removeOnDeplete, 'Usuń po wyczerpaniu (removeOnDeplete)', (removeOnDeplete) =>
            patch({ removeOnDeplete }),
          ),
          checkboxInput(
            Boolean(bp.keepCoverWhenDepleted),
            'Zachowaj osłonę po zużyciu (keepCoverWhenDepleted)',
            (keepCoverWhenDepleted) => patch({ keepCoverWhenDepleted }),
          ),
          checkboxInput(
            Boolean(bp.requireCombatCleared),
            'Wymaga czystej areny (requireCombatCleared)',
            (requireCombatCleared) => patch({ requireCombatCleared }),
          ),
          checkboxInput(
            Boolean(bp.requireNotCleared),
            'Wymaga trwającej walki (requireNotCleared)',
            (requireNotCleared) => patch({ requireNotCleared }),
          ),
        ),
      ),
    );

    // 3. Podwójna wizualizacja: stan aktywny vs wyczerpany
    const activeVisualToggle = checkboxInput(Boolean(bp.visual), 'Aktywny visual', (enabled) => {
      if (enabled) patch({ visual: bp.visual ?? { ...DEFAULT_ACTIVE_VISUAL } });
      else omitKey('visual');
    });
    const depletedVisualToggle = checkboxInput(
      Boolean(bp.depletedVisual),
      'Własny depletedVisual',
      (enabled) => {
        if (enabled) patch({ depletedVisual: bp.depletedVisual ?? { ...DEFAULT_DEPLETED_VISUAL } });
        else omitKey('depletedVisual');
      },
    );

    const dualVisualEditors = el('div', { className: 'dev-grid-2' });
    dualVisualEditors.appendChild(
      sectionCard(
        'Wygląd Aktywny (visual)',
        activeVisualToggle,
        bp.visual
          ? ctx.renderVisualSpecEditor(bp.visual, (nextVisual, ck) =>
              patch({ visual: nextVisual }, ck ? `${bp.id}.visual.${ck}` : undefined),
            )
          : el('span', { className: 'dev-field-hint', text: 'Brak zdefiniowanego visual — zaznacz checkbox, aby skonfigurować.' }),
      ),
    );
    dualVisualEditors.appendChild(
      sectionCard(
        'Wygląd Wyczerpany (depletedVisual)',
        depletedVisualToggle,
        bp.depletedVisual
          ? ctx.renderVisualSpecEditor(bp.depletedVisual, (nextVisual, ck) =>
              patch({ depletedVisual: nextVisual }, ck ? `${bp.id}.depletedVisual.${ck}` : undefined),
            )
          : el('span', {
              className: 'dev-field-hint',
              text: bp.removeOnDeplete
                ? 'Obiekt znika po wyczerpaniu (removeOnDeplete = true). Włącz, jeśli chcesz mimo to zapisać wygląd.'
                : 'Brak osobnego depletedVisual — włącz, aby skonfigurować wygląd po użyciu.',
            }),
      ),
    );

    container.appendChild(
      sectionCard(
        'Wizualizacja 2D (Stan Aktywny vs Wyczerpany)',
        null,
        buildSideBySidePreviewBox(bp),
        dualVisualEditors,
      ),
    );

    // 4. Domeny i punktacja
    const allDomains = ctx.store.getState().draftPack.registries.domains;
    const rewardEntries = Object.entries(bp.domainRewards) as [DomainId, number][];
    const usedRewardDomains = new Set<string>(rewardEntries.map(([k]) => k));
    const availableRewardDomains = allDomains.filter((d) => !usedRewardDomains.has(d.id));

    const rewardsList = el('div', { className: 'dev-field-row' });
    if (rewardEntries.length === 0) {
      rewardsList.appendChild(
        el('span', { className: 'dev-field-hint', text: 'Brak nagród punktów domenowych.' }),
      );
    } else {
      for (const [domId, pts] of rewardEntries) {
        const domEntry = allDomains.find((d) => d.id === domId);
        rewardsList.appendChild(
          el(
            'div',
            { className: 'dev-row' },
            badge(domEntry ? `${domEntry.name} (${domId})` : `⚠ ${domId}`, domEntry ? 'accent' : 'error'),
            el(
              'div',
              { style: { width: '96px' } },
              numberInput(
                pts ?? 0,
                (val) => {
                  patch(
                    { domainRewards: { ...bp.domainRewards, [domId]: val } },
                    `${bp.id}.domainRewards.${domId}`,
                  );
                },
                { step: 1 },
              ),
            ),
            domEntry
              ? btn('Skocz', () => ctx.jumpToEntry('domains', domId), { size: 'sm', variant: 'ghost' })
              : null,
            btn(
              'Usuń',
              () => {
                const nextRewards = { ...bp.domainRewards };
                delete nextRewards[domId];
                patch({ domainRewards: nextRewards });
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
        );
      }
    }

    const rewardAddRow = el('div', { className: 'dev-row' });
    if (availableRewardDomains.length > 0) {
      let selectedAddDom = availableRewardDomains[0]!.id as DomainId;
      const domSelect = selectInput(
        selectedAddDom,
        availableRewardDomains.map((d) => ({ value: d.id as DomainId, label: `${d.name} (${d.id})` })),
        (val) => {
          selectedAddDom = val;
        },
      );
      domSelect.style.flex = '1';
      rewardAddRow.append(
        domSelect,
        btn(
          '+ Dodaj nagrodę domeny',
          () => {
            patch({ domainRewards: { ...bp.domainRewards, [selectedAddDom]: 10 } });
          },
          { size: 'sm', variant: 'primary' },
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Domeny i Punktacja Snu',
        null,
        fieldRow(
          'Punktacja (scoreValue)',
          numberInput(
            bp.scoreValue,
            (scoreValue) => patch({ scoreValue }, `${bp.id}.scoreValue`),
            { step: 1 },
          ),
          { inline: true },
        ),
        fieldRow(
          'Powiązania domenowe (domainAffinities)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.domainAffinities,
            onChange: (next) => {
              if (Array.isArray(next)) {
                patch({ domainAffinities: next as readonly DomainId[] });
              }
            },
          }),
        ),
        fieldRow('Nagrody punktów domenowych (domainRewards)', el('div', { className: 'dev-field-row' }, rewardsList, rewardAddRow)),
      ),
    );

    // 5. Zasoby, PŻ/Mana oraz FloatingText
    const floatingEnabled = Boolean(bp.floatingText);
    const floatingBox = el('div', { className: 'dev-field-row' });
    floatingBox.appendChild(
      checkboxInput(floatingEnabled, 'Wyświetlaj unoszący się tekst (floatingText)', (checked) => {
        if (checked) patch({ floatingText: { text: '+Zasoby', color: '#4ade80' } });
        else omitKey('floatingText');
      }),
    );
    if (bp.floatingText) {
      const ft = bp.floatingText;
      const colorPicker = document.createElement('input');
      colorPicker.type = 'color';
      colorPicker.value = /^#[0-9a-fA-F]{6}$/.test(ft.color) ? ft.color : '#4ade80';
      colorPicker.style.width = '34px';
      colorPicker.style.height = '28px';
      colorPicker.style.border = '1px solid var(--dev-border)';
      colorPicker.style.borderRadius = '4px';
      colorPicker.style.background = 'transparent';
      colorPicker.style.cursor = 'pointer';
      colorPicker.addEventListener('change', () => {
        patch({ floatingText: { ...ft, color: colorPicker.value } });
      });

      const colorText = textInput(
        ft.color,
        (color) => patch({ floatingText: { ...ft, color } }, `${bp.id}.floatingText.color`),
        { mono: true, placeholder: '#4ade80' },
      );
      colorText.style.width = '100px';

      floatingBox.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Tekst (floatingText.text)',
            textInput(
              ft.text,
              (text) => patch({ floatingText: { ...ft, text } }, `${bp.id}.floatingText.text`),
            ),
          ),
          fieldRow('Kolor CSS (floatingText.color)', el('div', { className: 'dev-row' }, colorPicker, colorText)),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Esencja, Statystyki Bohatera i Komunikat',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Esencja Snu (dreamEssenceGained)',
            optionalNumberInput(
              bp.dreamEssenceGained,
              'brak',
              (val) => (val === undefined ? omitKey('dreamEssenceGained') : patch({ dreamEssenceGained: val })),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Leczenie PŻ (healHp)',
            optionalNumberInput(
              bp.healHp,
              'brak',
              (val) => (val === undefined ? omitKey('healHp') : patch({ healHp: val })),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Odnowa Many (restoreMana)',
            optionalNumberInput(
              bp.restoreMana,
              'brak',
              (val) => (val === undefined ? omitKey('restoreMana') : patch({ restoreMana: val })),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Koszt Many (spendMana)',
            optionalNumberInput(
              bp.spendMana,
              'brak',
              (val) => (val === undefined ? omitKey('spendMana') : patch({ spendMana: Math.max(0, val) })),
              { min: 0, step: 1 },
            ),
          ),
        ),
        floatingBox,
      ),
    );

    // 6. Gwarantowane przedmioty & Zużywane przedmioty
    container.appendChild(
      renderDreamItemListSection(
        'Przedmioty Gwarantowane (guaranteedItems)',
        bp.guaranteedItems ?? [],
        'Brak gwarantowanych przedmiotów.',
        '+ Dodaj gwarantowany',
        ctx,
        (next) => (next ? patch({ guaranteedItems: next }) : omitKey('guaranteedItems')),
      ),
    );

    // 7. Bonusowe dropy (bonusItems)
    const availableItems = ctx.store.getState().draftPack.registries.items;
    const fallbackItemId = (availableItems[0]?.id ?? 'item:dream_timber') as DreamItemId;
    const bonusDrops = bp.bonusItems ?? [];
    const bonusListEl = el('div', { className: 'dev-field-row' });

    if (bonusDrops.length === 0) {
      bonusListEl.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak losowych dropów bonusowych.' }));
    } else {
      bonusDrops.forEach((drop, idx) => {
        const updateDrop = (partial: Partial<LootDropEntry>, ck?: string) => {
          const next = bonusDrops.map((d, i) => (i === idx ? { ...d, ...partial } : d));
          patch({ bonusItems: next }, ck);
        };

        const picker = ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'items',
          value: drop.itemId,
          onChange: (nextId) => {
            if (typeof nextId === 'string' && nextId.length > 0) {
              updateDrop({ itemId: nextId as DreamItemId });
            }
          },
        });

        bonusListEl.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              el('strong', { text: `Drop #${idx + 1}` }),
              btn(
                'Usuń',
                () => {
                  const next = bonusDrops.filter((_, i) => i !== idx);
                  if (next.length > 0) patch({ bonusItems: next });
                  else omitKey('bonusItems');
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
            picker,
            el(
              'div',
              { className: 'dev-grid-3' },
              fieldRow(
                'Min ilość (minQty)',
                numberInput(
                  drop.minQty,
                  (val) => updateDrop({ minQty: Math.max(1, Math.round(val)) }, `${bp.id}.bonus.${idx}.minQty`),
                  { min: 1, step: 1 },
                ),
              ),
              fieldRow(
                'Maks ilość (maxQty)',
                numberInput(
                  drop.maxQty,
                  (val) => updateDrop({ maxQty: Math.max(1, Math.round(val)) }, `${bp.id}.bonus.${idx}.maxQty`),
                  { min: 1, step: 1 },
                ),
              ),
              fieldRow(
                'Szansa 0..1 (chance)',
                numberInput(
                  drop.chance,
                  (val) =>
                    updateDrop(
                      { chance: Math.max(0, Math.min(1, val)) },
                      `${bp.id}.bonus.${idx}.chance`,
                    ),
                  { min: 0, max: 1, step: 0.05 },
                ),
              ),
            ),
          ),
        );
      });
    }

    container.appendChild(
      sectionCard(
        'Bonusowe Dropy Przedmiotów (bonusItems)',
        btn(
          '+ Dodaj bonusowy drop',
          () => {
            patch({
              bonusItems: [...bonusDrops, { itemId: fallbackItemId, minQty: 1, maxQty: 1, chance: 0.5 }],
            });
          },
          { size: 'sm', variant: 'primary' },
        ),
        bonusListEl,
      ),
    );

    container.appendChild(
      renderDreamItemListSection(
        'Wymagane / Zużywane Przedmioty (itemsConsumed)',
        bp.itemsConsumed ?? [],
        'Brak wymaganych przedmiotów do zużycia.',
        '+ Dodaj wymagany przedmiot',
        ctx,
        (next) => (next ? patch({ itemsConsumed: next }) : omitKey('itemsConsumed')),
      ),
    );

    // 8. Statusy nakładane na bohatera
    const availableStatuses = ctx.store.getState().draftPack.registries.statuses;
    const fallbackStatusId = (availableStatuses[0]?.id ?? 'status:haste') as StatusId;
    const statuses = bp.statusesAppliedToHero ?? [];
    const statusListEl = el('div', { className: 'dev-field-row' });

    if (statuses.length === 0) {
      statusListEl.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak statusów nakładanych na bohatera.' }));
    } else {
      statuses.forEach((st, idx) => {
        const updateSt = (partial: Partial<StatusInstance>, ck?: string) => {
          const next = statuses.map((s, i) => (i === idx ? { ...s, ...partial } : s));
          patch({ statusesAppliedToHero: next }, ck);
        };

        const picker = ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'statuses',
          value: st.statusId,
          onChange: (nextId) => {
            if (typeof nextId === 'string' && nextId.length > 0) {
              updateSt({ statusId: nextId as StatusId });
            }
          },
        });

        statusListEl.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              el('strong', { text: `Status #${idx + 1}` }),
              btn(
                'Usuń',
                () => {
                  const next = statuses.filter((_, i) => i !== idx);
                  if (next.length > 0) patch({ statusesAppliedToHero: next });
                  else omitKey('statusesAppliedToHero');
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
            picker,
            el(
              'div',
              { className: 'dev-grid-2' },
              fieldRow(
                'Czas trwania (remainingTurns)',
                numberInput(
                  st.remainingTurns,
                  (val) =>
                    updateSt(
                      { remainingTurns: Math.max(1, Math.round(val)) },
                      `${bp.id}.status.${idx}.turns`,
                    ),
                  { min: 1, step: 1 },
                ),
              ),
              fieldRow(
                'Stosy (stacks)',
                numberInput(
                  st.stacks,
                  (val) =>
                    updateSt(
                      { stacks: Math.max(1, Math.round(val)) },
                      `${bp.id}.status.${idx}.stacks`,
                    ),
                  { min: 1, step: 1 },
                ),
              ),
            ),
          ),
        );
      });
    }

    container.appendChild(
      sectionCard(
        'Statusy Nakładane na Bohatera (statusesAppliedToHero)',
        btn(
          '+ Dodaj status',
          () => {
            patch({
              statusesAppliedToHero: [
                ...statuses,
                { statusId: fallbackStatusId, remainingTurns: 2, stacks: 1 },
              ],
            });
          },
          { size: 'sm', variant: 'primary' },
        ),
        statusListEl,
      ),
    );
  },
};
