import type {
  CombatBalanceConfig,
  CoverLosBalanceConfig,
} from './balance/balanceCombatWorldTypes';
import {
  getTile,
  getTileProperties,
  inBounds,
  manhattanDistance,
  maxCoverLevel,
  type CoverLevel,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
} from './grid';
import type { AttackMissReason } from './shared/baseTypes';

export const CORNER_EPSILON = 0.02;

export const DEFAULT_COVER_LOS_BALANCE: CoverLosBalanceConfig = {
  cornerEpsilon: CORNER_EPSILON,
  unitProvidesCover: true,
  ignoreAttackerAdjacentHalfCover: true,
  diagonalPinchBlocksFull: true,
  minVisibleRaysToSee: 1,
  rayWeights: [1, 1, 1, 1],
  halfCoverBaseWeight: 0.65,
  halfCoverStackDecay: 0.8,
  halfCoverMinBaseWeight: 0.25,
  halfCoverMinClampedWeight: 0.1,
  coverPenaltyMultiplierMax: 2.0,
  defaultOptimalRangeRatio: 0.6,
  fallbackOptimalRangeInfinite: 4,
  defaultRangeFalloffPerTile: 0.06,
  weaponFallbackRangeFalloff: 0.05,
  minDistanceWeight: 0.35,
  maxDefenderEvasion: 0.75,
  minBaseCombatAccuracy: 0.15,
  minFinalHitChance: 0.05,
  defaultWeaponAccuracy: 0.95,
  defaultEnemyAccuracy: 0.9,
  defaultAbilityAccuracy: 0.92,
};

export function resolveCoverLosBalance(
  input?: CombatBalanceConfig | CoverLosBalanceConfig,
): CoverLosBalanceConfig {
  if (!input) {
    return DEFAULT_COVER_LOS_BALANCE;
  }
  return 'coverLos' in input ? input.coverLos : input;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface CellCoverInfo {
  readonly staticCover: CoverLevel;
  readonly unitCover: CoverLevel;
  readonly blocksLos?: boolean;
}

export interface CoverGridView {
  readonly grid: GridMap;
  getCellCoverInfo(x: number, y: number): CellCoverInfo;
  resolveCellCoverInfo?(x: number, y: number, tileTable?: TerrainTileTable): CellCoverInfo;
}

export type SightlineRayStatus = 'clear' | 'half_cover' | 'blocked_full';

export interface SightlineRayResult {
  readonly index: 0 | 1 | 2 | 3;
  readonly originLabel: 'nearLeft' | 'nearRight';
  readonly targetLabel: 'farLeft' | 'farRight';
  readonly start: Point2D;
  readonly end: Point2D;
  readonly length: number;
  readonly status: SightlineRayStatus;
  readonly halfCoverCount: number;
  readonly halfCoverTiles: readonly GridPos[];
  readonly blockingTile?: GridPos;
  readonly blockingPoint?: Point2D;
  readonly traversedTiles: readonly GridPos[];
}

export interface HitChanceBreakdown {
  readonly baseAccuracy: number;
  readonly bonusAccuracy: number;
  readonly defenderEvasion: number;
  readonly rayVisibilityScore: number;
  readonly coverFactorAvg: number;
  readonly distanceFactorAvg: number;
  readonly finalHitChance: number;
}

export interface VisibilityCoverReport {
  readonly attackerPos: GridPos;
  readonly targetPos: GridPos;
  readonly isVisible: boolean;
  readonly canShoot: boolean;
  readonly rays: readonly [
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
  ];
  readonly clearRayCount: number;
  readonly halfCoverRayCount: number;
  readonly blockedRayCount: number;
  readonly effectiveCover: CoverLevel;
  readonly avgVisibleRayLength: number;
  readonly computedHitChance: number;
  readonly breakdown: HitChanceBreakdown;
}

export interface VisibilityCoverParams {
  readonly minRange?: number;
  readonly maxRange?: number;
  readonly requiresLineOfSight?: boolean;
  readonly baseAccuracy?: number;
  readonly bonusAccuracy?: number;
  readonly defenderEvasion?: number;
  readonly optimalRange?: number;
  readonly optimalRangeBonus?: number;
  readonly rangeFalloffPerTile?: number;
  readonly ignoresHalfCover?: boolean;
  readonly ignoresUnitCover?: boolean;
  readonly coverPenaltyMultiplier?: number;
  readonly bypassCoverCheck?: boolean;
  readonly unavoidable?: boolean;
  readonly ignoreAttackerAdjacentHalfCover?: boolean;
  readonly combatBalance?: CombatBalanceConfig | CoverLosBalanceConfig;
  readonly tileTable?: TerrainTileTable;
}

export interface CreateGridCoverViewOptions {
  readonly interactableCovers?: ReadonlyMap<string, CoverLevel>;
  readonly unitPositions?: ReadonlySet<string>;
  readonly excludeUnitKeys?: ReadonlySet<string>;
  readonly tileTable?: TerrainTileTable;
  readonly unitProvidesCover?: boolean;
}

/**
 * Tworzy lekki widok osłon dla siatki, opcjonalnych obiektów interaktywnych i jednostek.
 */
export function createGridCoverView(
  grid: GridMap,
  opts: CreateGridCoverViewOptions = {},
): CoverGridView {
  const unitProvidesCover = opts.unitProvidesCover ?? true;

  const computeInfo = (
    x: number,
    y: number,
    tileTableOverride?: TerrainTileTable,
  ): CellCoverInfo => {
    if (!inBounds(grid, x, y)) {
      return { staticCover: 'full', unitCover: 'none', blocksLos: true };
    }
    const key = `${x},${y}`;
    const tile = getTile(grid, x, y);
    const props = tile !== undefined ? getTileProperties(tile, tileTableOverride ?? opts.tileTable) : undefined;
    const tileCover: CoverLevel = props ? props.coverLevel : 'full';
    const interCover = opts.interactableCovers?.get(key) ?? 'none';
    const staticCover = maxCoverLevel(tileCover, interCover);
    const blocksLos = (props?.blocksLos ?? true) || interCover === 'full';

    const hasUnit =
      unitProvidesCover &&
      opts.unitPositions !== undefined &&
      opts.unitPositions.has(key) &&
      !(opts.excludeUnitKeys?.has(key) ?? false);

    return {
      staticCover,
      unitCover: hasUnit ? 'half' : 'none',
      blocksLos,
    };
  };

  return {
    grid,
    getCellCoverInfo(x: number, y: number): CellCoverInfo {
      return computeInfo(x, y);
    },
    resolveCellCoverInfo(x: number, y: number, tileTable?: TerrainTileTable): CellCoverInfo {
      return computeInfo(x, y, tileTable);
    },
  };
}

/**
 * Wyznacza parę narożników kafelka zwróconą w kierunku wektora (dx, dy)
 * z zachowaniem pełnej symetrii dla czystej przekątnej 45° oraz etykietowaniem (left, right).
 */
export function selectAimCornerPair(
  pos: GridPos,
  dx: number,
  dy: number,
  cornerEpsilon = CORNER_EPSILON,
): { readonly left: Point2D; readonly right: Point2D } {
  const nw: Point2D = { x: pos.x + cornerEpsilon, y: pos.y + cornerEpsilon };
  const ne: Point2D = { x: pos.x + 1 - cornerEpsilon, y: pos.y + cornerEpsilon };
  const se: Point2D = { x: pos.x + 1 - cornerEpsilon, y: pos.y + 1 - cornerEpsilon };
  const sw: Point2D = { x: pos.x + cornerEpsilon, y: pos.y + 1 - cornerEpsilon };

  if (dx === 0 && dy === 0) {
    return { left: nw, right: ne };
  }

  let pair: readonly [Point2D, Point2D];
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (absDx > absDy) {
    pair = dx > 0 ? [ne, se] : [nw, sw];
  } else if (absDy > absDx) {
    pair = dy > 0 ? [se, sw] : [ne, nw];
  } else {
    // Czysta przekątna 45°: dwa narożniki boczne prostopadłe do wektora (symetria lewo-prawo)
    const sameSign = (dx > 0 && dy > 0) || (dx < 0 && dy < 0);
    pair = sameSign ? [ne, sw] : [nw, se];
  }

  const centerX = pos.x + 0.5;
  const centerY = pos.y + 0.5;
  const [pA, pB] = pair;
  const crossA = dx * (pA.y - centerY) - dy * (pA.x - centerX);
  const crossB = dx * (pB.y - centerY) - dy * (pB.x - centerX);

  return crossA <= crossB ? { left: pA, right: pB } : { left: pB, right: pA };
}

function clampValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveCellCoverForRay(
  view: CoverGridView,
  x: number,
  y: number,
  attackerPos: GridPos,
  targetPos: GridPos,
  ignoresUnitCover: boolean,
  ignoreAttackerAdjacentHalfCover: boolean,
  tileTable?: TerrainTileTable,
): { readonly effective: CoverLevel; readonly isRawFull: boolean } {
  if (x === attackerPos.x && y === attackerPos.y) {
    return { effective: 'none', isRawFull: false };
  }

  const info =
    tileTable && view.resolveCellCoverInfo
      ? view.resolveCellCoverInfo(x, y, tileTable)
      : view.getCellCoverInfo(x, y);
  const isTarget = x === targetPos.x && y === targetPos.y;
  const isRawFull = info.blocksLos === true || info.staticCover === 'full';

  let staticCover: CoverLevel = info.blocksLos === true ? 'full' : info.staticCover;
  if (
    ignoreAttackerAdjacentHalfCover &&
    !isTarget &&
    staticCover === 'half' &&
    manhattanDistance(attackerPos, { x, y }) === 1 &&
    manhattanDistance(targetPos, { x, y }) > 1
  ) {
    staticCover = 'none';
  }

  const unitCover: CoverLevel = isTarget || ignoresUnitCover ? 'none' : info.unitCover;
  return {
    effective: maxCoverLevel(staticCover, unitCover),
    isRawFull,
  };
}

function appendUniqueTile(tiles: GridPos[], tile: GridPos): void {
  for (const existing of tiles) {
    if (existing.x === tile.x && existing.y === tile.y) {
      return;
    }
  }
  tiles.push(tile);
}

interface RayTraceOptions {
  readonly index: 0 | 1 | 2 | 3;
  readonly originLabel: 'nearLeft' | 'nearRight';
  readonly targetLabel: 'farLeft' | 'farRight';
  readonly start: Point2D;
  readonly end: Point2D;
  readonly attackerPos: GridPos;
  readonly targetPos: GridPos;
  readonly ignoresUnitCover: boolean;
  readonly ignoreAttackerAdjacentHalfCover: boolean;
  readonly diagonalPinchBlocksFull: boolean;
  readonly tileTable?: TerrainTileTable;
}

function traceSightlineRay(view: CoverGridView, opts: RayTraceOptions): SightlineRayResult {
  const { start, end, attackerPos, targetPos } = opts;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);

  let cx = Math.floor(start.x);
  let cy = Math.floor(start.y);
  const tx = Math.floor(end.x);
  const ty = Math.floor(end.y);

  const stepX = Math.abs(dx) < 1e-12 ? 0 : dx > 0 ? 1 : -1;
  const stepY = Math.abs(dy) < 1e-12 ? 0 : dy > 0 ? 1 : -1;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;

  let tMaxX =
    stepX > 0 ? (cx + 1 - start.x) / dx : stepX < 0 ? (cx - start.x) / dx : Infinity;
  let tMaxY =
    stepY > 0 ? (cy + 1 - start.y) / dy : stepY < 0 ? (cy - start.y) / dy : Infinity;

  const traversedTiles: GridPos[] = [];
  const halfCoverTiles: GridPos[] = [];
  let halfCoverCount = 0;

  while (cx !== tx || cy !== ty) {
    const cornerHit =
      stepX !== 0 &&
      stepY !== 0 &&
      Number.isFinite(tMaxX) &&
      Number.isFinite(tMaxY) &&
      Math.abs(tMaxX - tMaxY) <= 1e-9;

    const nextT = Math.min(tMaxX, tMaxY);
    if (nextT > 1 + 1e-9) {
      break;
    }

    let tEnter: number;

    if (cornerHit) {
      tEnter = (tMaxX + tMaxY) * 0.5;
      const sideA: GridPos = { x: cx + stepX, y: cy };
      const sideB: GridPos = { x: cx, y: cy + stepY };
      const coverA = resolveCellCoverForRay(
        view,
        sideA.x,
        sideA.y,
        attackerPos,
        targetPos,
        opts.ignoresUnitCover,
        opts.ignoreAttackerAdjacentHalfCover,
        opts.tileTable,
      );
      const coverB = resolveCellCoverForRay(
        view,
        sideB.x,
        sideB.y,
        attackerPos,
        targetPos,
        opts.ignoresUnitCover,
        opts.ignoreAttackerAdjacentHalfCover,
        opts.tileTable,
      );

      // Diagonal pinch: dwie ściany stykające się narożnikiem całkowicie blokują linię
      if (opts.diagonalPinchBlocksFull && coverA.isRawFull && coverB.isRawFull) {
        return {
          index: opts.index,
          originLabel: opts.originLabel,
          targetLabel: opts.targetLabel,
          start,
          end,
          length,
          status: 'blocked_full',
          halfCoverCount,
          halfCoverTiles,
          blockingTile: sideA,
          blockingPoint: {
            x: start.x + dx * tEnter,
            y: start.y + dy * tEnter,
          },
          traversedTiles,
        };
      }

      if (
        !(sideA.x === targetPos.x && sideA.y === targetPos.y) &&
        !(sideA.x === attackerPos.x && sideA.y === attackerPos.y) &&
        coverA.effective !== 'none'
      ) {
        halfCoverCount += 1;
        appendUniqueTile(halfCoverTiles, sideA);
      }
      if (
        !(sideB.x === targetPos.x && sideB.y === targetPos.y) &&
        !(sideB.x === attackerPos.x && sideB.y === attackerPos.y) &&
        coverB.effective !== 'none'
      ) {
        halfCoverCount += 1;
        appendUniqueTile(halfCoverTiles, sideB);
      }

      cx += stepX;
      cy += stepY;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
    } else if (tMaxX < tMaxY) {
      tEnter = tMaxX;
      cx += stepX;
      tMaxX += tDeltaX;
    } else {
      tEnter = tMaxY;
      cy += stepY;
      tMaxY += tDeltaY;
    }

    const currentTile: GridPos = { x: cx, y: cy };
    traversedTiles.push(currentTile);

    const cellCover = resolveCellCoverForRay(
      view,
      cx,
      cy,
      attackerPos,
      targetPos,
      opts.ignoresUnitCover,
      opts.ignoreAttackerAdjacentHalfCover,
      opts.tileTable,
    );

    if (cellCover.effective === 'full') {
      return {
        index: opts.index,
        originLabel: opts.originLabel,
        targetLabel: opts.targetLabel,
        start,
        end,
        length,
        status: 'blocked_full',
        halfCoverCount,
        halfCoverTiles,
        blockingTile: currentTile,
        blockingPoint: {
          x: start.x + dx * tEnter,
          y: start.y + dy * tEnter,
        },
        traversedTiles,
      };
    }

    if (cellCover.effective === 'half') {
      halfCoverCount += 1;
      appendUniqueTile(halfCoverTiles, currentTile);
    }
  }

  return {
    index: opts.index,
    originLabel: opts.originLabel,
    targetLabel: opts.targetLabel,
    start,
    end,
    length,
    status: halfCoverCount > 0 ? 'half_cover' : 'clear',
    halfCoverCount,
    halfCoverTiles,
    traversedTiles,
  };
}

/**
 * Wylicza szansę trafienia na podstawie 4 promieni widoczności oraz długości linii.
 */
export function computeHitChance(
  rays: readonly [
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
  ],
  isVisible: boolean,
  params: VisibilityCoverParams = {},
  combatBalance?: CombatBalanceConfig | CoverLosBalanceConfig,
): HitChanceBreakdown {
  const losCfg = resolveCoverLosBalance(combatBalance ?? params.combatBalance);
  const requiresLos = params.requiresLineOfSight ?? true;
  const baseAccuracy = params.baseAccuracy ?? 1.0;
  const bonusAccuracy = params.bonusAccuracy ?? 0;
  const defenderEvasion = clampValue(params.defenderEvasion ?? 0, 0, losCfg.maxDefenderEvasion);
  const maxRange = params.maxRange ?? Infinity;
  const defaultOptimalRange =
    requiresLos && Number.isFinite(maxRange) && maxRange >= 2
      ? Math.max(1, Number((maxRange * losCfg.defaultOptimalRangeRatio).toFixed(2)))
      : Number.isFinite(maxRange)
        ? maxRange
        : losCfg.fallbackOptimalRangeInfinite;
  const optimalRange = (params.optimalRange ?? defaultOptimalRange) + (params.optimalRangeBonus ?? 0);
  const rangeFalloffPerTile = params.rangeFalloffPerTile ?? losCfg.defaultRangeFalloffPerTile;
  const ignoresHalfCover = params.ignoresHalfCover ?? false;
  const coverPenaltyMultiplier = clampValue(
    params.coverPenaltyMultiplier ?? 1.0,
    0,
    losCfg.coverPenaltyMultiplierMax,
  );
  const bypassCoverCheck = params.bypassCoverCheck ?? false;
  const unavoidable = params.unavoidable ?? false;

  if (requiresLos && !isVisible) {
    return {
      baseAccuracy,
      bonusAccuracy,
      defenderEvasion,
      rayVisibilityScore: 0,
      coverFactorAvg: 0,
      distanceFactorAvg: 0,
      finalHitChance: 0,
    };
  }

  let coverSum = 0;
  let distanceSum = 0;
  let combinedSum = 0;
  let totalRayWeight = 0;

  for (let i = 0; i < rays.length; i += 1) {
    const ray = rays[i]!;
    const rayWeight = Math.max(0, losCfg.rayWeights[i] ?? 1);

    let coverWeight = 0;
    if (ray.status === 'clear') {
      coverWeight = 1.0;
    } else if (ray.status === 'half_cover') {
      if (ignoresHalfCover) {
        coverWeight = 1.0;
      } else {
        const baseW = Math.max(
          losCfg.halfCoverMinBaseWeight,
          losCfg.halfCoverBaseWeight * Math.pow(losCfg.halfCoverStackDecay, ray.halfCoverCount - 1),
        );
        coverWeight = clampValue(
          1 - (1 - baseW) * coverPenaltyMultiplier,
          losCfg.halfCoverMinClampedWeight,
          1.0,
        );
      }
    }

    const excessLen = Math.max(0, ray.length - optimalRange);
    const distanceWeight =
      ray.status === 'blocked_full'
        ? 0
        : Math.max(losCfg.minDistanceWeight, 1 - excessLen * rangeFalloffPerTile);

    coverSum += coverWeight * rayWeight;
    distanceSum += distanceWeight * rayWeight;
    combinedSum += coverWeight * distanceWeight * rayWeight;
    totalRayWeight += rayWeight;
  }

  const denom = totalRayWeight > 0 ? totalRayWeight : 4;
  const coverFactorAvg = bypassCoverCheck ? 1.0 : coverSum / denom;
  const distanceFactorAvg = bypassCoverCheck ? 1.0 : distanceSum / denom;
  const rayVisibilityScore = bypassCoverCheck ? 1.0 : combinedSum / denom;

  if (unavoidable) {
    return {
      baseAccuracy,
      bonusAccuracy,
      defenderEvasion,
      rayVisibilityScore,
      coverFactorAvg,
      distanceFactorAvg,
      finalHitChance: 1.0,
    };
  }

  const baseCombatAcc = clampValue(
    baseAccuracy + bonusAccuracy - defenderEvasion,
    losCfg.minBaseCombatAccuracy,
    1.0,
  );
  const finalHitChance = clampValue(
    baseCombatAcc * rayVisibilityScore,
    losCfg.minFinalHitChance,
    1.0,
  );

  return {
    baseAccuracy,
    bonusAccuracy,
    defenderEvasion,
    rayVisibilityScore,
    coverFactorAvg,
    distanceFactorAvg,
    finalHitChance,
  };
}

/**
 * Pełna ewaluacja widoczności, osłon i szansy trafienia metodą 4 linii (narożnik-narożnik).
 */
export function evaluateVisibilityAndCover(
  view: CoverGridView,
  attackerPos: GridPos,
  targetPos: GridPos,
  params: VisibilityCoverParams = {},
  combatBalance?: CombatBalanceConfig | CoverLosBalanceConfig,
): VisibilityCoverReport {
  const losCfg = resolveCoverLosBalance(combatBalance ?? params.combatBalance);
  const minRange = params.minRange ?? 1;
  const maxRange = params.maxRange ?? Infinity;
  const requiresLos = params.requiresLineOfSight ?? true;
  const ignoresUnitCover = (params.ignoresUnitCover ?? false) || !losCfg.unitProvidesCover;
  const ignoreAttackerAdjacentHalfCover =
    params.ignoreAttackerAdjacentHalfCover ?? losCfg.ignoreAttackerAdjacentHalfCover;

  const dx = targetPos.x - attackerPos.x;
  const dy = targetPos.y - attackerPos.y;

  // Guard dla przypadku self-cast (dx === 0 && dy === 0)
  if (dx === 0 && dy === 0) {
    const center: Point2D = { x: attackerPos.x + 0.5, y: attackerPos.y + 0.5 };
    const mkRay = (
      index: 0 | 1 | 2 | 3,
      originLabel: 'nearLeft' | 'nearRight',
      targetLabel: 'farLeft' | 'farRight',
    ): SightlineRayResult => ({
      index,
      originLabel,
      targetLabel,
      start: center,
      end: center,
      length: 0,
      status: 'clear',
      halfCoverCount: 0,
      halfCoverTiles: [],
      traversedTiles: [],
    });

    const rays: readonly [
      SightlineRayResult,
      SightlineRayResult,
      SightlineRayResult,
      SightlineRayResult,
    ] = [
      mkRay(0, 'nearLeft', 'farLeft'),
      mkRay(1, 'nearLeft', 'farRight'),
      mkRay(2, 'nearRight', 'farLeft'),
      mkRay(3, 'nearRight', 'farRight'),
    ];

    const breakdown: HitChanceBreakdown = {
      baseAccuracy: params.baseAccuracy ?? 1.0,
      bonusAccuracy: params.bonusAccuracy ?? 0,
      defenderEvasion: 0,
      rayVisibilityScore: 1.0,
      coverFactorAvg: 1.0,
      distanceFactorAvg: 1.0,
      finalHitChance: 1.0,
    };

    return {
      attackerPos,
      targetPos,
      isVisible: true,
      canShoot: minRange <= 0,
      rays,
      clearRayCount: 4,
      halfCoverRayCount: 0,
      blockedRayCount: 0,
      effectiveCover: 'none',
      avgVisibleRayLength: 0,
      computedHitChance: 1.0,
      breakdown,
    };
  }

  const nearCorners = selectAimCornerPair(attackerPos, dx, dy, losCfg.cornerEpsilon);
  const farCorners = selectAimCornerPair(targetPos, dx, dy, losCfg.cornerEpsilon);

  const r0 = traceSightlineRay(view, {
    index: 0,
    originLabel: 'nearLeft',
    targetLabel: 'farLeft',
    start: nearCorners.left,
    end: farCorners.left,
    attackerPos,
    targetPos,
    ignoresUnitCover,
    ignoreAttackerAdjacentHalfCover,
    diagonalPinchBlocksFull: losCfg.diagonalPinchBlocksFull,
    tileTable: params.tileTable,
  });
  const r1 = traceSightlineRay(view, {
    index: 1,
    originLabel: 'nearLeft',
    targetLabel: 'farRight',
    start: nearCorners.left,
    end: farCorners.right,
    attackerPos,
    targetPos,
    ignoresUnitCover,
    ignoreAttackerAdjacentHalfCover,
    diagonalPinchBlocksFull: losCfg.diagonalPinchBlocksFull,
    tileTable: params.tileTable,
  });
  const r2 = traceSightlineRay(view, {
    index: 2,
    originLabel: 'nearRight',
    targetLabel: 'farLeft',
    start: nearCorners.right,
    end: farCorners.left,
    attackerPos,
    targetPos,
    ignoresUnitCover,
    ignoreAttackerAdjacentHalfCover,
    diagonalPinchBlocksFull: losCfg.diagonalPinchBlocksFull,
    tileTable: params.tileTable,
  });
  const r3 = traceSightlineRay(view, {
    index: 3,
    originLabel: 'nearRight',
    targetLabel: 'farRight',
    start: nearCorners.right,
    end: farCorners.right,
    attackerPos,
    targetPos,
    ignoresUnitCover,
    ignoreAttackerAdjacentHalfCover,
    diagonalPinchBlocksFull: losCfg.diagonalPinchBlocksFull,
    tileTable: params.tileTable,
  });

  const rays: readonly [
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
    SightlineRayResult,
  ] = [r0, r1, r2, r3];

  let clearRayCount = 0;
  let halfCoverRayCount = 0;
  let blockedRayCount = 0;
  let visibleLenSum = 0;

  for (const ray of rays) {
    if (ray.status === 'clear') {
      clearRayCount += 1;
      visibleLenSum += ray.length;
    } else if (ray.status === 'half_cover') {
      halfCoverRayCount += 1;
      visibleLenSum += ray.length;
    } else {
      blockedRayCount += 1;
    }
  }

  const visibleCount = clearRayCount + halfCoverRayCount;
  const isVisible = visibleCount >= losCfg.minVisibleRaysToSee;
  const dist = manhattanDistance(attackerPos, targetPos);
  const inRange = dist >= minRange && dist <= maxRange;
  const canShoot = inRange && (!requiresLos || isVisible);

  const effectiveCover: CoverLevel =
    blockedRayCount === 4 ? 'full' : clearRayCount === 4 ? 'none' : 'half';

  const avgVisibleRayLength = visibleCount > 0 ? visibleLenSum / visibleCount : 0;
  const breakdown = computeHitChance(rays, isVisible, params, losCfg);

  return {
    attackerPos,
    targetPos,
    isVisible,
    canShoot,
    rays,
    clearRayCount,
    halfCoverRayCount,
    blockedRayCount,
    effectiveCover,
    avgVisibleRayLength,
    computedHitChance: breakdown.finalHitChance,
    breakdown,
  };
}

export interface MissClassification {
  readonly missReason: AttackMissReason;
  readonly coverObstacleTile?: GridPos;
  readonly coverObstaclePoint?: Point2D;
  readonly missSide: -1 | 1;
}

/**
 * Deterministycznie klasyfikuje przyczynę pudła na podstawie raportu 4-ray LOS i pojedynczego rzutu `roll` (ZERO dodatkowego RNG).
 */
export function classifyMissFromCoverReport(
  report: VisibilityCoverReport,
  roll: number,
): MissClassification {
  const missSide: -1 | 1 = Math.abs(Math.floor(roll * 1000)) % 2 === 0 ? 1 : -1;

  let obstacleTile: GridPos | undefined;
  let obstaclePoint: Point2D | undefined;

  for (const ray of report.rays) {
    if (ray.status === 'blocked_full' && ray.blockingTile) {
      obstacleTile = { x: ray.blockingTile.x, y: ray.blockingTile.y };
      obstaclePoint = ray.blockingPoint
        ? { x: ray.blockingPoint.x, y: ray.blockingPoint.y }
        : { x: ray.blockingTile.x + 0.5, y: ray.blockingTile.y + 0.5 };
      break;
    }
  }

  if (!obstacleTile) {
    for (const ray of report.rays) {
      const halfTile = ray.halfCoverTiles[0];
      if (ray.status === 'half_cover' && halfTile) {
        obstacleTile = { x: halfTile.x, y: halfTile.y };
        obstaclePoint = { x: halfTile.x + 0.5, y: halfTile.y + 0.5 };
        break;
      }
    }
  }

  const bd = report.breakdown;
  const coverWeight = obstacleTile ? Math.max(0, 1 - bd.coverFactorAvg) : 0;
  const evasionWeight = Math.max(0, bd.defenderEvasion);
  const inaccuracyWeight =
    Math.max(0, 1 - (bd.baseAccuracy + bd.bonusAccuracy)) + Math.max(0, 1 - bd.distanceFactorAvg);
  const totalWeight = coverWeight + evasionWeight + inaccuracyWeight;

  const missSpan = Math.max(1e-6, 1 - report.computedHitChance);
  const u = clampValue((roll - report.computedHitChance) / missSpan, 0, 0.999999);

  if (totalWeight > 0) {
    const threshold = u * totalWeight;
    if (coverWeight > 0 && threshold < coverWeight && obstacleTile) {
      return {
        missReason: 'cover',
        coverObstacleTile: obstacleTile,
        ...(obstaclePoint ? { coverObstaclePoint: obstaclePoint } : {}),
        missSide,
      };
    }
    if (evasionWeight > 0 && threshold < coverWeight + evasionWeight) {
      return { missReason: 'evaded', missSide };
    }
    if (inaccuracyWeight > 0) {
      return { missReason: 'inaccurate', missSide };
    }
  }

  if (evasionWeight > 0) {
    return { missReason: 'evaded', missSide };
  }
  if (coverWeight > 0 && obstacleTile) {
    return {
      missReason: 'cover',
      coverObstacleTile: obstacleTile,
      ...(obstaclePoint ? { coverObstaclePoint: obstaclePoint } : {}),
      missSide,
    };
  }
  return { missReason: 'inaccurate', missSide };
}
