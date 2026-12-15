import {
  DEFAULT_BALANCE_CONFIG,
  type BooksBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import type { BookPresetBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import {
  computeBookBaseValue,
  computeBookPowerScore,
  generateBookTitle,
  normalizeBookTraits,
  type BookRegistriesView,
} from '../../../game/core/books/bookFactory';
import { createEmptyGameRegistries, freezeGameRegistries } from '../../../game/core/registry/GameRegistries';
import type { BookTitleTemplate, DomainDefinition } from '../../../game/core/registry/definitions';
import { SeededRng } from '../../../game/core/rng';
import {
  clampBookLevel,
  getBookRarity,
  toRomanLevel,
  type BookDomainTrait,
  type DomainId,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevLibraryModule, StudioContext } from '../../studio/moduleRegistry';

let selectedPresetId: string | null = null;
let presetSearchQuery = '';
let titlePreviewSeed = 17;

function committedTextInput(
  value: string,
  onCommit: (next: string) => void,
  options: { readonly placeholder?: string; readonly mono?: boolean } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = options.mono ? 'dev-input dev-input-mono' : 'dev-input';
  input.value = value;
  if (options.placeholder) input.placeholder = options.placeholder;

  let committed = value;
  const commit = () => {
    if (input.value !== committed) {
      committed = input.value;
      onCommit(committed);
    }
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    }
  });
  return input;
}

function committedNumberInput(
  value: number,
  onCommit: (next: number) => void,
  options: { readonly min?: number; readonly max?: number; readonly step?: number } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = Number.isFinite(value) ? String(value) : '0';
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);

  let committed = Number.isFinite(value) ? value : 0;
  const commit = () => {
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed)) {
      input.value = String(committed);
      return;
    }
    let next = parsed;
    if (options.min !== undefined) next = Math.max(options.min, next);
    if (options.max !== undefined) next = Math.min(options.max, next);
    if (next !== committed) {
      committed = next;
      onCommit(next);
    } else {
      input.value = String(committed);
    }
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    }
  });
  return input;
}

function asBookPreset(raw: Record<string, unknown>, fallbackIndex: number): BookPresetBlueprint {
  const rawTraits = Array.isArray(raw.traits) ? raw.traits : [];
  const traits: BookDomainTrait[] = rawTraits
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      domainId: (typeof t.domainId === 'string' ? t.domainId : 'domain:unknown') as DomainId,
      level: clampBookLevel(typeof t.level === 'number' ? t.level : 1),
    }));

  return {
    id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `book_preset:item_${fallbackIndex}`,
    name: typeof raw.name === 'string' ? raw.name : `Preset #${fallbackIndex + 1}`,
    level: clampBookLevel(typeof raw.level === 'number' ? raw.level : 1),
    traits,
    ...(typeof raw.titleOverride === 'string' && raw.titleOverride.length > 0
      ? { titleOverride: raw.titleOverride }
      : {}),
    ...(typeof raw.baseValueOverride === 'number' && Number.isFinite(raw.baseValueOverride)
      ? { baseValueOverride: raw.baseValueOverride }
      : {}),
  };
}

function buildDomainViewFromDraft(domainEntries: readonly ContentEntryJson[]): BookRegistriesView {
  const regs = createEmptyGameRegistries();
  const seen = new Set<string>();
  for (const raw of domainEntries) {
    if (!raw.id.startsWith('domain:') || raw.id.length <= 'domain:'.length || seen.has(raw.id)) {
      continue;
    }
    seen.add(raw.id);
    const r = raw as Record<string, unknown>;
    const ttRaw = (r.titleTemplate ?? {}) as Record<string, unknown>;
    const titleTemplate: BookTitleTemplate = {
      domainGenitive:
        typeof ttRaw.domainGenitive === 'string' && ttRaw.domainGenitive.length > 0
          ? ttRaw.domainGenitive
          : raw.name || 'Domeny',
      motifsGenitive: Array.isArray(ttRaw.motifsGenitive)
        ? ttRaw.motifsGenitive.filter((v): v is string => typeof v === 'string')
        : [],
      motifsLocative: Array.isArray(ttRaw.motifsLocative)
        ? ttRaw.motifsLocative.filter((v): v is string => typeof v === 'string')
        : [],
      secondarySuffixes: Array.isArray(ttRaw.secondarySuffixes)
        ? ttRaw.secondarySuffixes.filter((v): v is string => typeof v === 'string')
        : [],
      ...(ttRaw.customPatternsByTier && typeof ttRaw.customPatternsByTier === 'object'
        ? {
            customPatternsByTier: ttRaw.customPatternsByTier as BookTitleTemplate['customPatternsByTier'],
          }
        : {}),
    };
    const def: DomainDefinition = {
      id: raw.id as DomainId,
      name: raw.name || raw.id,
      description: typeof r.description === 'string' ? r.description : '',
      colorHex: typeof r.colorHex === 'string' ? r.colorHex : '#38bdf8',
      iconKey: typeof r.iconKey === 'string' ? r.iconKey : 'domain_default',
      statWeights: {},
      preferredClassTags: [],
      preferredWeaponTags: [],
      preferredArmorTags: [],
      preferredShieldTags: [],
      preferredFeatTags: [],
      unlockTiers: [],
      actionCategoryWeights: {},
      preferredSourceTags: [],
      titleTemplate,
    };
    regs.domains.register(def);
  }
  return freezeGameRegistries(regs);
}

function resolveBooksBalance(ctx: StudioContext): BooksBalanceConfig {
  const rawBooks = ctx.store.getState().draftBalance.books;
  if (!rawBooks || typeof rawBooks !== 'object') {
    return DEFAULT_BALANCE_CONFIG.books;
  }
  return {
    ...DEFAULT_BALANCE_CONFIG.books,
    ...(rawBooks as Partial<BooksBalanceConfig>),
  };
}

function rarityLabel(rarity: ReturnType<typeof getBookRarity>): {
  readonly text: string;
  readonly variant: 'default' | 'accent' | 'warn';
} {
  if (rarity === 'masterwork') return { text: 'Arcydzieło', variant: 'warn' };
  if (rarity === 'special') return { text: 'Domenowa', variant: 'accent' };
  return { text: 'Zwykła', variant: 'default' };
}

/**
 * Edytor biblioteki presetów książek (`libraries/bookPresets.json`) z podglądem mocy, złota i tytułów na żywo.
 */
export const BookPresetsLibrary: DevLibraryModule<'bookPresets'> = {
  libraryKey: 'bookPresets',
  title: 'Presety Książek',

  renderLibrary(container, rawItems, ctx, onChange) {
    const presets = rawItems.map((item, idx) => asBookPreset(item, idx));
    const draftDomains = ctx.store.getState().draftPack.registries.domains ?? [];
    const domainById = new Map(draftDomains.map((d) => [d.id, d]));
    const domainView = buildDomainViewFromDraft(draftDomains);
    const booksBalance = resolveBooksBalance(ctx);

    const emitPresets = (nextPresets: readonly BookPresetBlueprint[], coalesceKey?: string) => {
      onChange(
        nextPresets as unknown as readonly Record<string, unknown>[],
        coalesceKey ? { coalesceKey } : undefined,
      );
    };

    const redraw = () => {
      clearChildren(container);

      const activePreset =
        presets.find((p) => p.id === selectedPresetId) ?? presets[0] ?? null;
      selectedPresetId = activePreset?.id ?? null;

      // Toolbar górny
      const searchBox = document.createElement('input');
      searchBox.type = 'search';
      searchBox.className = 'dev-input';
      searchBox.placeholder = 'Filtruj presety po ID lub nazwie...';
      searchBox.value = presetSearchQuery;
      searchBox.style.maxWidth = '280px';
      searchBox.addEventListener('input', () => {
        presetSearchQuery = searchBox.value;
        renderList();
      });

      const toolbar = el(
        'div',
        { className: 'dev-card' },
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            searchBox,
            badge(`Łącznie: ${presets.length}`, 'accent'),
          ),
          el(
            'div',
            { className: 'dev-row' },
            btn(
              '+ Nowy preset',
              () => {
                let idx = presets.length + 1;
                let newId = `book_preset:nowy_${idx}`;
                while (presets.some((p) => p.id === newId)) {
                  idx += 1;
                  newId = `book_preset:nowy_${idx}`;
                }
                const created: BookPresetBlueprint = {
                  id: newId,
                  name: `Nowy Preset Książki (${idx})`,
                  level: 1,
                  traits: [],
                };
                selectedPresetId = created.id;
                emitPresets([...presets, created]);
              },
              { size: 'sm', variant: 'primary' },
            ),
            btn(
              'Duplikuj',
              () => {
                if (!activePreset) return;
                let idx = 1;
                let copyId = `${activePreset.id}_copy`;
                while (presets.some((p) => p.id === copyId)) {
                  idx += 1;
                  copyId = `${activePreset.id}_copy_${idx}`;
                }
                const cloned: BookPresetBlueprint = {
                  ...activePreset,
                  id: copyId,
                  name: `${activePreset.name} (Kopia)`,
                  traits: activePreset.traits.map((t) => ({ ...t })),
                };
                selectedPresetId = cloned.id;
                emitPresets([...presets, cloned]);
              },
              { size: 'sm', disabled: !activePreset },
            ),
            btn(
              'Usuń',
              () => {
                if (!activePreset) return;
                const remaining = presets.filter((p) => p.id !== activePreset.id);
                selectedPresetId = remaining[0]?.id ?? null;
                emitPresets(remaining);
              },
              { size: 'sm', variant: 'danger', disabled: !activePreset },
            ),
          ),
        ),
      );

      // Master-detail split
      const split = el('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: '290px minmax(0, 1fr)',
          gap: '12px',
          alignItems: 'start',
        },
      });

      const listCard = el('div', { className: 'dev-card' });
      const listHolder = el('div', { className: 'dev-field-row' });
      listCard.append(
        el('div', { className: 'dev-card-header' }, el('span', { className: 'dev-card-title', text: 'Lista Presetów' })),
        listHolder,
      );

      const renderList = () => {
        clearChildren(listHolder);
        const q = presetSearchQuery.trim().toLowerCase();
        const filtered = q
          ? presets.filter(
              (p) => p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
            )
          : presets;

        if (filtered.length === 0) {
          listHolder.appendChild(
            el('div', { className: 'dev-empty-state', text: 'Brak pasujących presetów.' }),
          );
          return;
        }

        for (const preset of filtered) {
          const isSelected = preset.id === selectedPresetId;
          const normTraits = normalizeBookTraits(preset.level, preset.traits, booksBalance);
          const power = computeBookPowerScore(preset.level, normTraits, booksBalance);
          const gold =
            preset.baseValueOverride ?? computeBookBaseValue(preset.level, normTraits, booksBalance);
          const rarity = rarityLabel(
            getBookRarity({
              primaryDomainId: normTraits[0]?.domainId ?? null,
              traits: normTraits,
            }),
          );
          const hasMissingDomain = preset.traits.some((t) => !domainById.has(t.domainId));

          const rowBtn = el(
            'button',
            {
              className: isSelected ? 'dev-entry-row is-active' : 'dev-entry-row',
              attrs: { type: 'button' },
              onClick: () => {
                selectedPresetId = preset.id;
                redraw();
              },
            },
            el(
              'div',
              { className: 'dev-entry-row-title' },
              el('span', { text: preset.name }),
              badge(toRomanLevel(preset.level), 'accent'),
            ),
            el(
              'div',
              { className: 'dev-row' },
              badge(rarity.text, rarity.variant),
              badge(`${power} pwr`, 'default'),
              badge(`${gold} g`, 'default'),
              hasMissingDomain ? badge('Brak domeny!', 'error') : null,
            ),
            el('div', { className: 'dev-entry-row-id', text: preset.id }),
          );
          listHolder.appendChild(rowBtn);
        }
      };
      renderList();

      // Prawa kolumna: formularz wybranego presetu + podgląd na żywo
      const detailCol = el('div', { className: 'dev-field-row' });

      if (!activePreset) {
        detailCol.appendChild(
          el('div', {
            className: 'dev-empty-state',
            text: 'Wybierz preset z listy lub kliknij "+ Nowy preset", aby dodać szablon książki.',
          }),
        );
      } else {
        const activeIdx = presets.findIndex((p) => p.id === activePreset.id);
        const updateActive = (
          updater: (prev: BookPresetBlueprint) => BookPresetBlueprint,
          coalesceKey?: string,
        ) => {
          const next = presets.map((p, i) => (i === activeIdx ? updater(p) : p));
          emitPresets(next, coalesceKey);
        };

        const normTraits = normalizeBookTraits(activePreset.level, activePreset.traits, booksBalance);
        const computedPower = computeBookPowerScore(activePreset.level, normTraits, booksBalance);
        const computedGold = computeBookBaseValue(activePreset.level, normTraits, booksBalance);
        const effectiveGold =
          activePreset.baseValueOverride !== undefined
            ? Math.max(1, Math.round(activePreset.baseValueOverride))
            : computedGold;
        const generatedTitle = generateBookTitle(
          activePreset.level,
          normTraits,
          domainView,
          new SeededRng(titlePreviewSeed + Math.max(0, activeIdx)),
          booksBalance,
        );
        const effectiveTitle = activePreset.titleOverride ?? generatedTitle;
        const rarity = rarityLabel(
          getBookRarity({
            primaryDomainId: normTraits[0]?.domainId ?? null,
            traits: normTraits,
          }),
        );

        // Podgląd na żywo
        detailCol.appendChild(
          sectionCard(
            'Podgląd Instancji Książki (Live)',
            el(
              'div',
              { className: 'dev-row' },
              badge(rarity.text, rarity.variant),
              btn(
                'Losuj tytuł',
                () => {
                  titlePreviewSeed += 1;
                  redraw();
                },
                { size: 'sm', variant: 'ghost' },
              ),
            ),
            el(
              'div',
              { className: 'dev-grid-3' },
              el(
                'div',
                { className: 'dev-hook-item' },
                el('div', { className: 'dev-field-hint', text: 'Efektywny tytuł' }),
                el('strong', { text: effectiveTitle }),
                activePreset.titleOverride
                  ? el('div', { className: 'dev-field-hint', text: `Proceduralny: ${generatedTitle}` })
                  : null,
              ),
              el(
                'div',
                { className: 'dev-hook-item' },
                el('div', { className: 'dev-field-hint', text: 'Power Score (Rytuał Snu)' }),
                el('strong', { text: `${computedPower} pwr` }),
                el('div', {
                  className: 'dev-field-hint',
                  text: `Poziom ${activePreset.level} (${toRomanLevel(activePreset.level)})`,
                }),
              ),
              el(
                'div',
                { className: 'dev-hook-item' },
                el('div', { className: 'dev-field-hint', text: 'Wartość bazowa w złocie' }),
                el('strong', { text: `${effectiveGold} g` }),
                activePreset.baseValueOverride !== undefined
                  ? el('div', { className: 'dev-field-hint', text: `Wyliczona: ${computedGold} g` })
                  : null,
              ),
            ),
          ),
        );

        // Edycja podstawowa
        const levelSlider = document.createElement('input');
        levelSlider.type = 'range';
        levelSlider.min = '1';
        levelSlider.max = '20';
        levelSlider.step = '1';
        levelSlider.value = String(activePreset.level);
        levelSlider.style.flex = '1';

        const levelBadge = badge(
          `${activePreset.level} (${toRomanLevel(activePreset.level)})`,
          'accent',
        );
        const levelNumInput = committedNumberInput(
          activePreset.level,
          (lvl) =>
            updateActive(
              (prev) => ({ ...prev, level: clampBookLevel(lvl) }),
              `${activePreset.id}.level`,
            ),
          { min: 1, max: 20, step: 1 },
        );
        levelNumInput.style.width = '72px';

        levelSlider.addEventListener('input', () => {
          const lvl = clampBookLevel(Number(levelSlider.value));
          levelBadge.textContent = `${lvl} (${toRomanLevel(lvl)})`;
          levelNumInput.value = String(lvl);
        });
        levelSlider.addEventListener('change', () => {
          const lvl = clampBookLevel(Number(levelSlider.value));
          updateActive((prev) => ({ ...prev, level: lvl }), `${activePreset.id}.level`);
        });

        detailCol.appendChild(
          sectionCard(
            `Edycja Presetu: ${activePreset.name}`,
            badge(activePreset.id, 'accent'),
            fieldRow(
              'ID presetu (id)',
              committedTextInput(
                activePreset.id,
                (rawId) => {
                  const nextId = rawId.trim();
                  if (!nextId) {
                    ctx.notify('error', 'ID presetu nie może być puste.');
                    redraw();
                    return;
                  }
                  if (nextId !== activePreset.id && presets.some((p) => p.id === nextId)) {
                    ctx.notify('error', `Preset o ID "${nextId}" już istnieje.`);
                    redraw();
                    return;
                  }
                  selectedPresetId = nextId;
                  updateActive((prev) => ({ ...prev, id: nextId }));
                },
                { mono: true },
              ),
              { inline: true },
            ),
            fieldRow(
              'Nazwa presetu (name)',
              committedTextInput(activePreset.name, (name) =>
                updateActive((prev) => ({ ...prev, name }), `${activePreset.id}.name`),
              ),
              { inline: true },
            ),
            fieldRow(
              'Poziom książki (1..20)',
              el('div', { className: 'dev-row' }, levelSlider, levelBadge, levelNumInput),
              { inline: true },
            ),
            fieldRow(
              'Nadpisany tytuł (titleOverride)',
              committedTextInput(
                activePreset.titleOverride ?? '',
                (rawTitle) => {
                  const clean = rawTitle.trim();
                  updateActive((prev) => {
                    if (clean.length > 0) {
                      return { ...prev, titleOverride: clean };
                    }
                    const { titleOverride: _removed, ...rest } = prev;
                    return rest;
                  }, `${activePreset.id}.titleOverride`);
                },
                { placeholder: 'Pozostaw puste dla proceduralnego tytułu...' },
              ),
              { inline: true },
            ),
            fieldRow(
              'Nadpisana wartość w złocie',
              el(
                'div',
                { className: 'dev-row' },
                checkboxInput(activePreset.baseValueOverride !== undefined, 'Nadpisz cenę', (enabled) => {
                  updateActive((prev) => {
                    if (enabled) {
                      return { ...prev, baseValueOverride: computedGold };
                    }
                    const { baseValueOverride: _removed, ...rest } = prev;
                    return rest;
                  });
                }),
                activePreset.baseValueOverride !== undefined
                  ? committedNumberInput(
                      activePreset.baseValueOverride,
                      (val) =>
                        updateActive(
                          (prev) => ({ ...prev, baseValueOverride: Math.max(1, Math.round(val)) }),
                          `${activePreset.id}.baseValueOverride`,
                        ),
                      { min: 1, step: 10 },
                    )
                  : badge(`Automatyczna: ${computedGold} g`, 'default'),
              ),
              { inline: true },
            ),
          ),
        );

        // Cechy domenowe (traits[])
        const domainOptions: SelectOption<string>[] = draftDomains.map((d) => ({
          value: d.id,
          label: `${d.name} (${d.id})`,
        }));

        const maxTraits = Math.max(1, Math.floor(booksBalance.maxTraitsPerBook));
        const traitsCard = sectionCard(
          `Cechy Domenowe (${activePreset.traits.length}/${maxTraits})`,
          el(
            'div',
            { className: 'dev-row' },
            btn(
              'Normalizuj i sortuj',
              () =>
                updateActive((prev) => ({
                  ...prev,
                  traits: normalizeBookTraits(prev.level, prev.traits, booksBalance),
                })),
              { size: 'sm', disabled: activePreset.traits.length === 0 },
            ),
            btn(
              '+ Dodaj cechę',
              () => {
                const used = new Set(activePreset.traits.map((t) => t.domainId));
                const nextDomain =
                  draftDomains.find((d) => !used.has(d.id as DomainId)) ?? draftDomains[0];
                if (!nextDomain) {
                  ctx.notify('warning', 'Brak domen w rejestrze domains — dodaj najpierw domenę.');
                  return;
                }
                const nextTrait: BookDomainTrait = {
                  domainId: nextDomain.id as DomainId,
                  level: activePreset.level,
                };
                updateActive((prev) => ({
                  ...prev,
                  traits: [...prev.traits, nextTrait],
                }));
              },
              { size: 'sm', variant: 'primary', disabled: draftDomains.length === 0 },
            ),
          ),
        );

        if (activePreset.traits.length > maxTraits) {
          traitsCard.appendChild(
            badge(
              `Uwaga: liczba cech (${activePreset.traits.length}) przekracza maxTraitsPerBook (${maxTraits}) — nadmiar zostanie przycięty przy kompilacji instancji.`,
              'warn',
            ),
          );
        }

        if (activePreset.traits.length === 0) {
          traitsCard.appendChild(
            el('div', {
              className: 'dev-empty-state',
              text: 'Brak cech domenowych (zwykła książka). Kliknij "+ Dodaj cechę", aby utworzyć księgę domenową.',
            }),
          );
        } else {
          activePreset.traits.forEach((trait, traitIdx) => {
            const exists = domainById.has(trait.domainId);
            const opts: SelectOption<string>[] = exists
              ? domainOptions
              : [{ value: trait.domainId, label: `⚠ [Brak] ${trait.domainId}` }, ...domainOptions];

            const exceedsBookLvl = trait.level > activePreset.level;

            traitsCard.appendChild(
              el(
                'div',
                { className: 'dev-hook-item' },
                el(
                  'div',
                  { className: 'dev-row' },
                  el(
                    'div',
                    { style: { flex: '1' } },
                    selectInput(trait.domainId, opts, (nextDomainId) => {
                      updateActive((prev) => ({
                        ...prev,
                        traits: prev.traits.map((t, i) =>
                          i === traitIdx ? { ...t, domainId: nextDomainId as DomainId } : t,
                        ),
                      }));
                    }),
                  ),
                  el(
                    'div',
                    { style: { width: '92px' } },
                    committedNumberInput(
                      trait.level,
                      (nextLvl) => {
                        updateActive(
                          (prev) => ({
                            ...prev,
                            traits: prev.traits.map((t, i) =>
                              i === traitIdx ? { ...t, level: clampBookLevel(nextLvl) } : t,
                            ),
                          }),
                          `${activePreset.id}.trait.${traitIdx}`,
                        );
                      },
                      { min: 1, max: 20, step: 1 },
                    ),
                  ),
                  badge(toRomanLevel(trait.level), exceedsBookLvl ? 'warn' : 'accent'),
                  !exists ? badge('Brak domeny!', 'error') : null,
                  btn(
                    'Usuń',
                    () =>
                      updateActive((prev) => ({
                        ...prev,
                        traits: prev.traits.filter((_, i) => i !== traitIdx),
                      })),
                    { size: 'sm', variant: 'danger' },
                  ),
                ),
                exceedsBookLvl
                  ? el('div', {
                      className: 'dev-field-hint',
                      text: `Poziom cechy (${trait.level}) przekracza poziom książki (${activePreset.level}) i zostanie przycięty do ${activePreset.level}.`,
                    })
                  : null,
              ),
            );
          });
        }

        detailCol.appendChild(traitsCard);
      }

      split.append(listCard, detailCol);
      container.append(toolbar, split);
    };

    redraw();
  },
};
