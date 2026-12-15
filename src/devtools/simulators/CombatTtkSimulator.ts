import { DEFAULT_CUSTOM_HANDLERS } from '../../game/content/customHandlers';
import type { GameBalanceConfig as CoreGameBalanceConfig } from '../../game/core/balance/balanceConfig';
import { compileContentPack } from '../../game/core/blueprints/compiler';
import type { HeroBuildPresetBlueprint } from '../../game/core/blueprints/contentPackTypes';
import {
  simulateBossScalingCurve,
  simulateEncounter,
  type EncounterEnemyPlacement,
  type SimulateEncounterResult,
  type SimulationHeroBuildSpec,
  type SimulatorBotMode,
} from '../../game/core/devtools/combatSimulator';
import type {
  ArmorId,
  BossId,
  EnemyId,
  HeroClassId,
  ShieldId,
  WeaponId,
} from '../../game/core/shared/types';
import { toCoreContentPack, type ContentEntryJson } from '../api/types';
import { renderSvgLineChart } from '../canvas/svgChart';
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
import type { DevSimulatorModule } from '../studio/moduleRegistry';

interface SimEnemySlot {
  enemyId: string;
  count: number;
  isElite: boolean;
  levelOverride?: number;
}

interface ScalingPointView {
  readonly difficultyLevel: number;
  readonly heroLevel: number;
  readonly winRatePct: number;
  readonly avgTtkTurns: number;
  readonly avgHeroHpPct: number;
  readonly avgDamageDealt: number;
  readonly avgDamageTaken: number;
  readonly bossHp?: number;
  readonly bossDamageAvg?: number;
}

interface LastSimulationOutput {
  readonly summaryLabel: string;
  readonly difficultyLevel: number;
  readonly mode: 'enemies' | 'boss';
  readonly encounter: SimulateEncounterResult;
  readonly curvePoints: readonly ScalingPointView[];
  readonly compileErrors: readonly string[];
  readonly compileWarnings: readonly string[];
}

interface SimulatorUiState {
  heroMode: 'preset' | 'custom';
  heroPresetId: string;
  presetLevelOverride?: number;
  customClassId: string;
  customLevel: number;
  customWeapon0Id: string;
  customWeapon1Id: string;
  customArmorId: string;
  customShieldId: string;
  weaponEnhancementLevel: number;
  armorEnhancementLevel: number;
  encounterMode: 'enemies' | 'boss';
  enemySlots: SimEnemySlot[];
  bossId: string;
  bossEscorts: SimEnemySlot[];
  difficultyLevel: number;
  botMode: SimulatorBotMode;
  iterations: number;
  curveMaxLevel: number;
  curveStep: 1 | 2;
  runsPerLevel: number;
  heroLevelScalesWithDifficulty: boolean;
  baseSeed: number;
  arenaWidth: number;
  arenaHeight: number;
  lastResult: LastSimulationOutput | null;
  lastError: string | null;
}

const simState: SimulatorUiState = {
  heroMode: 'preset',
  heroPresetId: '',
  customClassId: '',
  customLevel: 3,
  customWeapon0Id: '',
  customWeapon1Id: '',
  customArmorId: '',
  customShieldId: '',
  weaponEnhancementLevel: 0,
  armorEnhancementLevel: 0,
  encounterMode: 'enemies',
  enemySlots: [],
  bossId: '',
  bossEscorts: [],
  difficultyLevel: 1,
  botMode: 'balanced',
  iterations: 12,
  curveMaxLevel: 12,
  curveStep: 1,
  runsPerLevel: 5,
  heroLevelScalesWithDifficulty: true,
  baseSeed: 2026,
  arenaWidth: 11,
  arenaHeight: 9,
  lastResult: null,
  lastError: null,
};

const BOT_MODE_OPTIONS: readonly SelectOption<SimulatorBotMode>[] = [
  { value: 'balanced', label: 'Zbalansowany (balanced)' },
  { value: 'aggressive', label: 'Agresywny (aggressive)' },
  { value: 'cautious', label: 'Ostrożny (cautious)' },
];

function makeEntryOptions(
  entries: readonly ContentEntryJson[],
  emptyLabel?: string,
): readonly SelectOption<string>[] {
  const opts: SelectOption<string>[] = [];
  if (emptyLabel !== undefined) {
    opts.push({ value: '', label: emptyLabel });
  }
  for (const e of entries) {
    opts.push({ value: e.id, label: `${e.name} (${e.id})` });
  }
  return opts;
}

function renderKpiCard(title: string, value: string, subtitle: string, accentColor: string): HTMLElement {
  return el(
    'div',
    {
      className: 'dev-card',
      style: {
        borderTop: `3px solid ${accentColor}`,
        gap: '4px',
      },
    },
    el('div', { className: 'dev-field-label', text: title }),
    el('div', {
      style: {
        fontSize: '20px',
        fontWeight: '800',
        fontFamily: 'var(--dev-font-mono)',
        color: accentColor,
      },
      text: value,
    }),
    el('div', { className: 'dev-field-hint', text: subtitle }),
  );
}

function buildHeroSpecFromUi(
  presets: readonly HeroBuildPresetBlueprint[],
  classes: readonly ContentEntryJson[],
): SimulationHeroBuildSpec | null {
  if (simState.heroMode === 'preset') {
    const preset = presets.find((p) => p.id === simState.heroPresetId) ?? presets[0];
    if (preset) {
      return {
        name: preset.name,
        classId: preset.classId,
        level: simState.presetLevelOverride ?? preset.level,
        domainLevels: preset.domainLevels,
        weaponIds: preset.weaponIds,
        armorId: preset.armorId,
        shieldId: preset.shieldId,
        featIds: preset.featIds,
        abilityIds: preset.abilityIds,
        weaponEnhancementLevel: simState.weaponEnhancementLevel,
        armorEnhancementLevel: simState.armorEnhancementLevel,
      };
    }
  }

  const classId = (simState.customClassId || classes[0]?.id) as HeroClassId | undefined;
  if (!classId) return null;

  const weaponIds: WeaponId[] = [];
  if (simState.customWeapon0Id) weaponIds.push(simState.customWeapon0Id as WeaponId);
  if (simState.customWeapon1Id) weaponIds.push(simState.customWeapon1Id as WeaponId);

  return {
    classId,
    level: Math.max(1, Math.min(20, simState.customLevel)),
    weaponIds,
    ...(simState.customArmorId ? { armorId: simState.customArmorId as ArmorId } : {}),
    ...(simState.customShieldId ? { shieldId: simState.customShieldId as ShieldId } : {}),
    weaponEnhancementLevel: simState.weaponEnhancementLevel,
    armorEnhancementLevel: simState.armorEnhancementLevel,
  };
}

function expandSlots(
  slots: readonly SimEnemySlot[],
  fallbackDifficulty: number,
): EncounterEnemyPlacement[] {
  const out: EncounterEnemyPlacement[] = [];
  for (const slot of slots) {
    const cnt = Math.max(1, Math.min(6, Math.floor(slot.count)));
    for (let i = 0; i < cnt; i += 1) {
      out.push({
        definitionKind: 'enemy',
        definitionId: slot.enemyId as EnemyId,
        level: slot.levelOverride ?? fallbackDifficulty,
        ...(slot.isElite ? { isElite: true } : {}),
      });
    }
  }
  return out;
}

function renderSimulationResults(output: LastSimulationOutput): HTMLElement {
  const wrap = el('div', { className: 'dev-field-row' });
  const enc = output.encounter;

  if (output.compileErrors.length > 0 || output.compileWarnings.length > 0) {
    const diagList = el('div', { className: 'dev-field-row' });
    for (const err of output.compileErrors.slice(0, 5)) {
      diagList.appendChild(badge(`Błąd: ${err}`, 'error'));
    }
    for (const warn of output.compileWarnings.slice(0, 4)) {
      diagList.appendChild(badge(`Uwaga: ${warn}`, 'warn'));
    }
    wrap.appendChild(sectionCard('Diagnostyka Kompilacji Szkicu', null, diagList));
  }

  // KPI Cards
  const kpiGrid = el(
    'div',
    {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
        gap: '10px',
      },
    },
    renderKpiCard(
      `Win Rate (Poz. ${output.difficultyLevel})`,
      `${(enc.winRate * 100).toFixed(1)}%`,
      `${enc.wins} W / ${enc.losses} L / ${enc.timeouts} T (n=${enc.runs})`,
      enc.winRate >= 0.6 ? '#34d399' : enc.winRate >= 0.35 ? '#fbbf24' : '#f87171',
    ),
    renderKpiCard(
      'Śr. TTK (Tury Wygranej)',
      enc.wins > 0 ? `${enc.avgTurnsToWin.toFixed(1)} t.` : '—',
      `Wszystkie próby: ${enc.avgTurnsAllRuns.toFixed(1)} t.`,
      '#38bdf8',
    ),
    renderKpiCard(
      'Śr. Obrażenia Zadane',
      enc.avgDamageDealt.toFixed(1),
      `Otrzymane: ${enc.avgDamageTaken.toFixed(1)}`,
      '#f59e0b',
    ),
    renderKpiCard(
      'Śr. Pozostałe HP Bohatera',
      enc.wins > 0 ? `${(enc.avgHeroHpRemainingRatio * 100).toFixed(1)}%` : '0.0%',
      `Średnia z ${enc.runs} prób: ${(enc.avgFinalHeroHpRatio * 100).toFixed(1)}%`,
      '#a78bfa',
    ),
  );

  const phaseEntries = Object.entries(enc.bossPhaseReachedCounts).sort(
    (a, b) => Number(a[0]) - Number(b[0]),
  );
  const phaseBadges =
    phaseEntries.length > 0
      ? el(
          'div',
          { className: 'dev-row' },
          el('span', { className: 'dev-field-label', text: 'Osiągnięte fazy bossa:' }),
          ...phaseEntries.map(([phIdx, cnt]) =>
            badge(`Faza ${phIdx}: ${cnt}× (${Math.round((cnt / Math.max(1, enc.runs)) * 100)}%)`, 'accent'),
          ),
        )
      : null;

  wrap.appendChild(
    sectionCard(
      `Wyniki Starcia: ${output.summaryLabel}`,
      badge(`Poziom ${output.difficultyLevel}`, 'accent'),
      kpiGrid,
      phaseBadges,
    ),
  );

  // Wykresy SVG
  if (output.curvePoints.length > 0) {
    const xLabels = output.curvePoints.map((p) => String(p.difficultyLevel));

    const winHpChart = el('div');
    renderSvgLineChart(winHpChart, {
      width: 470,
      height: 190,
      xLabels,
      yUnit: '%',
      series: [
        {
          id: 'win_rate',
          label: 'Win Rate (%)',
          color: '#34d399',
          values: output.curvePoints.map((p) => p.winRatePct),
        },
        {
          id: 'hero_hp',
          label: 'Pozostałe HP Bohatera (%)',
          color: '#a78bfa',
          values: output.curvePoints.map((p) => p.avgHeroHpPct),
          dashed: true,
        },
      ],
    });

    const ttkChart = el('div');
    renderSvgLineChart(ttkChart, {
      width: 470,
      height: 190,
      xLabels,
      yUnit: 'tur',
      series: [
        {
          id: 'avg_ttk',
          label: 'Śr. TTK (Tury)',
          color: '#38bdf8',
          values: output.curvePoints.map((p) => p.avgTtkTurns),
        },
      ],
    });

    wrap.appendChild(
      sectionCard(
        'Krzywa Win Rate & TTK wg Poziomu Trudności (SVG)',
        badge(`${output.curvePoints.length} poziomów`, 'accent'),
        el('div', { className: 'dev-grid-2' }, winHpChart, ttkChart),
      ),
    );

    const hasBossMetrics = output.curvePoints.some((p) => p.bossHp !== undefined);
    if (hasBossMetrics) {
      const bossHpChart = el('div');
      renderSvgLineChart(bossHpChart, {
        width: 470,
        height: 175,
        xLabels,
        yUnit: 'HP',
        series: [
          {
            id: 'boss_hp',
            label: 'HP Bossa',
            color: '#f59e0b',
            values: output.curvePoints.map((p) => p.bossHp ?? 0),
          },
        ],
      });

      const dmgChart = el('div');
      renderSvgLineChart(dmgChart, {
        width: 470,
        height: 175,
        xLabels,
        yUnit: 'DMG',
        series: [
          {
            id: 'dmg_dealt',
            label: 'Śr. Zadane DMG',
            color: '#34d399',
            values: output.curvePoints.map((p) => p.avgDamageDealt),
          },
          {
            id: 'dmg_taken',
            label: 'Śr. Otrzymane DMG',
            color: '#f87171',
            values: output.curvePoints.map((p) => p.avgDamageTaken),
            dashed: true,
          },
        ],
      });

      wrap.appendChild(
        sectionCard(
          'Skalowanie Bossa i Wymiana Obrażeń',
          null,
          el('div', { className: 'dev-grid-2' }, bossHpChart, dmgChart),
        ),
      );
    }

    // Tabela szczegółowa
    const table = el('table', { className: 'dev-table' });
    table.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Trudność' }),
          el('th', { text: 'Poz. Bohatera' }),
          ...(hasBossMetrics ? [el('th', { text: 'Boss HP' }), el('th', { text: 'Boss DMG śr.' })] : []),
          el('th', { text: 'Win Rate' }),
          el('th', { text: 'Śr. TTK' }),
          el('th', { text: 'HP Bohatera' }),
          el('th', { text: 'Zadane DMG' }),
          el('th', { text: 'Otrzymane DMG' }),
        ),
      ),
    );
    const tbody = el('tbody');
    for (const pt of output.curvePoints) {
      tbody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: String(pt.difficultyLevel) }),
          el('td', { text: String(pt.heroLevel) }),
          ...(hasBossMetrics
            ? [
                el('td', { text: String(pt.bossHp ?? '—') }),
                el('td', { text: pt.bossDamageAvg !== undefined ? pt.bossDamageAvg.toFixed(1) : '—' }),
              ]
            : []),
          el('td', { text: `${pt.winRatePct.toFixed(1)}%` }),
          el('td', { text: pt.avgTtkTurns > 0 ? `${pt.avgTtkTurns.toFixed(1)} t.` : '—' }),
          el('td', { text: `${pt.avgHeroHpPct.toFixed(1)}%` }),
          el('td', { text: pt.avgDamageDealt.toFixed(1) }),
          el('td', { text: pt.avgDamageTaken.toFixed(1) }),
        ),
      );
    }
    table.appendChild(tbody);
    wrap.appendChild(
      sectionCard('Tabela Krzywej Skalowania', null, el('div', { className: 'dev-table-wrap' }, table)),
    );
  }

  return wrap;
}

/**
 * Symulator Walki & TTK (`simulatorId: 'combat_ttk'`):
 * kompiluje bieżący szkic paczki (`compileContentPack`), uruchamia symulacje `simulateEncounter`
 * oraz `simulateBossScalingCurve` i rysuje karty KPI oraz wykresy SVG.
 */
export const CombatTtkSimulator: DevSimulatorModule = {
  simulatorId: 'combat_ttk',
  title: 'Symulator Walki & TTK',
  description: 'Testuj Win Rate, czas zabicia (TTK) i krzywe skalowania przeciwników oraz bossów na żywym szkicu paczki.',

  renderSimulator(container, ctx) {
    const draw = () => {
      clearChildren(container);
      const state = ctx.store.getState();
      const pack = state.draftPack;
      const presets = pack.libraries.heroBuildPresets as unknown as readonly HeroBuildPresetBlueprint[];
      const classes = pack.registries.classes;
      const weapons = pack.registries.weapons;
      const armors = pack.registries.armors;
      const shields = pack.registries.shields;
      const enemies = pack.registries.enemies;
      const bosses = pack.registries.bosses;

      // Inicjalizacja domyślnych wyborów
      if (!simState.heroPresetId || !presets.some((p) => p.id === simState.heroPresetId)) {
        simState.heroPresetId = presets[0]?.id ?? '';
      }
      if (!simState.customClassId || !classes.some((c) => c.id === simState.customClassId)) {
        simState.customClassId = classes[0]?.id ?? '';
      }
      if (!simState.customWeapon0Id || !weapons.some((w) => w.id === simState.customWeapon0Id)) {
        simState.customWeapon0Id = weapons[0]?.id ?? '';
      }
      if (simState.customWeapon1Id && !weapons.some((w) => w.id === simState.customWeapon1Id)) {
        simState.customWeapon1Id = '';
      }
      if (simState.customArmorId && !armors.some((a) => a.id === simState.customArmorId)) {
        simState.customArmorId = '';
      }
      if (simState.customShieldId && !shields.some((s) => s.id === simState.customShieldId)) {
        simState.customShieldId = '';
      }
      if (!simState.bossId || !bosses.some((b) => b.id === simState.bossId)) {
        simState.bossId = bosses[0]?.id ?? '';
      }
      if (simState.enemySlots.length === 0 && enemies[0]) {
        simState.enemySlots = [{ enemyId: enemies[0].id, count: 1, isElite: false }];
      }

      const runSimulation = () => {
        simState.lastError = null;
        try {
          const heroSpec = buildHeroSpecFromUi(presets, classes);
          if (!heroSpec) {
            simState.lastError = 'Brak zdefiniowanej klasy bohatera w paczce.';
            draw();
            return;
          }

          const corePack = toCoreContentPack(state.draftPack);
          const coreBalance = state.draftBalance as unknown as CoreGameBalanceConfig;
          const compiled = compileContentPack(corePack, {
            balance: coreBalance,
            handlers: DEFAULT_CUSTOM_HANDLERS,
          });

          const compileErrors = compiled.issues
            .filter((i) => i.severity === 'error')
            .map((i) => i.message);
          const compileWarnings = compiled.issues
            .filter((i) => i.severity === 'warning')
            .map((i) => i.message);

          if (!compiled.registries.classes.tryGet(heroSpec.classId)) {
            simState.lastError = `Wybrana klasa "${heroSpec.classId}" nie skompilowała się poprawnie.`;
            draw();
            return;
          }

          const placements: EncounterEnemyPlacement[] = [];
          let summaryLabel = '';

          if (simState.encounterMode === 'boss') {
            const bId = simState.bossId as BossId;
            const bossDef = compiled.registries.bosses.tryGet(bId);
            if (!bossDef) {
              simState.lastError = `Brak skompilowanego bossa "${simState.bossId}".`;
              draw();
              return;
            }
            placements.push({
              definitionKind: 'boss',
              definitionId: bId,
              level: simState.difficultyLevel,
            });
            const escorts = expandSlots(simState.bossEscorts, simState.difficultyLevel);
            placements.push(...escorts);
            summaryLabel = `${bossDef.name}${escorts.length > 0 ? ` + ${escorts.length} eskorty` : ''}`;
          } else {
            const validSlots = simState.enemySlots.filter((s) =>
              Boolean(compiled.registries.enemies.tryGet(s.enemyId as EnemyId)),
            );
            if (validSlots.length === 0) {
              simState.lastError = 'Dodaj co najmniej jednego poprawnego przeciwnika do starcia.';
              draw();
              return;
            }
            placements.push(...expandSlots(validSlots, simState.difficultyLevel));
            summaryLabel = validSlots
              .map((s) => {
                const eDef = compiled.registries.enemies.tryGet(s.enemyId as EnemyId);
                return `${s.count}× ${eDef?.name ?? s.enemyId}${s.isElite ? ' [Elita]' : ''}`;
              })
              .join(' + ');
          }

          const encounterRes = simulateEncounter(
            {
              heroBuild: heroSpec,
              enemies: placements,
              difficultyLevel: simState.difficultyLevel,
              runs: Math.max(5, Math.min(50, Math.floor(simState.iterations))),
              baseSeed: simState.baseSeed,
              maxTurns: 45,
              botMode: simState.botMode,
              arenaWidth: simState.arenaWidth,
              arenaHeight: simState.arenaHeight,
            },
            compiled.registries,
            compiled.balance,
          );

          const difficultyLevels: number[] = [];
          const maxCurve = Math.max(2, Math.min(20, simState.curveMaxLevel));
          const step = simState.curveStep;
          for (let lvl = 1; lvl <= maxCurve; lvl += step) {
            difficultyLevels.push(lvl);
          }

          const curvePoints: ScalingPointView[] = [];
          const runsPerLevel = Math.max(3, Math.min(20, Math.floor(simState.runsPerLevel)));

          if (simState.encounterMode === 'boss' && simState.bossEscorts.length === 0) {
            const bossCurve = simulateBossScalingCurve(
              {
                bossId: simState.bossId as BossId,
                difficultyLevels,
                heroBuild: heroSpec,
                heroLevelScalesWithDifficulty: simState.heroLevelScalesWithDifficulty,
                runsPerLevel,
                baseSeed: simState.baseSeed + 5000,
                maxTurns: 45,
                botMode: simState.botMode,
                arenaWidth: simState.arenaWidth,
                arenaHeight: simState.arenaHeight,
              },
              compiled.registries,
              compiled.balance,
            );
            for (const pt of bossCurve.points) {
              curvePoints.push({
                difficultyLevel: pt.difficultyLevel,
                heroLevel: pt.heroLevel,
                winRatePct: Number((pt.winRate * 100).toFixed(1)),
                avgTtkTurns: Number(pt.avgTurnsToWin.toFixed(2)),
                avgHeroHpPct: Number((pt.avgHeroHpRemainingRatio * 100).toFixed(1)),
                avgDamageDealt: pt.avgDamageDealt,
                avgDamageTaken: pt.avgDamageTaken,
                bossHp: pt.bossHp,
                bossDamageAvg: (pt.bossDamageMin + pt.bossDamageMax) / 2,
              });
            }
          } else {
            const baseHeroLvl = heroSpec.level ?? 1;
            for (let idx = 0; idx < difficultyLevels.length; idx += 1) {
              const lvl = difficultyLevels[idx]!;
              const scaledHeroLvl = simState.heroLevelScalesWithDifficulty
                ? Math.max(1, baseHeroLvl + (lvl - 1))
                : baseHeroLvl;
              const lvlHeroSpec: SimulationHeroBuildSpec = {
                ...heroSpec,
                level: scaledHeroLvl,
                weaponEnhancementLevel: simState.heroLevelScalesWithDifficulty
                  ? Math.max(heroSpec.weaponEnhancementLevel ?? 0, Math.floor((lvl - 1) / 3))
                  : heroSpec.weaponEnhancementLevel,
                armorEnhancementLevel: simState.heroLevelScalesWithDifficulty
                  ? Math.max(heroSpec.armorEnhancementLevel ?? 0, Math.floor((lvl - 1) / 3))
                  : heroSpec.armorEnhancementLevel,
              };

              const lvlPlacements: EncounterEnemyPlacement[] =
                simState.encounterMode === 'boss'
                  ? [
                      {
                        definitionKind: 'boss',
                        definitionId: simState.bossId as BossId,
                        level: lvl,
                      },
                      ...expandSlots(simState.bossEscorts, lvl),
                    ]
                  : expandSlots(simState.enemySlots, lvl);

              const lvlRes = simulateEncounter(
                {
                  heroBuild: lvlHeroSpec,
                  enemies: lvlPlacements,
                  difficultyLevel: lvl,
                  runs: runsPerLevel,
                  baseSeed: simState.baseSeed + 5000 + idx * 1000,
                  maxTurns: 45,
                  botMode: simState.botMode,
                  arenaWidth: simState.arenaWidth,
                  arenaHeight: simState.arenaHeight,
                },
                compiled.registries,
                compiled.balance,
              );

              curvePoints.push({
                difficultyLevel: lvl,
                heroLevel: scaledHeroLvl,
                winRatePct: Number((lvlRes.winRate * 100).toFixed(1)),
                avgTtkTurns: Number(
                  (lvlRes.wins > 0 ? lvlRes.avgTurnsToWin : lvlRes.avgTurnsAllRuns).toFixed(2),
                ),
                avgHeroHpPct: Number((lvlRes.avgHeroHpRemainingRatio * 100).toFixed(1)),
                avgDamageDealt: lvlRes.avgDamageDealt,
                avgDamageTaken: lvlRes.avgDamageTaken,
              });
            }
          }

          simState.lastResult = {
            summaryLabel,
            difficultyLevel: simState.difficultyLevel,
            mode: simState.encounterMode,
            encounter: encounterRes,
            curvePoints,
            compileErrors,
            compileWarnings,
          };
        } catch (err) {
          simState.lastError = err instanceof Error ? err.message : String(err);
        }
        draw();
      };

      // Konfiguracja Bohatera
      const heroModeTabs = el(
        'div',
        { className: 'dev-tabs' },
        btn(
          `Preset Bohatera (${presets.length})`,
          () => {
            simState.heroMode = 'preset';
            draw();
          },
          { size: 'sm', active: simState.heroMode === 'preset' },
        ),
        btn(
          'Własny Build (Klasa + Poziom 1–20)',
          () => {
            simState.heroMode = 'custom';
            draw();
          },
          { size: 'sm', active: simState.heroMode === 'custom' },
        ),
      );

      const heroBody = el('div', { className: 'dev-field-row' });
      if (simState.heroMode === 'preset') {
        const presetOptions: SelectOption<string>[] = presets.map((p) => ({
          value: p.id,
          label: `${p.name} (${p.classId} • Poz. ${p.level})`,
        }));
        const selectedPreset = presets.find((p) => p.id === simState.heroPresetId) ?? presets[0];
        if (presetOptions.length === 0) {
          heroBody.appendChild(
            el('div', {
              className: 'dev-field-hint',
              text: 'Brak presetów w heroBuildPresets.json — użyj zakładki Własny Build.',
            }),
          );
        } else {
          heroBody.appendChild(
            el(
              'div',
              { className: 'dev-grid-2' },
              fieldRow(
                'Preset (heroBuildPresets)',
                selectInput(simState.heroPresetId, presetOptions, (nextId) => {
                  simState.heroPresetId = nextId;
                  draw();
                }),
              ),
              fieldRow(
                'Nadpisz poziom bazowy (1–20)',
                numberInput(
                  simState.presetLevelOverride ?? selectedPreset?.level ?? 1,
                  (lvl) => {
                    simState.presetLevelOverride = Math.max(1, Math.min(20, Math.round(lvl)));
                  },
                  { min: 1, max: 20, step: 1 },
                ),
              ),
            ),
          );
          if (selectedPreset) {
            heroBody.appendChild(
              el('div', {
                className: 'dev-field-hint',
                text: `Bronie: ${(selectedPreset.weaponIds ?? []).join(', ') || 'brak'} • Pancerz: ${selectedPreset.armorId ?? 'brak'} • Tarcza: ${selectedPreset.shieldId ?? 'brak'}`,
              }),
            );
          }
        }
      } else {
        heroBody.appendChild(
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'Klasa (classId)',
              selectInput(simState.customClassId, makeEntryOptions(classes), (v) => {
                simState.customClassId = v;
              }),
            ),
            fieldRow(
              'Poziom bazowy (1–20)',
              numberInput(
                simState.customLevel,
                (v) => {
                  simState.customLevel = Math.max(1, Math.min(20, Math.round(v)));
                },
                { min: 1, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'Ulepszenie broni (+0..+5)',
              numberInput(
                simState.weaponEnhancementLevel,
                (v) => {
                  simState.weaponEnhancementLevel = Math.max(0, Math.min(5, Math.round(v)));
                },
                { min: 0, max: 5, step: 1 },
              ),
            ),
            fieldRow(
              'Broń główna (Slot 0)',
              selectInput(
                simState.customWeapon0Id,
                makeEntryOptions(weapons, '— bez broni (walka wręcz) —'),
                (v) => {
                  simState.customWeapon0Id = v;
                },
              ),
            ),
            fieldRow(
              'Broń zapasowa (Slot 1)',
              selectInput(simState.customWeapon1Id, makeEntryOptions(weapons, '— brak —'), (v) => {
                simState.customWeapon1Id = v;
              }),
            ),
            fieldRow(
              'Pancerz (armorId)',
              selectInput(simState.customArmorId, makeEntryOptions(armors, '— brak —'), (v) => {
                simState.customArmorId = v;
              }),
            ),
            fieldRow(
              'Tarcza (shieldId)',
              selectInput(simState.customShieldId, makeEntryOptions(shields, '— brak —'), (v) => {
                simState.customShieldId = v;
              }),
            ),
            fieldRow(
              'Ulepszenie pancerza/tarczy',
              numberInput(
                simState.armorEnhancementLevel,
                (v) => {
                  simState.armorEnhancementLevel = Math.max(0, Math.min(5, Math.round(v)));
                },
                { min: 0, max: 5, step: 1 },
              ),
            ),
          ),
        );
      }

      // Konfiguracja Przeciwników lub Bossa
      const encTabs = el(
        'div',
        { className: 'dev-tabs' },
        btn(
          'Grupa Przeciwników',
          () => {
            simState.encounterMode = 'enemies';
            draw();
          },
          { size: 'sm', active: simState.encounterMode === 'enemies' },
        ),
        btn(
          'Boss Areny',
          () => {
            simState.encounterMode = 'boss';
            draw();
          },
          { size: 'sm', active: simState.encounterMode === 'boss' },
        ),
      );

      const renderSlotList = (slots: SimEnemySlot[], targetList: 'main' | 'escort'): HTMLElement => {
        const listEl = el('div', { className: 'dev-field-row' });
        slots.forEach((slot, idx) => {
          listEl.appendChild(
            el(
              'div',
              { className: 'dev-row' },
              el(
                'div',
                { style: { flex: '1' } },
                selectInput(slot.enemyId, makeEntryOptions(enemies), (nextId) => {
                  slot.enemyId = nextId;
                }),
              ),
              el(
                'div',
                { style: { width: '72px' } },
                numberInput(
                  slot.count,
                  (cnt) => {
                    slot.count = Math.max(1, Math.min(6, Math.round(cnt)));
                  },
                  { min: 1, max: 6, step: 1 },
                ),
              ),
              checkboxInput(slot.isElite, 'Elita', (isElite) => {
                slot.isElite = isElite;
              }),
              btn(
                '×',
                () => {
                  if (targetList === 'main') {
                    simState.enemySlots = simState.enemySlots.filter((_, i) => i !== idx);
                  } else {
                    simState.bossEscorts = simState.bossEscorts.filter((_, i) => i !== idx);
                  }
                  draw();
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          );
        });
        listEl.appendChild(
          btn(
            targetList === 'main' ? '+ Dodaj przeciwnika do grupy' : '+ Dodaj eskortę do bossa',
            () => {
              const firstEnemy = enemies[0]?.id ?? '';
              if (!firstEnemy) return;
              const nextSlot: SimEnemySlot = { enemyId: firstEnemy, count: 1, isElite: false };
              if (targetList === 'main') {
                simState.enemySlots = [...simState.enemySlots, nextSlot];
              } else {
                simState.bossEscorts = [...simState.bossEscorts, nextSlot];
              }
              draw();
            },
            { size: 'sm', variant: 'primary', disabled: enemies.length === 0 },
          ),
        );
        return listEl;
      };

      const encBody = el('div', { className: 'dev-field-row' });
      if (simState.encounterMode === 'enemies') {
        encBody.appendChild(renderSlotList(simState.enemySlots, 'main'));
      } else {
        encBody.appendChild(
          fieldRow(
            'Boss (bossId)',
            selectInput(simState.bossId, makeEntryOptions(bosses), (v) => {
              simState.bossId = v;
            }),
            { inline: true },
          ),
        );
        encBody.appendChild(fieldRow('Opcjonalna eskorta bossa', renderSlotList(simState.bossEscorts, 'escort')));
      }

      // Parametry symulacji
      const simParamsCard = sectionCard(
        'Konfiguracja Starcia & Krzywej Symulacji',
        btn('▶ Uruchom Symulację TTK', runSimulation, { size: 'sm', variant: 'primary' }),
        el(
          'div',
          { className: 'dev-grid-2' },
          sectionCard('1. Bohater', heroModeTabs, heroBody),
          sectionCard('2. Skład Wrogów / Boss', encTabs, encBody),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Poziom Trudności (1–20)',
            numberInput(
              simState.difficultyLevel,
              (v) => {
                simState.difficultyLevel = Math.max(1, Math.min(20, Math.round(v)));
              },
              { min: 1, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Taktyka bota bohatera (botMode)',
            selectInput(simState.botMode, BOT_MODE_OPTIONS, (v) => {
              simState.botMode = v;
            }),
          ),
          fieldRow(
            'Iteracje starcia (5–50)',
            numberInput(
              simState.iterations,
              (v) => {
                simState.iterations = Math.max(5, Math.min(50, Math.round(v)));
              },
              { min: 5, max: 50, step: 1 },
            ),
          ),
          fieldRow(
            'Maks. poziom na wykresie (5–20)',
            numberInput(
              simState.curveMaxLevel,
              (v) => {
                simState.curveMaxLevel = Math.max(5, Math.min(20, Math.round(v)));
              },
              { min: 5, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Prób na punkt wykresu (3–20)',
            numberInput(
              simState.runsPerLevel,
              (v) => {
                simState.runsPerLevel = Math.max(3, Math.min(20, Math.round(v)));
              },
              { min: 3, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'Ziarno RNG (baseSeed)',
            numberInput(
              simState.baseSeed,
              (v) => {
                simState.baseSeed = Math.round(v);
              },
              { step: 1 },
            ),
          ),
        ),
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(
            simState.heroLevelScalesWithDifficulty,
            'Skaluj poziom bohatera razem z poziomem trudności na krzywej (heroLevelScalesWithDifficulty)',
            (checked) => {
              simState.heroLevelScalesWithDifficulty = checked;
            },
          ),
          fieldRow(
            'Krok krzywej',
            selectInput(
              String(simState.curveStep) as '1' | '2',
              [
                { value: '1', label: 'Co 1 poziom (1..N)' },
                { value: '2', label: 'Co 2 poziomy (1, 3, 5...)' },
              ],
              (v) => {
                simState.curveStep = Number(v) as 1 | 2;
              },
            ),
            { inline: true },
          ),
        ),
      );

      container.appendChild(simParamsCard);

      if (simState.lastError) {
        container.appendChild(
          sectionCard('Błąd Symulacji', badge('Error', 'error'), el('div', { text: simState.lastError })),
        );
      }

      if (simState.lastResult) {
        container.appendChild(renderSimulationResults(simState.lastResult));
      } else {
        container.appendChild(
          el('div', {
            className: 'dev-empty-state',
            text: 'Wybierz bohatera oraz przeciwników/bossa i kliknij "▶ Uruchom Symulację TTK", aby skompilować bieżący szkic paczki i wyliczyć Win Rate, TTK oraz wykresy SVG.',
          }),
        );
      }
    };

    draw();
  },
};
