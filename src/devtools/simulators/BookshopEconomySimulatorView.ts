import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../game/content/customHandlers/bookshopVendorHandlers';
import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../game/core/balance/balanceConfig';
import { compileContentPack } from '../../game/core/blueprints/compiler';
import type { BookPresetBlueprint } from '../../game/core/blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../../game/core/blueprints/customHandlers';
import {
  simulateBookshopDays,
  type BookshopSimulationResult,
  type SimulateBookshopStockSpec,
} from '../../game/core/bookshop/bookshopSimulator';
import type { GridPos } from '../../game/core/grid';
import { clampBookLevel, toRomanLevel } from '../../game/core/shared/roman';
import type {
  BookLevel,
  DecorationId,
  DomainId,
  ShelfId,
  ShopPricePolicy,
} from '../../game/core/shared/types';
import { toCoreContentPack, type ContentPackJson } from '../api/types';
import { renderSvgBarChart, renderSvgLineChart } from '../canvas/svgChart';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../components/devDomHelpers';
import type { DevSimulatorModule, StudioContext } from '../studio/moduleRegistry';

interface ShelfMixRow {
  shelfId: string;
  count: number;
}

interface DecorMixRow {
  decorationId: string;
  count: number;
}

interface StockMixRow {
  kind: 'preset' | 'custom';
  presetId: string;
  level: BookLevel;
  domainId: string;
  count: number;
}

interface BookshopSimUiState {
  initialized: boolean;
  days: number;
  seed: number;
  pricePolicy: ShopPricePolicy;
  startingGold: number;
  startingReputation: number;
  replenishSoldBooks: boolean;
  autoRestockDaily: boolean;
  useGameCustomHandlers: boolean;
  barMetric: 'goldEarned' | 'booksSold';
  shelves: ShelfMixRow[];
  decorations: DecorMixRow[];
  stockMix: StockMixRow[];
  lastResult: BookshopSimulationResult | null;
  lastError: string | null;
  lastWarnings: readonly string[];
}

const simState: BookshopSimUiState = {
  initialized: false,
  days: 14,
  seed: 1337,
  pricePolicy: 'fair',
  startingGold: 60,
  startingReputation: 0,
  replenishSoldBooks: true,
  autoRestockDaily: true,
  useGameCustomHandlers: true,
  barMetric: 'goldEarned',
  shelves: [],
  decorations: [],
  stockMix: [],
  lastResult: null,
  lastError: null,
  lastWarnings: [],
};

const POLICY_OPTIONS: readonly SelectOption<ShopPricePolicy>[] = [
  { value: 'discount', label: 'Okazja (discount)' },
  { value: 'fair', label: 'Uczciwa (fair)' },
  { value: 'premium', label: 'Premium (premium)' },
];

const BAR_METRIC_OPTIONS: readonly SelectOption<'goldEarned' | 'booksSold'>[] = [
  { value: 'goldEarned', label: 'Przychód złota (g)' },
  { value: 'booksSold', label: 'Sprzedane książki (szt.)' },
];

function ensureDefaultSimMix(pack: ContentPackJson, balance: CoreGameBalanceConfig): void {
  const shelfIds = pack.registries.shelves.map((s) => s.id);
  const decorIds = pack.registries.decorations.map((d) => d.id);
  const presets = pack.libraries.bookPresets as unknown as readonly BookPresetBlueprint[];

  if (!simState.initialized) {
    simState.initialized = true;
    simState.startingGold = balance.bookshopEconomy.initialBookshop.startingGold;
    simState.startingReputation = balance.bookshopEconomy.initialBookshop.startingReputation;

    const starterShelf = balance.bookshopEconomy.initialBookshop.starterShelfId;
    if (shelfIds.includes(starterShelf)) {
      simState.shelves = [{ shelfId: starterShelf, count: 2 }];
    } else if (shelfIds[0]) {
      simState.shelves = [{ shelfId: shelfIds[0], count: 2 }];
    }

    if (decorIds[0]) {
      simState.decorations = [{ decorationId: decorIds[0], count: 1 }];
    }

    if (presets.length > 0) {
      simState.stockMix = presets.slice(0, 4).map((p) => ({
        kind: 'preset',
        presetId: p.id,
        level: clampBookLevel(p.level),
        domainId: p.traits[0]?.domainId ?? '',
        count: 2,
      }));
    } else {
      const dom0 = pack.registries.domains[0]?.id ?? '';
      simState.stockMix = [
        { kind: 'custom', presetId: '', level: 1, domainId: '', count: 3 },
        { kind: 'custom', presetId: '', level: 3, domainId: dom0, count: 2 },
      ];
    }
  }

  // Oczyść usunięte definicje po ewentualnej edycji rejestrów
  simState.shelves = simState.shelves.filter((r) => shelfIds.includes(r.shelfId));
  if (simState.shelves.length === 0 && shelfIds[0]) {
    simState.shelves.push({ shelfId: shelfIds[0], count: 1 });
  }
  simState.decorations = simState.decorations.filter((r) => decorIds.includes(r.decorationId));
}

function buildPlacedFurniture<T>(
  rows: readonly { count: number; id: string }[],
  rowOffsetY: number,
  mapper: (id: string, gridPos: GridPos) => T,
): T[] {
  const result: T[] = [];
  let idx = 0;
  for (const row of rows) {
    const count = Math.max(0, Math.min(20, Math.floor(row.count)));
    for (let i = 0; i < count; i += 1) {
      const col = idx % 4;
      const tier = Math.floor(idx / 4);
      const gridPos: GridPos = {
        x: 1 + col * 2,
        y: rowOffsetY + tier * 2,
      };
      result.push(mapper(row.id, gridPos));
      idx += 1;
    }
  }
  return result;
}

function resolveStockSpecs(pack: ContentPackJson): SimulateBookshopStockSpec[] {
  const presets = pack.libraries.bookPresets as unknown as readonly BookPresetBlueprint[];
  const presetMap = new Map(presets.map((p) => [p.id, p]));
  const specs: SimulateBookshopStockSpec[] = [];

  for (const row of simState.stockMix) {
    const count = Math.max(1, Math.floor(row.count));
    if (row.kind === 'preset') {
      const preset = presetMap.get(row.presetId);
      if (!preset) continue;
      specs.push({
        level: clampBookLevel(preset.level),
        traits: preset.traits,
        count,
        ...(preset.titleOverride ? { title: preset.titleOverride } : {}),
      });
    } else {
      const lvl = clampBookLevel(row.level);
      const traits = row.domainId
        ? [{ domainId: row.domainId as DomainId, level: lvl }]
        : [];
      specs.push({
        level: lvl,
        traits,
        count,
      });
    }
  }
  return specs;
}

function runSimulationNow(ctx: StudioContext): void {
  const state = ctx.store.getState();
  const pack = state.draftPack;
  const rawBalance = state.draftBalance as unknown as Partial<CoreGameBalanceConfig>;
  const balanceInput: CoreGameBalanceConfig = {
    ...DEFAULT_BALANCE_CONFIG,
    ...rawBalance,
  };

  try {
    const compiled = compileContentPack(toCoreContentPack(pack), {
      balance: balanceInput,
      handlers: simState.useGameCustomHandlers
        ? BOOKSHOP_VENDOR_CUSTOM_HANDLERS
        : EMPTY_CUSTOM_HANDLERS,
    });

    const errorMsgs = compiled.issues
      .filter((i) => i.severity === 'error')
      .map((i) => i.message);
    const warnMsgs = compiled.issues
      .filter((i) => i.severity === 'warning')
      .map((i) => i.message);

    if (errorMsgs.length > 0) {
      simState.lastError = errorMsgs.slice(0, 4).join(' | ');
      simState.lastWarnings = warnMsgs;
      simState.lastResult = null;
      return;
    }

    const shelves = buildPlacedFurniture(
      simState.shelves.map((s) => ({ id: s.shelfId, count: s.count })),
      1,
      (id, gridPos) => ({ shelfId: id as ShelfId, gridPos }),
    );
    const decorations = buildPlacedFurniture(
      simState.decorations.map((d) => ({ id: d.decorationId, count: d.count })),
      0,
      (id, gridPos) => ({ decorationId: id as DecorationId, gridPos }),
    );
    const stockBooks = resolveStockSpecs(pack);

    const result = simulateBookshopDays(
      {
        days: Math.max(1, Math.min(30, Math.round(simState.days))),
        seed: Math.round(simState.seed),
        pricePolicy: simState.pricePolicy,
        startingGold: Math.max(0, Math.round(simState.startingGold)),
        startingReputation: Math.max(0, Math.round(simState.startingReputation)),
        shelves,
        decorations,
        stockBooks,
        replenishSoldBooks: simState.replenishSoldBooks,
        autoRestockDaily: simState.autoRestockDaily,
      },
      compiled.registries,
      compiled.balance,
    );

    simState.lastResult = result;
    simState.lastError = null;
    simState.lastWarnings = warnMsgs;
  } catch (err) {
    simState.lastError = err instanceof Error ? err.message : 'Błąd podczas symulacji ekonomii.';
    simState.lastResult = null;
  }
}

/**
 * Interaktywny symulator wielodniowej ekonomii księgarni na aktualnym szkicu paczki i balansu.
 */
export const bookshopEconomySimulator: DevSimulatorModule = {
  simulatorId: 'bookshop_economy',
  title: 'Symulator Ekonomii Księgarni',
  description:
    'Wielodniowa symulacja sprzedaży, wpływu półek, dekoracji, polityk cenowych i reputacji na aktualnym szkicu.',
  renderSimulator(container, ctx) {
    const pack = ctx.store.getState().draftPack;
    const rawBalance = ctx.store.getState().draftBalance as unknown as Partial<CoreGameBalanceConfig>;
    const coreBalance: CoreGameBalanceConfig = { ...DEFAULT_BALANCE_CONFIG, ...rawBalance };

    ensureDefaultSimMix(pack, coreBalance);

    const presets = pack.libraries.bookPresets as unknown as readonly BookPresetBlueprint[];
    const shelfEntries = pack.registries.shelves;
    const decorEntries = pack.registries.decorations;
    const domainEntries = pack.registries.domains;
    const domainMetaMap = new Map(
      domainEntries.map((d) => [
        d.id,
        {
          name: d.name,
          colorHex: typeof d.colorHex === 'string' ? d.colorHex : '#38bdf8',
        },
      ]),
    );

    const configHost = el('div', { className: 'dev-field-row' });
    const resultsHost = el('div', { className: 'dev-field-row' });

    const renderResults = () => {
      clearChildren(resultsHost);

      if (simState.lastError) {
        resultsHost.appendChild(
          sectionCard(
            'Błąd kompilacji / symulacji',
            badge('Błąd', 'error'),
            el('div', { text: simState.lastError, style: { color: 'var(--dev-crimson)' } }),
          ),
        );
        return;
      }

      const res = simState.lastResult;
      if (!res) {
        resultsHost.appendChild(
          el('div', {
            className: 'dev-empty-state',
            text: 'Kliknij "Uruchom symulację", aby wyliczyć prognozę ekonomii księgarni.',
          }),
        );
        return;
      }

      if (simState.lastWarnings.length > 0) {
        resultsHost.appendChild(
          sectionCard(
            `Ostrzeżenia kompilacji (${simState.lastWarnings.length})`,
            badge('Uwagi', 'warn'),
            ...simState.lastWarnings.slice(0, 4).map((w) =>
              el('div', { className: 'dev-field-hint', text: w }),
            ),
          ),
        );
      }

      // KPI Summary Grid
      const kpiCard = sectionCard(
        `Podsumowanie (${res.daysSimulated} dni)`,
        badge(`Tier ${res.endShopTier}`, 'accent'),
        el(
          'div',
          { className: 'dev-grid-3' },
          el(
            'div',
            { className: 'dev-card', style: { padding: '8px' } },
            el('div', { className: 'dev-field-hint', text: 'Łączny przychód (Total Gold)' }),
            el('strong', {
              text: `${res.totalGoldEarned}g`,
              style: { fontSize: '18px', color: 'var(--dev-gold-bright)' },
            }),
            el('div', { className: 'dev-field-hint', text: `Stan końcowy: ${res.endGold}g` }),
          ),
          el(
            'div',
            { className: 'dev-card', style: { padding: '8px' } },
            el('div', { className: 'dev-field-hint', text: 'Średnio książek / dzień' }),
            el('strong', {
              text: res.avgBooksSoldPerDay.toFixed(2),
              style: { fontSize: '18px', color: 'var(--dev-accent)' },
            }),
            el('div', { className: 'dev-field-hint', text: `Łącznie sprzedano: ${res.totalBooksSold} szt.` }),
          ),
          el(
            'div',
            { className: 'dev-card', style: { padding: '8px' } },
            el('div', { className: 'dev-field-hint', text: 'Reputacja końcowa' }),
            el('strong', {
              text: String(res.endReputation),
              style: { fontSize: '18px', color: 'var(--dev-emerald)' },
            }),
            el('div', {
              className: 'dev-field-hint',
              text: `+${res.totalReputationEarned} rep. • Tier ${res.endShopTier}`,
            }),
          ),
          el(
            'div',
            { className: 'dev-card', style: { padding: '8px' } },
            el('div', { className: 'dev-field-hint', text: 'Niezaspokojeni klienci (Unsatisfied)' }),
            el('strong', {
              text: `${(res.unsatisfiedRate * 100).toFixed(1)}%`,
              style: {
                fontSize: '18px',
                color: res.unsatisfiedRate > 0.5 ? 'var(--dev-crimson)' : 'var(--dev-text)',
              },
            }),
            el('div', {
              className: 'dev-field-hint',
              text: `Książek pozostałych w sklepie: ${Object.keys(res.finalBooksById).length}`,
            }),
          ),
        ),
      );
      resultsHost.appendChild(kpiCard);

      // Wykres dziennego przychodu złota (SVG Line Chart)
      const lineWrap = el('div');
      renderSvgLineChart(lineWrap, {
        width: 560,
        height: 205,
        xLabels: res.dailySummaries.map((d) => `D${d.day}`),
        yUnit: 'g',
        series: [
          {
            id: 'goldByDay',
            label: 'Dzienny przychód (g)',
            color: '#fbbf24',
            values: res.goldByDay,
          },
        ],
      });
      resultsHost.appendChild(
        sectionCard('Przychód złota dzień po dniu (goldByDay)', badge('Wykres liniowy', 'accent'), lineWrap),
      );

      // Wykres sprzedaży wg domen (SVG Bar Chart)
      const domainBars = Object.entries(res.salesByDomain).map(([domKey, stat]) => {
        const meta = domainMetaMap.get(domKey);
        return {
          label: meta ? meta.name : domKey === 'common' ? 'Zwykłe' : domKey,
          value: simState.barMetric === 'goldEarned' ? stat.goldEarned : stat.booksSold,
          color: meta?.colorHex ?? '#94a3b8',
        };
      });

      const barWrap = el('div');
      if (domainBars.length === 0) {
        barWrap.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak sprzedanych książek w tej symulacji.' }),
        );
      } else {
        renderSvgBarChart(barWrap, {
          width: 560,
          height: 195,
          yUnit: simState.barMetric === 'goldEarned' ? 'g' : 'szt.',
          bars: domainBars,
        });
      }

      resultsHost.appendChild(
        sectionCard(
          'Sprzedaż według domeny (salesByDomain)',
          selectInput(simState.barMetric, BAR_METRIC_OPTIONS, (metric) => {
            simState.barMetric = metric;
            renderResults();
          }),
          barWrap,
        ),
      );

      // Zestawienie dzienne
      const dayTable = el('table', { className: 'dev-table' });
      dayTable.append(
        el(
          'thead',
          undefined,
          el(
            'tr',
            undefined,
            el('th', { text: 'Dzień' }),
            el('th', { text: 'Wydarzenie' }),
            el('th', { text: 'Sprzedano' }),
            el('th', { text: 'Złoto' }),
            el('th', { text: 'Reputacja' }),
            el('th', { text: 'Goście (niezaspok.)' }),
          ),
        ),
        el(
          'tbody',
          undefined,
          ...res.dailySummaries.map((d) =>
            el(
              'tr',
              undefined,
              el('td', { text: String(d.day) }),
              el('td', { text: d.dailyEventId }),
              el('td', { text: String(d.booksSold) }),
              el('td', { text: `${d.goldEarned}g` }),
              el('td', { text: `+${d.reputationEarned}` }),
              el('td', { text: `${d.visitorsTotal} (${d.visitorsUnsatisfied})` }),
            ),
          ),
        ),
      );
      resultsHost.appendChild(
        sectionCard('Dziennik symulacji dzień po dniu', null, el('div', { className: 'dev-table-wrap' }, dayTable)),
      );
    };

    const renderConfig = () => {
      clearChildren(configHost);

      const generalCard = sectionCard(
        'Parametry symulacji',
        btn(
          'Uruchom symulację',
          () => {
            runSimulationNow(ctx);
            renderResults();
          },
          { variant: 'primary' },
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Liczba dni (1..30)',
            numberInput(
              simState.days,
              (v) => {
                simState.days = Math.max(1, Math.min(30, Math.round(v)));
              },
              { min: 1, max: 30, step: 1 },
            ),
          ),
          fieldRow(
            'Seed RNG',
            numberInput(
              simState.seed,
              (v) => {
                simState.seed = Math.round(v);
              },
              { step: 1 },
            ),
          ),
          fieldRow(
            'Polityka cenowa',
            selectInput(simState.pricePolicy, POLICY_OPTIONS, (v) => {
              simState.pricePolicy = v;
            }),
          ),
          fieldRow(
            'Złoto startowe',
            numberInput(
              simState.startingGold,
              (v) => {
                simState.startingGold = Math.max(0, Math.round(v));
              },
              { min: 0, step: 10 },
            ),
          ),
          fieldRow(
            'Reputacja startowa',
            numberInput(
              simState.startingReputation,
              (v) => {
                simState.startingReputation = Math.max(0, Math.round(v));
              },
              { min: 0, step: 10 },
            ),
          ),
        ),
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(
            simState.replenishSoldBooks,
            'Uzupełniaj sprzedany asortyment między dniami (replenishSoldBooks)',
            (checked) => {
              simState.replenishSoldBooks = checked;
            },
          ),
          checkboxInput(
            simState.autoRestockDaily,
            'Auto-wykładanie na półki z magazynu (autoRestockDaily)',
            (checked) => {
              simState.autoRestockDaily = checked;
            },
          ),
          checkboxInput(
            simState.useGameCustomHandlers,
            'Użyj customHandlerId z kodu gry',
            (checked) => {
              simState.useGameCustomHandlers = checked;
            },
          ),
        ),
      );

      // Półki
      const shelvesCard = sectionCard(
        'Półki w księgarni',
        btn(
          '+ Dodaj półkę',
          () => {
            if (!shelfEntries[0]) return;
            simState.shelves.push({ shelfId: shelfEntries[0].id, count: 1 });
            renderConfig();
          },
          { size: 'sm', variant: 'primary', disabled: shelfEntries.length === 0 },
        ),
      );
      if (simState.shelves.length === 0) {
        shelvesCard.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak półek w konfiguracji.' }));
      } else {
        simState.shelves.forEach((row, idx) => {
          shelvesCard.appendChild(
            el(
              'div',
              { className: 'dev-row' },
              el(
                'div',
                { style: { flex: '1' } },
                selectInput(
                  row.shelfId,
                  shelfEntries.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` })),
                  (val) => {
                    row.shelfId = val;
                  },
                ),
              ),
              el(
                'div',
                { style: { width: '90px' } },
                numberInput(
                  row.count,
                  (v) => {
                    row.count = Math.max(1, Math.min(12, Math.round(v)));
                  },
                  { min: 1, max: 12, step: 1 },
                ),
              ),
              btn(
                'Usuń',
                () => {
                  simState.shelves.splice(idx, 1);
                  renderConfig();
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          );
        });
      }

      // Dekoracje
      const decorsCard = sectionCard(
        'Dekoracje w księgarni',
        btn(
          '+ Dodaj dekorację',
          () => {
            if (!decorEntries[0]) return;
            simState.decorations.push({ decorationId: decorEntries[0].id, count: 1 });
            renderConfig();
          },
          { size: 'sm', variant: 'primary', disabled: decorEntries.length === 0 },
        ),
      );
      if (simState.decorations.length === 0) {
        decorsCard.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak dekoracji w konfiguracji.' }));
      } else {
        simState.decorations.forEach((row, idx) => {
          decorsCard.appendChild(
            el(
              'div',
              { className: 'dev-row' },
              el(
                'div',
                { style: { flex: '1' } },
                selectInput(
                  row.decorationId,
                  decorEntries.map((d) => ({ value: d.id, label: `${d.name} (${d.id})` })),
                  (val) => {
                    row.decorationId = val;
                  },
                ),
              ),
              el(
                'div',
                { style: { width: '90px' } },
                numberInput(
                  row.count,
                  (v) => {
                    row.count = Math.max(1, Math.min(12, Math.round(v)));
                  },
                  { min: 1, max: 12, step: 1 },
                ),
              ),
              btn(
                'Usuń',
                () => {
                  simState.decorations.splice(idx, 1);
                  renderConfig();
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          );
        });
      }

      // Asortyment książek (bookPresets + custom)
      const stockCard = sectionCard(
        'Miks książek na półki (Book Presets & Custom)',
        el(
          'div',
          { className: 'dev-row' },
          btn(
            '+ Dodaj preset książki',
            () => {
              const p0 = presets[0];
              if (!p0) return;
              simState.stockMix.push({
                kind: 'preset',
                presetId: p0.id,
                level: clampBookLevel(p0.level),
                domainId: p0.traits[0]?.domainId ?? '',
                count: 1,
              });
              renderConfig();
            },
            { size: 'sm', variant: 'primary', disabled: presets.length === 0 },
          ),
          btn(
            '+ Dodaj własny tom',
            () => {
              simState.stockMix.push({
                kind: 'custom',
                presetId: '',
                level: 4,
                domainId: domainEntries[0]?.id ?? '',
                count: 1,
              });
              renderConfig();
            },
            { size: 'sm' },
          ),
        ),
      );
      if (simState.stockMix.length === 0) {
        stockCard.appendChild(
          el('span', { className: 'dev-field-hint', text: 'Brak zdefiniowanych książek w asortymencie startowym.' }),
        );
      } else {
        simState.stockMix.forEach((row, idx) => {
          if (row.kind === 'preset' && presets.length > 0) {
            stockCard.appendChild(
              el(
                'div',
                { className: 'dev-row' },
                badge('Preset', 'accent'),
                el(
                  'div',
                  { style: { flex: '1' } },
                  selectInput(
                    row.presetId,
                    presets.map((p) => ({
                      value: p.id,
                      label: `${p.name} (Lv ${toRomanLevel(clampBookLevel(p.level))})`,
                    })),
                    (val) => {
                      row.presetId = val;
                    },
                  ),
                ),
                el(
                  'div',
                  { style: { width: '90px' } },
                  numberInput(
                    row.count,
                    (v) => {
                      row.count = Math.max(1, Math.min(30, Math.round(v)));
                    },
                    { min: 1, max: 30, step: 1 },
                  ),
                ),
                btn(
                  'Usuń',
                  () => {
                    simState.stockMix.splice(idx, 1);
                    renderConfig();
                  },
                  { size: 'sm', variant: 'danger' },
                ),
              ),
            );
          } else {
            stockCard.appendChild(
              el(
                'div',
                { className: 'dev-row' },
                badge('Custom', 'default'),
                el(
                  'div',
                  { style: { width: '80px' } },
                  numberInput(
                    row.level,
                    (v) => {
                      row.level = clampBookLevel(v);
                    },
                    { min: 1, max: 20, step: 1 },
                  ),
                ),
                el(
                  'div',
                  { style: { flex: '1' } },
                  selectInput(
                    row.domainId,
                    [
                      { value: '', label: '— Zwykła (brak domeny) —' },
                      ...domainEntries.map((d) => ({ value: d.id, label: d.name })),
                    ],
                    (val) => {
                      row.domainId = val;
                    },
                  ),
                ),
                el(
                  'div',
                  { style: { width: '90px' } },
                  numberInput(
                    row.count,
                    (v) => {
                      row.count = Math.max(1, Math.min(30, Math.round(v)));
                    },
                    { min: 1, max: 30, step: 1 },
                  ),
                ),
                btn(
                  'Usuń',
                  () => {
                    simState.stockMix.splice(idx, 1);
                    renderConfig();
                  },
                  { size: 'sm', variant: 'danger' },
                ),
              ),
            );
          }
        });
      }

      configHost.append(
        generalCard,
        el('div', { className: 'dev-grid-2' }, shelvesCard, decorsCard),
        stockCard,
      );
    };

    if (!simState.lastResult && !simState.lastError) {
      runSimulationNow(ctx);
    }

    renderConfig();
    renderResults();
    container.append(configHost, resultsHost);
  },
};

export { bookshopEconomySimulator as BookshopEconomySimulatorView };
