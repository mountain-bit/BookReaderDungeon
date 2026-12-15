import type {
  CombatBalanceConfig,
  CoverLosBalanceConfig,
} from './balance/balanceCombatWorldTypes';
import {
  createGridCoverView,
  evaluateVisibilityAndCover,
  type CoverGridView,
} from './coverLos';
import {
  chebyshevDistance,
  getTile,
  getTileMoveCost,
  inBounds,
  isWalkable,
  manhattanDistance,
  posEquals,
  posKey,
  type CoverLevel,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
  type TileKind,
} from './grid';

export interface PathfindingOptions {
  readonly blockedKeys: ReadonlySet<string>;
  readonly passThroughKeys?: ReadonlySet<string>;
  readonly ignoreTerrainCost?: boolean;
  readonly allowGoalOccupied?: boolean;
  readonly tileTable?: TerrainTileTable;
  readonly impassableWhenIgnoringTerrain?: readonly TileKind[];
}

export interface ReachableNode {
  readonly pos: GridPos;
  readonly cost: number;
  readonly parentKey: string | null;
  readonly path?: readonly GridPos[];
}

export type TargetPattern =
  | { readonly shape: 'single' }
  | { readonly shape: 'circle_manhattan'; readonly radius: number; readonly includeOrigin?: boolean }
  | { readonly shape: 'square_chebyshev'; readonly radius: number; readonly includeOrigin?: boolean }
  | { readonly shape: 'line'; readonly length: number; readonly stopAtWall?: boolean }
  | { readonly shape: 'cone'; readonly length: number; readonly spread?: 'narrow' | 'wide' }
  | { readonly shape: 'cross'; readonly length: number; readonly includeOrigin?: boolean };

const ORTHO_DIRS: readonly GridPos[] = [
  { x: 0, y: -1 }, // N
  { x: 1, y: 0 },  // E
  { x: 0, y: 1 },  // S
  { x: -1, y: 0 }, // W
];

function stepMoveCost(
  map: GridMap,
  x: number,
  y: number,
  ignoreTerrainCost: boolean,
  tileTable?: TerrainTileTable,
  impassableWhenIgnoringTerrain: readonly TileKind[] = ['wall'],
): number {
  const tile = getTile(map, x, y);
  if (tile === undefined) {
    return Infinity;
  }
  if (ignoreTerrainCost) {
    return impassableWhenIgnoringTerrain.includes(tile) ? Infinity : 1;
  }
  return isWalkable(map, x, y, tileTable) ? getTileMoveCost(map, x, y, tileTable) : Infinity;
}

/**
 * Algorytm Dijkstry wyznaczający wszystkie pola osiągalne w budżecie maxMp
 * z deterministycznym tie-breakingiem (cost, y, x).
 */
export function computeReachableTiles(
  map: GridMap,
  start: GridPos,
  maxMp: number,
  opts: PathfindingOptions = { blockedKeys: new Set<string>() },
): Map<string, ReachableNode> {
  const result = new Map<string, ReachableNode>();
  if (!inBounds(map, start.x, start.y) || maxMp < 0) {
    return result;
  }

  const ignoreTerrainCost = opts.ignoreTerrainCost ?? false;
  const startKey = posKey(start);
  const allNodes = new Map<string, ReachableNode>();
  allNodes.set(startKey, { pos: { x: start.x, y: start.y }, cost: 0, parentKey: null });

  const open: ReachableNode[] = [{ pos: { x: start.x, y: start.y }, cost: 0, parentKey: null }];
  const closed = new Set<string>();

  while (open.length > 0) {
    open.sort((a, b) => a.cost - b.cost || a.pos.y - b.pos.y || a.pos.x - b.pos.x);
    const current = open.shift();
    if (!current) break;

    const currentKey = posKey(current.pos);
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);

    const bestCurrent = allNodes.get(currentKey) ?? current;
    if (
      currentKey === startKey ||
      !(opts.passThroughKeys?.has(currentKey) ?? false)
    ) {
      const steps: GridPos[] = [];
      let trace: ReachableNode | undefined = bestCurrent;
      while (trace && trace.parentKey !== null) {
        steps.push(trace.pos);
        trace = allNodes.get(trace.parentKey);
      }
      steps.reverse();
      result.set(currentKey, {
        pos: bestCurrent.pos,
        cost: bestCurrent.cost,
        parentKey: bestCurrent.parentKey,
        path: steps,
      });
    }

    for (const dir of ORTHO_DIRS) {
      const nx = current.pos.x + dir.x;
      const ny = current.pos.y + dir.y;
      if (!inBounds(map, nx, ny)) continue;

      const nKey = `${nx},${ny}`;
      if (closed.has(nKey)) continue;
      if (opts.blockedKeys.has(nKey)) continue;

      const moveCost = stepMoveCost(
        map,
        nx,
        ny,
        ignoreTerrainCost,
        opts.tileTable,
        opts.impassableWhenIgnoringTerrain,
      );
      if (!Number.isFinite(moveCost)) continue;

      const nextCost = current.cost + moveCost;
      if (nextCost > maxMp) continue;

      const prev = allNodes.get(nKey);
      if (prev === undefined || nextCost < prev.cost) {
        const nextNode: ReachableNode = {
          pos: { x: nx, y: ny },
          cost: nextCost,
          parentKey: currentKey,
        };
        allNodes.set(nKey, nextNode);
        open.push(nextNode);
      }
    }
  }

  return result;
}

/**
 * Odtwarza ścieżkę z mapy osiągalnych węzłów (bez startu, z celem włącznie).
 */
export function reconstructPath(
  reachableMap: ReadonlyMap<string, ReachableNode>,
  targetPos: GridPos,
): GridPos[] | null {
  const targetNode = reachableMap.get(posKey(targetPos));
  if (!targetNode) {
    return null;
  }
  if (targetNode.path !== undefined) {
    return [...targetNode.path];
  }

  const path: GridPos[] = [];
  let cursor: ReachableNode | undefined = targetNode;
  while (cursor && cursor.parentKey !== null) {
    path.push(cursor.pos);
    cursor = reachableMap.get(cursor.parentKey);
  }
  path.reverse();
  return path;
}

interface AStarQueueItem {
  readonly pos: GridPos;
  readonly g: number;
  readonly h: number;
  readonly f: number;
}

/**
 * Deterministyczny algorytm A* z heurystyką Manhattan i tie-breakingiem (f, h, y, x).
 */
export function findPathAStar(
  map: GridMap,
  start: GridPos,
  goal: GridPos,
  opts: PathfindingOptions = { blockedKeys: new Set<string>() },
): GridPos[] | null {
  if (!inBounds(map, start.x, start.y) || !inBounds(map, goal.x, goal.y)) {
    return null;
  }
  if (posEquals(start, goal)) {
    return [];
  }

  const ignoreTerrainCost = opts.ignoreTerrainCost ?? false;
  const allowGoalOccupied = opts.allowGoalOccupied ?? false;
  const goalKey = posKey(goal);
  const startKey = posKey(start);

  if (!allowGoalOccupied) {
    if (opts.blockedKeys.has(goalKey)) return null;
    if (
      !Number.isFinite(
        stepMoveCost(
          map,
          goal.x,
          goal.y,
          ignoreTerrainCost,
          opts.tileTable,
          opts.impassableWhenIgnoringTerrain,
        ),
      )
    ) {
      return null;
    }
  }

  const gScores = new Map<string, number>([[startKey, 0]]);
  const parents = new Map<string, string | null>([[startKey, null]]);
  const posByKey = new Map<string, GridPos>([[startKey, { x: start.x, y: start.y }]]);
  const closed = new Set<string>();

  const initialH = manhattanDistance(start, goal);
  const open: AStarQueueItem[] = [
    { pos: { x: start.x, y: start.y }, g: 0, h: initialH, f: initialH },
  ];

  while (open.length > 0) {
    open.sort(
      (a, b) =>
        a.f - b.f || a.h - b.h || a.pos.y - b.pos.y || a.pos.x - b.pos.x,
    );
    const current = open.shift();
    if (!current) break;

    const currentKey = posKey(current.pos);
    if (currentKey === goalKey) {
      const path: GridPos[] = [];
      let walkKey: string | null = goalKey;
      while (walkKey !== null && walkKey !== startKey) {
        const nodePos = posByKey.get(walkKey);
        if (nodePos) {
          path.push(nodePos);
        }
        walkKey = parents.get(walkKey) ?? null;
      }
      path.reverse();
      return path;
    }

    if (closed.has(currentKey)) continue;
    closed.add(currentKey);

    for (const dir of ORTHO_DIRS) {
      const nx = current.pos.x + dir.x;
      const ny = current.pos.y + dir.y;
      if (!inBounds(map, nx, ny)) continue;

      const nKey = `${nx},${ny}`;
      if (closed.has(nKey)) continue;

      const isGoalTile = nKey === goalKey;
      if (!isGoalTile && opts.blockedKeys.has(nKey)) continue;
      if (isGoalTile && !allowGoalOccupied && opts.blockedKeys.has(nKey)) continue;

      const rawCost = stepMoveCost(
        map,
        nx,
        ny,
        ignoreTerrainCost,
        opts.tileTable,
        opts.impassableWhenIgnoringTerrain,
      );
      const stepCost =
        isGoalTile && allowGoalOccupied && !Number.isFinite(rawCost) ? 1 : rawCost;
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = current.g + stepCost;
      const bestG = gScores.get(nKey);
      if (bestG === undefined || tentativeG < bestG) {
        const h = manhattanDistance({ x: nx, y: ny }, goal);
        gScores.set(nKey, tentativeG);
        parents.set(nKey, currentKey);
        posByKey.set(nKey, { x: nx, y: ny });
        open.push({ pos: { x: nx, y: ny }, g: tentativeG, h, f: tentativeG + h });
      }
    }
  }

  return null;
}

/**
 * Wrapper nad 4-liniową widocznością (coverLos.ts) — zwraca true, gdy cel jest widoczny.
 */
export function hasLineOfSight(
  map: GridMap,
  from: GridPos,
  to: GridPos,
  extraFullCoverKeys?: ReadonlySet<string>,
  tileTable?: TerrainTileTable,
  combatBalance?: CombatBalanceConfig | CoverLosBalanceConfig,
): boolean {
  let interactableCovers: Map<string, CoverLevel> | undefined;
  if (extraFullCoverKeys && extraFullCoverKeys.size > 0) {
    interactableCovers = new Map<string, CoverLevel>();
    for (const key of extraFullCoverKeys) {
      interactableCovers.set(key, 'full');
    }
  }
  const view = createGridCoverView(map, { interactableCovers, tileTable });
  return evaluateVisibilityAndCover(view, from, to, {}, combatBalance).isVisible;
}

function getCardinalStep(origin: GridPos, target: GridPos): GridPos {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  if (dx === 0 && dy === 0) {
    return { x: 1, y: 0 };
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: dx >= 0 ? 1 : -1, y: 0 };
  }
  return { x: 0, y: dy >= 0 ? 1 : -1 };
}

/**
 * Zwraca unikalne pola wewnątrz siatki dla wybranego wzorca celowania, posortowane deterministycznie (y, x).
 */
export function getTilesInPattern(
  map: GridMap,
  origin: GridPos,
  target: GridPos,
  pattern: TargetPattern,
  coverView?: CoverGridView,
  tileTable?: TerrainTileTable,
): GridPos[] {
  const tilesByKey = new Map<string, GridPos>();
  const addIfInBounds = (x: number, y: number): void => {
    if (inBounds(map, x, y)) {
      tilesByKey.set(`${x},${y}`, { x, y });
    }
  };

  const view = coverView ?? createGridCoverView(map, tileTable ? { tileTable } : {});

  switch (pattern.shape) {
    case 'single': {
      addIfInBounds(target.x, target.y);
      break;
    }
    case 'circle_manhattan': {
      const includeOrigin = pattern.includeOrigin ?? true;
      for (let y = target.y - pattern.radius; y <= target.y + pattern.radius; y += 1) {
        for (let x = target.x - pattern.radius; x <= target.x + pattern.radius; x += 1) {
          const dist = manhattanDistance(target, { x, y });
          if (dist <= pattern.radius && (includeOrigin || dist > 0)) {
            addIfInBounds(x, y);
          }
        }
      }
      break;
    }
    case 'square_chebyshev': {
      const includeOrigin = pattern.includeOrigin ?? true;
      for (let y = target.y - pattern.radius; y <= target.y + pattern.radius; y += 1) {
        for (let x = target.x - pattern.radius; x <= target.x + pattern.radius; x += 1) {
          const dist = chebyshevDistance(target, { x, y });
          if (dist <= pattern.radius && (includeOrigin || dist > 0)) {
            addIfInBounds(x, y);
          }
        }
      }
      break;
    }
    case 'line': {
      const stopAtWall = pattern.stopAtWall ?? true;
      const step = getCardinalStep(origin, target);
      for (let i = 1; i <= pattern.length; i += 1) {
        const nx = origin.x + step.x * i;
        const ny = origin.y + step.y * i;
        if (!inBounds(map, nx, ny)) break;
        const cellInfo = view.getCellCoverInfo(nx, ny);
        const blocksLine = cellInfo.blocksLos === true || cellInfo.staticCover === 'full';
        if (stopAtWall && blocksLine) {
          break;
        }
        addIfInBounds(nx, ny);
      }
      break;
    }
    case 'cone': {
      const step = getCardinalStep(origin, target);
      const perpX = -step.y;
      const perpY = step.x;
      const wide = (pattern.spread ?? 'narrow') === 'wide';

      for (let dist = 1; dist <= pattern.length; dist += 1) {
        const halfWidth = wide ? dist : Math.floor(dist / 2);
        for (let offset = -halfWidth; offset <= halfWidth; offset += 1) {
          const nx = origin.x + step.x * dist + perpX * offset;
          const ny = origin.y + step.y * dist + perpY * offset;
          addIfInBounds(nx, ny);
        }
      }
      break;
    }
    case 'cross': {
      if (pattern.includeOrigin ?? true) {
        addIfInBounds(target.x, target.y);
      }
      for (const dir of ORTHO_DIRS) {
        for (let i = 1; i <= pattern.length; i += 1) {
          addIfInBounds(target.x + dir.x * i, target.y + dir.y * i);
        }
      }
      break;
    }
  }

  return [...tilesByKey.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}
