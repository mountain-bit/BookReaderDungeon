import {
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  type CombatBalanceConfig,
  type TerrainBalanceConfig,
  type TilePropertyBlueprint,
} from '../../../game/core/balance/balanceConfig';
import {
  createGridCoverView,
  evaluateVisibilityAndCover,
  type SightlineRayStatus,
  type VisibilityCoverReport,
} from '../../../game/core/coverLos';
import {
  createGridMap,
  getTile,
  inBounds,
  posEquals,
  setTile,
  type CoverLevel,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
  type TileKind,
} from '../../../game/core/grid';
import type { StatusId } from '../../../game/core/shared/ids';
import { drawHoverOverlayToSurface, drawTileToSurface } from '../../../game/visual/visualSpecDrawer';
import type { GameBalanceConfig } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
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
import type { BalanceEditorSection } from '../../studio/moduleRegistry';

const ALL_TILE_KINDS: readonly TileKind[] = [
  'floor',
  'wall',
  'low_cover',
  'water',
  'brush',
  'hazard',
  'exit_portal',
];

const TILE_LABELS: Readonly<Record<TileKind, string>> = {
  floor: 'Podłoga (floor)',
  wall: 'Ściana (wall)',
  low_cover: 'Niska osłona (low_cover)',
  water: 'Woda (water)',
  brush: 'Zarośla (brush)',
  hazard: 'Zagrożenie (hazard)',
  exit_portal: 'Portal wyjścia (exit_portal)',
};

const COVER_OPTIONS: readonly SelectOption<CoverLevel>[] = [
  { value: 'none', label: 'none' },
  { value: 'half', label: 'half' },
  { value: 'full', label: 'full' },
];

type SandboxClickMode = 'paint' | 'move_attacker' | 'move_target';

interface TerrainSandboxState {
  grid: GridMap;
  clickMode: SandboxClickMode;
  brushTile: TileKind;
  attackerPos: GridPos;
  targetPos: GridPos;
  hoveredPos: GridPos | null;
  ignoresHalfCover: boolean;
  ignoreAttackerAdjacentHalfCover: boolean;
  bypassCoverCheck: boolean;
  requiresLineOfSight: boolean;
  rangeFalloffPerTile: number;
  optimalRange: number;
  maxRange: number;
  baseAccuracy: number;
  defenderEvasion: number;
}

const SANDBOX_W = 10;
const SANDBOX_H = 8;
const TILE_PX = 48;

function createDefaultSandboxGrid(): GridMap {
  const grid = createGridMap(SANDBOX_W, SANDBOX_H, 'floor');
  // Ściana testowa + niska osłona + zarośla + woda + hazard
  setTile(grid, 4, 2, 'wall');
  setTile(grid, 4, 3, 'wall');
  setTile(grid, 5, 4, 'low_cover');
  setTile(grid, 6, 4, 'low_cover');
  setTile(grid, 3, 5, 'brush');
  setTile(grid, 4, 5, 'brush');
  setTile(grid, 7, 1, 'water');
  setTile(grid, 7, 2, 'water');
  setTile(grid, 6, 6, 'hazard');
  setTile(grid, 9, 4, 'exit_portal');
  return grid;
}

const sandboxState: TerrainSandboxState = {
  grid: createDefaultSandboxGrid(),
  clickMode: 'paint',
  brushTile: 'low_cover',
  attackerPos: { x: 1, y: 4 },
  targetPos: { x: 7, y: 4 },
  hoveredPos: null,
  ignoresHalfCover: false,
  ignoreAttackerAdjacentHalfCover: true,
  bypassCoverCheck: false,
  requiresLineOfSight: true,
  rangeFalloffPerTile: DEFAULT_BALANCE_CONFIG.combat.coverLos.defaultRangeFalloffPerTile,
  optimalRange: 4,
  maxRange: 12,
  baseAccuracy: 0.95,
  defenderEvasion: 0,
};

function normalizeTileBlueprint(
  raw: unknown,
  fallback: TilePropertyBlueprint,
): TilePropertyBlueprint {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<TilePropertyBlueprint>;
  const moveCost =
    r.moveCost === null
      ? null
      : typeof r.moveCost === 'number' && Number.isFinite(r.moveCost)
        ? r.moveCost
        : fallback.moveCost;
  const coverLevel: CoverLevel =
    r.coverLevel === 'none' || r.coverLevel === 'half' || r.coverLevel === 'full'
      ? r.coverLevel
      : fallback.coverLevel;

  return {
    walkable: typeof r.walkable === 'boolean' ? r.walkable : fallback.walkable,
    coverLevel,
    blocksLos: typeof r.blocksLos === 'boolean' ? r.blocksLos : fallback.blocksLos,
    moveCost,
    defenseBonus:
      typeof r.defenseBonus === 'number' && Number.isFinite(r.defenseBonus)
        ? r.defenseBonus
        : fallback.defenseBonus,
    ...(typeof r.onStepStatusId === 'string' && r.onStepStatusId.length > 0
      ? { onStepStatusId: r.onStepStatusId as StatusId }
      : {}),
    ...(typeof r.onStepDamage === 'number' && Number.isFinite(r.onStepDamage)
      ? { onStepDamage: r.onStepDamage }
      : {}),
  };
}

function normalizeTerrainConfig(raw: unknown): TerrainBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.terrain;
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<TerrainBalanceConfig>;
  const rawTiles = (obj.tiles ?? {}) as Partial<Record<TileKind, unknown>>;

  return {
    tiles: {
      floor: normalizeTileBlueprint(rawTiles.floor, def.tiles.floor),
      wall: normalizeTileBlueprint(rawTiles.wall, def.tiles.wall),
      low_cover: normalizeTileBlueprint(rawTiles.low_cover, def.tiles.low_cover),
      water: normalizeTileBlueprint(rawTiles.water, def.tiles.water),
      brush: normalizeTileBlueprint(rawTiles.brush, def.tiles.brush),
      hazard: normalizeTileBlueprint(rawTiles.hazard, def.tiles.hazard),
      exit_portal: normalizeTileBlueprint(rawTiles.exit_portal, def.tiles.exit_portal),
    },
    impassableWhenIgnoringTerrain: Array.isArray(obj.impassableWhenIgnoringTerrain)
      ? obj.impassableWhenIgnoringTerrain.filter((t): t is TileKind =>
          ALL_TILE_KINDS.includes(t as TileKind),
        )
      : [...def.impassableWhenIgnoringTerrain],
  };
}

function normalizeCombatConfig(raw: unknown): CombatBalanceConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_BALANCE_CONFIG.combat;
  const obj = raw as Partial<CombatBalanceConfig>;
  return {
    ...DEFAULT_BALANCE_CONFIG.combat,
    ...obj,
    coverLos: {
      ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
      ...(obj.coverLos ?? {}),
    },
  };
}

function createTileSwatchCanvas(tile: TileKind, size = 28): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  drawTileToSurface(createCanvas2dDrawSurface(ctx), tile, size);
  return canvas;
}

function rayStatusColor(status: SightlineRayStatus): string {
  if (status === 'clear') return '#34d399';
  if (status === 'half_cover') return '#fbbf24';
  return '#f87171';
}

function drawSandboxCanvas(
  canvas: HTMLCanvasElement,
  tileTable: TerrainTileTable,
  report: VisibilityCoverReport,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const surface = createCanvas2dDrawSurface(ctx);

  const halfTiles = new Set<string>();
  const blockingTiles = new Set<string>();
  for (const ray of report.rays) {
    for (const ht of ray.halfCoverTiles) {
      halfTiles.add(`${ht.x},${ht.y}`);
    }
    if (ray.blockingTile) {
      blockingTiles.add(`${ray.blockingTile.x},${ray.blockingTile.y}`);
    }
  }

  for (let y = 0; y < SANDBOX_H; y += 1) {
    for (let x = 0; x < SANDBOX_W; x += 1) {
      const tile = getTile(sandboxState.grid, x, y) ?? 'floor';
      ctx.save();
      ctx.translate(x * TILE_PX, y * TILE_PX);
      drawTileToSurface(surface, tile, TILE_PX);

      const props = tileTable[tile];
      if (props.coverLevel !== 'none' || props.blocksLos) {
        ctx.font = 'bold 9px var(--dev-font-mono)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = props.blocksLos
          ? 'rgba(248, 113, 113, 0.92)'
          : props.coverLevel === 'full'
            ? 'rgba(248, 113, 113, 0.9)'
            : 'rgba(251, 191, 36, 0.9)';
        const tag = props.blocksLos ? 'LOS' : props.coverLevel === 'full' ? 'FULL' : '½';
        ctx.fillText(tag, TILE_PX - 3, 3);
      }

      const key = `${x},${y}`;
      if (blockingTiles.has(key)) {
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(2, 2, TILE_PX - 4, TILE_PX - 4);
      } else if (halfTiles.has(key)) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 2;
        ctx.strokeRect(2, 2, TILE_PX - 4, TILE_PX - 4);
      }

      if (sandboxState.hoveredPos && sandboxState.hoveredPos.x === x && sandboxState.hoveredPos.y === y) {
        drawHoverOverlayToSurface(surface, TILE_PX);
      }
      ctx.restore();
    }
  }

  // Rysowanie żetonu Atakującego (A) i Celu (T)
  const drawUnitMarker = (pos: GridPos, fill: string, stroke: string, label: string) => {
    const cx = (pos.x + 0.5) * TILE_PX;
    const cy = (pos.y + 0.5) * TILE_PX;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, TILE_PX * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
    ctx.restore();
  };

  drawUnitMarker(sandboxState.attackerPos, '#38bdf8', '#e0f2fe', 'A');
  drawUnitMarker(sandboxState.targetPos, '#f87171', '#fee2e2', 'T');

  // Rysowanie wszystkich 4 promieni LOS (narożnik-narożnik)
  for (const ray of report.rays) {
    const sx = ray.start.x * TILE_PX;
    const sy = ray.start.y * TILE_PX;
    const ex = ray.end.x * TILE_PX;
    const ey = ray.end.y * TILE_PX;
    const color = rayStatusColor(ray.status);

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;

    if (ray.status === 'blocked_full' && ray.blockingPoint) {
      const bx = ray.blockingPoint.x * TILE_PX;
      const by = ray.blockingPoint.y * TILE_PX;

      // Odcinek do przeszkody
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Przerywana reszta promienia za przeszkodą
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.35)';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);

      // Punkt blokady (crimson dot z białą obwódką)
      ctx.beginPath();
      ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fef2f2';
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Punkty narożników start/end
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
    ctx.arc(ex, ey, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function renderReportBreakdown(
  host: HTMLElement,
  report: VisibilityCoverReport,
): void {
  clearChildren(host);
  const b = report.breakdown;

  const summaryBadges = el(
    'div',
    { className: 'dev-row' },
    badge(
      report.canShoot ? 'canShoot: TAK' : 'canShoot: NIE',
      report.canShoot ? 'ok' : 'error',
    ),
    badge(
      report.isVisible ? 'Widoczny (LOS)' : 'Brak widoczności',
      report.isVisible ? 'ok' : 'error',
    ),
    badge(
      `effectiveCover: ${report.effectiveCover}`,
      report.effectiveCover === 'none'
        ? 'ok'
        : report.effectiveCover === 'half'
          ? 'warn'
          : 'error',
    ),
    badge(`clear: ${report.clearRayCount} | half: ${report.halfCoverRayCount} | blocked: ${report.blockedRayCount}`, 'accent'),
  );

  const metricsGrid = el(
    'div',
    { className: 'dev-grid-3' },
    el(
      'div',
      { className: 'dev-card' },
      el('span', { className: 'dev-field-label', text: 'finalHitChance' }),
      el('strong', {
        text: `${(b.finalHitChance * 100).toFixed(1)}%`,
        style: { fontSize: '16px', color: 'var(--dev-emerald)' },
      }),
    ),
    el(
      'div',
      { className: 'dev-card' },
      el('span', { className: 'dev-field-label', text: 'rayVisibilityScore' }),
      el('strong', {
        text: `${(b.rayVisibilityScore * 100).toFixed(1)}% (${b.rayVisibilityScore.toFixed(3)})`,
        style: { fontSize: '14px', color: 'var(--dev-accent)' },
      }),
    ),
    el(
      'div',
      { className: 'dev-card' },
      el('span', { className: 'dev-field-label', text: 'coverFactor / distanceFactor' }),
      el('strong', {
        text: `${b.coverFactorAvg.toFixed(2)} / ${b.distanceFactorAvg.toFixed(2)}`,
        style: { fontSize: '14px', color: 'var(--dev-gold-bright)' },
      }),
    ),
  );

  const raysTable = el('table', { className: 'dev-table' });
  raysTable.appendChild(
    el(
      'thead',
      undefined,
      el(
        'tr',
        undefined,
        el('th', { text: 'Promień' }),
        el('th', { text: 'Narożniki' }),
        el('th', { text: 'Status' }),
        el('th', { text: 'Półosłony' }),
        el('th', { text: 'Długość' }),
        el('th', { text: 'Blokada' }),
      ),
    ),
  );
  const tbody = el('tbody');
  for (const ray of report.rays) {
    const statusBadge = badge(
      ray.status,
      ray.status === 'clear' ? 'ok' : ray.status === 'half_cover' ? 'warn' : 'error',
    );
    tbody.appendChild(
      el(
        'tr',
        undefined,
        el('td', { text: `#${ray.index + 1}` }),
        el('td', {
          text: `${ray.originLabel} → ${ray.targetLabel}`,
          style: { fontFamily: 'var(--dev-font-mono)' },
        }),
        el('td', undefined, statusBadge),
        el('td', { text: String(ray.halfCoverCount) }),
        el('td', { text: ray.length.toFixed(2) }),
        el('td', {
          text: ray.blockingTile ? `(${ray.blockingTile.x}, ${ray.blockingTile.y})` : '—',
          style: { fontFamily: 'var(--dev-font-mono)' },
        }),
      ),
    );
  }
  raysTable.appendChild(tbody);

  host.append(
    summaryBadges,
    metricsGrid,
    el('div', { className: 'dev-table-wrap' }, raysTable),
  );
}

/**
 * Edytor sekcji balansu `balance.terrain` (macierz 7 kafelków)
 * z interaktywnym sandboxem Canvas 2D testującym algorytm 4-Ray LOS i osłon.
 */
export const TerrainBalanceSection: BalanceEditorSection = {
  sectionId: 'terrain',
  title: 'Teren & Kafelki + Sandbox 4-Ray LOS',
  description: 'Właściwości 7 typów kafelków oraz piaskownica widoczności i osłon w czasie rzeczywistym.',

  renderSection(container, balance, ctx, onChange): void {
    const terrainCfg = normalizeTerrainConfig(balance.terrain);
    const combatCfg = normalizeCombatConfig(balance.combat);

    const emitTerrain = (next: TerrainBalanceConfig, coalesceKey?: string) => {
      const nextBalance: GameBalanceConfig = {
        ...balance,
        terrain: next as unknown as Record<string, unknown>,
      };
      onChange(nextBalance, coalesceKey ? { coalesceKey } : undefined);
    };

    const updateTile = (
      kind: TileKind,
      partial: Partial<TilePropertyBlueprint>,
      coalesceKey?: string,
    ) => {
      const currentTile = terrainCfg.tiles[kind];
      const nextTiles = {
        ...terrainCfg.tiles,
        [kind]: {
          ...currentTile,
          ...partial,
        },
      };
      emitTerrain({ ...terrainCfg, tiles: nextTiles }, coalesceKey);
    };

    // 1. Macierz 7 kafelków
    const table = el('table', { className: 'dev-table' });
    table.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Kafelek' }),
          el('th', { text: 'walkable' }),
          el('th', { text: 'coverLevel' }),
          el('th', { text: 'blocksLos' }),
          el('th', { text: 'moveCost' }),
          el('th', { text: 'defenseBonus' }),
          el('th', { text: 'onStepDamage' }),
          el('th', { text: 'onStepStatusId' }),
        ),
      ),
    );

    const tbody = el('tbody');
    for (const kind of ALL_TILE_KINDS) {
      const props = terrainCfg.tiles[kind];

      const walkableBox = checkboxInput(props.walkable, '', (walkable) =>
        updateTile(kind, { walkable }),
      );

      const coverSel = selectInput(props.coverLevel, COVER_OPTIONS, (coverLevel) =>
        updateTile(kind, { coverLevel }),
      );
      coverSel.style.minWidth = '86px';

      const blocksBox = checkboxInput(props.blocksLos, '', (blocksLos) =>
        updateTile(kind, { blocksLos }),
      );

      // moveCost: number lub null (∞)
      const isInf = props.moveCost === null;
      const moveNumInput = numberInput(
        isInf ? 1 : (props.moveCost ?? 1),
        (val) => updateTile(kind, { moveCost: Math.max(0.5, val) }, `terrain.${kind}.moveCost`),
        { min: 0.5, step: 0.5, disabled: isInf },
      );
      moveNumInput.style.width = '64px';
      const infToggle = checkboxInput(isInf, '∞', (checked) =>
        updateTile(kind, { moveCost: checked ? null : 1 }),
      );
      const moveCell = el('div', { className: 'dev-row' }, moveNumInput, infToggle);

      const defBonusInput = numberInput(
        props.defenseBonus,
        (defenseBonus) => updateTile(kind, { defenseBonus }, `terrain.${kind}.defenseBonus`),
        { step: 1 },
      );
      defBonusInput.style.width = '64px';

      const stepDmgInput = document.createElement('input');
      stepDmgInput.type = 'number';
      stepDmgInput.className = 'dev-input dev-input-mono';
      stepDmgInput.style.width = '68px';
      stepDmgInput.placeholder = 'brak';
      stepDmgInput.min = '0';
      stepDmgInput.step = '1';
      stepDmgInput.value = props.onStepDamage !== undefined ? String(props.onStepDamage) : '';
      stepDmgInput.addEventListener('change', () => {
        const raw = stepDmgInput.value.trim();
        if (raw === '') {
          const nextTile = { ...props };
          delete nextTile.onStepDamage;
          emitTerrain({
            ...terrainCfg,
            tiles: { ...terrainCfg.tiles, [kind]: nextTile },
          });
        } else {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            updateTile(kind, { onStepDamage: Math.max(0, parsed) });
          }
        }
      });

      const statusPicker = ctx.renderIdPicker({
        mode: 'single',
        registryKey: 'statuses',
        value: props.onStepStatusId,
        onChange: (nextId) => {
          if (typeof nextId === 'string' && nextId.length > 0) {
            updateTile(kind, { onStepStatusId: nextId as StatusId });
          } else {
            const nextTile = { ...props };
            delete nextTile.onStepStatusId;
            emitTerrain({
              ...terrainCfg,
              tiles: { ...terrainCfg.tiles, [kind]: nextTile },
            });
          }
        },
      });
      statusPicker.style.minWidth = '195px';

      tbody.appendChild(
        el(
          'tr',
          undefined,
          el(
            'td',
            undefined,
            el(
              'div',
              { className: 'dev-row' },
              createTileSwatchCanvas(kind, 26),
              el('span', { text: TILE_LABELS[kind], style: { fontWeight: '600' } }),
            ),
          ),
          el('td', undefined, walkableBox),
          el('td', undefined, coverSel),
          el('td', undefined, blocksBox),
          el('td', undefined, moveCell),
          el('td', undefined, defBonusInput),
          el('td', undefined, stepDmgInput),
          el('td', undefined, statusPicker),
        ),
      );
    }
    table.appendChild(tbody);

    // 2. Przełączniki impassableWhenIgnoringTerrain
    const ignoreTerrainSet = new Set(terrainCfg.impassableWhenIgnoringTerrain);
    const ignoreTerrainRow = el('div', { className: 'dev-row' });
    for (const kind of ALL_TILE_KINDS) {
      ignoreTerrainRow.appendChild(
        checkboxInput(ignoreTerrainSet.has(kind), kind, (checked) => {
          const nextSet = new Set(terrainCfg.impassableWhenIgnoringTerrain);
          if (checked) nextSet.add(kind);
          else nextSet.delete(kind);
          emitTerrain({
            ...terrainCfg,
            impassableWhenIgnoringTerrain: ALL_TILE_KINDS.filter((k) => nextSet.has(k)),
          });
        }),
      );
    }

    container.appendChild(
      sectionCard(
        'Macierz Właściwości 7 Kafelków Terenu (balance.terrain)',
        null,
        el('div', { className: 'dev-table-wrap' }, table),
        fieldRow(
          'Nieprzechodnie nawet przy ignorowaniu terenu (impassableWhenIgnoringTerrain)',
          ignoreTerrainRow,
        ),
      ),
    );

    // 3. Interaktywny Sandbox 4-Ray LOS / Cover Canvas
    const tileTable = compileTerrainTable(terrainCfg);
    const canvas = document.createElement('canvas');
    canvas.width = SANDBOX_W * TILE_PX;
    canvas.height = SANDBOX_H * TILE_PX;
    canvas.style.cursor = 'crosshair';
    canvas.style.display = 'block';

    const reportHost = el('div', { className: 'dev-field-row' });

    const recomputeAndRedraw = () => {
      const view = createGridCoverView(sandboxState.grid, { tileTable });
      const report = evaluateVisibilityAndCover(
        view,
        sandboxState.attackerPos,
        sandboxState.targetPos,
        {
          minRange: 1,
          maxRange: sandboxState.maxRange,
          requiresLineOfSight: sandboxState.requiresLineOfSight,
          baseAccuracy: sandboxState.baseAccuracy,
          defenderEvasion: sandboxState.defenderEvasion,
          optimalRange: sandboxState.optimalRange,
          rangeFalloffPerTile: sandboxState.rangeFalloffPerTile,
          ignoresHalfCover: sandboxState.ignoresHalfCover,
          ignoreAttackerAdjacentHalfCover: sandboxState.ignoreAttackerAdjacentHalfCover,
          bypassCoverCheck: sandboxState.bypassCoverCheck,
          tileTable,
        },
        combatCfg,
      );
      drawSandboxCanvas(canvas, tileTable, report);
      renderReportBreakdown(reportHost, report);
    };

    const modeButtonsBox = el('div', { className: 'dev-row' });
    const tilePaletteBox = el('div', { className: 'dev-row' });

    const renderModeControls = () => {
      clearChildren(modeButtonsBox);
      clearChildren(tilePaletteBox);

      const modes: readonly { readonly id: SandboxClickMode; readonly label: string }[] = [
        { id: 'paint', label: 'Maluj kafelek' },
        { id: 'move_attacker', label: 'Przesuń Atakującego (A)' },
        { id: 'move_target', label: 'Przesuń Cel (T)' },
      ];
      for (const m of modes) {
        modeButtonsBox.appendChild(
          btn(
            m.label,
            () => {
              sandboxState.clickMode = m.id;
              renderModeControls();
            },
            { size: 'sm', active: sandboxState.clickMode === m.id },
          ),
        );
      }

      modeButtonsBox.appendChild(
        btn(
          'Resetuj układ testowy',
          () => {
            sandboxState.grid = createDefaultSandboxGrid();
            sandboxState.attackerPos = { x: 1, y: 4 };
            sandboxState.targetPos = { x: 7, y: 4 };
            recomputeAndRedraw();
          },
          { size: 'sm', variant: 'ghost' },
        ),
      );
      modeButtonsBox.appendChild(
        btn(
          'Wyczyść do podłogi',
          () => {
            sandboxState.grid = createGridMap(SANDBOX_W, SANDBOX_H, 'floor');
            recomputeAndRedraw();
          },
          { size: 'sm', variant: 'ghost' },
        ),
      );

      if (sandboxState.clickMode === 'paint') {
        for (const kind of ALL_TILE_KINDS) {
          const swatch = createTileSwatchCanvas(kind, 16);
          const chipBtn = btn(
            kind,
            () => {
              sandboxState.brushTile = kind;
              renderModeControls();
            },
            { size: 'sm', active: sandboxState.brushTile === kind },
          );
          chipBtn.prepend(swatch);
          tilePaletteBox.appendChild(chipBtn);
        }
      }
    };

    renderModeControls();

    const getCellFromPointer = (ev: PointerEvent): GridPos | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const gx = Math.floor(((ev.clientX - rect.left) / rect.width) * SANDBOX_W);
      const gy = Math.floor(((ev.clientY - rect.top) / rect.height) * SANDBOX_H);
      return inBounds(sandboxState.grid, gx, gy) ? { x: gx, y: gy } : null;
    };

    let isDraggingPaint = false;

    const applyCanvasActionAt = (pos: GridPos) => {
      if (sandboxState.clickMode === 'paint') {
        if (getTile(sandboxState.grid, pos.x, pos.y) !== sandboxState.brushTile) {
          setTile(sandboxState.grid, pos.x, pos.y, sandboxState.brushTile);
        }
      } else if (sandboxState.clickMode === 'move_attacker') {
        if (!posEquals(pos, sandboxState.targetPos)) {
          sandboxState.attackerPos = pos;
        }
      } else {
        if (!posEquals(pos, sandboxState.attackerPos)) {
          sandboxState.targetPos = pos;
        }
      }
      recomputeAndRedraw();
    };

    canvas.addEventListener('pointerdown', (ev) => {
      const pos = getCellFromPointer(ev);
      if (!pos) return;
      if (sandboxState.clickMode === 'paint') {
        isDraggingPaint = true;
        canvas.setPointerCapture(ev.pointerId);
      }
      applyCanvasActionAt(pos);
    });

    canvas.addEventListener('pointermove', (ev) => {
      const pos = getCellFromPointer(ev);
      sandboxState.hoveredPos = pos;
      if (isDraggingPaint && pos && sandboxState.clickMode === 'paint') {
        applyCanvasActionAt(pos);
        return;
      }
      recomputeAndRedraw();
    });

    const stopDragging = () => {
      isDraggingPaint = false;
    };
    canvas.addEventListener('pointerup', stopDragging);
    canvas.addEventListener('pointercancel', stopDragging);
    canvas.addEventListener('pointerleave', () => {
      if (!isDraggingPaint) {
        sandboxState.hoveredPos = null;
        recomputeAndRedraw();
      }
    });

    // Kontrolki parametrów symulacji 4-Ray LOS
    const losToggles = el(
      'div',
      { className: 'dev-grid-2' },
      checkboxInput(sandboxState.ignoresHalfCover, 'ignoresHalfCover', (val) => {
        sandboxState.ignoresHalfCover = val;
        recomputeAndRedraw();
      }),
      checkboxInput(
        sandboxState.ignoreAttackerAdjacentHalfCover,
        'ignoreAttackerAdjacentHalfCover',
        (val) => {
          sandboxState.ignoreAttackerAdjacentHalfCover = val;
          recomputeAndRedraw();
        },
      ),
      checkboxInput(sandboxState.bypassCoverCheck, 'bypassCoverCheck', (val) => {
        sandboxState.bypassCoverCheck = val;
        recomputeAndRedraw();
      }),
      checkboxInput(sandboxState.requiresLineOfSight, 'requiresLineOfSight', (val) => {
        sandboxState.requiresLineOfSight = val;
        recomputeAndRedraw();
      }),
    );

    const losParams = el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'rangeFalloffPerTile',
        numberInput(
          sandboxState.rangeFalloffPerTile,
          (val) => {
            sandboxState.rangeFalloffPerTile = Math.max(0, val);
            recomputeAndRedraw();
          },
          { min: 0, max: 1, step: 0.01 },
        ),
      ),
      fieldRow(
        'optimalRange',
        numberInput(
          sandboxState.optimalRange,
          (val) => {
            sandboxState.optimalRange = Math.max(1, val);
            recomputeAndRedraw();
          },
          { min: 1, max: 20, step: 1 },
        ),
      ),
      fieldRow(
        'maxRange',
        numberInput(
          sandboxState.maxRange,
          (val) => {
            sandboxState.maxRange = Math.max(1, val);
            recomputeAndRedraw();
          },
          { min: 1, max: 30, step: 1 },
        ),
      ),
      fieldRow(
        'baseAccuracy (0..1)',
        numberInput(
          sandboxState.baseAccuracy,
          (val) => {
            sandboxState.baseAccuracy = Math.max(0, Math.min(1, val));
            recomputeAndRedraw();
          },
          { min: 0, max: 1, step: 0.05 },
        ),
      ),
      fieldRow(
        'defenderEvasion (0..0.75)',
        numberInput(
          sandboxState.defenderEvasion,
          (val) => {
            sandboxState.defenderEvasion = Math.max(0, Math.min(0.75, val));
            recomputeAndRedraw();
          },
          { min: 0, max: 0.75, step: 0.05 },
        ),
      ),
    );

    recomputeAndRedraw();

    container.appendChild(
      sectionCard(
        'Interaktywny Sandbox 4-Ray LOS i Osłon (10×8)',
        badge('Live compileTerrainTable', 'accent'),
        modeButtonsBox,
        tilePaletteBox,
        el('div', { className: 'dev-canvas-stage' }, canvas),
        losToggles,
        losParams,
        reportHost,
      ),
    );
  },
};
