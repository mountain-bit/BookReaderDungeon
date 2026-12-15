import {
  DEFAULT_BALANCE_CONFIG,
  type HeroBalanceConfig,
  type HeroProgressionBalanceConfig,
  type InRunFeatSelectionMode,
  type StatFormulasBalanceConfig,
  type StatRangeClamp,
} from '../../../game/core/balance/balanceConfig';
import { compileHeroClassBlueprint } from '../../../game/core/blueprints/heroContentCompiler';
import type { HeroClassBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import { previewHeroLevelTable } from '../../../game/core/hero/statCalculator';
import type { HeroClassDefinition } from '../../../game/core/registry/definitions';
import { toRomanLevel, type BookLevel } from '../../../game/core/shared/roman';
import { renderSvgLineChart } from '../../canvas/svgChart';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textInput,
  textareaInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { GameBalanceConfig } from '../../api/types';
import type { BalanceEditorSection, StudioContext } from '../../studio/moduleRegistry';

type HeroBalanceTab = 'progression' | 'formulas' | 'generator';

let activeBalanceTab: HeroBalanceTab = 'progression';
let selectedPreviewClassId: string = '__auto_first__';

const FEAT_MODE_OPTIONS: readonly SelectOption<InRunFeatSelectionMode>[] = [
  { value: 'none', label: 'Brak (none)' },
  { value: 'auto_random', label: 'Losowy automatycznie (auto_random)' },
  { value: 'player_choice', label: 'Wybór gracza (player_choice)' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeHeroBalance(raw: unknown): HeroBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.hero;
  if (!isPlainRecord(raw)) return def;

  const rawProg = isPlainRecord(raw.progression) ? raw.progression : {};
  const rawGen = isPlainRecord(rawProg.generator) ? rawProg.generator : {};
  const rawSf = isPlainRecord(raw.statFormulas) ? raw.statFormulas : {};
  const rawClamps = isPlainRecord(rawSf.derivedClamps) ? rawSf.derivedClamps : {};
  const rawEq = isPlainRecord(rawSf.equipment) ? rawSf.equipment : {};

  return {
    progression: {
      ...def.progression,
      ...(rawProg as Partial<HeroProgressionBalanceConfig>),
      generator: {
        ...def.progression.generator,
        ...(rawGen as Partial<HeroProgressionBalanceConfig['generator']>),
        firstNames: Array.isArray(rawGen.firstNames)
          ? rawGen.firstNames.filter((x): x is string => typeof x === 'string')
          : def.progression.generator.firstNames,
      },
    },
    statFormulas: {
      ...def.statFormulas,
      ...(rawSf as Partial<StatFormulasBalanceConfig>),
      apReflexThresholds: Array.isArray(rawSf.apReflexThresholds)
        ? rawSf.apReflexThresholds.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
        : def.statFormulas.apReflexThresholds,
      derivedClamps: {
        ...def.statFormulas.derivedClamps,
        ...(rawClamps as Partial<StatFormulasBalanceConfig['derivedClamps']>),
      },
      equipment: {
        ...def.statFormulas.equipment,
        ...(rawEq as Partial<StatFormulasBalanceConfig['equipment']>),
      },
    },
  };
}

function clampFieldRow(
  label: string,
  clampVal: StatRangeClamp,
  onChange: (next: StatRangeClamp, ck?: string) => void,
  coalescePrefix: string,
  step = 0.05,
): HTMLElement {
  return fieldRow(
    label,
    el(
      'div',
      { className: 'dev-grid-2' },
      numberInput(clampVal.min, (min) => onChange({ ...clampVal, min }, `${coalescePrefix}.min`), { step }),
      numberInput(clampVal.max, (max) => onChange({ ...clampVal, max }, `${coalescePrefix}.max`), { step }),
    ),
    { inline: true },
  );
}

/**
 * Sekcja balansu `'hero'` (Progresja poziomów 1–20 „Co dają levele”, formuły statystyk oraz generator kandydatów).
 */
export const HeroBalanceSection: BalanceEditorSection = {
  sectionId: 'hero',
  title: '3. Bohater & Progresja',
  description:
    'Ustalanie co dają kolejne poziomy bohatera (XP, punkty statystyk, PŻ/Mana, progi AP, featy), formuły pochodne oraz generator kandydatów.',

  renderSection(
    container: HTMLElement,
    balance: GameBalanceConfig,
    ctx: StudioContext,
    onChange: (next: GameBalanceConfig, opts?: { readonly coalesceKey?: string }) => void,
  ): void {
    const heroCfg = normalizeHeroBalance(balance.hero);
    const storeState = ctx.store.getState();
    const baselineHero = storeState.baselineBalance?.hero
      ? normalizeHeroBalance(storeState.baselineBalance.hero)
      : undefined;

    const emitHero = (nextHero: HeroBalanceConfig, coalesceKey?: string) => {
      onChange(
        {
          ...balance,
          hero: nextHero as unknown as Record<string, unknown>,
        },
        coalesceKey ? { coalesceKey } : undefined,
      );
    };

    const updateProg = (patch: Partial<HeroProgressionBalanceConfig>, ck?: string) => {
      emitHero({ ...heroCfg, progression: { ...heroCfg.progression, ...patch } }, ck);
    };

    const updateGen = (patch: Partial<HeroProgressionBalanceConfig['generator']>, ck?: string) => {
      emitHero(
        {
          ...heroCfg,
          progression: {
            ...heroCfg.progression,
            generator: { ...heroCfg.progression.generator, ...patch },
          },
        },
        ck,
      );
    };

    const updateSf = (patch: Partial<StatFormulasBalanceConfig>, ck?: string) => {
      emitHero({ ...heroCfg, statFormulas: { ...heroCfg.statFormulas, ...patch } }, ck);
    };

    // =========================================================================
    // A. Żywy podgląd: "Co dają levele (Tabela poziomów 1–20 + Wykresy SVG)"
    // =========================================================================
    const classEntries = storeState.draftPack.registries.classes;
    const abilityNameMap = new Map(
      storeState.draftPack.registries.abilities.map((a) => [a.id, a.name]),
    );

    if (
      selectedPreviewClassId === '__auto_first__' ||
      (selectedPreviewClassId !== '__default__' &&
        !classEntries.some((c) => c.id === selectedPreviewClassId))
    ) {
      selectedPreviewClassId = classEntries[0]?.id ?? '__default__';
    }

    const selectedClassEntry =
      selectedPreviewClassId !== '__default__'
        ? classEntries.find((c) => c.id === selectedPreviewClassId)
        : undefined;
    const selectedClassBp = selectedClassEntry as unknown as HeroClassBlueprint | undefined;
    const compiledClassDef: HeroClassDefinition | undefined = selectedClassBp
      ? compileHeroClassBlueprint(selectedClassBp)
      : undefined;

    const previewRows = previewHeroLevelTable(20, heroCfg, compiledClassDef);
    const baselineRows = baselineHero
      ? previewHeroLevelTable(20, baselineHero, compiledClassDef)
      : undefined;
    const xLabels = previewRows.map((r) =>
      r.level <= 20 ? toRomanLevel(r.level as BookLevel) : String(r.level),
    );

    const classSelectOptions: SelectOption<string>[] = [
      ...classEntries.map((c) => ({ value: c.id, label: `${c.name} (${c.id})` })),
      { value: '__default__', label: 'Klasa bazowa bez specjalizacji (6/6/6/6/6)' },
    ];

    const classPickerRow = fieldRow(
      'Symuluj progresję dla klasy',
      selectInput(selectedPreviewClassId, classSelectOptions, (nextId) => {
        selectedPreviewClassId = nextId;
        // Odśwież sekcję przez ponowny render w miejscu
        container.innerHTML = '';
        this.renderSection(container, balance, ctx, onChange);
      }),
      { inline: true },
    );

    const xpChartEl = el('div');
    renderSvgLineChart(xpChartEl, {
      height: 170,
      xLabels,
      yUnit: 'XP',
      series: [
        {
          id: 'xp-draft',
          label: 'XP do nast. poziomu',
          color: '#38bdf8',
          values: previewRows.map((r) => r.xpToNextLevel),
        },
        ...(baselineRows
          ? [
              {
                id: 'xp-base',
                label: 'XP (Baseline)',
                color: '#94a3b8',
                values: baselineRows.map((r) => r.xpToNextLevel),
                dashed: true,
              },
            ]
          : []),
      ],
    });

    const vitalsChartEl = el('div');
    renderSvgLineChart(vitalsChartEl, {
      height: 170,
      xLabels,
      series: [
        {
          id: 'hp-draft',
          label: 'Max PŻ',
          color: '#34d399',
          values: previewRows.map((r) => r.expectedMaxHp),
        },
        {
          id: 'mana-draft',
          label: 'Max Mana',
          color: '#a78bfa',
          values: previewRows.map((r) => r.expectedMaxMana),
        },
        ...(baselineRows
          ? [
              {
                id: 'hp-base',
                label: 'Max PŻ (Baseline)',
                color: '#94a3b8',
                values: baselineRows.map((r) => r.expectedMaxHp),
                dashed: true,
              },
            ]
          : []),
      ],
    });

    const apChartEl = el('div');
    renderSvgLineChart(apChartEl, {
      height: 150,
      xLabels,
      yUnit: 'AP',
      series: [
        {
          id: 'ap-draft',
          label: 'Punkty Akcji (AP / tura)',
          color: '#fbbf24',
          values: previewRows.map((r) => r.expectedAp),
          stepped: true,
        },
        ...(baselineRows
          ? [
              {
                id: 'ap-base',
                label: 'AP (Baseline)',
                color: '#94a3b8',
                values: baselineRows.map((r) => r.expectedAp),
                dashed: true,
                stepped: true,
              },
            ]
          : []),
      ],
    });

    // Tabela poziomów 1–20
    const tableBody = el('tbody');
    previewRows.forEach((row, idx) => {
      const prevRow = idx > 0 ? previewRows[idx - 1] : undefined;
      const unlocks: HTMLElement[] = [];

      if (row.level === 1 && selectedClassBp) {
        for (const abId of selectedClassBp.startingAbilityIds) {
          unlocks.push(badge(`Start: ${abilityNameMap.get(abId) ?? abId}`, 'accent'));
        }
      }

      if (selectedClassBp) {
        for (const ms of selectedClassBp.abilityMilestones) {
          if (ms.minLevel === row.level) {
            unlocks.push(badge(`Zdolność: ${abilityNameMap.get(ms.abilityId) ?? ms.abilityId}`, 'ok'));
          }
        }
      }

      const featEvery = heroCfg.progression.inRunFeatEveryNLevels;
      if (
        featEvery !== null &&
        featEvery > 0 &&
        heroCfg.progression.inRunFeatSelectionMode !== 'none' &&
        row.level % featEvery === 0
      ) {
        unlocks.push(badge(`+Feat (${heroCfg.progression.inRunFeatSelectionMode})`, 'warn'));
      }

      if (prevRow && row.expectedAp > prevRow.expectedAp) {
        unlocks.push(badge(`+1 AP (${row.expectedAp})`, 'ok'));
      }

      const bonusEvery = heroCfg.progression.generator.generatorBonusStatEveryNLevels;
      if (row.level > 1 && bonusEvery > 0 && (row.level - 1) % bonusEvery === 0) {
        unlocks.push(badge('Gen +1 stat', 'default'));
      }

      tableBody.appendChild(
        el(
          'tr',
          undefined,
          el('td', {
            text: `${row.level} (${toRomanLevel(row.level as BookLevel)})`,
            style: { fontWeight: '700' },
          }),
          el('td', { text: String(row.xpToNextLevel), style: { textAlign: 'right' } }),
          el('td', { text: String(row.cumulativeXp), style: { textAlign: 'right', color: 'var(--dev-text-muted)' } }),
          el('td', { text: String(row.expectedBaseStats.speed), style: { textAlign: 'center' } }),
          el('td', { text: String(row.expectedBaseStats.reflex), style: { textAlign: 'center' } }),
          el('td', { text: String(row.expectedBaseStats.strength), style: { textAlign: 'center' } }),
          el('td', { text: String(row.expectedBaseStats.agility), style: { textAlign: 'center' } }),
          el('td', { text: String(row.expectedBaseStats.intelligence), style: { textAlign: 'center' } }),
          el('td', { text: String(row.expectedMaxHp), style: { textAlign: 'right', color: 'var(--dev-emerald)', fontWeight: '700' } }),
          el('td', { text: String(row.expectedMaxMana), style: { textAlign: 'right', color: 'var(--dev-arcane)', fontWeight: '700' } }),
          el('td', { text: String(row.expectedAp), style: { textAlign: 'center', color: 'var(--dev-gold-bright)', fontWeight: '700' } }),
          el('td', undefined, el('div', { className: 'dev-row' }, ...unlocks)),
        ),
      );
    });

    container.appendChild(
      sectionCard(
        'Tabela poziomów 1–20 („Co dają levele”)',
        badge(`+${heroCfg.progression.levelUpStatPoints} pkt stat./poz.`, 'accent'),
        classPickerRow,
        el('div', { className: 'dev-grid-2' }, xpChartEl, vitalsChartEl),
        apChartEl,
        el(
          'div',
          { className: 'dev-table-wrap', style: { maxHeight: '340px', overflowY: 'auto' } },
          el(
            'table',
            { className: 'dev-table' },
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'Poz.' }),
                el('th', { text: 'XP nast.', style: { textAlign: 'right' } }),
                el('th', { text: 'XP suma', style: { textAlign: 'right' } }),
                el('th', { text: 'SPD', style: { textAlign: 'center' } }),
                el('th', { text: 'REF', style: { textAlign: 'center' } }),
                el('th', { text: 'STR', style: { textAlign: 'center' } }),
                el('th', { text: 'AGI', style: { textAlign: 'center' } }),
                el('th', { text: 'INT', style: { textAlign: 'center' } }),
                el('th', { text: 'Max PŻ', style: { textAlign: 'right' } }),
                el('th', { text: 'Max Mana', style: { textAlign: 'right' } }),
                el('th', { text: 'AP', style: { textAlign: 'center' } }),
                el('th', { text: 'Odblokowania / Kamienie milowe' }),
              ),
            ),
            tableBody,
          ),
        ),
      ),
    );

    // =========================================================================
    // B. Zakładki konfiguracji (Progresja | Formuły Statystyk | Generator)
    // =========================================================================
    const tabsBar = el(
      'div',
      { className: 'dev-tabs' },
      btn(
        '1. Progresja & Krzywa XP',
        () => {
          activeBalanceTab = 'progression';
          container.innerHTML = '';
          this.renderSection(container, balance, ctx, onChange);
        },
        { size: 'sm', active: activeBalanceTab === 'progression' },
      ),
      btn(
        '2. Formuły Statystyk, Clampy & Ekwipunek',
        () => {
          activeBalanceTab = 'formulas';
          container.innerHTML = '';
          this.renderSection(container, balance, ctx, onChange);
        },
        { size: 'sm', active: activeBalanceTab === 'formulas' },
      ),
      btn(
        '3. Generator Kandydatów w Rytuale',
        () => {
          activeBalanceTab = 'generator';
          container.innerHTML = '';
          this.renderSection(container, balance, ctx, onChange);
        },
        { size: 'sm', active: activeBalanceTab === 'generator' },
      ),
    );
    container.appendChild(tabsBar);

    if (activeBalanceTab === 'progression') {
      const prog = heroCfg.progression;
      const featEveryEnabled = prog.inRunFeatEveryNLevels !== null && prog.inRunFeatEveryNLevels > 0;

      container.appendChild(
        ctx.renderCurveEditor(
          'Krzywa XP potrzebnego na kolejny poziom (progression.xpToNextLevelCurve)',
          prog.xpToNextLevelCurve,
          (xpToNextLevelCurve, ck) => updateProg({ xpToNextLevelCurve }, ck ?? 'hero.xpCurve'),
          baselineHero?.progression.xpToNextLevelCurve,
        ),
      );

      container.appendChild(
        sectionCard(
          'Parametry awansu poziomu i ulepszeń (progression)',
          null,
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Punkty statystyk na poziom (levelUpStatPoints)',
              numberInput(
                prog.levelUpStatPoints,
                (v) => updateProg({ levelUpStatPoints: Math.max(0, Math.round(v)) }, 'hero.lvlPts'),
                { min: 0, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'Min. waga losowania statystyki (minGrowthWeight)',
              numberInput(
                prog.minGrowthWeight,
                (v) => updateProg({ minGrowthWeight: Math.max(0, v) }, 'hero.minGrow'),
                { min: 0, max: 5, step: 0.05 },
              ),
            ),
            fieldRow(
              'Maks. poziom ulepszenia broni/zbroi/tarczy',
              numberInput(
                prog.maxEnhancementLevel,
                (v) => updateProg({ maxEnhancementLevel: Math.max(0, Math.round(v)) }, 'hero.maxEnh'),
                { min: 0, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'Bonus statystyki generatora co N poziomów',
              numberInput(
                prog.generator.generatorBonusStatEveryNLevels,
                (v) => updateGen({ generatorBonusStatEveryNLevels: Math.max(0, Math.round(v)) }, 'hero.genBonusN'),
                { min: 0, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'PŻ na poziom (statFormulas.hpPerLevel)',
              numberInput(
                heroCfg.statFormulas.hpPerLevel,
                (v) => updateSf({ hpPerLevel: v }, 'hero.sf.hpPerLevel'),
                { step: 1 },
              ),
            ),
            fieldRow(
              'Mana na poziom (statFormulas.manaPerLevel)',
              numberInput(
                heroCfg.statFormulas.manaPerLevel,
                (v) => updateSf({ manaPerLevel: v }, 'hero.sf.manaPerLevel'),
                { step: 1 },
              ),
            ),
          ),
          fieldRow(
            'Tryb featów podczas awansu w śnie (inRunFeatSelectionMode)',
            selectInput(prog.inRunFeatSelectionMode, FEAT_MODE_OPTIONS, (inRunFeatSelectionMode) =>
              updateProg({ inRunFeatSelectionMode }),
            ),
            { inline: true },
          ),
          fieldRow(
            'Feat co N poziomów w śnie (inRunFeatEveryNLevels)',
            el(
              'div',
              { className: 'dev-row' },
              checkboxInput(featEveryEnabled, featEveryEnabled ? 'Aktywny' : 'Wyłączony (null)', (on) =>
                updateProg({ inRunFeatEveryNLevels: on ? 3 : null }),
              ),
              featEveryEnabled
                ? el(
                    'div',
                    { style: { width: '100px' } },
                    numberInput(
                      prog.inRunFeatEveryNLevels ?? 3,
                      (v) => updateProg({ inRunFeatEveryNLevels: Math.max(1, Math.round(v)) }, 'hero.featN'),
                      { min: 1, max: 20, step: 1 },
                    ),
                  )
                : null,
            ),
            { inline: true },
          ),
        ),
      );
      return;
    }

    if (activeBalanceTab === 'formulas') {
      const sf = heroCfg.statFormulas;
      const dc = sf.derivedClamps;
      const eq = sf.equipment;

      container.appendChild(
        sectionCard(
          'Formuły bazowe i pochodne (statFormulas)',
          null,
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow('minBaseStat', numberInput(sf.minBaseStat, (minBaseStat) => updateSf({ minBaseStat }, 'hero.sf.minBase'), { min: 1 })),
            fieldRow('hpBase', numberInput(sf.hpBase, (hpBase) => updateSf({ hpBase }, 'hero.sf.hpBase'), { step: 1 })),
            fieldRow('hpPerLevel', numberInput(sf.hpPerLevel, (hpPerLevel) => updateSf({ hpPerLevel }, 'hero.sf.hpLvl'), { step: 1 })),
            fieldRow('hpPerStrength', numberInput(sf.hpPerStrength, (hpPerStrength) => updateSf({ hpPerStrength }, 'hero.sf.hpStr'), { step: 0.5 })),
            fieldRow('manaBase', numberInput(sf.manaBase, (manaBase) => updateSf({ manaBase }, 'hero.sf.mBase'), { step: 1 })),
            fieldRow('manaPerLevel', numberInput(sf.manaPerLevel, (manaPerLevel) => updateSf({ manaPerLevel }, 'hero.sf.mLvl'), { step: 1 })),
            fieldRow('manaPerIntelligence', numberInput(sf.manaPerIntelligence, (manaPerIntelligence) => updateSf({ manaPerIntelligence }, 'hero.sf.mInt'), { step: 0.5 })),
            fieldRow('movementPointsBase', numberInput(sf.movementPointsBase, (movementPointsBase) => updateSf({ movementPointsBase }, 'hero.sf.mpB'), { step: 1 })),
            fieldRow('movementPointsSpeedDivisor', numberInput(sf.movementPointsSpeedDivisor, (movementPointsSpeedDivisor) => updateSf({ movementPointsSpeedDivisor }, 'hero.sf.mpDiv'), { min: 1 })),
            fieldRow('baseActionPoints', numberInput(sf.baseActionPoints, (baseActionPoints) => updateSf({ baseActionPoints }, 'hero.sf.apB'), { min: 1 })),
            fieldRow('meleeAttackBonusPerStrength', numberInput(sf.meleeAttackBonusPerStrength, (meleeAttackBonusPerStrength) => updateSf({ meleeAttackBonusPerStrength }, 'hero.sf.melee'), { step: 0.1 })),
            fieldRow('rangedAttackBonusPerAgility', numberInput(sf.rangedAttackBonusPerAgility, (rangedAttackBonusPerAgility) => updateSf({ rangedAttackBonusPerAgility }, 'hero.sf.ranged'), { step: 0.1 })),
            fieldRow('spellPowerPerIntelligence', numberInput(sf.spellPowerPerIntelligence, (spellPowerPerIntelligence) => updateSf({ spellPowerPerIntelligence }, 'hero.sf.sp'), { step: 0.1 })),
            fieldRow('weaponSpellPowerCoeff', numberInput(sf.weaponSpellPowerCoeff, (weaponSpellPowerCoeff) => updateSf({ weaponSpellPowerCoeff }, 'hero.sf.wsp'), { step: 0.05 })),
            fieldRow('evasionPerAgility', numberInput(sf.evasionPerAgility, (evasionPerAgility) => updateSf({ evasionPerAgility }, 'hero.sf.evA'), { step: 0.002 })),
            fieldRow('evasionPerSpeed', numberInput(sf.evasionPerSpeed, (evasionPerSpeed) => updateSf({ evasionPerSpeed }, 'hero.sf.evS'), { step: 0.002 })),
            fieldRow('critChanceBase', numberInput(sf.critChanceBase, (critChanceBase) => updateSf({ critChanceBase }, 'hero.sf.ccB'), { step: 0.01 })),
            fieldRow('critChancePerAgility', numberInput(sf.critChancePerAgility, (critChancePerAgility) => updateSf({ critChancePerAgility }, 'hero.sf.ccA'), { step: 0.002 })),
            fieldRow('critChancePerReflex', numberInput(sf.critChancePerReflex, (critChancePerReflex) => updateSf({ critChancePerReflex }, 'hero.sf.ccR'), { step: 0.002 })),
            fieldRow('critMultiplierBase', numberInput(sf.critMultiplierBase, (critMultiplierBase) => updateSf({ critMultiplierBase }, 'hero.sf.cmB'), { step: 0.1 })),
            fieldRow('manaRegenBase', numberInput(sf.manaRegenBase, (manaRegenBase) => updateSf({ manaRegenBase }, 'hero.sf.mrB'), { step: 1 })),
            fieldRow('manaRegenIntelligenceDivisor', numberInput(sf.manaRegenIntelligenceDivisor, (manaRegenIntelligenceDivisor) => updateSf({ manaRegenIntelligenceDivisor }, 'hero.sf.mrDiv'), { min: 1 })),
            fieldRow('initiativeReflexWeight', numberInput(sf.initiativeReflexWeight, (initiativeReflexWeight) => updateSf({ initiativeReflexWeight }, 'hero.sf.initR'), { step: 0.5 })),
            fieldRow('initiativeSpeedWeight', numberInput(sf.initiativeSpeedWeight, (initiativeSpeedWeight) => updateSf({ initiativeSpeedWeight }, 'hero.sf.initS'), { step: 0.5 })),
          ),
          fieldRow(
            'Progi Refleksu dające +1 AP (apReflexThresholds)',
            textInput(
              sf.apReflexThresholds.join(', '),
              (raw) => {
                const parsed = raw
                  .split(',')
                  .map((s) => Number(s.trim()))
                  .filter((n) => Number.isFinite(n) && n > 0);
                updateSf({ apReflexThresholds: parsed }, 'hero.sf.apThresh');
              },
              { mono: true, placeholder: 'np. 10, 18, 28' },
            ),
            { inline: true, hint: 'Wartości rozdzielone przecinkami; każdy osiągnięty próg daje +1 AP.' },
          ),
        ),
      );

      const updateClamp = (patch: Partial<StatFormulasBalanceConfig['derivedClamps']>, ck?: string) => {
        updateSf({ derivedClamps: { ...dc, ...patch } }, ck);
      };

      container.appendChild(
        sectionCard(
          'Limity końcowe statystyk pochodnych (derivedClamps)',
          null,
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow('maxHpMin', numberInput(dc.maxHpMin, (maxHpMin) => updateClamp({ maxHpMin }, 'hero.dc.hpMin'), { min: 1 }), { inline: true }),
            fieldRow('maxManaMin', numberInput(dc.maxManaMin, (maxManaMin) => updateClamp({ maxManaMin }, 'hero.dc.mMin'), { min: 0 }), { inline: true }),
          ),
          clampFieldRow('movementPoints [min / max]', dc.movementPoints, (movementPoints, ck) => updateClamp({ movementPoints }, ck), 'hero.dc.mp', 1),
          clampFieldRow('actionPointsPerTurn [min / max]', dc.actionPointsPerTurn, (actionPointsPerTurn, ck) => updateClamp({ actionPointsPerTurn }, ck), 'hero.dc.ap', 1),
          clampFieldRow('evasionChance [min / max]', dc.evasionChance, (evasionChance, ck) => updateClamp({ evasionChance }, ck), 'hero.dc.ev', 0.05),
          clampFieldRow('critChance [min / max]', dc.critChance, (critChance, ck) => updateClamp({ critChance }, ck), 'hero.dc.cc', 0.05),
          clampFieldRow('critMultiplier [min / max]', dc.critMultiplier, (critMultiplier, ck) => updateClamp({ critMultiplier }, ck), 'hero.dc.cm', 0.1),
          clampFieldRow('blockChance [min / max]', dc.blockChance, (blockChance, ck) => updateClamp({ blockChance }, ck), 'hero.dc.bc', 0.05),
          clampFieldRow('blockDamageReduction [min / max]', dc.blockDamageReduction, (blockDamageReduction, ck) => updateClamp({ blockDamageReduction }, ck), 'hero.dc.bdr', 0.05),
        ),
      );

      const updateEq = (patch: Partial<StatFormulasBalanceConfig['equipment']>, ck?: string) => {
        updateSf({ equipment: { ...eq, ...patch } }, ck);
      };

      container.appendChild(
        sectionCard(
          'Zasady bez broni, obrony i zmiany broni (equipment)',
          null,
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow('unarmedBaseDamageMin', numberInput(eq.unarmedBaseDamageMin, (unarmedBaseDamageMin) => updateEq({ unarmedBaseDamageMin }, 'hero.eq.umin'), { min: 0 })),
            fieldRow('unarmedBaseDamageMax', numberInput(eq.unarmedBaseDamageMax, (unarmedBaseDamageMax) => updateEq({ unarmedBaseDamageMax }, 'hero.eq.umax'), { min: 0 })),
            fieldRow('unarmedStrengthScaling', numberInput(eq.unarmedStrengthScaling, (unarmedStrengthScaling) => updateEq({ unarmedStrengthScaling }, 'hero.eq.ustr'), { step: 0.05 })),
            fieldRow(
              'unarmedApCost',
              selectInput(String(eq.unarmedApCost) as '1' | '2', [{ value: '1', label: '1 AP' }, { value: '2', label: '2 AP' }], (v) =>
                updateEq({ unarmedApCost: Number(v) as 1 | 2 }),
              ),
            ),
            fieldRow('defendNoShieldMinArmorBonus', numberInput(eq.defendNoShieldMinArmorBonus, (defendNoShieldMinArmorBonus) => updateEq({ defendNoShieldMinArmorBonus }, 'hero.eq.dmin'), { min: 0 })),
            fieldRow('defendNoShieldArmorRatio', numberInput(eq.defendNoShieldArmorRatio, (defendNoShieldArmorRatio) => updateEq({ defendNoShieldArmorRatio }, 'hero.eq.drat'), { step: 0.05 })),
            fieldRow(
              'firstWeaponSwitchApCost',
              selectInput(String(eq.firstWeaponSwitchApCost) as '0' | '1', [{ value: '0', label: '0 AP' }, { value: '1', label: '1 AP' }], (v) =>
                updateEq({ firstWeaponSwitchApCost: Number(v) as 0 | 1 }),
              ),
            ),
            fieldRow(
              'subsequentWeaponSwitchApCost',
              selectInput(String(eq.subsequentWeaponSwitchApCost) as '0' | '1', [{ value: '0', label: '0 AP' }, { value: '1', label: '1 AP' }], (v) =>
                updateEq({ subsequentWeaponSwitchApCost: Number(v) as 0 | 1 }),
              ),
            ),
          ),
        ),
      );
      return;
    }

    // Tab 3: Generator
    const gen = heroCfg.progression.generator;
    const numericGenFields: readonly (readonly [keyof Omit<typeof gen, 'firstNames'>, string, number])[] = [
      ['bookPowerDivisor', 'bookPowerDivisor', 0.5],
      ['bookPowerExponent', 'bookPowerExponent', 0.05],
      ['minStartingLevel', 'minStartingLevel', 1],
      ['statPointsPerStartingLevel', 'statPointsPerStartingLevel', 1],
      ['generatorBonusStatEveryNLevels', 'generatorBonusStatEveryNLevels', 1],
      ['domainStatBlendWeight', 'domainStatBlendWeight', 0.05],
      ['classStatBlendWeightWithDomains', 'classStatBlendWeightWithDomains', 0.05],
      ['classStatBlendWeightNoDomains', 'classStatBlendWeightNoDomains', 0.05],
      ['uniformStatBlendWeightNoDomains', 'uniformStatBlendWeightNoDomains', 0.05],
      ['minBlendedStatWeight', 'minBlendedStatWeight', 0.01],
      ['candidateVarianceMinStatFloor', 'candidateVarianceMinStatFloor', 1],
      ['classBaseScore', 'classBaseScore', 0.1],
      ['classAffinityDomainWeight', 'classAffinityDomainWeight', 0.1],
      ['classTagOverlapWeight', 'classTagOverlapWeight', 0.1],
      ['weaponCountThreshold3', 'weaponCountThreshold3 (lv dla 3 broni)', 1],
      ['weaponCountThreshold2', 'weaponCountThreshold2 (lv dla 2 broni)', 1],
      ['weaponCountLevel2SecondChance', 'weaponCountLevel2SecondChance', 0.05],
      ['weaponWeightBase', 'weaponWeightBase', 0.1],
      ['weaponPrimaryClassTagWeight', 'weaponPrimaryClassTagWeight', 0.1],
      ['weaponPrimaryDomainTagWeight', 'weaponPrimaryDomainTagWeight', 0.1],
      ['weaponSecondaryDomainTagWeight', 'weaponSecondaryDomainTagWeight', 0.1],
      ['weaponSecondaryClassTagWeight', 'weaponSecondaryClassTagWeight', 0.1],
      ['weaponDiversityApBonus', 'weaponDiversityApBonus', 0.1],
      ['weaponDiversityRangeBonus', 'weaponDiversityRangeBonus', 0.1],
      ['weaponDomainMatchBonus', 'weaponDomainMatchBonus', 0.1],
      ['enhancementLevelStepDivisor', 'enhancementLevelStepDivisor', 1],
      ['bonusDomainMinPrimaryDomainLevel', 'bonusDomainMinPrimaryDomainLevel', 1],
      ['armorWeightBase', 'armorWeightBase', 0.1],
      ['armorPreferredWeightBonus', 'armorPreferredWeightBonus', 0.1],
      ['armorDomainMatchBonus', 'armorDomainMatchBonus', 0.1],
      ['shieldWeightBase', 'shieldWeightBase', 0.1],
      ['shieldDomainMatchBonus', 'shieldDomainMatchBonus', 0.1],
      ['featRollBaseCount', 'featRollBaseCount', 1],
      ['featRollEveryNLevels', 'featRollEveryNLevels', 1],
      ['featRollMaxCount', 'featRollMaxCount', 1],
      ['featWeightBase', 'featWeightBase', 0.1],
      ['featClassPoolBonus', 'featClassPoolBonus', 0.1],
      ['featDomainTagWeight', 'featDomainTagWeight', 0.1],
      ['featRequiredDomainBonus', 'featRequiredDomainBonus', 0.1],
    ];

    const genGrid = el('div', { className: 'dev-grid-3' });
    for (const [key, label, step] of numericGenFields) {
      genGrid.appendChild(
        fieldRow(
          label,
          numberInput(
            gen[key],
            (val) => updateGen({ [key]: val }, `hero.gen.${String(key)}`),
            { step },
          ),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Generator kandydatów bohaterów (progression.generator)',
        null,
        genGrid,
        fieldRow(
          'Pula imion kandydatów (firstNames, po przecinku)',
          textareaInput(
            gen.firstNames.join(', '),
            (raw) => {
              const firstNames = raw
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              updateGen({ firstNames }, 'hero.gen.firstNames');
            },
            { rows: 2 },
          ),
        ),
      ),
    );
  },
};
