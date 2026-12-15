import {
  DEFAULT_BALANCE_CONFIG,
  type ArenaGenBalanceConfig,
  type ArenaNodeType,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import {
  compileContentPack,
  mergeBalanceConfig,
} from '../../../game/core/blueprints/compiler';
import {
  generateArena,
  type GeneratedArenaSpec,
} from '../../../game/core/dream/arenaGenerator';
import { getTile, type TileKind } from '../../../game/core/grid';
import type {
  BossId,
  DomainId,
  DreamMapNode,
  EnemyId,
  EntityInstanceId,
  InteractableId,
} from '../../../game/core/shared/types';
import { drawCharacterToSurface } from '../../../game/visual/characterSpriteDrawer';
import {
  drawTileToSurface,
  drawVisualSpecToSurface,
} from '../../../game/visual/visualSpecDrawer';
import { toCoreContentPack, type GameBalanceConfig } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
import { renderSvgLineChart } from '../../canvas/svgChart';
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
} from '../../components/devDomHelpers';
import type { BalanceEditorSection, StudioContext } from '../../studio/moduleRegistry';

const ARENA_NODE_TYPES: readonly ArenaNodeType[] = [
  'resource_grove',
  'combat_arena',
  'elite_arena',
  'boss_arena',
];

const BUDGET_NODE_TYPES: readonly Exclude<ArenaNodeType, 'boss_arena'>[] = [
  'resource_grove',
  'combat_arena',
  'elite_arena',
];

const BIOME_WEIGHT_TILES: readonly Exclude<TileKind, 'exit_portal'>[] = [
  'floor',
  'brush',
  'low_cover',
  'wall',
  'water',
  'hazard',
];

const NODE_TYPE_LABELS: Readonly<Record<ArenaNodeType, string>> = {
  resource_grove: 'Gaj zasobów (resource_grove)',
  combat_arena: 'Arena walki (combat_arena)',
  elite_arena: 'Elitarna arena (elite_arena)',
  boss_arena: 'Arena bossa (boss_arena)',
};

const NODE_TYPE_OPTIONS: readonly SelectOption<ArenaNodeType>[] = ARENA_NODE_TYPES.map((nt) => ({
  value: nt,
  label: NODE_TYPE_LABELS[nt],
}));

interface ArenaPreviewState {
  seed: number;
  nodeType: ArenaNodeType;
  difficulty: number;
  themeDomainId: string;
  usePresets: boolean;
}

const previewState: ArenaPreviewState = {
  seed: 4201337,
  nodeType: 'combat_arena',
  difficulty: 3,
  themeDomainId: 'domain:forestry',
  usePresets: false,
};

function normalizeArenaGenConfig(raw: unknown): ArenaGenBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.arenaGen;
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<ArenaGenBalanceConfig>;

  return {
    ...def,
    ...obj,
    dimensionsByNodeType: {
      resource_grove: { ...def.dimensionsByNodeType.resource_grove, ...(obj.dimensionsByNodeType?.resource_grove ?? {}) },
      combat_arena: { ...def.dimensionsByNodeType.combat_arena, ...(obj.dimensionsByNodeType?.combat_arena ?? {}) },
      elite_arena: { ...def.dimensionsByNodeType.elite_arena, ...(obj.dimensionsByNodeType?.elite_arena ?? {}) },
      boss_arena: { ...def.dimensionsByNodeType.boss_arena, ...(obj.dimensionsByNodeType?.boss_arena ?? {}) },
    },
    fallbackBiomeTerrainWeights: {
      ...def.fallbackBiomeTerrainWeights,
      ...(obj.fallbackBiomeTerrainWeights ?? {}),
    },
    encounterBudgets: {
      resource_grove: { ...def.encounterBudgets.resource_grove, ...(obj.encounterBudgets?.resource_grove ?? {}) },
      combat_arena: { ...def.encounterBudgets.combat_arena, ...(obj.encounterBudgets?.combat_arena ?? {}) },
      elite_arena: { ...def.encounterBudgets.elite_arena, ...(obj.encounterBudgets?.elite_arena ?? {}) },
    },
    bossArena: {
      ...def.bossArena,
      ...(obj.bossArena ?? {}),
    },
    interactableCountRangeByNodeType: {
      resource_grove: { ...def.interactableCountRangeByNodeType.resource_grove, ...(obj.interactableCountRangeByNodeType?.resource_grove ?? {}) },
      combat_arena: { ...def.interactableCountRangeByNodeType.combat_arena, ...(obj.interactableCountRangeByNodeType?.combat_arena ?? {}) },
      elite_arena: { ...def.interactableCountRangeByNodeType.elite_arena, ...(obj.interactableCountRangeByNodeType?.elite_arena ?? {}) },
      boss_arena: { ...def.interactableCountRangeByNodeType.boss_arena, ...(obj.interactableCountRangeByNodeType?.boss_arena ?? {}) },
    },
    presetSelectionChanceByNodeType: {
      ...def.presetSelectionChanceByNodeType,
      ...(obj.presetSelectionChanceByNodeType ?? {}),
    },
  };
}

function drawGeneratedArenaCanvas(
  canvas: HTMLCanvasElement,
  spec: GeneratedArenaSpec,
  ctx: StudioContext,
  mergedBalance: CoreGameBalanceConfig,
): {
  readonly enemyBadges: HTMLElement[];
  readonly interactableBadges: HTMLElement[];
} {
  const corePack = toCoreContentPack(ctx.store.getState().draftPack);
  const compiled = compileContentPack(corePack, { balance: mergedBalance });
  const regs = compiled.registries;

  const tileSize = Math.max(24, Math.min(44, Math.floor(560 / Math.max(1, spec.grid.width))));
  canvas.width = spec.grid.width * tileSize;
  canvas.height = spec.grid.height * tileSize;

  const context2d = canvas.getContext('2d');
  const enemyBadges: HTMLElement[] = [];
  const interactableBadges: HTMLElement[] = [];
  if (!context2d) return { enemyBadges, interactableBadges };

  context2d.clearRect(0, 0, canvas.width, canvas.height);
  const surface = createCanvas2dDrawSurface(context2d);

  // 1. Kafelki siatki
  for (let y = 0; y < spec.grid.height; y += 1) {
    for (let x = 0; x < spec.grid.width; x += 1) {
      const tile = getTile(spec.grid, x, y) ?? 'floor';
      context2d.save();
      context2d.translate(x * tileSize, y * tileSize);
      drawTileToSurface(surface, tile, tileSize);
      context2d.restore();
    }
  }

  // 2. Zaznaczenie Hero Start i Exit Portal
  const drawBadgeMarker = (x: number, y: number, color: string, label: string) => {
    const cx = (x + 0.5) * tileSize;
    const cy = (y + 0.5) * tileSize;
    context2d.save();
    context2d.beginPath();
    context2d.arc(cx, cy, tileSize * 0.34, 0, Math.PI * 2);
    context2d.fillStyle = color;
    context2d.fill();
    context2d.lineWidth = 2;
    context2d.strokeStyle = '#f8fafc';
    context2d.stroke();
    context2d.fillStyle = '#0f172a';
    context2d.font = `bold ${Math.max(10, Math.floor(tileSize * 0.3))}px sans-serif`;
    context2d.textAlign = 'center';
    context2d.textBaseline = 'middle';
    context2d.fillText(label, cx, cy);
    context2d.restore();
  };

  drawBadgeMarker(spec.heroStartPos.x, spec.heroStartPos.y, '#38bdf8', 'H');

  // Portal wyjścia: dodatkowy znacznik VisualSpec + napis EXIT
  context2d.save();
  context2d.translate(spec.exitPortalPos.x * tileSize, spec.exitPortalPos.y * tileSize);
  drawVisualSpecToSurface(
    surface,
    { shape: 'hex', primaryColor: 0x6d28d9, accentColor: 0xe9d5ff },
    tileSize,
  );
  context2d.restore();

  // 3. Obiekty interaktywne
  for (const inter of spec.interactables) {
    const def = regs.interactables.tryGet(inter.interactableId as InteractableId);
    context2d.save();
    context2d.translate(inter.pos.x * tileSize, inter.pos.y * tileSize);
    if (def?.visual) {
      drawVisualSpecToSurface(surface, def.visual, tileSize);
    } else {
      drawVisualSpecToSurface(
        surface,
        { shape: 'diamond', primaryColor: 0x34d399, accentColor: 0xecfdf5 },
        tileSize,
      );
    }
    context2d.restore();

    interactableBadges.push(
      badge(
        `${def?.name ?? inter.interactableId} (${inter.pos.x},${inter.pos.y})`,
        'ok',
        `ID: ${inter.interactableId} • Użycia: ${inter.usesRemaining}`,
      ),
    );
  }

  // 4. Trasy patrolu i przeciwnicy / bossowie
  for (const enemy of spec.enemies) {
    if (enemy.patrolWaypoints && enemy.patrolWaypoints.length > 1) {
      context2d.save();
      context2d.setLineDash([4, 4]);
      context2d.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      context2d.lineWidth = 1.5;
      context2d.beginPath();
      enemy.patrolWaypoints.forEach((wp, idx) => {
        const px = (wp.x + 0.5) * tileSize;
        const py = (wp.y + 0.5) * tileSize;
        if (idx === 0) context2d.moveTo(px, py);
        else context2d.lineTo(px, py);
      });
      context2d.stroke();
      context2d.restore();
    }

    const def =
      enemy.definitionKind === 'boss'
        ? regs.bosses.tryGet(enemy.definitionId as BossId)
        : regs.enemies.tryGet(enemy.definitionId as EnemyId);

    context2d.save();
    context2d.translate(enemy.pos.x * tileSize, enemy.pos.y * tileSize);
    if (def?.visual?.character) {
      drawCharacterToSurface(surface, def.visual, tileSize);
    } else if (def?.visual) {
      drawVisualSpecToSurface(surface, def.visual, tileSize);
    } else {
      drawVisualSpecToSurface(
        surface,
        {
          shape: enemy.definitionKind === 'boss' ? 'boss' : 'circle',
          primaryColor: enemy.definitionKind === 'boss' ? 0xa78bfa : 0xf87171,
          accentColor: 0xfef2f2,
        },
        tileSize,
      );
    }
    context2d.restore();

    enemyBadges.push(
      badge(
        `${def?.name ?? enemy.definitionId} Lv.${enemy.level ?? spec.difficultyLevel} (${enemy.pos.x},${enemy.pos.y})`,
        enemy.definitionKind === 'boss' ? 'warn' : 'error',
        `${enemy.definitionKind}: ${enemy.definitionId}`,
      ),
    );
  }

  return { enemyBadges, interactableBadges };
}

/**
 * Edytor sekcji balansu `balance.arenaGen` z krzywą budżetów zagrożenia
 * oraz deterministycznym podglądem generatora aren na HTML5 Canvas 2D.
 */
export const ArenaGenBalanceSection: BalanceEditorSection = {
  sectionId: 'arenaGen',
  title: 'Generacja Aren',
  description: 'Wymiary aren, budżety zagrożenia, gęstość przeszkód, patrole i generator podglądu na żywo.',

  renderSection(container, balance, ctx, onChange): void {
    const cfg = normalizeArenaGenConfig(balance.arenaGen);

    const emitCfg = (next: ArenaGenBalanceConfig, coalesceKey?: string) => {
      const nextBalance: GameBalanceConfig = {
        ...balance,
        arenaGen: next as unknown as Record<string, unknown>,
      };
      onChange(nextBalance, coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Wymiary aren i szansa na preset wg typu węzła
    const dimsTable = el('table', { className: 'dev-table' });
    dimsTable.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Typ węzła (nodeType)' }),
          el('th', { text: 'Szerokość (width)' }),
          el('th', { text: 'Wysokość (height)' }),
          el('th', { text: 'Min interakcji' }),
          el('th', { text: 'Maks interakcji' }),
          el('th', { text: 'Szansa presetu (0..1)' }),
        ),
      ),
    );
    const dimsBody = el('tbody');
    for (const nt of ARENA_NODE_TYPES) {
      const dims = cfg.dimensionsByNodeType[nt];
      const interRange = cfg.interactableCountRangeByNodeType[nt];
      const presetChance = cfg.presetSelectionChanceByNodeType[nt];

      dimsBody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: NODE_TYPE_LABELS[nt], style: { fontWeight: '600' } }),
          el(
            'td',
            undefined,
            numberInput(
              dims.width,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    dimensionsByNodeType: {
                      ...cfg.dimensionsByNodeType,
                      [nt]: { ...dims, width: Math.max(5, Math.round(val)) },
                    },
                  },
                  `arenaGen.dims.${nt}.w`,
                ),
              { min: 5, max: 32, step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              dims.height,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    dimensionsByNodeType: {
                      ...cfg.dimensionsByNodeType,
                      [nt]: { ...dims, height: Math.max(5, Math.round(val)) },
                    },
                  },
                  `arenaGen.dims.${nt}.h`,
                ),
              { min: 5, max: 32, step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              interRange.min,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    interactableCountRangeByNodeType: {
                      ...cfg.interactableCountRangeByNodeType,
                      [nt]: { ...interRange, min: Math.max(0, Math.round(val)) },
                    },
                  },
                  `arenaGen.inter.${nt}.min`,
                ),
              { min: 0, max: 20, step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              interRange.max,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    interactableCountRangeByNodeType: {
                      ...cfg.interactableCountRangeByNodeType,
                      [nt]: { ...interRange, max: Math.max(0, Math.round(val)) },
                    },
                  },
                  `arenaGen.inter.${nt}.max`,
                ),
              { min: 0, max: 20, step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              presetChance,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    presetSelectionChanceByNodeType: {
                      ...cfg.presetSelectionChanceByNodeType,
                      [nt]: Math.max(0, Math.min(1, val)),
                    },
                  },
                  `arenaGen.preset.${nt}`,
                ),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
        ),
      );
    }
    dimsTable.appendChild(dimsBody);
    container.appendChild(
      sectionCard(
        'Wymiary Aren, Liczba Obiektów i Szanse Presetów',
        null,
        el('div', { className: 'dev-table-wrap' }, dimsTable),
      ),
    );

    // 2. Budżety zagrożenia (encounterBudgets) + wykres SVG
    const budgetTable = el('table', { className: 'dev-table' });
    budgetTable.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Typ węzła' }),
          el('th', { text: 'baseBudget' }),
          el('th', { text: 'perDifficulty' }),
          el('th', { text: 'minBudget' }),
          el('th', { text: 'maxEnemies' }),
        ),
      ),
    );
    const budgetBody = el('tbody');
    for (const nt of BUDGET_NODE_TYPES) {
      const b = cfg.encounterBudgets[nt];
      const updateB = (partial: Partial<typeof b>, field: string) =>
        emitCfg(
          {
            ...cfg,
            encounterBudgets: {
              ...cfg.encounterBudgets,
              [nt]: { ...b, ...partial },
            },
          },
          `arenaGen.budget.${nt}.${field}`,
        );

      budgetBody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: NODE_TYPE_LABELS[nt], style: { fontWeight: '600' } }),
          el('td', undefined, numberInput(b.baseBudget, (v) => updateB({ baseBudget: v }, 'base'), { step: 1 })),
          el('td', undefined, numberInput(b.perDifficulty, (v) => updateB({ perDifficulty: v }, 'per'), { step: 0.5 })),
          el('td', undefined, numberInput(b.minBudget, (v) => updateB({ minBudget: v }, 'min'), { min: 0, step: 1 })),
          el('td', undefined, numberInput(b.maxEnemies, (v) => updateB({ maxEnemies: Math.max(1, Math.round(v)) }, 'max'), { min: 1, step: 1 })),
        ),
      );
    }
    budgetTable.appendChild(budgetBody);

    const budgetChartWrap = el('div');
    const diffLabels = Array.from({ length: 12 }, (_, i) => `D${i + 1}`);
    const evalBudget = (nt: Exclude<ArenaNodeType, 'boss_arena'>) =>
      Array.from({ length: 12 }, (_, i) => {
        const d = i + 1;
        const b = cfg.encounterBudgets[nt];
        return Math.max(b.minBudget, b.baseBudget + d * b.perDifficulty);
      });
    renderSvgLineChart(budgetChartWrap, {
      height: 155,
      xLabels: diffLabels,
      series: [
        { id: 'grove', label: 'resource_grove', color: '#34d399', values: evalBudget('resource_grove') },
        { id: 'combat', label: 'combat_arena', color: '#38bdf8', values: evalBudget('combat_arena') },
        { id: 'elite', label: 'elite_arena', color: '#fbbf24', values: evalBudget('elite_arena') },
      ],
    });

    container.appendChild(
      sectionCard(
        'Budżety Zagrożenia (encounterBudgets) i Wagi Spawnu',
        null,
        el('div', { className: 'dev-table-wrap' }, budgetTable),
        budgetChartWrap,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('minEnemyBudgetRemainder', numberInput(cfg.minEnemyBudgetRemainder, (v) => emitCfg({ ...cfg, minEnemyBudgetRemainder: v }, 'arenaGen.minRem'), { min: 0, step: 1 })),
          fieldRow('domainAffinitySpawnWeight', numberInput(cfg.domainAffinitySpawnWeight, (v) => emitCfg({ ...cfg, domainAffinitySpawnWeight: Math.max(0, v) }, 'arenaGen.affW'), { min: 0, step: 0.5 })),
          fieldRow('nonAffinitySpawnWeight', numberInput(cfg.nonAffinitySpawnWeight, (v) => emitCfg({ ...cfg, nonAffinitySpawnWeight: Math.max(0, v) }, 'arenaGen.nonAffW'), { min: 0, step: 0.5 })),
          fieldRow('minHeroSpawnDistancePrimary', numberInput(cfg.minHeroSpawnDistancePrimary, (v) => emitCfg({ ...cfg, minHeroSpawnDistancePrimary: Math.max(1, Math.round(v)) }, 'arenaGen.spawnDist1'), { min: 1, step: 1 })),
          fieldRow('minHeroSpawnDistanceFallback', numberInput(cfg.minHeroSpawnDistanceFallback, (v) => emitCfg({ ...cfg, minHeroSpawnDistanceFallback: Math.max(1, Math.round(v)) }, 'arenaGen.spawnDist2'), { min: 1, step: 1 })),
          fieldRow('interactableMinHeroDist', numberInput(cfg.interactableMinHeroDist, (v) => emitCfg({ ...cfg, interactableMinHeroDist: Math.max(1, Math.round(v)) }, 'arenaGen.interHeroD'), { min: 1, step: 1 })),
          fieldRow('interactableDomainAffinityWeight', numberInput(cfg.interactableDomainAffinityWeight, (v) => emitCfg({ ...cfg, interactableDomainAffinityWeight: Math.max(0, v) }, 'arenaGen.interAffW'), { min: 0, step: 0.5 })),
          fieldRow('patrolDistanceMin', numberInput(cfg.patrolDistanceMin, (v) => emitCfg({ ...cfg, patrolDistanceMin: Math.max(1, Math.round(v)) }, 'arenaGen.patrolMin'), { min: 1, step: 1 })),
          fieldRow('patrolDistanceMax', numberInput(cfg.patrolDistanceMax, (v) => emitCfg({ ...cfg, patrolDistanceMax: Math.max(1, Math.round(v)) }, 'arenaGen.patrolMax'), { min: 1, step: 1 })),
        ),
      ),
    );

    // 3. Wagi biomu i parametry rzeźbienia siatki + bossArena
    const biomeWeightsGrid = el('div', { className: 'dev-grid-3' });
    for (const tileKind of BIOME_WEIGHT_TILES) {
      biomeWeightsGrid.appendChild(
        fieldRow(
          `Waga: ${tileKind}`,
          numberInput(
            cfg.fallbackBiomeTerrainWeights[tileKind],
            (val) =>
              emitCfg(
                {
                  ...cfg,
                  fallbackBiomeTerrainWeights: {
                    ...cfg.fallbackBiomeTerrainWeights,
                    [tileKind]: Math.max(0, val),
                  },
                },
                `arenaGen.biomeW.${tileKind}`,
              ),
            { min: 0, step: 1 },
          ),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Gęstość Przeszkód, Wagi Terenu i Parametry Areny Bossa',
        null,
        biomeWeightsGrid,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('maxBlockedTileRatio (0..1)', numberInput(cfg.maxBlockedTileRatio, (v) => emitCfg({ ...cfg, maxBlockedTileRatio: Math.max(0, Math.min(1, v)) }, 'arenaGen.maxBlk'), { min: 0, max: 1, step: 0.05 })),
          fieldRow('maxHazardTileRatio (0..1)', numberInput(cfg.maxHazardTileRatio, (v) => emitCfg({ ...cfg, maxHazardTileRatio: Math.max(0, Math.min(1, v)) }, 'arenaGen.maxHaz'), { min: 0, max: 1, step: 0.02 })),
          fieldRow('corridorHorizontalBias (0..1)', numberInput(cfg.corridorHorizontalBias, (v) => emitCfg({ ...cfg, corridorHorizontalBias: Math.max(0, Math.min(1, v)) }, 'arenaGen.corrBias'), { min: 0, max: 1, step: 0.05 })),
          fieldRow('minReachableInteriorRatio (0..1)', numberInput(cfg.minReachableInteriorRatio, (v) => emitCfg({ ...cfg, minReachableInteriorRatio: Math.max(0, Math.min(1, v)) }, 'arenaGen.minReach'), { min: 0, max: 1, step: 0.05 })),
          fieldRow('repairStripHalfHeight', numberInput(cfg.repairStripHalfHeight, (v) => emitCfg({ ...cfg, repairStripHalfHeight: Math.max(0, Math.round(v)) }, 'arenaGen.repH'), { min: 0, step: 1 })),
          fieldRow('heroStartSafeRadius', numberInput(cfg.heroStartSafeRadius, (v) => emitCfg({ ...cfg, heroStartSafeRadius: Math.max(0, Math.round(v)) }, 'arenaGen.heroSafe'), { min: 0, step: 1 })),
          fieldRow('exitPortalSafeRadius', numberInput(cfg.exitPortalSafeRadius, (v) => emitCfg({ ...cfg, exitPortalSafeRadius: Math.max(0, Math.round(v)) }, 'arenaGen.exitSafe'), { min: 0, step: 1 })),
        ),
        el('div', { className: 'dev-field-label', text: 'Parametry areny bossa (bossArena)', style: { marginTop: '4px' } }),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('bossMinHeroDist', numberInput(cfg.bossArena.bossMinHeroDist, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, bossMinHeroDist: Math.max(1, Math.round(v)) } }, 'arenaGen.boss.minD'), { min: 1, step: 1 })),
          fieldRow('bossPreferRightSideXRatio', numberInput(cfg.bossArena.bossPreferRightSideXRatio, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, bossPreferRightSideXRatio: Math.max(0, Math.min(1, v)) } }, 'arenaGen.boss.xRatio'), { min: 0, max: 1, step: 0.05 })),
          fieldRow('escortMinDifficulty', numberInput(cfg.bossArena.escortMinDifficulty, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, escortMinDifficulty: Math.max(1, Math.round(v)) } }, 'arenaGen.boss.escDiff'), { min: 1, step: 1 })),
          fieldRow('escortCount', numberInput(cfg.bossArena.escortCount, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, escortCount: Math.max(0, Math.round(v)) } }, 'arenaGen.boss.escCnt'), { min: 0, step: 1 })),
          fieldRow('escortLevelDelta', numberInput(cfg.bossArena.escortLevelDelta, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, escortLevelDelta: Math.round(v) } }, 'arenaGen.boss.escLvl'), { step: 1 })),
          fieldRow('escortMinHeroDist', numberInput(cfg.bossArena.escortMinHeroDist, (v) => emitCfg({ ...cfg, bossArena: { ...cfg.bossArena, escortMinHeroDist: Math.max(1, Math.round(v)) } }, 'arenaGen.boss.escD'), { min: 1, step: 1 })),
        ),
      ),
    );

    // 4. Live Seedable Arena Preview
    const draftPack = ctx.store.getState().draftPack;
    const domains = draftPack.registries.domains;
    if (domains.length > 0 && !domains.some((d) => d.id === previewState.themeDomainId)) {
      previewState.themeDomainId = domains[0]!.id;
    }

    const domainOptions: SelectOption<string>[] =
      domains.length > 0
        ? domains.map((d) => ({ value: d.id, label: `${d.name} (${d.id})` }))
        : [{ value: previewState.themeDomainId, label: `${previewState.themeDomainId} (brak domen w paczce)` }];

    const previewCanvas = document.createElement('canvas');
    previewCanvas.style.display = 'block';
    const previewStatsHost = el('div', { className: 'dev-field-row' });

    const runPreview = () => {
      clearChildren(previewStatsHost);
      try {
        const corePack = toCoreContentPack(ctx.store.getState().draftPack);
        const mergedBalance = mergeBalanceConfig(
          DEFAULT_BALANCE_CONFIG,
          balance as unknown as Partial<CoreGameBalanceConfig>,
        );
        const compiled = compileContentPack(corePack, { balance: mergedBalance });
        let entSeq = 1;
        let interSeq = 1;
        const bossIds = compiled.registries.bosses.ids();

        const node: DreamMapNode = {
          id: 'arena_preview_node',
          layer: 1,
          slotIndex: 0,
          type: previewState.nodeType,
          seed: previewState.seed,
          difficultyLevel: previewState.difficulty,
          themeDomainId: previewState.themeDomainId as DomainId,
          bossId: previewState.nodeType === 'boss_arena' ? bossIds[0] : undefined,
          nextNodeIds: [],
          status: 'available',
        };

        const generated = generateArena({
          node,
          registries: compiled.registries,
          nextEntityId: () => `ent_${entSeq++}` as EntityInstanceId,
          nextInteractableId: () => `inter_${interSeq++}`,
          balance: compiled.balance,
          presets: previewState.usePresets ? corePack.libraries.arenaPresets : [],
        });

        const { enemyBadges, interactableBadges } = drawGeneratedArenaCanvas(
          previewCanvas,
          generated,
          ctx,
          compiled.balance,
        );

        previewStatsHost.append(
          el(
            'div',
            { className: 'dev-row' },
            badge(`Wymiary: ${generated.grid.width}×${generated.grid.height}`, 'accent'),
            badge(`Hero: (${generated.heroStartPos.x},${generated.heroStartPos.y})`, 'ok'),
            badge(`Portal: (${generated.exitPortalPos.x},${generated.exitPortalPos.y})`, 'accent'),
            badge(`Wrogowie: ${generated.enemies.length}`, 'error'),
            badge(`Obiekty: ${generated.interactables.length}`, 'ok'),
          ),
          el(
            'div',
            { className: 'dev-field-row' },
            el('span', { className: 'dev-field-label', text: 'Wygenerowani przeciwnicy' }),
            el(
              'div',
              { className: 'dev-chip-list' },
              ...(enemyBadges.length > 0
                ? enemyBadges
                : [el('span', { className: 'dev-field-hint', text: 'Brak przeciwników (sprawdź rejestr enemies/bosses).' })]),
            ),
          ),
          el(
            'div',
            { className: 'dev-field-row' },
            el('span', { className: 'dev-field-label', text: 'Wygenerowane obiekty interaktywne' }),
            el(
              'div',
              { className: 'dev-chip-list' },
              ...(interactableBadges.length > 0
                ? interactableBadges
                : [el('span', { className: 'dev-field-hint', text: 'Brak obiektów interaktywnych.' })]),
            ),
          ),
        );
      } catch (err) {
        previewStatsHost.appendChild(
          badge(err instanceof Error ? err.message : 'Błąd generatora areny.', 'error'),
        );
      }
    };

    const seedInputEl = numberInput(
      previewState.seed,
      (v) => {
        previewState.seed = Math.max(1, Math.trunc(v) || 1);
        runPreview();
      },
      { min: 1, step: 1 },
    );

    const randomizeSeedBtn = btn(
      'Losuj seed',
      () => {
        const nextSeed = Math.floor(Math.random() * 0x7fffffff) + 1;
        previewState.seed = nextSeed;
        seedInputEl.value = String(nextSeed);
        runPreview();
      },
      { size: 'sm', variant: 'gold' },
    );

    const previewControls = el(
      'div',
      { className: 'dev-grid-2' },
      fieldRow('Seed generatora', el('div', { className: 'dev-row' }, el('div', { style: { flex: '1' } }, seedInputEl), randomizeSeedBtn)),
      fieldRow(
        'Typ węzła (nodeType)',
        selectInput(previewState.nodeType, NODE_TYPE_OPTIONS, (nt) => {
          previewState.nodeType = nt;
          runPreview();
        }),
      ),
      fieldRow(
        'Poziom trudności (difficulty)',
        numberInput(
          previewState.difficulty,
          (v) => {
            previewState.difficulty = Math.max(1, Math.round(v));
            runPreview();
          },
          { min: 1, max: 25, step: 1 },
        ),
      ),
      fieldRow(
        'Domena biomu (themeDomainId)',
        selectInput(previewState.themeDomainId, domainOptions, (domId) => {
          previewState.themeDomainId = domId;
          runPreview();
        }),
      ),
    );

    const usePresetsToggle = checkboxInput(
      previewState.usePresets,
      'Uwzględniaj presety z biblioteki arenaPresets (wg presetSelectionChanceByNodeType)',
      (checked) => {
        previewState.usePresets = checked;
        runPreview();
      },
    );

    runPreview();

    container.appendChild(
      sectionCard(
        'Podgląd Generatora Areny na Żywo (generateArena)',
        badge('Live Canvas 2D', 'accent'),
        previewControls,
        usePresetsToggle,
        el('div', { className: 'dev-canvas-stage' }, previewCanvas),
        previewStatsHost,
      ),
    );
  },
};
