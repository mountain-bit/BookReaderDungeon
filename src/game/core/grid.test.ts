import { describe, expect, it } from 'vitest';
import {
  createGridMap,
  getNeighbors4,
  getTile,
  inBounds,
  isWalkable,
  manhattanDistance,
  setTile,
} from './grid';
import { SeededRng } from './rng';

describe('SeededRng', () => {
  it('generates deterministic sequences for the same seed', () => {
    const rngA = new SeededRng(12345);
    const rngB = new SeededRng(12345);

    const seqA = Array.from({ length: 5 }, () => rngA.next());
    const seqB = Array.from({ length: 5 }, () => rngB.next());

    expect(seqA).toEqual(seqB);
  });

  it('respects nextInt bounds', () => {
    const rng = new SeededRng(42);
    for (let i = 0; i < 100; i += 1) {
      const value = rng.nextInt(3, 7);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(7);
    }
  });
});

describe('GridMap', () => {
  it('reads and updates tiles safely within bounds', () => {
    const map = createGridMap(4, 4);
    expect(inBounds(map, 0, 0)).toBe(true);
    expect(inBounds(map, 4, 0)).toBe(false);
    expect(isWalkable(map, 2, 2)).toBe(true);

    setTile(map, 2, 2, 'wall');
    expect(getTile(map, 2, 2)).toBe('wall');
    expect(isWalkable(map, 2, 2)).toBe(false);
    expect(getTile(map, -1, 0)).toBeUndefined();
  });

  it('returns valid orthogonal neighbors and computes Manhattan distance', () => {
    const map = createGridMap(3, 3);
    expect(getNeighbors4(map, { x: 0, y: 0 })).toHaveLength(2);
    expect(getNeighbors4(map, { x: 1, y: 1 })).toHaveLength(4);
    expect(manhattanDistance({ x: 1, y: 2 }, { x: 4, y: 6 })).toBe(7);
  });
});
