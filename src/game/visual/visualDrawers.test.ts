import { describe, expect, it } from 'vitest';
import type { TileKind } from '../core/grid';
import type {
  CharacterBodyStyle,
  CharacterHeadgear,
  VisualShape,
  VisualSpec,
  WeaponVisualArchetype,
} from '../core/shared/types';
import { CHARACTER_TEXTURE_SIZE, drawCharacterToSurface } from './characterSpriteDrawer';
import { hexToRgba, type VectorDrawSurface2D, type VectorPoint } from './vectorSurface';
import {
  drawBookshopFloorToSurface,
  drawHoverOverlayToSurface,
  drawTileToSurface,
  drawVisualSpecToSurface,
} from './visualSpecDrawer';

type DrawCall =
  | { readonly method: 'fillStyle'; readonly color: number; readonly alpha: number | undefined }
  | { readonly method: 'lineStyle'; readonly lineWidth: number; readonly color: number; readonly alpha: number | undefined }
  | { readonly method: 'fillPoints'; readonly points: readonly VectorPoint[]; readonly closeShape: boolean | undefined }
  | { readonly method: 'strokePoints'; readonly points: readonly VectorPoint[]; readonly closeShape: boolean | undefined }
  | { readonly method: 'fillCircle'; readonly x: number; readonly y: number; readonly radius: number }
  | { readonly method: 'strokeCircle'; readonly x: number; readonly y: number; readonly radius: number }
  | { readonly method: 'fillEllipse'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly method: 'strokeEllipse'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly method: 'fillRoundedRect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly radius: number | undefined }
  | { readonly method: 'strokeRoundedRect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly radius: number | undefined }
  | { readonly method: 'fillRect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly method: 'strokeRect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly method: 'fillTriangle'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly x3: number; readonly y3: number }
  | { readonly method: 'lineBetween'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function createRecordingSurface(): {
  readonly surface: VectorDrawSurface2D;
  readonly calls: DrawCall[];
  readonly bounds: Bounds;
  geometryCallCount(): number;
} {
  const calls: DrawCall[] = [];
  const bounds: Bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
  let geometryCalls = 0;

  const assertFinite = (...values: number[]): void => {
    for (const v of values) {
      if (!Number.isFinite(v)) {
        throw new Error(`Expected finite coordinate/value, got ${String(v)}`);
      }
    }
  };

  const expandPoint = (x: number, y: number): void => {
    assertFinite(x, y);
    if (x < bounds.minX) bounds.minX = x;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (y > bounds.maxY) bounds.maxY = y;
  };

  const expandRect = (x: number, y: number, w: number, h: number): void => {
    assertFinite(x, y, w, h);
    if (w < 0 || h < 0) {
      throw new Error(`Negative rect dimensions: ${w}x${h}`);
    }
    expandPoint(x, y);
    expandPoint(x + w, y + h);
  };

  const surface: VectorDrawSurface2D = {
    fillStyle(color, alpha) {
      assertFinite(color);
      if (alpha !== undefined) assertFinite(alpha);
      calls.push({ method: 'fillStyle', color, alpha });
    },
    lineStyle(lineWidth, color, alpha) {
      assertFinite(lineWidth, color);
      if (lineWidth <= 0) {
        throw new Error(`Expected positive lineWidth, got ${lineWidth}`);
      }
      if (alpha !== undefined) assertFinite(alpha);
      calls.push({ method: 'lineStyle', lineWidth, color, alpha });
    },
    fillPoints(points, closeShape) {
      if (points.length < 3) {
        throw new Error(`fillPoints requires at least 3 points, got ${points.length}`);
      }
      const cloned = points.map((p) => {
        expandPoint(p.x, p.y);
        return { x: p.x, y: p.y };
      });
      geometryCalls += 1;
      calls.push({ method: 'fillPoints', points: cloned, closeShape });
    },
    strokePoints(points, closeShape) {
      if (points.length < 3) {
        throw new Error(`strokePoints requires at least 3 points, got ${points.length}`);
      }
      const cloned = points.map((p) => {
        expandPoint(p.x, p.y);
        return { x: p.x, y: p.y };
      });
      geometryCalls += 1;
      calls.push({ method: 'strokePoints', points: cloned, closeShape });
    },
    fillCircle(x, y, radius) {
      assertFinite(x, y, radius);
      if (radius < 0) throw new Error(`Negative radius: ${radius}`);
      expandPoint(x - radius, y - radius);
      expandPoint(x + radius, y + radius);
      geometryCalls += 1;
      calls.push({ method: 'fillCircle', x, y, radius });
    },
    strokeCircle(x, y, radius) {
      assertFinite(x, y, radius);
      if (radius < 0) throw new Error(`Negative radius: ${radius}`);
      expandPoint(x - radius, y - radius);
      expandPoint(x + radius, y + radius);
      geometryCalls += 1;
      calls.push({ method: 'strokeCircle', x, y, radius });
    },
    fillEllipse(x, y, width, height) {
      assertFinite(x, y, width, height);
      if (width < 0 || height < 0) throw new Error(`Negative ellipse: ${width}x${height}`);
      expandPoint(x - width / 2, y - height / 2);
      expandPoint(x + width / 2, y + height / 2);
      geometryCalls += 1;
      calls.push({ method: 'fillEllipse', x, y, width, height });
    },
    strokeEllipse(x, y, width, height) {
      assertFinite(x, y, width, height);
      if (width < 0 || height < 0) throw new Error(`Negative ellipse: ${width}x${height}`);
      expandPoint(x - width / 2, y - height / 2);
      expandPoint(x + width / 2, y + height / 2);
      geometryCalls += 1;
      calls.push({ method: 'strokeEllipse', x, y, width, height });
    },
    fillRoundedRect(x, y, width, height, radius) {
      expandRect(x, y, width, height);
      if (radius !== undefined) assertFinite(radius);
      geometryCalls += 1;
      calls.push({ method: 'fillRoundedRect', x, y, width, height, radius });
    },
    strokeRoundedRect(x, y, width, height, radius) {
      expandRect(x, y, width, height);
      if (radius !== undefined) assertFinite(radius);
      geometryCalls += 1;
      calls.push({ method: 'strokeRoundedRect', x, y, width, height, radius });
    },
    fillRect(x, y, width, height) {
      expandRect(x, y, width, height);
      geometryCalls += 1;
      calls.push({ method: 'fillRect', x, y, width, height });
    },
    strokeRect(x, y, width, height) {
      expandRect(x, y, width, height);
      geometryCalls += 1;
      calls.push({ method: 'strokeRect', x, y, width, height });
    },
    fillTriangle(x1, y1, x2, y2, x3, y3) {
      expandPoint(x1, y1);
      expandPoint(x2, y2);
      expandPoint(x3, y3);
      geometryCalls += 1;
      calls.push({ method: 'fillTriangle', x1, y1, x2, y2, x3, y3 });
    },
    lineBetween(x1, y1, x2, y2) {
      expandPoint(x1, y1);
      expandPoint(x2, y2);
      geometryCalls += 1;
      calls.push({ method: 'lineBetween', x1, y1, x2, y2 });
    },
  };

  return {
    surface,
    calls,
    bounds,
    geometryCallCount: () => geometryCalls,
  };
}

const ALL_BODY_STYLES: readonly CharacterBodyStyle[] = [
  'agile',
  'hulking',
  'robed',
  'quadruped',
  'armored',
  'boss_nature',
  'boss_colossus',
  'boss_wyrm',
];

const ALL_HEADGEARS: readonly CharacterHeadgear[] = [
  'none',
  'hood',
  'mushroom_cap',
  'wide_hat',
  'ears',
  'feather_cap',
  'pointed_hood',
  'knight_helm',
  'goggles',
  'antler_crown',
  'furnace_crown',
  'dragon_horns',
];

const ALL_WEAPON_ARCHETYPES: readonly WeaponVisualArchetype[] = [
  'twin_daggers',
  'spore_club',
  'herbal_staff',
  'claws_fangs',
  'bow',
  'tome_wand',
  'sword_shield',
  'alchemical_vial',
  'thorn_staff',
  'colossus_hammer',
  'wyrm_scrolls',
];

const ALL_VISUAL_SHAPES: readonly VisualShape[] = [
  'circle',
  'square',
  'diamond',
  'hex',
  'book',
  'tree',
  'ore',
  'herb',
  'shrine',
  'crate',
  'vat',
  'shelf',
  'decor',
  'customer',
  'npc',
  'boss',
];

const ALL_TILE_KINDS: readonly TileKind[] = [
  'floor',
  'wall',
  'low_cover',
  'water',
  'brush',
  'hazard',
  'exit_portal',
];

describe('vectorSurface & hexToRgba', () => {
  it('konwertuje kolory RGB na poprawny ciąg rgba(r, g, b, a)', () => {
    expect(hexToRgba(0x000000)).toBe('rgba(0, 0, 0, 1)');
    expect(hexToRgba(0xffffff)).toBe('rgba(255, 255, 255, 1)');
    expect(hexToRgba(0x38bdf8, 0.5)).toBe('rgba(56, 189, 248, 0.5)');
    expect(hexToRgba(0xfacc15, 0)).toBe('rgba(250, 204, 21, 0)');
  });

  it('przycina kanał alpha do [0..1] i bezpiecznie obsługuje niefinitywne dane', () => {
    expect(hexToRgba(0xff0000, 1.5)).toBe('rgba(255, 0, 0, 1)');
    expect(hexToRgba(0x00ff00, -0.4)).toBe('rgba(0, 255, 0, 0)');
    expect(hexToRgba(Number.NaN, Number.NaN)).toBe('rgba(0, 0, 0, 1)');
  });
});

describe('drawCharacterToSurface', () => {
  it('rysuje deterministycznie i mieści się w [0, 64] dla wszystkich kombinacji 8x12x11x2 wariantów', () => {
    for (const bodyStyle of ALL_BODY_STYLES) {
      for (const headgear of ALL_HEADGEARS) {
        for (const weaponArchetype of ALL_WEAPON_ARCHETYPES) {
          for (const isBoss of [false, true]) {
            const spec: VisualSpec = {
              shape: isBoss ? 'boss' : 'circle',
              primaryColor: 0x3b82f6,
              accentColor: 0xfacc15,
              character: {
                bodyStyle,
                headgear,
                weaponArchetype,
                secondaryColor: 0x1e293b,
                weaponColor: 0xe2e8f0,
                eyeColor: 0x38bdf8,
                isBoss,
              },
            };

            const rec = createRecordingSurface();
            drawCharacterToSurface(rec.surface, spec, CHARACTER_TEXTURE_SIZE);

            expect(rec.geometryCallCount()).toBeGreaterThan(5);
            expect(rec.bounds.minX).toBeGreaterThanOrEqual(-0.5);
            expect(rec.bounds.minY).toBeGreaterThanOrEqual(0);
            expect(rec.bounds.maxX).toBeLessThanOrEqual(CHARACTER_TEXTURE_SIZE);
            expect(rec.bounds.maxY).toBeLessThanOrEqual(CHARACTER_TEXTURE_SIZE);
          }
        }
      }
    }
  });

  it('zachowuje pełny determinizm oraz skaluje geometrię dla innych rozmiarów powierzchni', () => {
    const spec: VisualSpec = {
      shape: 'boss',
      primaryColor: 0x16a34a,
      accentColor: 0x4ade80,
      character: {
        bodyStyle: 'boss_nature',
        headgear: 'antler_crown',
        weaponArchetype: 'thorn_staff',
        secondaryColor: 0x14532d,
        weaponColor: 0xa3e635,
        isBoss: true,
      },
    };

    const runA = createRecordingSurface();
    const runB = createRecordingSurface();
    drawCharacterToSurface(runA.surface, spec, 64);
    drawCharacterToSurface(runB.surface, spec, 64);
    expect(runA.calls).toEqual(runB.calls);

    const scaled = createRecordingSurface();
    drawCharacterToSurface(scaled.surface, spec, 128);
    expect(scaled.calls).toHaveLength(runA.calls.length);
    expect(scaled.bounds.minX).toBeGreaterThanOrEqual(0);
    expect(scaled.bounds.minY).toBeGreaterThanOrEqual(0);
    expect(scaled.bounds.maxX).toBeLessThanOrEqual(128);
    expect(scaled.bounds.maxY).toBeLessThanOrEqual(128);
    expect(scaled.bounds.maxX).toBeCloseTo(runA.bounds.maxX * 2, 5);
  });

  it('obsługuje VisualSpec bez pola character poprzez bezpieczny wariant zapasowy', () => {
    const bossFallback: VisualSpec = { shape: 'boss', primaryColor: 0xef4444, accentColor: 0xfacc15 };
    const normalFallback: VisualSpec = { shape: 'circle', primaryColor: 0x38bdf8 };

    const bossRec = createRecordingSurface();
    const normalRec = createRecordingSurface();
    drawCharacterToSurface(bossRec.surface, bossFallback);
    drawCharacterToSurface(normalRec.surface, normalFallback);

    expect(bossRec.geometryCallCount()).toBeGreaterThan(normalRec.geometryCallCount());
    expect(bossRec.bounds.maxX).toBeLessThanOrEqual(CHARACTER_TEXTURE_SIZE);
    expect(normalRec.bounds.maxX).toBeLessThanOrEqual(CHARACTER_TEXTURE_SIZE);
  });
});

describe('drawVisualSpecToSurface & drawTileToSurface', () => {
  it('rysuje deterministycznie i w granicach [0, 48] wszystkie 16 kształtów VisualShape', () => {
    for (const shape of ALL_VISUAL_SHAPES) {
      const spec: VisualSpec = {
        shape,
        primaryColor: 0x10b981,
        accentColor: 0xf8fafc,
      };
      const recA = createRecordingSurface();
      const recB = createRecordingSurface();

      drawVisualSpecToSurface(recA.surface, spec, 48);
      drawVisualSpecToSurface(recB.surface, spec, 48);

      expect(recA.calls).toEqual(recB.calls);
      expect(recA.geometryCallCount()).toBeGreaterThanOrEqual(2);
      expect(recA.bounds.minX).toBeGreaterThanOrEqual(0);
      expect(recA.bounds.minY).toBeGreaterThanOrEqual(0);
      expect(recA.bounds.maxX).toBeLessThanOrEqual(48);
      expect(recA.bounds.maxY).toBeLessThanOrEqual(48);
    }
  });

  it('deleguje VisualSpec z polem character do renderera postaci', () => {
    const spec: VisualSpec = {
      shape: 'circle',
      primaryColor: 0x6366f1,
      accentColor: 0xfbbf24,
      character: {
        bodyStyle: 'robed',
        headgear: 'wide_hat',
        weaponArchetype: 'tome_wand',
        secondaryColor: 0x312e81,
        weaponColor: 0xc4b5fd,
      },
    };

    const viaVisualSpec = createRecordingSurface();
    const viaCharacter = createRecordingSurface();
    drawVisualSpecToSurface(viaVisualSpec.surface, spec, 64);
    drawCharacterToSurface(viaCharacter.surface, spec, 64);

    expect(viaVisualSpec.calls).toEqual(viaCharacter.calls);
  });

  it('rysuje deterministycznie i w granicach [0, 48] wszystkie 7 typów kafelków TileKind', () => {
    for (const tile of ALL_TILE_KINDS) {
      const recA = createRecordingSurface();
      const recB = createRecordingSurface();

      drawTileToSurface(recA.surface, tile, 48);
      drawTileToSurface(recB.surface, tile, 48);

      expect(recA.calls).toEqual(recB.calls);
      expect(recA.geometryCallCount()).toBeGreaterThanOrEqual(2);
      expect(recA.bounds.minX).toBeGreaterThanOrEqual(0);
      expect(recA.bounds.minY).toBeGreaterThanOrEqual(0);
      expect(recA.bounds.maxX).toBeLessThanOrEqual(48);
      expect(recA.bounds.maxY).toBeLessThanOrEqual(48);
    }
  });

  it('rysuje podłogę księgarni oraz nakładkę najechania w granicach [0, size]', () => {
    const floorRec = createRecordingSurface();
    drawBookshopFloorToSurface(floorRec.surface, 48);
    expect(floorRec.geometryCallCount()).toBe(3);
    expect(floorRec.bounds).toEqual({ minX: 0, maxX: 48, minY: 0, maxY: 48 });

    const hoverRec = createRecordingSurface();
    drawHoverOverlayToSurface(hoverRec.surface, 48);
    expect(hoverRec.geometryCallCount()).toBe(2);
    expect(hoverRec.bounds).toEqual({ minX: 2, maxX: 46, minY: 2, maxY: 46 });

    const scaledFloor = createRecordingSurface();
    drawBookshopFloorToSurface(scaledFloor.surface, 96);
    expect(scaledFloor.bounds).toEqual({ minX: 0, maxX: 96, minY: 0, maxY: 96 });
  });
});
