import { describe, expect, it } from 'vitest';
import {
  blocksLosTile,
  createGridMap,
  getTileCoverLevel,
  getTileMoveCost,
  isWalkable,
  posKey,
  setTile,
} from './grid';
import {
  computeReachableTiles,
  findPathAStar,
  getTilesInPattern,
  hasLineOfSight,
  reconstructPath,
} from './pathfinding';

describe('Właściwości TileKind i CoverLevel w grid.ts', () => {
  it('zachowuje poprawne własności dla wszystkich 7 typów kafelków', () => {
    const map = createGridMap(7, 2, 'floor');
    setTile(map, 1, 0, 'wall');
    setTile(map, 2, 0, 'low_cover');
    setTile(map, 3, 0, 'water');
    setTile(map, 4, 0, 'brush');
    setTile(map, 5, 0, 'hazard');
    setTile(map, 6, 0, 'exit_portal');

    expect(isWalkable(map, 0, 0)).toBe(true);
    expect(getTileCoverLevel(map, 0, 0)).toBe('none');

    expect(isWalkable(map, 1, 0)).toBe(false);
    expect(getTileCoverLevel(map, 1, 0)).toBe('full');
    expect(blocksLosTile(map, 1, 0)).toBe(true);

    expect(isWalkable(map, 2, 0)).toBe(false);
    expect(getTileCoverLevel(map, 2, 0)).toBe('half');
    expect(blocksLosTile(map, 2, 0)).toBe(false);

    expect(isWalkable(map, 3, 0)).toBe(false);
    expect(getTileCoverLevel(map, 3, 0)).toBe('none');

    expect(isWalkable(map, 4, 0)).toBe(true);
    expect(getTileCoverLevel(map, 4, 0)).toBe('half');
    expect(getTileMoveCost(map, 4, 0)).toBe(2);

    expect(isWalkable(map, 5, 0)).toBe(true);
    expect(getTileMoveCost(map, 5, 0)).toBe(2);

    expect(isWalkable(map, 6, 0)).toBe(true);
    expect(getTileCoverLevel(map, 6, 0)).toBe('none');
  });
});

describe('Pathfinding: computeReachableTiles, A*, LOS i wzorce', () => {
  it('wyznacza zasięg ruchu uwzględniając moveCost, blokady i passThroughKeys', () => {
    const map = createGridMap(6, 5, 'floor');
    setTile(map, 1, 0, 'brush'); // koszt 2
    setTile(map, 0, 1, 'wall');

    const reachable = computeReachableTiles(
      map,
      { x: 0, y: 0 },
      3,
      {
        blockedKeys: new Set([posKey({ x: 2, y: 1 })]),
        passThroughKeys: new Set([posKey({ x: 1, y: 0 })]),
      },
    );

    // (1,0) jest passThrough -> można przejść do (2,0) za 3 MP, ale nie można stanąć na (1,0)
    expect(reachable.has('0,0')).toBe(true);
    expect(reachable.has('1,0')).toBe(false);
    expect(reachable.has('2,0')).toBe(true);
    expect(reachable.get('2,0')?.cost).toBe(3);

    const path = reconstructPath(reachable, { x: 2, y: 0 });
    expect(path).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
  });

  it('znajduje najkrótszą ścieżkę A* omijając przeszkody w deterministyczny sposób', () => {
    const map = createGridMap(6, 5, 'floor');
    setTile(map, 2, 0, 'wall');
    setTile(map, 2, 1, 'water');
    setTile(map, 2, 2, 'low_cover');

    const pathA = findPathAStar(map, { x: 1, y: 1 }, { x: 3, y: 1 });
    const pathB = findPathAStar(map, { x: 1, y: 1 }, { x: 3, y: 1 });

    expect(pathA).not.toBeNull();
    expect(pathA).toEqual(pathB);
    expect(pathA?.[pathA.length - 1]).toEqual({ x: 3, y: 1 });
    // Przejście pod przeszkodą przez y=3
    expect(pathA?.some((p) => p.y === 3)).toBe(true);
  });

  it('obsługuje ignoreTerrainCost nad wodą oraz blokadę celu', () => {
    const map = createGridMap(5, 3, 'floor');
    setTile(map, 2, 0, 'water');
    setTile(map, 2, 1, 'water');
    setTile(map, 2, 2, 'water');

    expect(findPathAStar(map, { x: 1, y: 1 }, { x: 3, y: 1 })).toBeNull();

    const flyingPath = findPathAStar(
      map,
      { x: 1, y: 1 },
      { x: 3, y: 1 },
      { blockedKeys: new Set(), ignoreTerrainCost: true },
    );
    expect(flyingPath).toEqual([
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
  });

  it('hasLineOfSight przelatuje nad low_cover i water, ale blokuje się na wall oraz extraFullCoverKeys', () => {
    const map = createGridMap(7, 5, 'floor');
    setTile(map, 3, 2, 'low_cover');
    setTile(map, 4, 2, 'water');

    expect(hasLineOfSight(map, { x: 1, y: 2 }, { x: 5, y: 2 })).toBe(true);

    // Dodatkowa pełna osłona np. nieścięte drzewo
    expect(
      hasLineOfSight(map, { x: 1, y: 2 }, { x: 5, y: 2 }, new Set(['3,2'])),
    ).toBe(false);
  });

  it('poprawnie wylicza wszystkie 6 wzorców celowania (getTilesInPattern)', () => {
    const map = createGridMap(9, 9, 'floor');
    setTile(map, 6, 4, 'wall');
    setTile(map, 5, 4, 'low_cover');

    expect(getTilesInPattern(map, { x: 4, y: 4 }, { x: 4, y: 4 }, { shape: 'single' })).toEqual([
      { x: 4, y: 4 },
    ]);

    const lineTiles = getTilesInPattern(
      map,
      { x: 3, y: 4 },
      { x: 8, y: 4 },
      { shape: 'line', length: 5, stopAtWall: true },
    );
    // Przelatuje nad low_cover (5,4), zatrzymuje się przed wall (6,4)
    expect(lineTiles).toEqual([
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);

    const circle = getTilesInPattern(
      map,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { shape: 'circle_manhattan', radius: 1, includeOrigin: false },
    );
    expect(circle).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]);

    const square = getTilesInPattern(
      map,
      { x: 4, y: 4 },
      { x: 4, y: 4 },
      { shape: 'square_chebyshev', radius: 1, includeOrigin: true },
    );
    expect(square).toHaveLength(9);

    const cross = getTilesInPattern(
      map,
      { x: 4, y: 4 },
      { x: 4, y: 4 },
      { shape: 'cross', length: 2, includeOrigin: true },
    );
    expect(cross).toHaveLength(9);

    const cone = getTilesInPattern(
      map,
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      { shape: 'cone', length: 2, spread: 'wide' },
    );
    // dystans 1: szerokość 3 (y=3..5), dystans 2: szerokość 5 (y=2..6) => 8 pól
    expect(cone).toHaveLength(8);
  });
});
