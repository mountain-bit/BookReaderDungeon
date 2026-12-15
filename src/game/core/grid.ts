import type { StatusId } from './shared/ids';

export interface GridPos {
  x: number;
  y: number;
}

export type CoverLevel = 'none' | 'half' | 'full';

export type TileKind =
  | 'floor'
  | 'wall'
  | 'low_cover'
  | 'water'
  | 'brush'
  | 'hazard'
  | 'exit_portal';

export type CardinalDir = 'N' | 'E' | 'S' | 'W';

export interface TilePropertyDef {
  readonly walkable: boolean;
  readonly coverLevel: CoverLevel;
  readonly blocksLos: boolean;
  readonly moveCost: number;
  readonly defenseBonus: number;
  readonly onStepStatusId?: StatusId;
  readonly onStepDamage?: number;
}

export type TerrainTileTable = Readonly<Record<TileKind, TilePropertyDef>>;

export const TILE_PROPERTIES: TerrainTileTable = {
  floor: {
    walkable: true,
    coverLevel: 'none',
    blocksLos: false,
    moveCost: 1,
    defenseBonus: 0,
  },
  wall: {
    walkable: false,
    coverLevel: 'full',
    blocksLos: true,
    moveCost: Infinity,
    defenseBonus: 0,
  },
  low_cover: {
    walkable: false,
    coverLevel: 'half',
    blocksLos: false,
    moveCost: Infinity,
    defenseBonus: 0,
  },
  water: {
    walkable: false,
    coverLevel: 'none',
    blocksLos: false,
    moveCost: Infinity,
    defenseBonus: 0,
  },
  brush: {
    walkable: true,
    coverLevel: 'half',
    blocksLos: false,
    moveCost: 2,
    defenseBonus: 1,
  },
  hazard: {
    walkable: true,
    coverLevel: 'none',
    blocksLos: false,
    moveCost: 2,
    defenseBonus: 0,
    onStepDamage: 4,
  },
  exit_portal: {
    walkable: true,
    coverLevel: 'none',
    blocksLos: false,
    moveCost: 1,
    defenseBonus: 0,
  },
};

export interface GridMap {
  width: number;
  height: number;
  tiles: TileKind[];
}

export function createGridMap(width: number, height: number, fill: TileKind = 'floor'): GridMap {
  return {
    width,
    height,
    tiles: new Array<TileKind>(width * height).fill(fill),
  };
}

export function inBounds(map: GridMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < map.width && y < map.height;
}

export function getTile(map: GridMap, x: number, y: number): TileKind | undefined {
  if (!inBounds(map, x, y)) {
    return undefined;
  }
  return map.tiles[y * map.width + x];
}

export function setTile(map: GridMap, x: number, y: number, tile: TileKind): void {
  if (!inBounds(map, x, y)) {
    return;
  }
  map.tiles[y * map.width + x] = tile;
}

export function getTileProperties(
  tile: TileKind,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): TilePropertyDef {
  return tileTable[tile];
}

export function isWalkable(
  map: GridMap,
  x: number,
  y: number,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): boolean {
  const tile = getTile(map, x, y);
  return tile !== undefined && tileTable[tile].walkable;
}

export function getTileCoverLevel(
  map: GridMap,
  x: number,
  y: number,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): CoverLevel {
  const tile = getTile(map, x, y);
  if (tile === undefined) {
    return 'full';
  }
  return tileTable[tile].coverLevel;
}

export function blocksLosTile(
  map: GridMap,
  x: number,
  y: number,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): boolean {
  const tile = getTile(map, x, y);
  if (tile === undefined) {
    return true;
  }
  return tileTable[tile].blocksLos;
}

export function getTileMoveCost(
  map: GridMap,
  x: number,
  y: number,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): number {
  const tile = getTile(map, x, y);
  if (tile === undefined) {
    return Infinity;
  }
  return tileTable[tile].moveCost;
}

export function getTileDefenseBonus(
  map: GridMap,
  x: number,
  y: number,
  tileTable: TerrainTileTable = TILE_PROPERTIES,
): number {
  const tile = getTile(map, x, y);
  if (tile === undefined) {
    return 0;
  }
  return tileTable[tile].defenseBonus;
}

export function coverLevelRank(level: CoverLevel): 0 | 1 | 2 {
  if (level === 'full') return 2;
  if (level === 'half') return 1;
  return 0;
}

export function maxCoverLevel(a: CoverLevel, b: CoverLevel): CoverLevel {
  return coverLevelRank(a) >= coverLevelRank(b) ? a : b;
}

export function getNeighbors4(map: GridMap, pos: GridPos): GridPos[] {
  const dirs: readonly GridPos[] = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
  ];

  const result: GridPos[] = [];
  for (const dir of dirs) {
    const nx = pos.x + dir.x;
    const ny = pos.y + dir.y;
    if (inBounds(map, nx, ny)) {
      result.push({ x: nx, y: ny });
    }
  }
  return result;
}

export function manhattanDistance(a: GridPos, b: GridPos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function chebyshevDistance(a: GridPos, b: GridPos): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function posEquals(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y;
}

export function posKey(pos: GridPos): string {
  return `${pos.x},${pos.y}`;
}

export function directionBetween(from: GridPos, to: GridPos): CardinalDir {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'E' : 'W';
  }
  return dy >= 0 ? 'S' : 'N';
}
