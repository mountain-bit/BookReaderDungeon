import {
  DEFAULT_BALANCE_CONFIG,
  type BooksBalanceConfig,
  type TitleTierKey,
} from '../../../game/core/balance/balanceConfig';
import {
  computeBookBaseValue,
  computeBookPowerScore,
  createStarterPamphlet,
  normalizeBookTraits,
} from '../../../game/core/books/bookFactory';
import { createEmptyGameRegistries, freezeGameRegistries } from '../../../game/core/registry/GameRegistries';
import { SeededRng } from '../../../game/core/rng';
import {
  clampBookLevel,
  MAX_BOOK_LEVEL,
  toRomanLevel,
  type BookDomainTrait,
  type BookLevel,
  type DomainId,
} from '../../../game/core/shared/types';
import type { GameBalanceConfig } from '../../api/types';
import { renderSvgLineChart } from '../../canvas/svgChart';
import {
  badge,
  btn,
  el,
  fieldRow,
  sectionCard,
  textInput,
} from '../../components/devDomHelpers';
import type { BalanceEditorSection } from '../../studio/moduleRegistry';

const TITLE_TIERS: readonly TitleTierKey[] = [1, 2, 3, 4, 5];

function committedTextInput(
  value: string,
  onCommit: (next: string) => void,
  placeholder?: string,
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'dev-input';
  input.value = value;
  if (placeholder) input.placeholder = placeholder;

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

function renderPatternListEditor(
  patterns: readonly string[],
  placeholder: string,
  onChange: (nextPatterns: readonly string[]) => void,
): HTMLElement {
  const wrap = el('div', { className: 'dev-field-row' });
  const chips = el('div', { className: 'dev-chip-list' });

  if (patterns.length === 0) {
    chips.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak wzorców.' }));
  } else {
    patterns.forEach((pattern, idx) => {
      const removeBtn = el('button', {
        className: 'dev-chip-remove',
        text: '×',
        title: `Usuń "${pattern}"`,
        onClick: () => onChange(patterns.filter((_, i) => i !== idx)),
      });
      removeBtn.type = 'button';
      chips.appendChild(el('span', { className: 'dev-chip' }, pattern, removeBtn));
    });
  }

  let draft = '';
  const input = textInput(
    '',
    (val) => {
      draft = val;
    },
    { placeholder },
  );

  const add = () => {
    const clean = draft.trim();
    if (!clean) return;
    if (!patterns.includes(clean)) {
      onChange([...patterns, clean]);
    }
    draft = '';
    input.value = '';
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  });

  wrap.append(
    chips,
    el(
      'div',
      { className: 'dev-row' },
      el('div', { style: { flex: '1' } }, input),
      btn('+ Dodaj wzorzec', add, { size: 'sm', variant: 'primary' }),
    ),
  );
  return wrap;
}

function resolveBooksConfig(raw: Record<string, unknown> | undefined): BooksBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.books;
  if (!raw) return def;
  const r = raw as Partial<BooksBalanceConfig>;
  return {
    maxTraitsPerBook: r.maxTraitsPerBook ?? def.maxTraitsPerBook,
    powerCurve: {
      levelBaseCurve: r.powerCurve?.levelBaseCurve ?? def.powerCurve.levelBaseCurve,
      traitPowerWeights: r.powerCurve?.traitPowerWeights ?? def.powerCurve.traitPowerWeights,
      specialResonanceBase: r.powerCurve?.specialResonanceBase ?? def.powerCurve.specialResonanceBase,
      specialResonancePerLevel:
        r.powerCurve?.specialResonancePerLevel ?? def.powerCurve.specialResonancePerLevel,
      multiTraitSynergyPerExtraTraitPerLevel:
        r.powerCurve?.multiTraitSynergyPerExtraTraitPerLevel ??
        def.powerCurve.multiTraitSynergyPerExtraTraitPerLevel,
    },
    baseValueCurve: {
      commonCurve: r.baseValueCurve?.commonCurve ?? def.baseValueCurve.commonCurve,
      specialBookValueMultiplier:
        r.baseValueCurve?.specialBookValueMultiplier ?? def.baseValueCurve.specialBookValueMultiplier,
      specialTraitLevelMultiplierBonus:
        r.baseValueCurve?.specialTraitLevelMultiplierBonus ??
        def.baseValueCurve.specialTraitLevelMultiplierBonus,
      specialExtraTraitMultiplierBonus:
        r.baseValueCurve?.specialExtraTraitMultiplierBonus ??
        def.baseValueCurve.specialExtraTraitMultiplierBonus,
      minBaseValue: r.baseValueCurve?.minBaseValue ?? def.baseValueCurve.minBaseValue,
    },
    titles: {
      tier1MaxLevel: r.titles?.tier1MaxLevel ?? def.titles.tier1MaxLevel,
      tier2MaxLevel: r.titles?.tier2MaxLevel ?? def.titles.tier2MaxLevel,
      tier3MaxLevel: r.titles?.tier3MaxLevel ?? def.titles.tier3MaxLevel,
      tier4MaxLevel: r.titles?.tier4MaxLevel ?? def.titles.tier4MaxLevel,
      commonTitlePatterns: {
        1: r.titles?.commonTitlePatterns?.[1] ?? def.titles.commonTitlePatterns[1],
        2: r.titles?.commonTitlePatterns?.[2] ?? def.titles.commonTitlePatterns[2],
        3: r.titles?.commonTitlePatterns?.[3] ?? def.titles.commonTitlePatterns[3],
        4: r.titles?.commonTitlePatterns?.[4] ?? def.titles.commonTitlePatterns[4],
        5: r.titles?.commonTitlePatterns?.[5] ?? def.titles.commonTitlePatterns[5],
      },
      defaultTitlePatterns: {
        1: r.titles?.defaultTitlePatterns?.[1] ?? def.titles.defaultTitlePatterns[1],
        2: r.titles?.defaultTitlePatterns?.[2] ?? def.titles.defaultTitlePatterns[2],
        3: r.titles?.defaultTitlePatterns?.[3] ?? def.titles.defaultTitlePatterns[3],
        4: r.titles?.defaultTitlePatterns?.[4] ?? def.titles.defaultTitlePatterns[4],
        5: r.titles?.defaultTitlePatterns?.[5] ?? def.titles.defaultTitlePatterns[5],
      },
    },
    starterPamphlet: {
      emergencyTitle: r.starterPamphlet?.emergencyTitle ?? def.starterPamphlet.emergencyTitle,
      emergencyLevel: r.starterPamphlet?.emergencyLevel ?? def.starterPamphlet.emergencyLevel,
      emergencyBaseValue:
        r.starterPamphlet?.emergencyBaseValue ?? def.starterPamphlet.emergencyBaseValue,
    },
  };
}

function buildSampleTraits(
  level: BookLevel,
  traitCount: number,
  books: BooksBalanceConfig,
): readonly BookDomainTrait[] {
  if (traitCount <= 0) return [];
  const raw: BookDomainTrait[] = [];
  const multipliers = [1.0, 0.75, 0.55, 0.4, 0.3];
  for (let i = 0; i < traitCount; i += 1) {
    const mult = multipliers[i] ?? 0.3;
    raw.push({
      domainId: `domain:sample_${i + 1}` as DomainId,
      level: clampBookLevel(Math.max(1, Math.round(level * mult))),
    });
  }
  return normalizeBookTraits(level, raw, books);
}

/**
 * Sekcja edycji balansu książek I–XX (`balance.books`) z wykresami SVG mocy i ceny na żywo.
 */
export const BooksBalanceSection: BalanceEditorSection = {
  sectionId: 'books',
  title: 'Książki I–XX & Moc',
  description:
    'Krzywe mocy i wartości w złocie, limity cech domenowych, szablony tytułów oraz broszura ratunkowa.',

  renderSection(container, balance, ctx, onChange) {
    const books = resolveBooksConfig(balance.books);
    const baselineRaw = ctx.store.getState().baselineBalance?.books;
    const baselineBooks = baselineRaw ? resolveBooksConfig(baselineRaw) : undefined;

    const emitBooks = (nextBooks: BooksBalanceConfig, coalesceKey?: string) => {
      const nextBalance: GameBalanceConfig = {
        ...balance,
        books: nextBooks as unknown as Record<string, unknown>,
      };
      onChange(nextBalance, coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Wykresy SVG + Tabela porównawcza I–XX (Common vs Special vs Masterwork)
    const levels = Array.from({ length: MAX_BOOK_LEVEL }, (_, i) => (i + 1) as BookLevel);
    const xLabels = levels.map((lvl) => toRomanLevel(lvl));
    const maxSampleTraits = Math.max(2, Math.min(3, Math.floor(books.maxTraitsPerBook)));

    const commonPowerSeries = levels.map((lvl) => computeBookPowerScore(lvl, [], books));
    const special1PowerSeries = levels.map((lvl) =>
      computeBookPowerScore(lvl, buildSampleTraits(lvl, 1, books), books),
    );
    const masterworkPowerSeries = levels.map((lvl) =>
      computeBookPowerScore(lvl, buildSampleTraits(lvl, maxSampleTraits, books), books),
    );

    const commonGoldSeries = levels.map((lvl) => computeBookBaseValue(lvl, [], books));
    const special1GoldSeries = levels.map((lvl) =>
      computeBookBaseValue(lvl, buildSampleTraits(lvl, 1, books), books),
    );
    const masterworkGoldSeries = levels.map((lvl) =>
      computeBookBaseValue(lvl, buildSampleTraits(lvl, maxSampleTraits, books), books),
    );

    const powerChartBox = el('div');
    renderSvgLineChart(powerChartBox, {
      height: 195,
      xLabels,
      yUnit: 'pwr',
      series: [
        { id: 'common', label: 'Zwykła (0 cech)', color: '#94a3b8', values: commonPowerSeries },
        { id: 'special1', label: 'Domenowa (1 cecha)', color: '#38bdf8', values: special1PowerSeries },
        {
          id: 'masterwork',
          label: `Arcydzieło (${maxSampleTraits} cechy)`,
          color: '#a78bfa',
          values: masterworkPowerSeries,
        },
      ],
    });

    const goldChartBox = el('div');
    renderSvgLineChart(goldChartBox, {
      height: 195,
      xLabels,
      yUnit: 'g',
      series: [
        { id: 'common_g', label: 'Zwykła (złoto)', color: '#94a3b8', values: commonGoldSeries },
        { id: 'special1_g', label: 'Domenowa 1c (złoto)', color: '#f59e0b', values: special1GoldSeries },
        {
          id: 'masterwork_g',
          label: `Arcydzieło ${maxSampleTraits}c (złoto)`,
          color: '#34d399',
          values: masterworkGoldSeries,
        },
      ],
    });

    const tableRows = levels.map((lvl, idx) =>
      el(
        'tr',
        undefined,
        el('td', undefined, badge(`${lvl} (${toRomanLevel(lvl)})`, 'accent')),
        el('td', { text: String(commonPowerSeries[idx] ?? 0) }),
        el('td', { text: String(special1PowerSeries[idx] ?? 0) }),
        el('td', { text: String(masterworkPowerSeries[idx] ?? 0) }),
        el('td', { text: `${commonGoldSeries[idx] ?? 0} g` }),
        el('td', { text: `${special1GoldSeries[idx] ?? 0} g` }),
        el('td', { text: `${masterworkGoldSeries[idx] ?? 0} g` }),
      ),
    );

    const comparisonTable = el(
      'div',
      { className: 'dev-table-wrap', style: { maxHeight: '280px', overflowY: 'auto' } },
      el(
        'table',
        { className: 'dev-table' },
        el(
          'thead',
          undefined,
          el(
            'tr',
            undefined,
            el('th', { text: 'Poziom' }),
            el('th', { text: 'Moc Zwykła' }),
            el('th', { text: 'Moc 1-cecha' }),
            el('th', { text: `Moc ${maxSampleTraits}-cechy` }),
            el('th', { text: 'Złoto Zwykła' }),
            el('th', { text: 'Złoto 1-cecha' }),
            el('th', { text: `Złoto ${maxSampleTraits}-cechy` }),
          ),
        ),
        el('tbody', undefined, ...tableRows),
      ),
    );

    container.appendChild(
      sectionCard(
        'Symulacja Krzywych Książek I–XX (Zwykłe vs Domenowe)',
        badge(`Max cech/książkę: ${books.maxTraitsPerBook}`, 'accent'),
        el('div', { className: 'dev-grid-2' }, powerChartBox, goldChartBox),
        comparisonTable,
      ),
    );

    // 2. Limit cech & Broszura Startowa / Ratunkowa
    const emptyRegs = freezeGameRegistries(createEmptyGameRegistries());
    const previewEmergency = createStarterPamphlet(
      { id: 'inst:preview:emergency', day: 1, emergency: true },
      emptyRegs,
      new SeededRng(1),
      books,
    );

    container.appendChild(
      sectionCard(
        'Limit Cech & Broszura Startowa / Ratunkowa (starterPamphlet)',
        badge(
          `Podgląd: "${previewEmergency.title}" • Poz. ${toRomanLevel(previewEmergency.level)} • ${previewEmergency.baseValue}g / ${previewEmergency.powerScore} pwr`,
          'ok',
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Maks. liczba cech domenowych (maxTraitsPerBook)',
            committedNumberInput(
              books.maxTraitsPerBook,
              (maxTraitsPerBook) =>
                emitBooks({ ...books, maxTraitsPerBook: Math.max(1, Math.round(maxTraitsPerBook)) }),
              { min: 1, max: 10, step: 1 },
            ),
          ),
          fieldRow(
            'Tytuł broszury ratunkowej (emergencyTitle)',
            committedTextInput(books.starterPamphlet.emergencyTitle, (emergencyTitle) =>
              emitBooks(
                {
                  ...books,
                  starterPamphlet: { ...books.starterPamphlet, emergencyTitle },
                },
                'books.starterPamphlet.emergencyTitle',
              ),
            ),
          ),
          fieldRow(
            'Poziom broszury ratunkowej (emergencyLevel 1..20)',
            committedNumberInput(
              books.starterPamphlet.emergencyLevel,
              (lvl) =>
                emitBooks({
                  ...books,
                  starterPamphlet: {
                    ...books.starterPamphlet,
                    emergencyLevel: clampBookLevel(lvl),
                  },
                }),
              { min: 1, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Bazowa cena broszury ratunkowej (emergencyBaseValue)',
            committedNumberInput(
              books.starterPamphlet.emergencyBaseValue,
              (val) =>
                emitBooks({
                  ...books,
                  starterPamphlet: {
                    ...books.starterPamphlet,
                    emergencyBaseValue: Math.max(1, Math.round(val)),
                  },
                }),
              { min: 1, step: 1 },
            ),
          ),
        ),
      ),
    );

    // 3. Krzywa Mocy (powerCurve)
    const pc = books.powerCurve;
    const weights = pc.traitPowerWeights;
    const w0 = weights[0] ?? 6;
    const w1 = weights[1] ?? 4;
    const w2 = weights[2] ?? 3;

    const updatePowerCurve = (patch: Partial<BooksBalanceConfig['powerCurve']>, ck?: string) => {
      emitBooks({ ...books, powerCurve: { ...pc, ...patch } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Formuła Mocy Książki (powerCurve)',
        null,
        ctx.renderCurveEditor(
          'powerCurve.levelBaseCurve (Moc bazowa wg poziomu I–XX)',
          pc.levelBaseCurve,
          (levelBaseCurve, ck) => updatePowerCurve({ levelBaseCurve }, ck),
          baselineBooks?.powerCurve.levelBaseCurve,
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Waga cechy #1 (traitPowerWeights[0])',
            committedNumberInput(
              w0,
              (val) => updatePowerCurve({ traitPowerWeights: [val, w1, w2] }, 'books.tpw.0'),
              { min: 0, step: 0.5 },
            ),
          ),
          fieldRow(
            'Waga cechy #2 (traitPowerWeights[1])',
            committedNumberInput(
              w1,
              (val) => updatePowerCurve({ traitPowerWeights: [w0, val, w2] }, 'books.tpw.1'),
              { min: 0, step: 0.5 },
            ),
          ),
          fieldRow(
            'Waga cechy #3+ (traitPowerWeights[2])',
            committedNumberInput(
              w2,
              (val) => updatePowerCurve({ traitPowerWeights: [w0, w1, val] }, 'books.tpw.2'),
              { min: 0, step: 0.5 },
            ),
          ),
          fieldRow(
            'Bazowy rezonans spec. (specialResonanceBase)',
            committedNumberInput(
              pc.specialResonanceBase,
              (specialResonanceBase) =>
                updatePowerCurve({ specialResonanceBase }, 'books.specResBase'),
              { min: 0, step: 0.5 },
            ),
          ),
          fieldRow(
            'Rezonans / poziom (specialResonancePerLevel)',
            committedNumberInput(
              pc.specialResonancePerLevel,
              (specialResonancePerLevel) =>
                updatePowerCurve({ specialResonancePerLevel }, 'books.specResPerLvl'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'Synergia wielocechowa / poziom',
            committedNumberInput(
              pc.multiTraitSynergyPerExtraTraitPerLevel,
              (multiTraitSynergyPerExtraTraitPerLevel) =>
                updatePowerCurve({ multiTraitSynergyPerExtraTraitPerLevel }, 'books.synergy'),
              { min: 0, step: 0.1 },
            ),
          ),
        ),
      ),
    );

    // 4. Krzywa Wartości w Złocie (baseValueCurve)
    const bvc = books.baseValueCurve;
    const updateBaseValue = (patch: Partial<BooksBalanceConfig['baseValueCurve']>, ck?: string) => {
      emitBooks({ ...books, baseValueCurve: { ...bvc, ...patch } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Formuła Wartości w Złocie (baseValueCurve)',
        null,
        ctx.renderCurveEditor(
          'baseValueCurve.commonCurve (Wartość zwykłej książki I–XX)',
          bvc.commonCurve,
          (commonCurve, ck) => updateBaseValue({ commonCurve }, ck),
          baselineBooks?.baseValueCurve.commonCurve,
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Mnożnik księgi domenowej (specialBookValueMultiplier)',
            committedNumberInput(
              bvc.specialBookValueMultiplier,
              (specialBookValueMultiplier) =>
                updateBaseValue({ specialBookValueMultiplier }, 'books.val.specMult'),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Premia za sumę poz. cech (specialTraitLevelMultiplierBonus)',
            committedNumberInput(
              bvc.specialTraitLevelMultiplierBonus,
              (specialTraitLevelMultiplierBonus) =>
                updateBaseValue({ specialTraitLevelMultiplierBonus }, 'books.val.traitLvlBonus'),
              { min: 0, step: 0.01 },
            ),
          ),
          fieldRow(
            'Premia za dodatkową cechę (specialExtraTraitMultiplierBonus)',
            committedNumberInput(
              bvc.specialExtraTraitMultiplierBonus,
              (specialExtraTraitMultiplierBonus) =>
                updateBaseValue({ specialExtraTraitMultiplierBonus }, 'books.val.extraTraitBonus'),
              { min: 0, step: 0.01 },
            ),
          ),
          fieldRow(
            'Minimalna wartość bazowa (minBaseValue)',
            committedNumberInput(
              bvc.minBaseValue,
              (minBaseValue) =>
                updateBaseValue({ minBaseValue: Math.max(1, Math.round(minBaseValue)) }, 'books.val.min'),
              { min: 1, step: 1 },
            ),
          ),
        ),
      ),
    );

    // 5. Szablony i Progi Tytułów (titles)
    const titles = books.titles;
    const updateTitles = (patch: Partial<BooksBalanceConfig['titles']>, ck?: string) => {
      emitBooks({ ...books, titles: { ...titles, ...patch } }, ck);
    };

    const titlesCard = sectionCard(
      'Progi Tierów & Szablony Tytułów Ksiąg (titles)',
      badge('Placeholdery: {R}, {domGen}, {motifGen}, {motifLoc}, {secSuf}', 'accent'),
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Tier 1 max poziom (tier1MaxLevel)',
          committedNumberInput(
            titles.tier1MaxLevel,
            (v) => updateTitles({ tier1MaxLevel: clampBookLevel(v) }, 'books.t1max'),
            { min: 1, max: 20, step: 1 },
          ),
        ),
        fieldRow(
          'Tier 2 max poziom (tier2MaxLevel)',
          committedNumberInput(
            titles.tier2MaxLevel,
            (v) => updateTitles({ tier2MaxLevel: clampBookLevel(v) }, 'books.t2max'),
            { min: 1, max: 20, step: 1 },
          ),
        ),
        fieldRow(
          'Tier 3 max poziom (tier3MaxLevel)',
          committedNumberInput(
            titles.tier3MaxLevel,
            (v) => updateTitles({ tier3MaxLevel: clampBookLevel(v) }, 'books.t3max'),
            { min: 1, max: 20, step: 1 },
          ),
        ),
        fieldRow(
          'Tier 4 max poziom (tier4MaxLevel)',
          committedNumberInput(
            titles.tier4MaxLevel,
            (v) => updateTitles({ tier4MaxLevel: clampBookLevel(v) }, 'books.t4max'),
            { min: 1, max: 20, step: 1 },
          ),
        ),
      ),
    );

    const commonBox = el('div', { className: 'dev-field-row' });
    commonBox.appendChild(
      el('div', { className: 'dev-field-label', text: 'Wzorce zwykłych książek (commonTitlePatterns)' }),
    );
    for (const tier of TITLE_TIERS) {
      commonBox.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          fieldRow(
            `Tier ${tier}`,
            renderPatternListEditor(
              titles.commonTitlePatterns[tier],
              'Np. Kronika Snów {R}',
              (nextPatterns) =>
                updateTitles({
                  commonTitlePatterns: { ...titles.commonTitlePatterns, [tier]: nextPatterns },
                }),
            ),
          ),
        ),
      );
    }

    const defaultDomainBox = el('div', { className: 'dev-field-row' });
    defaultDomainBox.appendChild(
      el('div', {
        className: 'dev-field-label',
        text: 'Domyślne wzorce ksiąg domenowych (defaultTitlePatterns)',
      }),
    );
    for (const tier of TITLE_TIERS) {
      defaultDomainBox.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          fieldRow(
            `Tier ${tier}`,
            renderPatternListEditor(
              titles.defaultTitlePatterns[tier],
              'Np. Kodeks {domGen}{secSuf} {R}',
              (nextPatterns) =>
                updateTitles({
                  defaultTitlePatterns: { ...titles.defaultTitlePatterns, [tier]: nextPatterns },
                }),
            ),
          ),
        ),
      );
    }

    titlesCard.append(commonBox, defaultDomainBox);
    container.appendChild(titlesCard);
  },
};
