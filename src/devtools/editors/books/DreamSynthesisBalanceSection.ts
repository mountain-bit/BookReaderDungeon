import {
  DEFAULT_BALANCE_CONFIG,
  type DreamSynthesisBalanceConfig,
  type TraitRatioBandConfig,
} from '../../../game/core/balance/balanceConfig';
import { scoreRequiredForBookLevel } from '../../../game/core/books/bookSynthesis';
import { MAX_BOOK_LEVEL, toRomanLevel, type BookLevel } from '../../../game/core/shared/types';
import type { GameBalanceConfig } from '../../api/types';
import { renderSvgLineChart } from '../../canvas/svgChart';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  sectionCard,
} from '../../components/devDomHelpers';
import type { BalanceEditorSection } from '../../studio/moduleRegistry';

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

function resolveRatioBand(
  raw: Partial<TraitRatioBandConfig> | undefined,
  def: TraitRatioBandConfig,
): TraitRatioBandConfig {
  return {
    base: raw?.base ?? def.base,
    probSlope: raw?.probSlope ?? def.probSlope,
    jitter: raw?.jitter ?? def.jitter,
    min: raw?.min ?? def.min,
    max: raw?.max ?? def.max,
  };
}

function resolveSynthConfig(raw: Record<string, unknown> | undefined): DreamSynthesisBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.dreamSynthesis;
  if (!raw) return def;
  const r = raw as Partial<DreamSynthesisBalanceConfig>;
  return {
    scoring: {
      minDreamScore: r.scoring?.minDreamScore ?? def.scoring.minDreamScore,
      victoryScoreMultiplier:
        r.scoring?.victoryScoreMultiplier ?? def.scoring.victoryScoreMultiplier,
      defeatScoreMultiplier: r.scoring?.defeatScoreMultiplier ?? def.scoring.defeatScoreMultiplier,
      dreamEssenceScoreRate: r.scoring?.dreamEssenceScoreRate ?? def.scoring.dreamEssenceScoreRate,
      levelGainScoreBonus: r.scoring?.levelGainScoreBonus ?? def.scoring.levelGainScoreBonus,
      bossDefeatedScoreBonus:
        r.scoring?.bossDefeatedScoreBonus ?? def.scoring.bossDefeatedScoreBonus,
      fullClearBonus: r.scoring?.fullClearBonus ?? def.scoring.fullClearBonus,
      resourceDomainWeight: r.scoring?.resourceDomainWeight ?? def.scoring.resourceDomainWeight,
      consumedResonanceRate: r.scoring?.consumedResonanceRate ?? def.scoring.consumedResonanceRate,
      echoBudgetMin: r.scoring?.echoBudgetMin ?? def.scoring.echoBudgetMin,
      echoBudgetActiveRate: r.scoring?.echoBudgetActiveRate ?? def.scoring.echoBudgetActiveRate,
      echoFallbackMultiplier:
        r.scoring?.echoFallbackMultiplier ?? def.scoring.echoFallbackMultiplier,
    },
    levelThresholds: {
      formulaCoefficient:
        r.levelThresholds?.formulaCoefficient ?? def.levelThresholds.formulaCoefficient,
      formulaExponent: r.levelThresholds?.formulaExponent ?? def.levelThresholds.formulaExponent,
      formulaLinear: r.levelThresholds?.formulaLinear ?? def.levelThresholds.formulaLinear,
      ...(r.levelThresholds?.overrideCurve !== undefined
        ? { overrideCurve: r.levelThresholds.overrideCurve }
        : {}),
    },
    progressionCap: {
      victoryLevelStepCap:
        r.progressionCap?.victoryLevelStepCap ?? def.progressionCap.victoryLevelStepCap,
      defeatLevelStepCap:
        r.progressionCap?.defeatLevelStepCap ?? def.progressionCap.defeatLevelStepCap,
      multiBookBonusThreshold:
        r.progressionCap?.multiBookBonusThreshold ?? def.progressionCap.multiBookBonusThreshold,
      multiBookLevelStepBonus:
        r.progressionCap?.multiBookLevelStepBonus ?? def.progressionCap.multiBookLevelStepBonus,
    },
    commonBooks: {
      minCount: r.commonBooks?.minCount ?? def.commonBooks.minCount,
      maxCount: r.commonBooks?.maxCount ?? def.commonBooks.maxCount,
      levelOffsetPerPrimaryLevel:
        r.commonBooks?.levelOffsetPerPrimaryLevel ?? def.commonBooks.levelOffsetPerPrimaryLevel,
      thirdBookScoreThreshold:
        r.commonBooks?.thirdBookScoreThreshold ?? def.commonBooks.thirdBookScoreThreshold,
      thirdBookArenaClearMin:
        r.commonBooks?.thirdBookArenaClearMin ?? def.commonBooks.thirdBookArenaClearMin,
      thirdBookArenaClearScoreMin:
        r.commonBooks?.thirdBookArenaClearScoreMin ?? def.commonBooks.thirdBookArenaClearScoreMin,
      fourthBookScoreThreshold:
        r.commonBooks?.fourthBookScoreThreshold ?? def.commonBooks.fourthBookScoreThreshold,
      fourthBookLevelOffsetMultiplier:
        r.commonBooks?.fourthBookLevelOffsetMultiplier ??
        def.commonBooks.fourthBookLevelOffsetMultiplier,
      fourthBookVictoryScoreThreshold:
        r.commonBooks?.fourthBookVictoryScoreThreshold ??
        def.commonBooks.fourthBookVictoryScoreThreshold,
      fifthBookScoreThreshold:
        r.commonBooks?.fifthBookScoreThreshold ?? def.commonBooks.fifthBookScoreThreshold,
      fifthBookLevelOffsetMultiplier:
        r.commonBooks?.fifthBookLevelOffsetMultiplier ??
        def.commonBooks.fifthBookLevelOffsetMultiplier,
      fifthBookMinArenasCleared:
        r.commonBooks?.fifthBookMinArenasCleared ?? def.commonBooks.fifthBookMinArenasCleared,
      secondBookVictoryMaxDrop:
        r.commonBooks?.secondBookVictoryMaxDrop ?? def.commonBooks.secondBookVictoryMaxDrop,
      secondBookDefeatDrop:
        r.commonBooks?.secondBookDefeatDrop ?? def.commonBooks.secondBookDefeatDrop,
      extraBookRandomDropChance:
        r.commonBooks?.extraBookRandomDropChance ?? def.commonBooks.extraBookRandomDropChance,
      extraBookRandomDropAmount:
        r.commonBooks?.extraBookRandomDropAmount ?? def.commonBooks.extraBookRandomDropAmount,
    },
    specialBooks: {
      maxPerDream: r.specialBooks?.maxPerDream ?? def.specialBooks.maxPerDream,
      minActiveDomainPoints:
        r.specialBooks?.minActiveDomainPoints ?? def.specialBooks.minActiveDomainPoints,
      baseChance: r.specialBooks?.baseChance ?? def.specialBooks.baseChance,
      activityScaleDivisor:
        r.specialBooks?.activityScaleDivisor ?? def.specialBooks.activityScaleDivisor,
      maxActivityBonus: r.specialBooks?.maxActivityBonus ?? def.specialBooks.maxActivityBonus,
      concentrationThreshold:
        r.specialBooks?.concentrationThreshold ?? def.specialBooks.concentrationThreshold,
      concentrationSlope:
        r.specialBooks?.concentrationSlope ?? def.specialBooks.concentrationSlope,
      bossDefeatedBonus: r.specialBooks?.bossDefeatedBonus ?? def.specialBooks.bossDefeatedBonus,
      victoryBonus: r.specialBooks?.victoryBonus ?? def.specialBooks.victoryBonus,
      consumedSpecialBonusEach:
        r.specialBooks?.consumedSpecialBonusEach ?? def.specialBooks.consumedSpecialBonusEach,
      maxConsumedSpecialBonus:
        r.specialBooks?.maxConsumedSpecialBonus ?? def.specialBooks.maxConsumedSpecialBonus,
      maxFirstSpecialChance:
        r.specialBooks?.maxFirstSpecialChance ?? def.specialBooks.maxFirstSpecialChance,
      secondSpecialMinScore:
        r.specialBooks?.secondSpecialMinScore ?? def.specialBooks.secondSpecialMinScore,
      secondSpecialMinSecondDomainPts:
        r.specialBooks?.secondSpecialMinSecondDomainPts ??
        def.specialBooks.secondSpecialMinSecondDomainPts,
      secondSpecialChanceScoreOffset:
        r.specialBooks?.secondSpecialChanceScoreOffset ??
        def.specialBooks.secondSpecialChanceScoreOffset,
      secondSpecialChanceDivisor:
        r.specialBooks?.secondSpecialChanceDivisor ?? def.specialBooks.secondSpecialChanceDivisor,
      secondSpecialChanceMin:
        r.specialBooks?.secondSpecialChanceMin ?? def.specialBooks.secondSpecialChanceMin,
      secondSpecialChanceMax:
        r.specialBooks?.secondSpecialChanceMax ?? def.specialBooks.secondSpecialChanceMax,
      secondSpecialLevelDrop:
        r.specialBooks?.secondSpecialLevelDrop ?? def.specialBooks.secondSpecialLevelDrop,
    },
    traitDistribution: {
      lowTierMaxBookLevel:
        r.traitDistribution?.lowTierMaxBookLevel ?? def.traitDistribution.lowTierMaxBookLevel,
      lowTierOneTraitChance:
        r.traitDistribution?.lowTierOneTraitChance ?? def.traitDistribution.lowTierOneTraitChance,
      midTierMaxBookLevel:
        r.traitDistribution?.midTierMaxBookLevel ?? def.traitDistribution.midTierMaxBookLevel,
      midTierOneTraitChance:
        r.traitDistribution?.midTierOneTraitChance ?? def.traitDistribution.midTierOneTraitChance,
      midTierTwoTraitsCumulativeChance:
        r.traitDistribution?.midTierTwoTraitsCumulativeChance ??
        def.traitDistribution.midTierTwoTraitsCumulativeChance,
      highTierOneTraitChance:
        r.traitDistribution?.highTierOneTraitChance ?? def.traitDistribution.highTierOneTraitChance,
      highTierTwoTraitsCumulativeChance:
        r.traitDistribution?.highTierTwoTraitsCumulativeChance ??
        def.traitDistribution.highTierTwoTraitsCumulativeChance,
      primaryFirstTraitWeightExponent:
        r.traitDistribution?.primaryFirstTraitWeightExponent ??
        def.traitDistribution.primaryFirstTraitWeightExponent,
      traitLevelRatios: {
        slot0: resolveRatioBand(
          r.traitDistribution?.traitLevelRatios?.slot0,
          def.traitDistribution.traitLevelRatios.slot0,
        ),
        slot1: resolveRatioBand(
          r.traitDistribution?.traitLevelRatios?.slot1,
          def.traitDistribution.traitLevelRatios.slot1,
        ),
        slot2: resolveRatioBand(
          r.traitDistribution?.traitLevelRatios?.slot2,
          def.traitDistribution.traitLevelRatios.slot2,
        ),
      },
    },
  };
}

/**
 * Sekcja edycji balansu syntezy snu (`balance.dreamSynthesis`) z detektorem arbitrażu K-14 i wykresem progów I–XX.
 */
export const DreamSynthesisBalanceSection: BalanceEditorSection = {
  sectionId: 'dreamSynthesis',
  title: 'Synteza & Punktacja Snu',
  description:
    'Przeliczniki wyniku snu, strażnik anty-arbitrażu K-14, krzywa progów poziomów I–XX oraz losowanie ksiąg domenowych.',

  renderSection(container, balance, ctx, onChange) {
    const synth = resolveSynthConfig(balance.dreamSynthesis);
    const baselineRaw = ctx.store.getState().baselineBalance?.dreamSynthesis;
    const baselineSynth = baselineRaw ? resolveSynthConfig(baselineRaw) : undefined;

    const emitSynth = (nextSynth: DreamSynthesisBalanceConfig, coalesceKey?: string) => {
      const nextBalance: GameBalanceConfig = {
        ...balance,
        dreamSynthesis: nextSynth as unknown as Record<string, unknown>,
      };
      onChange(nextBalance, coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Live K-14 Arbitrage Detector
    const draftItems = ctx.store.getState().draftPack.registries.items ?? [];
    const essenceRate = synth.scoring.dreamEssenceScoreRate;

    interface ArbitrageRow {
      readonly id: string;
      readonly name: string;
      readonly tradeValue: number;
      readonly dreamScoreValue: number;
      readonly essenceEquivalent: number;
      readonly maxSafeRate: number;
      readonly violated: boolean;
    }

    const rows: ArbitrageRow[] = draftItems.map((entry) => {
      const r = entry as Record<string, unknown>;
      const tradeValue = typeof r.tradeValue === 'number' ? r.tradeValue : 0;
      const dreamScoreValue = typeof r.dreamScoreValue === 'number' ? r.dreamScoreValue : 0;
      const essenceEquivalent = Number((tradeValue * essenceRate).toFixed(2));
      const maxSafeRate = tradeValue > 0 ? dreamScoreValue / tradeValue : Infinity;
      return {
        id: entry.id,
        name: entry.name || entry.id,
        tradeValue,
        dreamScoreValue,
        essenceEquivalent,
        maxSafeRate,
        violated: essenceEquivalent > dreamScoreValue,
      };
    });

    rows.sort((a, b) => Number(b.violated) - Number(a.violated) || a.id.localeCompare(b.id));
    const violatedRows = rows.filter((r) => r.violated);
    const globalMaxSafeRate = rows.reduce(
      (minRate, r) => (Number.isFinite(r.maxSafeRate) ? Math.min(minRate, r.maxSafeRate) : minRate),
      Infinity,
    );

    const k14StatusBadge =
      violatedRows.length === 0
        ? badge('OK — Brak arbitrażu K-14', 'ok')
        : badge(`NARUSZENIE K-14 (${violatedRows.length} przedm.)`, 'error');

    const k14Hint = el('div', {
      className: 'dev-field-hint',
      text:
        `Niezmiennik K-14: tradeValue × dreamEssenceScoreRate (${essenceRate}) <= dreamScoreValue. ` +
        (Number.isFinite(globalMaxSafeRate)
          ? `Maksymalny bezpieczny przelicznik dla obecnych zasobów: ${globalMaxSafeRate.toFixed(3)}.`
          : 'Brak zasobów z dodatnim tradeValue.'),
    });

    const k14Children: HTMLElement[] = [k14Hint];
    if (rows.length > 0) {
      const tableBodyRows = rows.map((row) =>
        el(
          'tr',
          {
            style: row.violated
              ? { backgroundColor: 'rgba(248, 113, 113, 0.14)' }
              : undefined,
          },
          el('td', undefined, el('code', { text: row.id })),
          el('td', { text: row.name }),
          el('td', { text: String(row.tradeValue) }),
          el('td', { text: row.essenceEquivalent.toFixed(2) }),
          el('td', { text: String(row.dreamScoreValue) }),
          el(
            'td',
            undefined,
            row.violated
              ? badge(`+${(row.essenceEquivalent - row.dreamScoreValue).toFixed(2)}!`, 'error')
              : badge('OK', 'ok'),
          ),
          el(
            'td',
            undefined,
            btn('Edytuj', () => ctx.jumpToEntry('items', row.id), { size: 'sm', variant: 'ghost' }),
          ),
        ),
      );

      k14Children.push(
        el(
          'div',
          { className: 'dev-table-wrap', style: { maxHeight: '220px', overflowY: 'auto' } },
          el(
            'table',
            { className: 'dev-table' },
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'ID' }),
                el('th', { text: 'Zasób' }),
                el('th', { text: 'tradeValue' }),
                el('th', { text: 'trade × rate' }),
                el('th', { text: 'dreamScore' }),
                el('th', { text: 'K-14' }),
                el('th', { text: '' }),
              ),
            ),
            el('tbody', undefined, ...tableBodyRows),
          ),
        ),
      );
    } else {
      k14Children.push(
        el('div', {
          className: 'dev-empty-state',
          text: 'Brak przedmiotów w rejestrze items — nie można sprawdzić K-14.',
        }),
      );
    }

    container.appendChild(
      sectionCard('Strażnik K-14: Detektor Arbitrażu Esencji (live)', k14StatusBadge, ...k14Children),
    );

    // 2. Punktacja snu (scoring)
    const sc = synth.scoring;
    const updateScoring = (patch: Partial<DreamSynthesisBalanceConfig['scoring']>, ck?: string) => {
      emitSynth({ ...synth, scoring: { ...sc, ...patch } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Punktacja Snu & Echo Domen (scoring)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Minimalny wynik (minDreamScore)',
            committedNumberInput(
              sc.minDreamScore,
              (minDreamScore) => updateScoring({ minDreamScore }, 'synth.minScore'),
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            'Mnożnik zwycięstwa (victoryScoreMultiplier)',
            committedNumberInput(
              sc.victoryScoreMultiplier,
              (victoryScoreMultiplier) => updateScoring({ victoryScoreMultiplier }, 'synth.vicMult'),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Mnożnik porażki (defeatScoreMultiplier)',
            committedNumberInput(
              sc.defeatScoreMultiplier,
              (defeatScoreMultiplier) => updateScoring({ defeatScoreMultiplier }, 'synth.defMult'),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Przelicznik esencji (dreamEssenceScoreRate)',
            committedNumberInput(
              sc.dreamEssenceScoreRate,
              (dreamEssenceScoreRate) => updateScoring({ dreamEssenceScoreRate }, 'synth.essRate'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus za awans poz. (levelGainScoreBonus)',
            committedNumberInput(
              sc.levelGainScoreBonus,
              (levelGainScoreBonus) => updateScoring({ levelGainScoreBonus }, 'synth.lvlGain'),
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            'Bonus za bossa (bossDefeatedScoreBonus)',
            committedNumberInput(
              sc.bossDefeatedScoreBonus,
              (bossDefeatedScoreBonus) => updateScoring({ bossDefeatedScoreBonus }, 'synth.bossBonus'),
              { min: 0, step: 10 },
            ),
          ),
          fieldRow(
            'Bonus za pełne przejście (fullClearBonus)',
            committedNumberInput(
              sc.fullClearBonus,
              (fullClearBonus) => updateScoring({ fullClearBonus }, 'synth.fullClear'),
              { min: 0, step: 10 },
            ),
          ),
          fieldRow(
            'Waga domen z zasobów (resourceDomainWeight)',
            committedNumberInput(
              sc.resourceDomainWeight,
              (resourceDomainWeight) => updateScoring({ resourceDomainWeight }, 'synth.resWeight'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Rezonans spalonych ksiąg (consumedResonanceRate)',
            committedNumberInput(
              sc.consumedResonanceRate,
              (consumedResonanceRate) => updateScoring({ consumedResonanceRate }, 'synth.resRate'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Min budżet echa (echoBudgetMin)',
            committedNumberInput(
              sc.echoBudgetMin,
              (echoBudgetMin) => updateScoring({ echoBudgetMin }, 'synth.echoMin'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Współczynnik echa aktywności (echoBudgetActiveRate)',
            committedNumberInput(
              sc.echoBudgetActiveRate,
              (echoBudgetActiveRate) => updateScoring({ echoBudgetActiveRate }, 'synth.echoRate'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Mnożnik echa bez aktywności (echoFallbackMultiplier)',
            committedNumberInput(
              sc.echoFallbackMultiplier,
              (echoFallbackMultiplier) => updateScoring({ echoFallbackMultiplier }, 'synth.echoFall'),
              { min: 0, step: 5 },
            ),
          ),
        ),
      ),
    );

    // 3. Progi Poziomów Książek I–XX (levelThresholds) + Wykres SVG
    const lt = synth.levelThresholds;
    const levels = Array.from({ length: MAX_BOOK_LEVEL }, (_, i) => (i + 1) as BookLevel);
    const xLabels = levels.map((lvl) => toRomanLevel(lvl));
    const draftThresholds = levels.map((lvl) => scoreRequiredForBookLevel(lvl, synth));
    const baselineThresholds = baselineSynth
      ? levels.map((lvl) => scoreRequiredForBookLevel(lvl, baselineSynth))
      : undefined;

    const thresholdChartBox = el('div');
    renderSvgLineChart(thresholdChartBox, {
      height: 195,
      xLabels,
      yUnit: 'pkt',
      series: [
        { id: 'draft', label: 'Wymagany wynik (Draft)', color: '#38bdf8', values: draftThresholds },
        ...(baselineThresholds
          ? [
              {
                id: 'baseline',
                label: 'Baseline',
                color: '#94a3b8',
                values: baselineThresholds,
                dashed: true,
              },
            ]
          : []),
      ],
    });

    const thresholdCells = levels.map((lvl, idx) =>
      el(
        'tr',
        undefined,
        el('td', undefined, badge(`${lvl} (${toRomanLevel(lvl)})`, 'accent')),
        el('td', { text: String(draftThresholds[idx] ?? 0) }),
        el('td', { text: baselineThresholds ? String(baselineThresholds[idx] ?? 0) : '—' }),
      ),
    );

    const updateThresholds = (
      patch: Partial<DreamSynthesisBalanceConfig['levelThresholds']>,
      ck?: string,
    ) => {
      emitSynth({ ...synth, levelThresholds: { ...lt, ...patch } }, ck);
    };

    const thresholdsCard = sectionCard(
      'Progi Wyniku Snu dla Poziomów I–XX (levelThresholds)',
      lt.overrideCurve
        ? badge(`Tryb: overrideCurve (${lt.overrideCurve.kind})`, 'warn')
        : badge('Tryb: Formuła potęgowa', 'accent'),
      el(
        'div',
        { className: 'dev-grid-3' },
        fieldRow(
          'Współczynnik (formulaCoefficient)',
          committedNumberInput(
            lt.formulaCoefficient,
            (formulaCoefficient) => updateThresholds({ formulaCoefficient }, 'synth.lt.coeff'),
            { min: 0, step: 1 },
          ),
        ),
        fieldRow(
          'Wykładnik (formulaExponent)',
          committedNumberInput(
            lt.formulaExponent,
            (formulaExponent) => updateThresholds({ formulaExponent }, 'synth.lt.exp'),
            { min: 0.1, step: 0.02 },
          ),
        ),
        fieldRow(
          'Składnik liniowy (formulaLinear)',
          committedNumberInput(
            lt.formulaLinear,
            (formulaLinear) => updateThresholds({ formulaLinear }, 'synth.lt.lin'),
            { min: 0, step: 1 },
          ),
        ),
      ),
      checkboxInput(
        Boolean(lt.overrideCurve),
        'Nadpisz formułę własną krzywą NumericCurveSpec (overrideCurve)',
        (enabled) => {
          if (enabled) {
            updateThresholds({
              overrideCurve: {
                kind: 'table',
                valuesByLevel: draftThresholds,
                overflowPerLevel: 250,
              },
            });
          } else {
            const { overrideCurve: _removed, ...restLt } = lt;
            emitSynth({ ...synth, levelThresholds: restLt });
          }
        },
      ),
    );

    if (lt.overrideCurve) {
      thresholdsCard.appendChild(
        ctx.renderCurveEditor(
          'levelThresholds.overrideCurve',
          lt.overrideCurve,
          (overrideCurve, ck) => updateThresholds({ overrideCurve }, ck),
          baselineSynth?.levelThresholds.overrideCurve,
        ),
      );
    }

    thresholdsCard.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        thresholdChartBox,
        el(
          'div',
          { className: 'dev-table-wrap', style: { maxHeight: '225px', overflowY: 'auto' } },
          el(
            'table',
            { className: 'dev-table' },
            el(
              'thead',
              undefined,
              el('tr', undefined, el('th', { text: 'Poziom' }), el('th', { text: 'Wymagany wynik' }), el('th', { text: 'Baseline' })),
            ),
            el('tbody', undefined, ...thresholdCells),
          ),
        ),
      ),
    );
    container.appendChild(thresholdsCard);

    // 4. Cap progresji & Progi liczby zwykłych książek
    const pc = synth.progressionCap;
    const updateCap = (
      patch: Partial<DreamSynthesisBalanceConfig['progressionCap']>,
      ck?: string,
    ) => {
      emitSynth({ ...synth, progressionCap: { ...pc, ...patch } }, ck);
    };

    const cb = synth.commonBooks;
    const updateCommonBooks = (
      patch: Partial<DreamSynthesisBalanceConfig['commonBooks']>,
      ck?: string,
    ) => {
      emitSynth({ ...synth, commonBooks: { ...cb, ...patch } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Cap Progresji Poziomu & Liczba Zwykłych Książek (progressionCap / commonBooks)',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Cap awansu przy zwycięstwie (victoryLevelStepCap)',
            committedNumberInput(
              pc.victoryLevelStepCap,
              (v) => updateCap({ victoryLevelStepCap: Math.round(v) }, 'synth.cap.vic'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Cap awansu przy porażce (defeatLevelStepCap)',
            committedNumberInput(
              pc.defeatLevelStepCap,
              (v) => updateCap({ defeatLevelStepCap: Math.round(v) }, 'synth.cap.def'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Próg liczby ksiąg dla bonusu (multiBookBonusThreshold)',
            committedNumberInput(
              pc.multiBookBonusThreshold,
              (v) => updateCap({ multiBookBonusThreshold: Math.round(v) }, 'synth.cap.mbt'),
              { min: 1, step: 1 },
            ),
          ),
          fieldRow(
            'Bonus poziomu za wiele ksiąg (multiBookLevelStepBonus)',
            committedNumberInput(
              pc.multiBookLevelStepBonus,
              (v) => updateCap({ multiBookLevelStepBonus: Math.round(v) }, 'synth.cap.mbb'),
              { min: 0, step: 1 },
            ),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Min zwykłych ksiąg (minCount)',
            committedNumberInput(
              cb.minCount,
              (v) => updateCommonBooks({ minCount: Math.round(v) }, 'synth.cb.min'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Max zwykłych ksiąg (maxCount)',
            committedNumberInput(
              cb.maxCount,
              (v) => updateCommonBooks({ maxCount: Math.round(v) }, 'synth.cb.max'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Offset wyniku / poziom główny',
            committedNumberInput(
              cb.levelOffsetPerPrimaryLevel,
              (levelOffsetPerPrimaryLevel) =>
                updateCommonBooks({ levelOffsetPerPrimaryLevel }, 'synth.cb.offset'),
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            'Próg 3. księgi (thirdBookScoreThreshold)',
            committedNumberInput(
              cb.thirdBookScoreThreshold,
              (thirdBookScoreThreshold) =>
                updateCommonBooks({ thirdBookScoreThreshold }, 'synth.cb.3score'),
              { min: 0, step: 10 },
            ),
          ),
          fieldRow(
            'Próg aren dla 3. księgi (thirdBookArenaClearMin)',
            committedNumberInput(
              cb.thirdBookArenaClearMin,
              (v) => updateCommonBooks({ thirdBookArenaClearMin: Math.round(v) }, 'synth.cb.3arena'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Min wynik przy arenach 3. księgi',
            committedNumberInput(
              cb.thirdBookArenaClearScoreMin,
              (thirdBookArenaClearScoreMin) =>
                updateCommonBooks({ thirdBookArenaClearScoreMin }, 'synth.cb.3ascore'),
              { min: 0, step: 10 },
            ),
          ),
          fieldRow(
            'Próg 4. księgi (fourthBookScoreThreshold)',
            committedNumberInput(
              cb.fourthBookScoreThreshold,
              (fourthBookScoreThreshold) =>
                updateCommonBooks({ fourthBookScoreThreshold }, 'synth.cb.4score'),
              { min: 0, step: 20 },
            ),
          ),
          fieldRow(
            'Mnożnik offsetu 4. księgi',
            committedNumberInput(
              cb.fourthBookLevelOffsetMultiplier,
              (fourthBookLevelOffsetMultiplier) =>
                updateCommonBooks({ fourthBookLevelOffsetMultiplier }, 'synth.cb.4mult'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'Próg 4. księgi przy wygranej',
            committedNumberInput(
              cb.fourthBookVictoryScoreThreshold,
              (fourthBookVictoryScoreThreshold) =>
                updateCommonBooks({ fourthBookVictoryScoreThreshold }, 'synth.cb.4vscore'),
              { min: 0, step: 20 },
            ),
          ),
          fieldRow(
            'Próg 5. księgi (fifthBookScoreThreshold)',
            committedNumberInput(
              cb.fifthBookScoreThreshold,
              (fifthBookScoreThreshold) =>
                updateCommonBooks({ fifthBookScoreThreshold }, 'synth.cb.5score'),
              { min: 0, step: 25 },
            ),
          ),
          fieldRow(
            'Mnożnik offsetu 5. księgi',
            committedNumberInput(
              cb.fifthBookLevelOffsetMultiplier,
              (fifthBookLevelOffsetMultiplier) =>
                updateCommonBooks({ fifthBookLevelOffsetMultiplier }, 'synth.cb.5mult'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'Min aren dla 5. księgi (fifthBookMinArenasCleared)',
            committedNumberInput(
              cb.fifthBookMinArenasCleared,
              (v) => updateCommonBooks({ fifthBookMinArenasCleared: Math.round(v) }, 'synth.cb.5arena'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Max spadek poz. 2. księgi (wygrana)',
            committedNumberInput(
              cb.secondBookVictoryMaxDrop,
              (v) => updateCommonBooks({ secondBookVictoryMaxDrop: Math.round(v) }, 'synth.cb.2vd'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Spadek poz. 2. księgi (porażka)',
            committedNumberInput(
              cb.secondBookDefeatDrop,
              (v) => updateCommonBooks({ secondBookDefeatDrop: Math.round(v) }, 'synth.cb.2dd'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'Szansa dodatkowego spadku (extraBookRandomDropChance)',
            committedNumberInput(
              cb.extraBookRandomDropChance,
              (extraBookRandomDropChance) =>
                updateCommonBooks({ extraBookRandomDropChance }, 'synth.cb.rdc'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Dodatkowy spadek poz. (extraBookRandomDropAmount)',
            committedNumberInput(
              cb.extraBookRandomDropAmount,
              (v) => updateCommonBooks({ extraBookRandomDropAmount: Math.round(v) }, 'synth.cb.rda'),
              { min: 0, step: 1 },
            ),
          ),
        ),
      ),
    );

    // 5. Rzadkie Książki Domenowe (specialBooks)
    const sb = synth.specialBooks;
    const updateSpecial = (
      patch: Partial<DreamSynthesisBalanceConfig['specialBooks']>,
      ck?: string,
    ) => {
      emitSynth({ ...synth, specialBooks: { ...sb, ...patch } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Szanse i Limity Ksiąg Domenowych (specialBooks)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Max na sen (maxPerDream)',
            committedNumberInput(
              sb.maxPerDream,
              (v) => updateSpecial({ maxPerDream: Math.round(v) }, 'synth.sb.max'),
              { min: 0, max: 5, step: 1 },
            ),
          ),
          fieldRow(
            'Min aktywnych pkt domen (minActiveDomainPoints)',
            committedNumberInput(
              sb.minActiveDomainPoints,
              (minActiveDomainPoints) => updateSpecial({ minActiveDomainPoints }, 'synth.sb.minPts'),
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            'Bazowa szansa (baseChance)',
            committedNumberInput(
              sb.baseChance,
              (baseChance) => updateSpecial({ baseChance }, 'synth.sb.base'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'Dzielnik skali aktywności (activityScaleDivisor)',
            committedNumberInput(
              sb.activityScaleDivisor,
              (activityScaleDivisor) => updateSpecial({ activityScaleDivisor }, 'synth.sb.actDiv'),
              { min: 1, step: 25 },
            ),
          ),
          fieldRow(
            'Max bonus aktywności (maxActivityBonus)',
            committedNumberInput(
              sb.maxActivityBonus,
              (maxActivityBonus) => updateSpecial({ maxActivityBonus }, 'synth.sb.maxAct'),
              { min: 0, max: 1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Próg koncentracji (concentrationThreshold)',
            committedNumberInput(
              sb.concentrationThreshold,
              (concentrationThreshold) =>
                updateSpecial({ concentrationThreshold }, 'synth.sb.concThr'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Nachylenie koncentracji (concentrationSlope)',
            committedNumberInput(
              sb.concentrationSlope,
              (concentrationSlope) => updateSpecial({ concentrationSlope }, 'synth.sb.concSlope'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Bonus za bossa (bossDefeatedBonus)',
            committedNumberInput(
              sb.bossDefeatedBonus,
              (bossDefeatedBonus) => updateSpecial({ bossDefeatedBonus }, 'synth.sb.boss'),
              { min: 0, max: 1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Bonus za zwycięstwo (victoryBonus)',
            committedNumberInput(
              sb.victoryBonus,
              (victoryBonus) => updateSpecial({ victoryBonus }, 'synth.sb.vic'),
              { min: 0, max: 1, step: 0.02 },
            ),
          ),
          fieldRow(
            'Bonus za spaloną spec. (consumedSpecialBonusEach)',
            committedNumberInput(
              sb.consumedSpecialBonusEach,
              (consumedSpecialBonusEach) =>
                updateSpecial({ consumedSpecialBonusEach }, 'synth.sb.conEach'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'Max bonus spalonych spec. (maxConsumedSpecialBonus)',
            committedNumberInput(
              sb.maxConsumedSpecialBonus,
              (maxConsumedSpecialBonus) =>
                updateSpecial({ maxConsumedSpecialBonus }, 'synth.sb.conMax'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'Cap 1. szansy (maxFirstSpecialChance)',
            committedNumberInput(
              sb.maxFirstSpecialChance,
              (maxFirstSpecialChance) => updateSpecial({ maxFirstSpecialChance }, 'synth.sb.cap1'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            '2. spec: Min wynik (secondSpecialMinScore)',
            committedNumberInput(
              sb.secondSpecialMinScore,
              (secondSpecialMinScore) => updateSpecial({ secondSpecialMinScore }, 'synth.sb.2minScore'),
              { min: 0, step: 50 },
            ),
          ),
          fieldRow(
            '2. spec: Min pkt 2. domeny',
            committedNumberInput(
              sb.secondSpecialMinSecondDomainPts,
              (secondSpecialMinSecondDomainPts) =>
                updateSpecial({ secondSpecialMinSecondDomainPts }, 'synth.sb.2minDom'),
              { min: 0, step: 5 },
            ),
          ),
          fieldRow(
            '2. spec: Offset wyniku',
            committedNumberInput(
              sb.secondSpecialChanceScoreOffset,
              (secondSpecialChanceScoreOffset) =>
                updateSpecial({ secondSpecialChanceScoreOffset }, 'synth.sb.2off'),
              { min: 0, step: 50 },
            ),
          ),
          fieldRow(
            '2. spec: Dzielnik szansy',
            committedNumberInput(
              sb.secondSpecialChanceDivisor,
              (secondSpecialChanceDivisor) =>
                updateSpecial({ secondSpecialChanceDivisor }, 'synth.sb.2div'),
              { min: 1, step: 100 },
            ),
          ),
          fieldRow(
            '2. spec: Min szansa',
            committedNumberInput(
              sb.secondSpecialChanceMin,
              (secondSpecialChanceMin) => updateSpecial({ secondSpecialChanceMin }, 'synth.sb.2cmin'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            '2. spec: Max szansa',
            committedNumberInput(
              sb.secondSpecialChanceMax,
              (secondSpecialChanceMax) => updateSpecial({ secondSpecialChanceMax }, 'synth.sb.2cmax'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            '2. spec: Spadek poziomu (secondSpecialLevelDrop)',
            committedNumberInput(
              sb.secondSpecialLevelDrop,
              (v) => updateSpecial({ secondSpecialLevelDrop: Math.round(v) }, 'synth.sb.2drop'),
              { min: 0, step: 1 },
            ),
          ),
        ),
      ),
    );

    // 6. Rozkład cech domenowych (traitDistribution)
    const td = synth.traitDistribution;
    const updateTd = (
      patch: Partial<DreamSynthesisBalanceConfig['traitDistribution']>,
      ck?: string,
    ) => {
      emitSynth({ ...synth, traitDistribution: { ...td, ...patch } }, ck);
    };

    const ratioSlots: readonly ('slot0' | 'slot1' | 'slot2')[] = ['slot0', 'slot1', 'slot2'];
    const ratioCards = ratioSlots.map((slotKey) => {
      const band = td.traitLevelRatios[slotKey];
      const updateBand = (patch: Partial<TraitRatioBandConfig>, ck?: string) => {
        updateTd(
          {
            traitLevelRatios: {
              ...td.traitLevelRatios,
              [slotKey]: { ...band, ...patch },
            },
          },
          ck,
        );
      };
      return el(
        'div',
        { className: 'dev-hook-item' },
        el('div', { className: 'dev-field-label', text: `Pasmo stosunku poziomu cechy: ${slotKey}` }),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'base',
            committedNumberInput(band.base, (base) => updateBand({ base }, `synth.td.${slotKey}.base`), {
              min: 0,
              max: 1,
              step: 0.05,
            }),
          ),
          fieldRow(
            'probSlope',
            committedNumberInput(
              band.probSlope,
              (probSlope) => updateBand({ probSlope }, `synth.td.${slotKey}.slope`),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'jitter',
            committedNumberInput(band.jitter, (jitter) => updateBand({ jitter }, `synth.td.${slotKey}.jit`), {
              min: 0,
              max: 1,
              step: 0.01,
            }),
          ),
          fieldRow(
            'min',
            committedNumberInput(band.min, (min) => updateBand({ min }, `synth.td.${slotKey}.min`), {
              min: 0,
              max: 1,
              step: 0.05,
            }),
          ),
          fieldRow(
            'max',
            committedNumberInput(band.max, (max) => updateBand({ max }, `synth.td.${slotKey}.max`), {
              min: 0,
              max: 1,
              step: 0.05,
            }),
          ),
        ),
      );
    });

    container.appendChild(
      sectionCard(
        'Rozkład Liczby i Siły Cech (traitDistribution)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Niski tier max poz. (lowTierMaxBookLevel)',
            committedNumberInput(
              td.lowTierMaxBookLevel,
              (v) => updateTd({ lowTierMaxBookLevel: Math.round(v) }, 'synth.td.lowMax'),
              { min: 1, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Niski tier: szansa 1 cechy',
            committedNumberInput(
              td.lowTierOneTraitChance,
              (lowTierOneTraitChance) => updateTd({ lowTierOneTraitChance }, 'synth.td.low1'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Średni tier max poz. (midTierMaxBookLevel)',
            committedNumberInput(
              td.midTierMaxBookLevel,
              (v) => updateTd({ midTierMaxBookLevel: Math.round(v) }, 'synth.td.midMax'),
              { min: 1, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Średni tier: szansa 1 cechy',
            committedNumberInput(
              td.midTierOneTraitChance,
              (midTierOneTraitChance) => updateTd({ midTierOneTraitChance }, 'synth.td.mid1'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Średni tier: skumul. szansa ≤2 cech',
            committedNumberInput(
              td.midTierTwoTraitsCumulativeChance,
              (midTierTwoTraitsCumulativeChance) =>
                updateTd({ midTierTwoTraitsCumulativeChance }, 'synth.td.mid2'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Wysoki tier: szansa 1 cechy',
            committedNumberInput(
              td.highTierOneTraitChance,
              (highTierOneTraitChance) => updateTd({ highTierOneTraitChance }, 'synth.td.high1'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Wysoki tier: skumul. szansa ≤2 cech',
            committedNumberInput(
              td.highTierTwoTraitsCumulativeChance,
              (highTierTwoTraitsCumulativeChance) =>
                updateTd({ highTierTwoTraitsCumulativeChance }, 'synth.td.high2'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Wykładnik 1. cechy głównej (primaryFirstTraitWeightExponent)',
            committedNumberInput(
              td.primaryFirstTraitWeightExponent,
              (primaryFirstTraitWeightExponent) =>
                updateTd({ primaryFirstTraitWeightExponent }, 'synth.td.exp'),
              { min: 0.1, step: 0.05 },
            ),
          ),
        ),
        ...ratioCards,
      ),
    );
  },
};
