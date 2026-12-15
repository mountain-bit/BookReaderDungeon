import { DEFAULT_CUSTOM_HANDLERS } from '../../game/content/customHandlers';
import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../game/core/balance/balanceConfig';
import { compileContentPack, mergeBalanceConfig } from '../../game/core/blueprints/compiler';
import type { BookPresetBlueprint } from '../../game/core/blueprints/contentPackTypes';
import { createBookInstance } from '../../game/core/books/bookFactory';
import {
  simulateDreamSynthesis,
  type SimulateDreamSynthesisResult,
} from '../../game/core/books/bookSynthesis';
import { SeededRng } from '../../game/core/rng';
import {
  clampBookLevel,
  getBookRarity,
  toRomanLevel,
  type BookDomainTrait,
  type BookInstance,
  type BossId,
  type DomainId,
  type DreamRunTelemetry,
  type HeroClassId,
  type RunOutcome,
} from '../../game/core/shared/types';
import { toCoreContentPack, type ContentEntryJson } from '../api/types';
import { renderSvgBarChart, type SvgBarItem } from '../canvas/svgChart';
import {
  badge,
  btn,
  clearChildren,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../components/devDomHelpers';
import type { DevSimulatorModule } from '../studio/moduleRegistry';

interface SimControlState {
  outcome: RunOutcome;
  consumedPresetCounts: Record<string, number>;
  initializedPresets: boolean;
  arenasCleared: number;
  totalArenas: number;
  heroStartingLevel: number;
  heroEndingLevel: number;
  bossesDefeatedCount: number;
  turnsElapsed: number;
  actionScoreTotal: number;
  remainingEssence: number;
  domainPoints: Record<string, number>;
  initializedDomains: boolean;
  heroClassId: string;
  iterations: number;
  seed: number;
}

const simState: SimControlState = {
  outcome: 'victory',
  consumedPresetCounts: {},
  initializedPresets: false,
  arenasCleared: 5,
  totalArenas: 5,
  heroStartingLevel: 1,
  heroEndingLevel: 4,
  bossesDefeatedCount: 1,
  turnsElapsed: 24,
  actionScoreTotal: 520,
  remainingEssence: 45,
  domainPoints: {},
  initializedDomains: false,
  heroClassId: '',
  iterations: 200,
  seed: 2026,
};

function parsePresetBlueprint(raw: Record<string, unknown>, idx: number): BookPresetBlueprint {
  const rawTraits = Array.isArray(raw.traits) ? raw.traits : [];
  const traits: BookDomainTrait[] = rawTraits
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      domainId: (typeof t.domainId === 'string' ? t.domainId : 'domain:unknown') as DomainId,
      level: clampBookLevel(typeof t.level === 'number' ? t.level : 1),
    }));

  return {
    id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `book_preset:sim_${idx}`,
    name: typeof raw.name === 'string' ? raw.name : `Preset #${idx + 1}`,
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

function createSimNumberInput(
  value: number,
  onLiveChange: (next: number) => void,
  options: { readonly min?: number; readonly max?: number; readonly step?: number } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = String(value);
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);

  input.addEventListener('input', () => {
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed)) return;
    let next = parsed;
    if (options.min !== undefined) next = Math.max(options.min, next);
    if (options.max !== undefined) next = Math.min(options.max, next);
    onLiveChange(next);
  });
  return input;
}

function createSimRangeWithNumber(
  value: number,
  onLiveChange: (next: number) => void,
  options: { readonly min: number; readonly max: number; readonly step: number },
): HTMLElement {
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = String(options.min);
  slider.max = String(options.max);
  slider.step = String(options.step);
  slider.value = String(Math.max(options.min, Math.min(options.max, value)));
  slider.style.flex = '1';

  const numInput = document.createElement('input');
  numInput.type = 'number';
  numInput.className = 'dev-input dev-input-mono';
  numInput.min = String(options.min);
  numInput.max = String(options.max);
  numInput.step = String(options.step);
  numInput.value = String(value);
  numInput.style.width = '78px';

  slider.addEventListener('input', () => {
    const next = Number(slider.value);
    numInput.value = String(next);
    onLiveChange(next);
  });

  numInput.addEventListener('input', () => {
    const parsed = Number(numInput.value);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(options.min, Math.min(options.max, parsed));
    slider.value = String(clamped);
    onLiveChange(clamped);
  });

  return el('div', { className: 'dev-row' }, slider, numInput);
}

function rarityBadgeInfo(book: BookInstance): {
  readonly label: string;
  readonly variant: 'default' | 'accent' | 'warn';
} {
  const rarity = getBookRarity(book);
  if (rarity === 'masterwork') return { label: 'Arcydzieło', variant: 'warn' };
  if (rarity === 'special') return { label: 'Domenowa', variant: 'accent' };
  return { label: 'Zwykła', variant: 'default' };
}

function normalizeCssHexColor(raw: string | undefined): string {
  if (raw && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return '#38bdf8';
}

function kpiTile(label: string, value: string, hint?: string): HTMLDivElement {
  return el(
    'div',
    { className: 'dev-hook-item' },
    el('div', { className: 'dev-field-hint', text: label }),
    el('div', { style: { fontSize: '18px', fontWeight: '800', color: 'var(--dev-text)' }, text: value }),
    hint ? el('div', { className: 'dev-field-hint', text: hint }) : null,
  );
}

/**
 * Interaktywny symulator Monte Carlo Syntezy Snu (`simulatorId: 'dream_synthesis'`).
 */
export const DreamSynthesisSimulator: DevSimulatorModule = {
  simulatorId: 'dream_synthesis',
  title: 'Symulator Syntezy Snu',
  description:
    'Symulacja Monte Carlo punktacji snu, progów poziomów I–XX oraz prawdopodobieństw domen na aktualnym szkicu paczki.',

  renderSimulator(container, ctx) {
    const state = ctx.store.getState();
    const draftPack = state.draftPack;
    const domainEntries: readonly ContentEntryJson[] = draftPack.registries.domains ?? [];
    const classEntries: readonly ContentEntryJson[] = draftPack.registries.classes ?? [];
    const presets: readonly BookPresetBlueprint[] = (draftPack.libraries.bookPresets ?? []).map(
      (item, idx) => parsePresetBlueprint(item, idx),
    );

    if (!simState.initializedPresets && presets.length > 0) {
      const firstPreset = presets[0];
      if (firstPreset) {
        simState.consumedPresetCounts[firstPreset.id] = 1;
      }
      simState.initializedPresets = true;
    }

    if (!simState.initializedDomains && domainEntries.length > 0) {
      const firstDomain = domainEntries[0];
      const secondDomain = domainEntries[1];
      if (firstDomain) simState.domainPoints[firstDomain.id] = 150;
      if (secondDomain) simState.domainPoints[secondDomain.id] = 45;
      simState.initializedDomains = true;
    }

    if (!simState.heroClassId && classEntries[0]) {
      simState.heroClassId = classEntries[0].id;
    }

    const controlsHost = el('div', { className: 'dev-field-row' });
    const resultsHost = el('div', { className: 'dev-field-row' });

    const runSimulationAndRender = () => {
      clearChildren(resultsHost);
      const latestState = ctx.store.getState();
      const corePack = toCoreContentPack(latestState.draftPack);
      const coreBalance = mergeBalanceConfig(
        DEFAULT_BALANCE_CONFIG,
        latestState.draftBalance as unknown as Partial<CoreGameBalanceConfig>,
      );

      const compiled = compileContentPack(corePack, {
        balance: coreBalance,
        handlers: DEFAULT_CUSTOM_HANDLERS,
      });

      const compileErrors = compiled.issues.filter((i) => i.severity === 'error');
      if (compileErrors.length > 0) {
        resultsHost.appendChild(
          el(
            'div',
            { className: 'dev-card' },
            el(
              'div',
              { className: 'dev-row' },
              badge(`Uwaga: ${compileErrors.length} błędów kompilacji szkicu`, 'warn'),
              el('span', {
                className: 'dev-field-hint',
                text: compileErrors[0]?.message ?? 'Symulacja działa na częściowo skompilowanych rejestrach.',
              }),
            ),
          ),
        );
      }

      if (compiled.registries.domains.size === 0) {
        resultsHost.appendChild(
          badge('Brak skompilowanych domen w rejestrze domains — synteza wygeneruje tylko zwykłe księgi.', 'warn'),
        );
      }

      // Budujemy consumedBooks z wybranych presetów
      const latestPresets = (latestState.draftPack.libraries.bookPresets ?? []).map((item, idx) =>
        parsePresetBlueprint(item, idx),
      );
      const consumedBooks: BookInstance[] = [];
      let consumedSeq = 1;
      for (const preset of latestPresets) {
        const count = Math.max(0, Math.floor(simState.consumedPresetCounts[preset.id] ?? 0));
        for (let c = 0; c < count; c += 1) {
          consumedBooks.push(
            createBookInstance(
              {
                id: `inst:sim_consumed:${consumedSeq}`,
                level: preset.level,
                traits: preset.traits,
                origin: { source: 'starter', dayCreated: 1 },
                title: preset.titleOverride,
                overrideBaseValue: preset.baseValueOverride,
              },
              compiled.registries,
              new SeededRng(100 + consumedSeq),
              compiled.balance.books,
            ),
          );
          consumedSeq += 1;
        }
      }

      let consumedPowerSum = 0;
      const rawWeights: Partial<Record<DomainId, number>> = {};
      let totalTraitWeight = 0;
      for (const book of consumedBooks) {
        consumedPowerSum += book.powerScore;
        for (const trait of book.traits) {
          const w = trait.level * book.level;
          if (w > 0) {
            rawWeights[trait.domainId] = (rawWeights[trait.domainId] ?? 0) + w;
            totalTraitWeight += w;
          }
        }
      }
      const consumedDomainWeights: Partial<Record<DomainId, number>> = {};
      if (totalTraitWeight > 0) {
        for (const [domId, w] of Object.entries(rawWeights)) {
          if (w !== undefined && w > 0) {
            consumedDomainWeights[domId as DomainId] = Number((w / totalTraitWeight).toFixed(4));
          }
        }
      }

      const bossIds = compiled.registries.bosses.ids();
      const bossesDefeated: BossId[] = [];
      for (let i = 0; i < Math.max(0, Math.round(simState.bossesDefeatedCount)); i += 1) {
        const pickedBoss =
          bossIds.length > 0 ? bossIds[i % bossIds.length] : (`boss:sim_${i + 1}` as BossId);
        if (pickedBoss) {
          bossesDefeated.push(pickedBoss);
        }
      }

      const activeDomainPoints: Partial<Record<DomainId, number>> = {};
      for (const domainDef of compiled.registries.domains.getAll()) {
        const pts = simState.domainPoints[domainDef.id] ?? 0;
        if (pts > 0) {
          activeDomainPoints[domainDef.id] = pts;
        }
      }

      const fallbackClassId =
        compiled.registries.classes.ids()[0] ?? ('class:vanguard' as HeroClassId);
      const selectedClassId = (
        simState.heroClassId && compiled.registries.classes.has(simState.heroClassId as HeroClassId)
          ? simState.heroClassId
          : fallbackClassId
      ) as HeroClassId;

      const telemetry: DreamRunTelemetry = {
        dreamSeed: simState.seed,
        consumedBookIds: consumedBooks.map((b) => b.id),
        consumedBookPowerTotal: consumedPowerSum,
        consumedDomainWeights,
        heroClassId: selectedClassId,
        heroStartingLevel: Math.max(1, Math.round(simState.heroStartingLevel)),
        heroEndingLevel: Math.max(
          Math.round(simState.heroStartingLevel),
          Math.round(simState.heroEndingLevel),
        ),
        arenasCleared: Math.max(0, Math.round(simState.arenasCleared)),
        totalArenas: Math.max(0, Math.round(simState.totalArenas)),
        enemiesDefeated: Math.max(0, Math.round(simState.arenasCleared) * 3),
        bossesDefeated,
        turnsElapsed: Math.max(1, Math.round(simState.turnsElapsed)),
        interactablesUsed: Math.max(0, Math.round(simState.arenasCleared)),
        vendorTradesCount: 0,
        domainPoints: activeDomainPoints,
        actionScoreTotal: Math.max(0, simState.actionScoreTotal),
        remainingResources: {
          items: {},
          dreamEssence: Math.max(0, simState.remainingEssence),
        },
        actionLog: [],
      };

      let simResult: SimulateDreamSynthesisResult;
      try {
        simResult = simulateDreamSynthesis(
          {
            outcome: simState.outcome,
            telemetry,
            consumedBooks,
            seed: simState.seed,
          },
          compiled.registries,
          compiled.balance,
          Math.max(20, Math.min(500, Math.round(simState.iterations))),
        );
      } catch (err) {
        resultsHost.appendChild(
          sectionCard(
            'Błąd symulacji',
            badge('Exception', 'error'),
            el('div', {
              className: 'dev-field-hint',
              text: err instanceof Error ? err.message : String(err),
            }),
          ),
        );
        return;
      }

      // 1. Podsumowanie KPI
      const bd = simResult.scoreBreakdown;
      resultsHost.appendChild(
        sectionCard(
          `Wyniki Monte Carlo (${simResult.iterations} iteracji)`,
          el(
            'div',
            { className: 'dev-row' },
            badge(`Spalono ksiąg: ${consumedBooks.length} (${consumedPowerSum} pwr)`, 'accent'),
            badge(simState.outcome === 'victory' ? 'Zwycięstwo' : 'Porażka', simState.outcome === 'victory' ? 'ok' : 'warn'),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            kpiTile('Avg Total Score', simResult.avgTotalScore.toFixed(1), `Raw subtotal: ${bd.rawSubtotal} × ${bd.outcomeMultiplier}`),
            kpiTile(
              'Avg Book Level',
              simResult.avgBookLevel.toFixed(2),
              `Primary avg: ${simResult.avgPrimaryBookLevel.toFixed(2)}`,
            ),
            kpiTile('Common Count Avg', simResult.commonCountAvg.toFixed(2)),
            kpiTile(
              'Special Run Rate %',
              `${(simResult.observedSpecialRunRate * 100).toFixed(1)}%`,
              `Teoretyczna P(spec): ${(simResult.specialChance * 100).toFixed(1)}%`,
            ),
            kpiTile('Special Count Avg', simResult.specialCountAvg.toFixed(2)),
            kpiTile(
              'Aktywne Pkt Domen',
              String(bd.activeDomainPointsTotal ?? 0),
              `Akcje: ${bd.actionScore} • Kamienie: ${bd.milestoneBonus} • Esencja: ${bd.remainingResourceScore} • Rezonans: ${bd.consumedResonanceBonus}`,
            ),
          ),
        ),
      );

      // 2. Wykres słupkowy SVG prawdopodobieństw domen + tabela porównawcza
      const allCompiledDomains = compiled.registries.domains.getAll();
      const bars: SvgBarItem[] = allCompiledDomains.map((dom) => {
        const prob = bd.domainProbabilities[dom.id] ?? 0;
        return {
          label: dom.name.slice(0, 10),
          value: Number((prob * 100).toFixed(1)),
          color: normalizeCssHexColor(dom.colorHex),
        };
      });

      const barChartBox = el('div');
      if (bars.length > 0) {
        renderSvgBarChart(barChartBox, {
          height: 185,
          bars,
          yUnit: '%',
        });
      } else {
        barChartBox.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak domen do wyświetlenia na wykresie.' }),
        );
      }

      const domainRows = allCompiledDomains.map((dom) => {
        const probPct = ((bd.domainProbabilities[dom.id] ?? 0) * 100).toFixed(1);
        const obsPct = ((simResult.domainDistribution[dom.id] ?? 0) * 100).toFixed(1);
        const effScore = (bd.effectiveDomainScores[dom.id] ?? 0).toFixed(1);
        return el(
          'tr',
          undefined,
          el(
            'td',
            undefined,
            el('span', {
              style: {
                display: 'inline-block',
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                backgroundColor: normalizeCssHexColor(dom.colorHex),
                marginRight: '6px',
              },
            }),
            dom.name,
          ),
          el('td', { text: effScore }),
          el('td', { text: `${probPct}%` }),
          el('td', { text: `${obsPct}%` }),
        );
      });

      resultsHost.appendChild(
        sectionCard(
          'Rozkład Prawdopodobieństw Domen (domainProbabilities & Monte Carlo)',
          null,
          barChartBox,
          allCompiledDomains.length > 0
            ? el(
                'div',
                { className: 'dev-table-wrap' },
                el(
                  'table',
                  { className: 'dev-table' },
                  el(
                    'thead',
                    undefined,
                    el(
                      'tr',
                      undefined,
                      el('th', { text: 'Domena' }),
                      el('th', { text: 'Efektywny wynik (aktywne + echo)' }),
                      el('th', { text: 'Prawdopodobieństwo (%)' }),
                      el('th', { text: 'Zaobserwowano w MC (%)' }),
                    ),
                  ),
                  el('tbody', undefined, ...domainRows),
                ),
              )
            : null,
        ),
      );

      // 3. Przykładowe wygenerowane książki
      const sampleRows = simResult.sampleBooks.map((book) => {
        const rInfo = rarityBadgeInfo(book);
        const traitsText =
          book.traits.length > 0
            ? book.traits
                .map((t) => {
                  const dName = compiled.registries.domains.tryGet(t.domainId)?.name ?? t.domainId;
                  return `${dName} (${toRomanLevel(t.level)})`;
                })
                .join(', ')
            : '— (zwykła)';

        return el(
          'tr',
          undefined,
          el('td', undefined, el('strong', { text: book.title })),
          el('td', undefined, badge(`${book.level} (${toRomanLevel(book.level)})`, 'accent')),
          el('td', undefined, badge(rInfo.label, rInfo.variant)),
          el('td', { text: traitsText }),
          el('td', { text: `${book.powerScore} pwr` }),
          el('td', { text: `${book.baseValue} g` }),
        );
      });

      resultsHost.appendChild(
        sectionCard(
          `Przykładowy Zestaw Wyśnionych Ksiąg (${simResult.sampleBooks.length})`,
          badge(
            simResult.observedSpecialRunRate > 0
              ? 'Próbka z księgą domenową'
              : 'Próbka bazowa',
            simResult.observedSpecialRunRate > 0 ? 'ok' : 'default',
          ),
          el(
            'div',
            { className: 'dev-table-wrap' },
            el(
              'table',
              { className: 'dev-table' },
              el(
                'thead',
                undefined,
                el(
                  'tr',
                  undefined,
                  el('th', { text: 'Tytuł' }),
                  el('th', { text: 'Poziom' }),
                  el('th', { text: 'Rzadkość' }),
                  el('th', { text: 'Cechy domenowe' }),
                  el('th', { text: 'Power' }),
                  el('th', { text: 'Cena' }),
                ),
              ),
              el('tbody', undefined, ...sampleRows),
            ),
          ),
        ),
      );
    };

    // Panel sterowania parametrami symulacji
    const outcomeOptions: readonly SelectOption<RunOutcome>[] = [
      { value: 'victory', label: 'Zwycięstwo (victory)' },
      { value: 'defeat', label: 'Porażka (defeat)' },
    ];

    const classOptions: SelectOption<string>[] =
      classEntries.length > 0
        ? classEntries.map((c) => ({ value: c.id, label: `${c.name} (${c.id})` }))
        : [{ value: 'class:vanguard', label: 'Domyślna (class:vanguard)' }];

    const seedInput = createSimNumberInput(
      simState.seed,
      (val) => {
        simState.seed = Math.round(val);
        runSimulationAndRender();
      },
      { min: 1, step: 1 },
    );

    controlsHost.appendChild(
      sectionCard(
        'Parametry Przebiegu Snu & Symulacji Monte Carlo',
        el(
          'div',
          { className: 'dev-row' },
          btn(
            'Losuj Seed',
            () => {
              simState.seed = Math.floor(Math.random() * 90000) + 1000;
              seedInput.value = String(simState.seed);
              runSimulationAndRender();
            },
            { size: 'sm' },
          ),
          btn('Uruchom Symulację', runSimulationAndRender, { size: 'sm', variant: 'primary' }),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Wynik wyprawy (outcome)',
            selectInput(simState.outcome, outcomeOptions, (val) => {
              simState.outcome = val;
              runSimulationAndRender();
            }),
          ),
          fieldRow(
            'Klasa bohatera (dla hooków)',
            selectInput(simState.heroClassId || (classOptions[0]?.value ?? ''), classOptions, (val) => {
              simState.heroClassId = val;
              runSimulationAndRender();
            }),
          ),
          fieldRow('Seed symulacji', seedInput),
          fieldRow(
            'Oczyszczone areny (arenasCleared)',
            createSimNumberInput(
              simState.arenasCleared,
              (val) => {
                simState.arenasCleared = Math.round(val);
                runSimulationAndRender();
              },
              { min: 0, max: 30, step: 1 },
            ),
          ),
          fieldRow(
            'Wszystkie areny (totalArenas)',
            createSimNumberInput(
              simState.totalArenas,
              (val) => {
                simState.totalArenas = Math.round(val);
                runSimulationAndRender();
              },
              { min: 1, max: 30, step: 1 },
            ),
          ),
          fieldRow(
            'Pokonani bossowie (count)',
            createSimNumberInput(
              simState.bossesDefeatedCount,
              (val) => {
                simState.bossesDefeatedCount = Math.round(val);
                runSimulationAndRender();
              },
              { min: 0, max: 10, step: 1 },
            ),
          ),
          fieldRow(
            'Poziom startowy bohatera',
            createSimNumberInput(
              simState.heroStartingLevel,
              (val) => {
                simState.heroStartingLevel = Math.round(val);
                runSimulationAndRender();
              },
              { min: 1, max: 50, step: 1 },
            ),
          ),
          fieldRow(
            'Poziom końcowy bohatera',
            createSimNumberInput(
              simState.heroEndingLevel,
              (val) => {
                simState.heroEndingLevel = Math.round(val);
                runSimulationAndRender();
              },
              { min: 1, max: 50, step: 1 },
            ),
          ),
          fieldRow(
            'Liczba tur (turnsElapsed)',
            createSimNumberInput(
              simState.turnsElapsed,
              (val) => {
                simState.turnsElapsed = Math.round(val);
                runSimulationAndRender();
              },
              { min: 1, max: 500, step: 1 },
            ),
          ),
          fieldRow(
            'Punkty z akcji (actionScoreTotal)',
            createSimNumberInput(
              simState.actionScoreTotal,
              (val) => {
                simState.actionScoreTotal = val;
                runSimulationAndRender();
              },
              { min: 0, step: 25 },
            ),
          ),
          fieldRow(
            'Pozostała Esencja Snu',
            createSimNumberInput(
              simState.remainingEssence,
              (val) => {
                simState.remainingEssence = val;
                runSimulationAndRender();
              },
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            'Liczba iteracji Monte Carlo (20..500)',
            createSimRangeWithNumber(
              simState.iterations,
              (val) => {
                simState.iterations = Math.max(20, Math.min(500, Math.round(val)));
                runSimulationAndRender();
              },
              { min: 20, max: 500, step: 10 },
            ),
          ),
        ),
      ),
    );

    // Wybór spalonych książek z bookPresets
    const presetListEl = el('div', { className: 'dev-grid-2' });
    if (presets.length === 0) {
      presetListEl.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Brak presetów w libraries/bookPresets.json — dodaj presety książek, aby symulować spalanie tomów.',
        }),
      );
    } else {
      for (const preset of presets) {
        const count = simState.consumedPresetCounts[preset.id] ?? 0;
        const checked = count > 0;

        const rowCard = el('div', { className: 'dev-hook-item' });
        const checkWrap = document.createElement('label');
        checkWrap.className = 'dev-checkbox-label';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = checked;

        const stepperWrap = el('div', { className: 'dev-row' });
        const countBadge = badge(`×${count}`, count > 0 ? 'accent' : 'default');

        const syncStepper = () => {
          const cur = simState.consumedPresetCounts[preset.id] ?? 0;
          box.checked = cur > 0;
          countBadge.textContent = `×${cur}`;
          countBadge.className = cur > 0 ? 'dev-badge dev-badge-accent' : 'dev-badge';
        };

        box.addEventListener('change', () => {
          simState.consumedPresetCounts[preset.id] = box.checked ? 1 : 0;
          syncStepper();
          runSimulationAndRender();
        });

        checkWrap.append(
          box,
          el('span', { text: `${preset.name} [${toRomanLevel(preset.level)}]` }),
        );

        stepperWrap.append(
          btn(
            '−',
            () => {
              const cur = simState.consumedPresetCounts[preset.id] ?? 0;
              simState.consumedPresetCounts[preset.id] = Math.max(0, cur - 1);
              syncStepper();
              runSimulationAndRender();
            },
            { size: 'sm' },
          ),
          countBadge,
          btn(
            '+',
            () => {
              const cur = simState.consumedPresetCounts[preset.id] ?? 0;
              simState.consumedPresetCounts[preset.id] = Math.min(5, cur + 1);
              syncStepper();
              runSimulationAndRender();
            },
            { size: 'sm' },
          ),
        );

        rowCard.append(
          el('div', { className: 'dev-row-between' }, checkWrap, stepperWrap),
          el('div', {
            className: 'dev-field-hint',
            text:
              preset.traits.length > 0
                ? `Cechy: ${preset.traits.map((t) => `${t.domainId}(${toRomanLevel(t.level)})`).join(', ')}`
                : 'Zwykła książka (bez cech domenowych)',
          }),
        );
        presetListEl.appendChild(rowCard);
      }
    }

    controlsHost.appendChild(
      sectionCard('Spalone Książki Wejściowe (z libraries/bookPresets)', null, presetListEl),
    );

    // Suwaki punktów domenowych
    const domainSlidersGrid = el('div', { className: 'dev-grid-2' });
    if (domainEntries.length === 0) {
      domainSlidersGrid.appendChild(
        el('div', { className: 'dev-empty-state', text: 'Brak domen w rejestrze domains.' }),
      );
    } else {
      for (const domEntry of domainEntries) {
        const pts = simState.domainPoints[domEntry.id] ?? 0;
        domainSlidersGrid.appendChild(
          fieldRow(
            `${domEntry.name} (${domEntry.id})`,
            createSimRangeWithNumber(
              pts,
              (val) => {
                simState.domainPoints[domEntry.id] = val;
                runSimulationAndRender();
              },
              { min: 0, max: 500, step: 5 },
            ),
          ),
        );
      }
    }

    controlsHost.appendChild(
      sectionCard('Punkty Aktywności Domen w Śnie (domainPoints)', null, domainSlidersGrid),
    );

    container.append(controlsHost, resultsHost);
    runSimulationAndRender();
  },
};
