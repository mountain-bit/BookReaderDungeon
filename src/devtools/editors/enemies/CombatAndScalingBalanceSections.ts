import { DEFAULT_BALANCE_CONFIG } from '../../../game/core/balance/balanceConfig';
import type {
  BossScalingConfig,
  CombatBalanceConfig,
  CoverLosBalanceConfig,
  EnemyScalingConfig,
} from '../../../game/core/balance/balanceCombatWorldTypes';
import { evaluateNumericCurve, type NumericCurveSpec } from '../../../game/core/balance/curves';
import type { StatKey } from '../../../game/core/shared/baseTypes';
import type { GameBalanceConfig } from '../../api/types';
import { renderSvgLineChart } from '../../canvas/svgChart';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
} from '../../components/devDomHelpers';
import type { BalanceEditorSection } from '../../studio/moduleRegistry';

const STAT_GROWTH_LABELS: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'speed', label: 'speed' },
  { key: 'reflex', label: 'reflex' },
  { key: 'strength', label: 'strength' },
  { key: 'agility', label: 'agility' },
  { key: 'intelligence', label: 'intelligence' },
];

function sampleCurve1To20(spec: NumericCurveSpec, multiplier = 1): number[] {
  const out: number[] = [];
  for (let lvl = 1; lvl <= 20; lvl += 1) {
    out.push(Number((evaluateNumericCurve(spec, lvl) * multiplier).toFixed(2)));
  }
  return out;
}

function getSection<T extends object>(
  balance: GameBalanceConfig,
  key: 'combat' | 'enemies' | 'bosses',
  fallback: T,
): T {
  const raw = balance[key] as Partial<T> | undefined;
  return { ...fallback, ...(raw ?? {}) };
}

/**
 * Sekcja balansu `'combat'`: parametry mitigacji pancerza, limity krytów/bloku, AI/telegrafy oraz pełna konfiguracja 4-ray `coverLos`.
 */
export const combatBalanceSection: BalanceEditorSection = {
  sectionId: 'combat',
  title: '4. Walka, Pancerz & LOS',
  description: 'Mitigacja pancerza, capy kryta i bloku, limity kroków AI oraz parametry 4-promieniowego LOS i osłon.',

  renderSection(container, balance, _ctx, onChange) {
    const rawCombat = getSection<CombatBalanceConfig>(
      balance,
      'combat',
      DEFAULT_BALANCE_CONFIG.combat,
    );
    const coverLos: CoverLosBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
      ...(rawCombat.coverLos ?? {}),
    };
    const combat: CombatBalanceConfig = { ...rawCombat, coverLos };

    const updateCombat = (fields: Partial<CombatBalanceConfig>, ck?: string) => {
      onChange(
        {
          ...balance,
          combat: { ...combat, ...fields } as unknown as Record<string, unknown>,
        },
        ck ? { coalesceKey: ck } : undefined,
      );
    };

    const updateCoverLos = (fields: Partial<CoverLosBalanceConfig>, ck?: string) => {
      updateCombat({ coverLos: { ...coverLos, ...fields } }, ck);
    };

    // Podgląd mitigacji pancerza
    const mitigationSamples = [0, 5, 10, 15, 25, 40];
    const mitigationTable = el('table', { className: 'dev-table' });
    const headRow = el('tr', undefined, el('th', { text: 'Pancerz (Armor)' }));
    const multRow = el('tr', undefined, el('th', { text: 'Mnożnik DMG' }));
    const redRow = el('tr', undefined, el('th', { text: 'Redukcja %' }));

    for (const armor of mitigationSamples) {
      const denom = Math.max(1, combat.armorMitigationBase + armor * combat.armorMitigationFactor);
      const dmgMult = combat.armorMitigationBase / denom;
      const reduction = (1 - dmgMult) * 100;
      headRow.appendChild(el('th', { text: String(armor) }));
      multRow.appendChild(el('td', { text: `${(dmgMult * 100).toFixed(1)}%` }));
      redRow.appendChild(el('td', { text: `-${reduction.toFixed(1)}%` }));
    }
    mitigationTable.append(el('thead', undefined, headRow), el('tbody', undefined, multRow, redRow));

    container.appendChild(
      sectionCard(
        'Mitigacja Pancerza, Kryty, Blok & Limity Tury',
        badge('combat', 'accent'),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'armorMitigationBase',
            numberInput(
              combat.armorMitigationBase,
              (armorMitigationBase) => updateCombat({ armorMitigationBase }, 'combat.armorBase'),
              { min: 1, step: 5 },
            ),
          ),
          fieldRow(
            'armorMitigationFactor',
            numberInput(
              combat.armorMitigationFactor,
              (armorMitigationFactor) => updateCombat({ armorMitigationFactor }, 'combat.armorFactor'),
              { min: 0, step: 0.25 },
            ),
          ),
          fieldRow(
            'attackCritChanceCap (0..1)',
            numberInput(
              combat.attackCritChanceCap,
              (attackCritChanceCap) => updateCombat({ attackCritChanceCap }, 'combat.atkCritCap'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'enemyCritChanceCap (0..1)',
            numberInput(
              combat.enemyCritChanceCap,
              (enemyCritChanceCap) => updateCombat({ enemyCritChanceCap }, 'combat.enemyCritCap'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'raiseShieldBlockChanceCap (0..1)',
            numberInput(
              combat.raiseShieldBlockChanceCap,
              (raiseShieldBlockChanceCap) =>
                updateCombat({ raiseShieldBlockChanceCap }, 'combat.shieldCap'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'arenaClearedBonusScore',
            numberInput(
              combat.arenaClearedBonusScore,
              (arenaClearedBonusScore) => updateCombat({ arenaClearedBonusScore }, 'combat.clearScore'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'maxAiStepsPerTurn',
            numberInput(
              combat.maxAiStepsPerTurn,
              (maxAiStepsPerTurn) => updateCombat({ maxAiStepsPerTurn }, 'combat.maxAiSteps'),
              { min: 1, max: 20, step: 1 },
            ),
          ),
          fieldRow(
            'enemyTelegraphApCost',
            numberInput(
              combat.enemyTelegraphApCost,
              (enemyTelegraphApCost) => updateCombat({ enemyTelegraphApCost }, 'combat.teleApCost'),
              { min: 0, max: 4, step: 1 },
            ),
          ),
          fieldRow(
            'defaultTileStatusDuration',
            numberInput(
              combat.defaultTileStatusDuration,
              (defaultTileStatusDuration) =>
                updateCombat({ defaultTileStatusDuration }, 'combat.tileStDur'),
              { min: 1, max: 10, step: 1 },
            ),
          ),
        ),
        fieldRow(
          'Podgląd redukcji obrażeń wg pancerza (base / (base + armor × factor))',
          el('div', { className: 'dev-table-wrap' }, mitigationTable),
        ),
      ),
    );

    // Ray weights [0..3]
    const rayWeights = coverLos.rayWeights ?? [1, 1, 1, 1];
    const rayInputs = el('div', { className: 'dev-grid-2' });
    for (let i = 0; i < 4; i += 1) {
      const val = rayWeights[i] ?? 1;
      rayInputs.appendChild(
        fieldRow(
          `rayWeights[${i}]`,
          numberInput(
            val,
            (nextVal) => {
              const next: [number, number, number, number] = [
                i === 0 ? nextVal : (rayWeights[0] ?? 1),
                i === 1 ? nextVal : (rayWeights[1] ?? 1),
                i === 2 ? nextVal : (rayWeights[2] ?? 1),
                i === 3 ? nextVal : (rayWeights[3] ?? 1),
              ];
              updateCoverLos({ rayWeights: next }, `combat.rayWeights.${i}`);
            },
            { min: 0, step: 0.1 },
          ),
          { inline: true },
        ),
      );
    }

    container.appendChild(
      sectionCard(
        '4-Ray LOS, Narożniki & Zasady Osłon (coverLos)',
        badge('coverLos', 'accent'),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'cornerEpsilon',
            numberInput(
              coverLos.cornerEpsilon,
              (cornerEpsilon) => updateCoverLos({ cornerEpsilon }, 'combat.cl.eps'),
              { min: 0.001, max: 0.4, step: 0.005 },
            ),
          ),
          fieldRow(
            'minVisibleRaysToSee',
            numberInput(
              coverLos.minVisibleRaysToSee,
              (minVisibleRaysToSee) => updateCoverLos({ minVisibleRaysToSee }, 'combat.cl.minRays'),
              { min: 1, max: 4, step: 1 },
            ),
          ),
          fieldRow(
            'coverPenaltyMultiplierMax',
            numberInput(
              coverLos.coverPenaltyMultiplierMax,
              (coverPenaltyMultiplierMax) =>
                updateCoverLos({ coverPenaltyMultiplierMax }, 'combat.cl.covMax'),
              { min: 0, max: 5, step: 0.1 },
            ),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          checkboxInput(coverLos.unitProvidesCover, 'unitProvidesCover', (unitProvidesCover) =>
            updateCoverLos({ unitProvidesCover }),
          ),
          checkboxInput(
            coverLos.ignoreAttackerAdjacentHalfCover,
            'ignoreAttackerAdjacentHalfCover',
            (ignoreAttackerAdjacentHalfCover) => updateCoverLos({ ignoreAttackerAdjacentHalfCover }),
          ),
          checkboxInput(
            coverLos.diagonalPinchBlocksFull,
            'diagonalPinchBlocksFull',
            (diagonalPinchBlocksFull) => updateCoverLos({ diagonalPinchBlocksFull }),
          ),
        ),
        fieldRow('Wagi 4 promieni (rayWeights)', rayInputs),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'halfCoverBaseWeight',
            numberInput(
              coverLos.halfCoverBaseWeight,
              (halfCoverBaseWeight) => updateCoverLos({ halfCoverBaseWeight }, 'combat.cl.hcBase'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'halfCoverStackDecay',
            numberInput(
              coverLos.halfCoverStackDecay,
              (halfCoverStackDecay) => updateCoverLos({ halfCoverStackDecay }, 'combat.cl.hcDecay'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'halfCoverMinBaseWeight',
            numberInput(
              coverLos.halfCoverMinBaseWeight,
              (halfCoverMinBaseWeight) => updateCoverLos({ halfCoverMinBaseWeight }, 'combat.cl.hcMinBase'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'halfCoverMinClampedWeight',
            numberInput(
              coverLos.halfCoverMinClampedWeight,
              (halfCoverMinClampedWeight) =>
                updateCoverLos({ halfCoverMinClampedWeight }, 'combat.cl.hcMinClamp'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'defaultOptimalRangeRatio',
            numberInput(
              coverLos.defaultOptimalRangeRatio,
              (defaultOptimalRangeRatio) =>
                updateCoverLos({ defaultOptimalRangeRatio }, 'combat.cl.optRatio'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'fallbackOptimalRangeInfinite',
            numberInput(
              coverLos.fallbackOptimalRangeInfinite,
              (fallbackOptimalRangeInfinite) =>
                updateCoverLos({ fallbackOptimalRangeInfinite }, 'combat.cl.optInf'),
              { min: 1, step: 0.5 },
            ),
          ),
          fieldRow(
            'defaultRangeFalloffPerTile',
            numberInput(
              coverLos.defaultRangeFalloffPerTile,
              (defaultRangeFalloffPerTile) =>
                updateCoverLos({ defaultRangeFalloffPerTile }, 'combat.cl.falloff'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'weaponFallbackRangeFalloff',
            numberInput(
              coverLos.weaponFallbackRangeFalloff,
              (weaponFallbackRangeFalloff) =>
                updateCoverLos({ weaponFallbackRangeFalloff }, 'combat.cl.wpFalloff'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'minDistanceWeight',
            numberInput(
              coverLos.minDistanceWeight,
              (minDistanceWeight) => updateCoverLos({ minDistanceWeight }, 'combat.cl.minDistW'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'maxDefenderEvasion',
            numberInput(
              coverLos.maxDefenderEvasion,
              (maxDefenderEvasion) => updateCoverLos({ maxDefenderEvasion }, 'combat.cl.maxEva'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'minBaseCombatAccuracy',
            numberInput(
              coverLos.minBaseCombatAccuracy,
              (minBaseCombatAccuracy) =>
                updateCoverLos({ minBaseCombatAccuracy }, 'combat.cl.minBaseAcc'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'minFinalHitChance',
            numberInput(
              coverLos.minFinalHitChance,
              (minFinalHitChance) => updateCoverLos({ minFinalHitChance }, 'combat.cl.minHit'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'defaultWeaponAccuracy',
            numberInput(
              coverLos.defaultWeaponAccuracy,
              (defaultWeaponAccuracy) =>
                updateCoverLos({ defaultWeaponAccuracy }, 'combat.cl.defWpAcc'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'defaultEnemyAccuracy',
            numberInput(
              coverLos.defaultEnemyAccuracy,
              (defaultEnemyAccuracy) =>
                updateCoverLos({ defaultEnemyAccuracy }, 'combat.cl.defEnAcc'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'defaultAbilityAccuracy',
            numberInput(
              coverLos.defaultAbilityAccuracy,
              (defaultAbilityAccuracy) =>
                updateCoverLos({ defaultAbilityAccuracy }, 'combat.cl.defAbAcc'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
        ),
      ),
    );
  },
};

function renderMultiLevelCurvePreview(
  title: string,
  curves: {
    readonly hpCurve: NumericCurveSpec;
    readonly damageCurve: NumericCurveSpec;
    readonly xpCurve: NumericCurveSpec;
    readonly essenceCurve: NumericCurveSpec;
  },
  eliteHpMultiplier?: number,
): HTMLElement {
  const chartBox = el('div');
  const xLabels = Array.from({ length: 20 }, (_, i) => String(i + 1));

  const series = [
    {
      id: 'hp',
      label: 'Mnożnik HP',
      color: '#34d399',
      values: sampleCurve1To20(curves.hpCurve),
    },
    ...(eliteHpMultiplier !== undefined && eliteHpMultiplier !== 1
      ? [
          {
            id: 'hp_elite',
            label: `Elita HP (×${eliteHpMultiplier})`,
            color: '#f59e0b',
            values: sampleCurve1To20(curves.hpCurve, eliteHpMultiplier),
            dashed: true,
          },
        ]
      : []),
    {
      id: 'damage',
      label: 'Mnożnik DMG',
      color: '#f87171',
      values: sampleCurve1To20(curves.damageCurve),
    },
    {
      id: 'xp',
      label: 'Mnożnik XP',
      color: '#38bdf8',
      values: sampleCurve1To20(curves.xpCurve),
    },
    {
      id: 'essence',
      label: 'Mnożnik Esencji',
      color: '#a78bfa',
      values: sampleCurve1To20(curves.essenceCurve),
      dashed: true,
    },
  ];

  renderSvgLineChart(chartBox, {
    width: 680,
    height: 210,
    xLabels,
    yUnit: '×',
    series,
  });

  return sectionCard(title, badge('Poziomy 1–20', 'accent'), chartBox);
}

/**
 * Sekcja balansu `'enemies'`: 4 krzywe skalowania + zbiorczy wykres SVG,
 * przyrosty statystyk/AP/MP, limity `caps` oraz `eliteModifiers`.
 */
export const enemiesBalanceSection: BalanceEditorSection = {
  sectionId: 'enemies',
  title: '6. Skalowanie Wrogów',
  description: 'Krzywe skalowania HP/DMG/XP/Esencji, formuły AP/MP, limity statystyk oraz mnożniki Elity.',

  renderSection(container, balance, ctx, onChange) {
    const raw = getSection<EnemyScalingConfig>(
      balance,
      'enemies',
      DEFAULT_BALANCE_CONFIG.enemies,
    );
    const enemiesCfg: EnemyScalingConfig = {
      ...raw,
      statGrowthMultipliers: {
        ...DEFAULT_BALANCE_CONFIG.enemies.statGrowthMultipliers,
        ...(raw.statGrowthMultipliers ?? {}),
      },
      caps: {
        ...DEFAULT_BALANCE_CONFIG.enemies.caps,
        ...(raw.caps ?? {}),
      },
      eliteModifiers: {
        ...DEFAULT_BALANCE_CONFIG.enemies.eliteModifiers,
        ...(raw.eliteModifiers ?? {}),
      },
    };

    const baselineEnemies = ctx.store.getState().baselineBalance?.enemies as
      | Partial<EnemyScalingConfig>
      | undefined;

    const updateEnemies = (fields: Partial<EnemyScalingConfig>, ck?: string) => {
      onChange(
        {
          ...balance,
          enemies: { ...enemiesCfg, ...fields } as unknown as Record<string, unknown>,
        },
        ck ? { coalesceKey: ck } : undefined,
      );
    };

    // 1. Zbiorczy wykres 4 krzywych
    container.appendChild(
      renderMultiLevelCurvePreview(
        'Zbiorczy Wykres Krzywych Skalowania Wrogów (Poziomy 1–20)',
        enemiesCfg,
        enemiesCfg.eliteModifiers.hpMultiplier,
      ),
    );

    // 2. 4 krzywe przez ctx.renderCurveEditor
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa HP (enemies.hpCurve)',
        enemiesCfg.hpCurve,
        (hpCurve, ck) => updateEnemies({ hpCurve }, ck ?? 'enemies.hpCurve'),
        baselineEnemies?.hpCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa Obrażeń (enemies.damageCurve)',
        enemiesCfg.damageCurve,
        (damageCurve, ck) => updateEnemies({ damageCurve }, ck ?? 'enemies.damageCurve'),
        baselineEnemies?.damageCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa XP (enemies.xpCurve)',
        enemiesCfg.xpCurve,
        (xpCurve, ck) => updateEnemies({ xpCurve }, ck ?? 'enemies.xpCurve'),
        baselineEnemies?.xpCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa Esencji (enemies.essenceCurve)',
        enemiesCfg.essenceCurve,
        (essenceCurve, ck) => updateEnemies({ essenceCurve }, ck ?? 'enemies.essenceCurve'),
        baselineEnemies?.essenceCurve,
      ),
    );

    // 3. Przyrost statystyk, formuły AP/MP i przeliczniki ataku
    const growthGrid = el('div', { className: 'dev-grid-3' });
    for (const sMeta of STAT_GROWTH_LABELS) {
      growthGrid.appendChild(
        fieldRow(
          `statGrowthMultipliers.${sMeta.label}`,
          numberInput(
            enemiesCfg.statGrowthMultipliers[sMeta.key] ?? 0.5,
            (val) =>
              updateEnemies(
                {
                  statGrowthMultipliers: {
                    ...enemiesCfg.statGrowthMultipliers,
                    [sMeta.key]: val,
                  },
                },
                `enemies.growth.${sMeta.key}`,
              ),
            { min: 0, step: 0.05 },
          ),
        ),
      );
    }

    const thresholdsWrap = el('div', { className: 'dev-row' });
    const thresholds = enemiesCfg.apReflexThresholds ?? [];
    thresholds.forEach((thr, idx) => {
      const box = numberInput(
        thr,
        (nextVal) => {
          const next = [...thresholds];
          next[idx] = nextVal;
          updateEnemies({ apReflexThresholds: next }, `enemies.apThr.${idx}`);
        },
        { min: 1, step: 1 },
      );
      box.style.width = '76px';
      thresholdsWrap.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          box,
          btn(
            '×',
            () => updateEnemies({ apReflexThresholds: thresholds.filter((_, i) => i !== idx) }),
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    });
    thresholdsWrap.appendChild(
      btn(
        '+ Próg Refleksu',
        () => {
          const last = thresholds[thresholds.length - 1] ?? 10;
          updateEnemies({ apReflexThresholds: [...thresholds, last + 8] });
        },
        { size: 'sm', variant: 'primary' },
      ),
    );

    container.appendChild(
      sectionCard(
        'Przyrost Statystyk, Formuły AP/MP & Przeliczniki Walki',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'statBonusPerLevel',
            numberInput(
              enemiesCfg.statBonusPerLevel,
              (statBonusPerLevel) => updateEnemies({ statBonusPerLevel }, 'enemies.statBonus'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'armorPerLevel',
            numberInput(
              enemiesCfg.armorPerLevel,
              (armorPerLevel) => updateEnemies({ armorPerLevel }, 'enemies.armorPerLvl'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'evasionPerLevel',
            numberInput(
              enemiesCfg.evasionPerLevel,
              (evasionPerLevel) => updateEnemies({ evasionPerLevel }, 'enemies.evaPerLvl'),
              { min: 0, step: 0.005 },
            ),
          ),
          fieldRow(
            'accuracyBonusPerLevel',
            numberInput(
              enemiesCfg.accuracyBonusPerLevel,
              (accuracyBonusPerLevel) =>
                updateEnemies({ accuracyBonusPerLevel }, 'enemies.accPerLvl'),
              { min: 0, step: 0.005 },
            ),
          ),
          fieldRow(
            'apBase',
            numberInput(
              enemiesCfg.apBase,
              (apBase) => updateEnemies({ apBase }, 'enemies.apBase'),
              { min: 1, max: 6, step: 1 },
            ),
          ),
          fieldRow(
            'mpBase',
            numberInput(
              enemiesCfg.mpBase,
              (mpBase) => updateEnemies({ mpBase }, 'enemies.mpBase'),
              { min: 0, max: 10, step: 1 },
            ),
          ),
          fieldRow(
            'mpSpeedDivisor',
            numberInput(
              enemiesCfg.mpSpeedDivisor,
              (mpSpeedDivisor) => updateEnemies({ mpSpeedDivisor }, 'enemies.mpDiv'),
              { min: 1, step: 0.5 },
            ),
          ),
          fieldRow(
            'baseCritChance',
            numberInput(
              enemiesCfg.baseCritChance,
              (baseCritChance) => updateEnemies({ baseCritChance }, 'enemies.critCh'),
              { min: 0, max: 1, step: 0.01 },
            ),
          ),
          fieldRow(
            'baseCritMultiplier',
            numberInput(
              enemiesCfg.baseCritMultiplier,
              (baseCritMultiplier) => updateEnemies({ baseCritMultiplier }, 'enemies.critMult'),
              { min: 1, max: 4, step: 0.05 },
            ),
          ),
          fieldRow(
            'meleeAttackBonusPerStrength',
            numberInput(
              enemiesCfg.meleeAttackBonusPerStrength,
              (meleeAttackBonusPerStrength) =>
                updateEnemies({ meleeAttackBonusPerStrength }, 'enemies.meleeStr'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'rangedAttackBonusPerAgility',
            numberInput(
              enemiesCfg.rangedAttackBonusPerAgility,
              (rangedAttackBonusPerAgility) =>
                updateEnemies({ rangedAttackBonusPerAgility }, 'enemies.rngAgi'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'spellPowerPerIntelligence',
            numberInput(
              enemiesCfg.spellPowerPerIntelligence,
              (spellPowerPerIntelligence) =>
                updateEnemies({ spellPowerPerIntelligence }, 'enemies.spellInt'),
              { min: 0, step: 0.1 },
            ),
          ),
        ),
        fieldRow('Progi Refleksu dla dodatkowych AP (apReflexThresholds)', thresholdsWrap),
        fieldRow('Mnożniki wzrostu statystyk (statGrowthMultipliers)', growthGrid),
      ),
    );

    // 4. Caps
    const caps = enemiesCfg.caps;
    const updateCaps = (fields: Partial<EnemyScalingConfig['caps']>, ck?: string) => {
      updateEnemies({ caps: { ...caps, ...fields } }, ck);
    };
    container.appendChild(
      sectionCard(
        'Limity Statystyk Przeciwników (caps)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'minStat',
            numberInput(caps.minStat, (minStat) => updateCaps({ minStat }, 'enemies.caps.minStat'), {
              min: 0,
              step: 1,
            }),
          ),
          fieldRow(
            'maxStat',
            numberInput(caps.maxStat, (maxStat) => updateCaps({ maxStat }, 'enemies.caps.maxStat'), {
              min: 1,
              step: 10,
            }),
          ),
          fieldRow(
            'maxHp',
            numberInput(caps.maxHp, (maxHp) => updateCaps({ maxHp }, 'enemies.caps.maxHp'), {
              min: 1,
              step: 100,
            }),
          ),
          fieldRow(
            'maxArmor',
            numberInput(caps.maxArmor, (maxArmor) => updateCaps({ maxArmor }, 'enemies.caps.maxArmor'), {
              min: 0,
              step: 5,
            }),
          ),
          fieldRow(
            'maxMovementPoints',
            numberInput(
              caps.maxMovementPoints,
              (maxMovementPoints) => updateCaps({ maxMovementPoints }, 'enemies.caps.maxMp'),
              { min: 1, step: 1 },
            ),
          ),
          fieldRow(
            'maxActionPoints',
            numberInput(
              caps.maxActionPoints,
              (maxActionPoints) => updateCaps({ maxActionPoints }, 'enemies.caps.maxAp'),
              { min: 1, step: 1 },
            ),
          ),
          fieldRow(
            'maxEvasion',
            numberInput(caps.maxEvasion, (maxEvasion) => updateCaps({ maxEvasion }, 'enemies.caps.maxEva'), {
              min: 0,
              max: 1,
              step: 0.05,
            }),
          ),
          fieldRow(
            'maxCritChance',
            numberInput(
              caps.maxCritChance,
              (maxCritChance) => updateCaps({ maxCritChance }, 'enemies.caps.maxCritCh'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'maxCritMultiplier',
            numberInput(
              caps.maxCritMultiplier,
              (maxCritMultiplier) => updateCaps({ maxCritMultiplier }, 'enemies.caps.maxCritMult'),
              { min: 1, step: 0.1 },
            ),
          ),
          fieldRow(
            'maxBlockChance',
            numberInput(
              caps.maxBlockChance,
              (maxBlockChance) => updateCaps({ maxBlockChance }, 'enemies.caps.maxBlkCh'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'maxBlockDamageReduction',
            numberInput(
              caps.maxBlockDamageReduction,
              (maxBlockDamageReduction) => updateCaps({ maxBlockDamageReduction }, 'enemies.caps.maxBlkRed'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
        ),
      ),
    );

    // 5. Elite Modifiers
    const elite = enemiesCfg.eliteModifiers;
    const updateElite = (fields: Partial<EnemyScalingConfig['eliteModifiers']>, ck?: string) => {
      updateEnemies({ eliteModifiers: { ...elite, ...fields } }, ck);
    };
    container.appendChild(
      sectionCard(
        'Modyfikatory Elitarnych Przeciwników (eliteModifiers)',
        badge('Elite', 'warn'),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'hpMultiplier',
            numberInput(
              elite.hpMultiplier,
              (hpMultiplier) => updateElite({ hpMultiplier }, 'enemies.elite.hp'),
              { min: 0.5, step: 0.05 },
            ),
          ),
          fieldRow(
            'damageMultiplier',
            numberInput(
              elite.damageMultiplier,
              (damageMultiplier) => updateElite({ damageMultiplier }, 'enemies.elite.dmg'),
              { min: 0.5, step: 0.05 },
            ),
          ),
          fieldRow(
            'armorBonus',
            numberInput(
              elite.armorBonus,
              (armorBonus) => updateElite({ armorBonus }, 'enemies.elite.armor'),
              { min: 0, step: 1 },
            ),
          ),
          fieldRow(
            'xpMultiplier',
            numberInput(
              elite.xpMultiplier,
              (xpMultiplier) => updateElite({ xpMultiplier }, 'enemies.elite.xp'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'essenceMultiplier',
            numberInput(
              elite.essenceMultiplier,
              (essenceMultiplier) => updateElite({ essenceMultiplier }, 'enemies.elite.ess'),
              { min: 0, step: 0.05 },
            ),
          ),
        ),
      ),
    );
  },
};

/**
 * Sekcja balansu `'bosses'`: 4 krzywe skalowania bossów + wykres SVG oraz ustawienia faz i przywołań.
 */
export const bossesBalanceSection: BalanceEditorSection = {
  sectionId: 'bosses',
  title: '7. Skalowanie Bossów',
  description: 'Krzywe skalowania HP/DMG/XP/Esencji bossów oraz ustawienia przejść fazowych i sług.',

  renderSection(container, balance, ctx, onChange) {
    const bossesCfg = getSection<BossScalingConfig>(
      balance,
      'bosses',
      DEFAULT_BALANCE_CONFIG.bosses,
    );
    const baselineBosses = ctx.store.getState().baselineBalance?.bosses as
      | Partial<BossScalingConfig>
      | undefined;

    const updateBosses = (fields: Partial<BossScalingConfig>, ck?: string) => {
      onChange(
        {
          ...balance,
          bosses: { ...bossesCfg, ...fields } as unknown as Record<string, unknown>,
        },
        ck ? { coalesceKey: ck } : undefined,
      );
    };

    // 1. Zbiorczy wykres SVG
    container.appendChild(
      renderMultiLevelCurvePreview(
        'Zbiorczy Wykres Krzywych Skalowania Bossów (Poziomy 1–20)',
        bossesCfg,
      ),
    );

    // 2. 4 krzywe przez ctx.renderCurveEditor
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa HP Bossów (bosses.hpCurve)',
        bossesCfg.hpCurve,
        (hpCurve, ck) => updateBosses({ hpCurve }, ck ?? 'bosses.hpCurve'),
        baselineBosses?.hpCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa Obrażeń Bossów (bosses.damageCurve)',
        bossesCfg.damageCurve,
        (damageCurve, ck) => updateBosses({ damageCurve }, ck ?? 'bosses.damageCurve'),
        baselineBosses?.damageCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa XP Bossów (bosses.xpCurve)',
        bossesCfg.xpCurve,
        (xpCurve, ck) => updateBosses({ xpCurve }, ck ?? 'bosses.xpCurve'),
        baselineBosses?.xpCurve,
      ),
    );
    container.appendChild(
      ctx.renderCurveEditor(
        'Krzywa Esencji Bossów (bosses.essenceCurve)',
        bossesCfg.essenceCurve,
        (essenceCurve, ck) => updateBosses({ essenceCurve }, ck ?? 'bosses.essenceCurve'),
        baselineBosses?.essenceCurve,
      ),
    );

    // 3. Skalowanie poziomów & przejścia fazowe
    container.appendChild(
      sectionCard(
        'Ustawienia Faz Bossów, Przywołań & Przyrostu Statystyk',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'statBonusPerLevel',
            numberInput(
              bossesCfg.statBonusPerLevel,
              (statBonusPerLevel) => updateBosses({ statBonusPerLevel }, 'bosses.statBonus'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'armorPerLevel',
            numberInput(
              bossesCfg.armorPerLevel,
              (armorPerLevel) => updateBosses({ armorPerLevel }, 'bosses.armorPerLvl'),
              { min: 0, step: 0.1 },
            ),
          ),
          fieldRow(
            'evasionPerLevel',
            numberInput(
              bossesCfg.evasionPerLevel,
              (evasionPerLevel) => updateBosses({ evasionPerLevel }, 'bosses.evaPerLvl'),
              { min: 0, step: 0.005 },
            ),
          ),
          fieldRow(
            'summonedMinionLevelOffset',
            numberInput(
              bossesCfg.summonedMinionLevelOffset,
              (summonedMinionLevelOffset) =>
                updateBosses({ summonedMinionLevelOffset }, 'bosses.minionOffset'),
              { min: -5, max: 10, step: 1 },
            ),
          ),
          fieldRow(
            'phaseTelegraphDefaultDelay',
            numberInput(
              bossesCfg.phaseTelegraphDefaultDelay,
              (phaseTelegraphDefaultDelay) =>
                updateBosses({ phaseTelegraphDefaultDelay }, 'bosses.teleDelay'),
              { min: 1, max: 5, step: 1 },
            ),
          ),
        ),
        checkboxInput(
          Boolean(bossesCfg.allowMultiPhaseTransitionPerHit),
          'Pozwól na przeskoczenie wielu faz w jednym uderzeniu (allowMultiPhaseTransitionPerHit)',
          (allowMultiPhaseTransitionPerHit) => updateBosses({ allowMultiPhaseTransitionPerHit }),
        ),
      ),
    );
  },
};
