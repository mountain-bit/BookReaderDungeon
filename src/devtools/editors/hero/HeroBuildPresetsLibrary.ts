import type { HeroBuildPresetBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import {
  clampBookLevel,
  type AbilityId,
  type ArmorId,
  type BookLevel,
  type DomainId,
  type FeatId,
  type HeroClassId,
  type ShieldId,
  type WeaponId,
} from '../../../game/core/shared/types';
import { toRomanLevel } from '../../../game/core/shared/roman';
import {
  badge,
  btn,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  textInput,
} from '../../components/devDomHelpers';
import { requestHeroCalculatorPreset } from '../../simulators/HeroBuildCalculator';
import type { DevLibraryModule, StudioContext } from '../../studio/moduleRegistry';

let selectedPresetId: string | null = null;
let presetSearchQuery = '';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPreset(raw: Record<string, unknown>, fallbackIndex: number): HeroBuildPresetBlueprint {
  const domainLevels: Partial<Record<DomainId, BookLevel>> = {};
  if (isPlainRecord(raw.domainLevels)) {
    for (const [k, v] of Object.entries(raw.domainLevels)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 1) {
        domainLevels[k as DomainId] = clampBookLevel(v);
      }
    }
  }

  const weaponIds = Array.isArray(raw.weaponIds)
    ? raw.weaponIds.filter((x): x is WeaponId => typeof x === 'string').slice(0, 3)
    : [];
  const featIds = Array.isArray(raw.featIds)
    ? raw.featIds.filter((x): x is FeatId => typeof x === 'string')
    : [];
  const abilityIds = Array.isArray(raw.abilityIds)
    ? raw.abilityIds.filter((x): x is AbilityId => typeof x === 'string')
    : [];

  return {
    id: typeof raw.id === 'string' ? raw.id : `hero_preset:item_${fallbackIndex + 1}`,
    name: typeof raw.name === 'string' ? raw.name : `Preset #${fallbackIndex + 1}`,
    classId: (typeof raw.classId === 'string' ? raw.classId : 'class:vanguard') as HeroClassId,
    level: typeof raw.level === 'number' && Number.isFinite(raw.level) ? Math.max(1, Math.min(20, Math.round(raw.level))) : 1,
    ...(Object.keys(domainLevels).length > 0 ? { domainLevels } : {}),
    ...(weaponIds.length > 0 ? { weaponIds } : {}),
    ...(typeof raw.armorId === 'string' ? { armorId: raw.armorId as ArmorId } : {}),
    ...(typeof raw.shieldId === 'string' ? { shieldId: raw.shieldId as ShieldId } : {}),
    ...(featIds.length > 0 ? { featIds } : {}),
    ...(abilityIds.length > 0 ? { abilityIds } : {}),
  };
}

function serializePreset(bp: HeroBuildPresetBlueprint): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: bp.id,
    name: bp.name,
    classId: bp.classId,
    level: bp.level,
  };
  if (bp.domainLevels && Object.keys(bp.domainLevels).length > 0) {
    out.domainLevels = bp.domainLevels;
  }
  if (bp.weaponIds && bp.weaponIds.length > 0) {
    out.weaponIds = bp.weaponIds.slice(0, 3);
  }
  if (bp.armorId) out.armorId = bp.armorId;
  if (bp.shieldId) out.shieldId = bp.shieldId;
  if (bp.featIds && bp.featIds.length > 0) out.featIds = bp.featIds;
  if (bp.abilityIds && bp.abilityIds.length > 0) out.abilityIds = bp.abilityIds;
  return out;
}

/**
 * Edytor biblioteki `heroBuildPresets` (`HeroBuildPresetBlueprint[]`).
 */
export const HeroBuildPresetsLibrary: DevLibraryModule<'heroBuildPresets'> = {
  libraryKey: 'heroBuildPresets',
  title: 'Presety Buildów Bohatera',

  renderLibrary(
    container: HTMLElement,
    items: readonly Record<string, unknown>[],
    ctx: StudioContext,
    onChange: (next: readonly Record<string, unknown>[], opts?: { readonly coalesceKey?: string }) => void,
  ): void {
    const presets = items.map((raw, idx) => readPreset(raw, idx));
    const storeState = ctx.store.getState();

    let selectedIdx = presets.findIndex((p) => p.id === selectedPresetId);
    if (selectedIdx < 0 && presets.length > 0) {
      selectedIdx = 0;
      selectedPresetId = presets[0]?.id ?? null;
    }
    const selected = selectedIdx >= 0 ? presets[selectedIdx] : undefined;

    const commitList = (nextPresets: readonly HeroBuildPresetBlueprint[], coalesceKey?: string) => {
      onChange(
        nextPresets.map(serializePreset),
        coalesceKey ? { coalesceKey } : undefined,
      );
    };

    const split = el('div', { className: 'dev-registry-split', style: { minHeight: '540px' } });

    // Lewa kolumna: lista presetów + CRUD
    const listPane = el('div', { className: 'dev-entry-list-pane' });
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'dev-input';
    searchInput.placeholder = 'Szukaj presetu...';
    searchInput.value = presetSearchQuery;

    const firstClassId =
      (storeState.draftPack.registries.classes[0]?.id as HeroClassId | undefined) ??
      ('class:vanguard' as HeroClassId);

    const toolbar = el(
      'div',
      { className: 'dev-entry-list-toolbar' },
      searchInput,
      el(
        'div',
        { className: 'dev-row' },
        btn(
          '+ Nowy',
          () => {
            let idx = presets.length + 1;
            let newId = `hero_preset:build_${idx}`;
            while (presets.some((p) => p.id === newId)) {
              idx += 1;
              newId = `hero_preset:build_${idx}`;
            }
            const created: HeroBuildPresetBlueprint = {
              id: newId,
              name: `Nowy Build #${idx}`,
              classId: firstClassId,
              level: 3,
              weaponIds: [],
            };
            selectedPresetId = newId;
            commitList([...presets, created]);
          },
          { size: 'sm', variant: 'primary' },
        ),
        btn(
          'Duplikuj',
          () => {
            if (!selected) return;
            let idx = 1;
            let copyId = `${selected.id}_copy`;
            while (presets.some((p) => p.id === copyId)) {
              idx += 1;
              copyId = `${selected.id}_copy_${idx}`;
            }
            const cloned: HeroBuildPresetBlueprint = {
              ...selected,
              id: copyId,
              name: `${selected.name} (Kopia)`,
            };
            selectedPresetId = copyId;
            commitList([...presets, cloned]);
          },
          { size: 'sm', disabled: !selected },
        ),
        btn(
          'Usuń',
          () => {
            if (!selected || selectedIdx < 0) return;
            const remaining = presets.filter((_, i) => i !== selectedIdx);
            selectedPresetId = remaining[0]?.id ?? null;
            commitList(remaining);
          },
          { size: 'sm', variant: 'danger', disabled: !selected },
        ),
      ),
    );

    const listItemsEl = el('div', { className: 'dev-entry-list-items' });
    const renderListItems = () => {
      clearChildren(listItemsEl);
      const q = presetSearchQuery.trim().toLowerCase();
      const filtered = q
        ? presets.filter((p) => p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        : presets;

      if (filtered.length === 0) {
        listItemsEl.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak presetów pasujących do filtra.' }),
        );
        return;
      }

      for (const preset of filtered) {
        const isActive = selected?.id === preset.id;
        listItemsEl.appendChild(
          el(
            'button',
            {
              className: isActive ? 'dev-entry-row is-active' : 'dev-entry-row',
              attrs: { type: 'button' },
              onClick: () => {
                selectedPresetId = preset.id;
                clearChildren(container);
                this.renderLibrary(container, items, ctx, onChange);
              },
            },
            el(
              'div',
              { className: 'dev-entry-row-title' },
              el('span', { text: preset.name }),
              badge(`Lv.${preset.level}`, 'accent'),
            ),
            el('div', { className: 'dev-entry-row-id', text: `${preset.id} • ${preset.classId}` }),
          ),
        );
      }
    };

    searchInput.addEventListener('input', () => {
      presetSearchQuery = searchInput.value;
      renderListItems();
    });
    renderListItems();
    listPane.append(toolbar, listItemsEl);

    // Prawa kolumna: formularz presetu
    const editorPane = el('div', { className: 'dev-editor-pane' });
    if (!selected || selectedIdx < 0) {
      editorPane.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Wybierz preset z listy lub kliknij "+ Nowy", aby utworzyć gotowy build testowy.',
        }),
      );
    } else {
      const updateSelected = (patch: Partial<HeroBuildPresetBlueprint>, coalesceKey?: string) => {
        const nextList = [...presets];
        const nextItem: HeroBuildPresetBlueprint = { ...selected, ...patch };
        if (patch.id !== undefined) {
          selectedPresetId = patch.id;
        }
        nextList[selectedIdx] = nextItem;
        commitList(nextList, coalesceKey);
      };

      const duplicateId = presets.some((p, i) => i !== selectedIdx && p.id === selected.id);

      editorPane.appendChild(
        sectionCard(
          'Tożsamość i podstawy buildu',
          el(
            'div',
            { className: 'dev-row' },
            duplicateId ? badge('Kolizja ID!', 'error') : badge(selected.id, 'accent'),
            btn(
              'Testuj w Kalkulatorze Buildów',
              () => {
                requestHeroCalculatorPreset(selected.id);
                ctx.navigateTo({ kind: 'simulator', simulatorId: 'hero_build_calculator' }, null);
              },
              { size: 'sm', variant: 'gold' },
            ),
          ),
          fieldRow(
            'ID presetu (id)',
            textInput(selected.id, (id) => updateSelected({ id: id.trim() }, `preset.${selectedIdx}.id`), {
              mono: true,
            }),
            { inline: true },
          ),
          fieldRow(
            'Nazwa (name)',
            textInput(selected.name, (name) => updateSelected({ name }, `preset.${selectedIdx}.name`)),
            { inline: true },
          ),
          fieldRow(
            'Klasa (classId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'classes',
              value: selected.classId,
              allowEmpty: false,
              onChange: (nextClass) => {
                if (nextClass) updateSelected({ classId: nextClass as HeroClassId });
              },
            }),
          ),
          fieldRow(
            'Poziom bohatera (1–20)',
            numberInput(
              selected.level,
              (lvl) =>
                updateSelected(
                  { level: Math.max(1, Math.min(20, Math.round(lvl))) },
                  `preset.${selectedIdx}.level`,
                ),
              { min: 1, max: 20, step: 1 },
            ),
            { inline: true },
          ),
        ),
      );

      // Poziomy domen
      const domainEntries = storeState.draftPack.registries.domains;
      const domainNameMap = new Map(domainEntries.map((d) => [d.id, d.name]));
      const domLevels = selected.domainLevels ?? {};
      const domListEl = el('div', { className: 'dev-field-row' });

      const domRows = Object.entries(domLevels) as [DomainId, BookLevel][];
      if (domRows.length === 0) {
        domListEl.appendChild(el('div', { className: 'dev-field-hint', text: 'Brak przypisanych domen.' }));
      } else {
        for (const [domId, bookLvl] of domRows) {
          const domTitle = domainNameMap.get(domId)
            ? `${domainNameMap.get(domId)} (${domId})`
            : `⚠ ${domId}`;
          domListEl.appendChild(
            el(
              'div',
              { className: 'dev-row' },
              el('span', { className: 'dev-field-label', text: domTitle, style: { flex: '1' } }),
              badge(toRomanLevel(bookLvl), 'accent'),
              el(
                'div',
                { style: { width: '90px' } },
                numberInput(
                  bookLvl,
                  (val) =>
                    updateSelected(
                      { domainLevels: { ...domLevels, [domId]: clampBookLevel(val) } },
                      `preset.${selectedIdx}.dom.${domId}`,
                    ),
                  { min: 1, max: 20, step: 1 },
                ),
              ),
              btn(
                'Usuń',
                () => {
                  const copy: Partial<Record<DomainId, BookLevel>> = { ...domLevels };
                  delete copy[domId];
                  updateSelected({ domainLevels: copy });
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          );
        }
      }

      const unusedDomains = domainEntries.filter((d) => domLevels[d.id as DomainId] === undefined);
      const addDomSelect = document.createElement('select');
      addDomSelect.className = 'dev-select';
      const domPlaceholder = document.createElement('option');
      domPlaceholder.value = '';
      domPlaceholder.textContent =
        unusedDomains.length > 0 ? '+ Dodaj domenę do buildu...' : 'Dodano wszystkie domeny';
      addDomSelect.appendChild(domPlaceholder);
      for (const dom of unusedDomains) {
        const opt = document.createElement('option');
        opt.value = dom.id;
        opt.textContent = `${dom.name} (${dom.id})`;
        addDomSelect.appendChild(opt);
      }
      addDomSelect.addEventListener('change', () => {
        if (!addDomSelect.value) return;
        updateSelected({
          domainLevels: { ...domLevels, [addDomSelect.value as DomainId]: 1 },
        });
      });

      editorPane.appendChild(sectionCard('Poziomy Domen (domainLevels, I–XX)', null, domListEl, addDomSelect));

      // Bronie (maks 3 sloty) + Pancerz + Tarcza
      const wList = selected.weaponIds ?? [];
      const setWeaponSlot = (slotIdx: 0 | 1 | 2, nextId: string | undefined) => {
        const slots: (WeaponId | undefined)[] = [wList[0], wList[1], wList[2]];
        slots[slotIdx] = nextId as WeaponId | undefined;
        const compacted = slots.filter((x): x is WeaponId => Boolean(x)).slice(0, 3);
        updateSelected({ weaponIds: compacted });
      };

      editorPane.appendChild(
        sectionCard(
          'Ekwipunek presetu (maks. 3 bronie, pancerz, tarcza)',
          badge(`${wList.length}/3 broni`, 'default'),
          fieldRow(
            'Slot broni #1',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'weapons',
              value: wList[0],
              allowEmpty: true,
              onChange: (id) => setWeaponSlot(0, id),
            }),
          ),
          fieldRow(
            'Slot broni #2',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'weapons',
              value: wList[1],
              allowEmpty: true,
              onChange: (id) => setWeaponSlot(1, id),
            }),
          ),
          fieldRow(
            'Slot broni #3',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'weapons',
              value: wList[2],
              allowEmpty: true,
              onChange: (id) => setWeaponSlot(2, id),
            }),
          ),
          fieldRow(
            'Pancerz (armorId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'armors',
              value: selected.armorId,
              allowEmpty: true,
              onChange: (id) => updateSelected({ armorId: id as ArmorId | undefined }),
            }),
          ),
          fieldRow(
            'Tarcza (shieldId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'shields',
              value: selected.shieldId,
              allowEmpty: true,
              onChange: (id) => updateSelected({ shieldId: id as ShieldId | undefined }),
            }),
          ),
        ),
      );

      // Featy & Zdolności
      editorPane.appendChild(
        sectionCard(
          'Featy i Zdolności presetu',
          null,
          fieldRow(
            'Featy (featIds)',
            ctx.renderIdPicker({
              mode: 'multi',
              registryKey: 'feats',
              value: selected.featIds ?? [],
              onChange: (ids) => updateSelected({ featIds: ids as FeatId[] }),
            }),
          ),
          fieldRow(
            'Zdolności (abilityIds)',
            ctx.renderIdPicker({
              mode: 'multi',
              registryKey: 'abilities',
              value: selected.abilityIds ?? [],
              onChange: (ids) => updateSelected({ abilityIds: ids as AbilityId[] }),
            }),
          ),
        ),
      );
    }

    split.append(listPane, editorPane);
    container.appendChild(split);
  },
};
