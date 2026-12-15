import type {
  CharacterBodyStyle,
  CharacterHeadgear,
  CharacterVisualSpec,
  VisualSpec,
  WeaponVisualArchetype,
} from '../core/shared/types';
import type { VectorDrawSurface2D, VectorPoint } from './vectorSurface';

export const CHARACTER_TEXTURE_SIZE = 64;

const OUTLINE_COLOR = 0x0f172a;
const HIGHLIGHT_COLOR = 0xf8fafc;

interface DrawContext {
  readonly surface: VectorDrawSurface2D;
  readonly spec: VisualSpec;
  readonly char: CharacterVisualSpec;
  readonly cx: number;
  readonly cy: number;
  readonly s: number;
  readonly outlineW: number;
  readonly accent: number;
  readonly eyeColor: number;
}

function fillAndStrokePoints(
  surface: VectorDrawSurface2D,
  pts: readonly VectorPoint[],
  fillColor: number,
  outlineW: number,
  alpha = 1,
  outlineColor = OUTLINE_COLOR,
): void {
  surface.fillStyle(fillColor, alpha);
  surface.fillPoints(pts, true);
  surface.lineStyle(outlineW, outlineColor, 1);
  surface.strokePoints(pts, true);
}

function fillAndStrokeCircle(
  surface: VectorDrawSurface2D,
  x: number,
  y: number,
  r: number,
  fillColor: number,
  outlineW: number,
  alpha = 1,
  outlineColor = OUTLINE_COLOR,
): void {
  surface.fillStyle(fillColor, alpha);
  surface.fillCircle(x, y, r);
  surface.lineStyle(outlineW, outlineColor, 1);
  surface.strokeCircle(x, y, r);
}

function fillAndStrokeEllipse(
  surface: VectorDrawSurface2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fillColor: number,
  outlineW: number,
  alpha = 1,
  outlineColor = OUTLINE_COLOR,
): void {
  surface.fillStyle(fillColor, alpha);
  surface.fillEllipse(x, y, w, h);
  surface.lineStyle(outlineW, outlineColor, 1);
  surface.strokeEllipse(x, y, w, h);
}

function fillAndStrokeRoundedRect(
  surface: VectorDrawSurface2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fillColor: number,
  outlineW: number,
  alpha = 1,
  outlineColor = OUTLINE_COLOR,
): void {
  surface.fillStyle(fillColor, alpha);
  surface.fillRoundedRect(x, y, w, h, radius);
  surface.lineStyle(outlineW, outlineColor, 1);
  surface.strokeRoundedRect(x, y, w, h, radius);
}

function drawOutlinedStrokeLine(
  surface: VectorDrawSurface2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  innerColor: number,
  innerWidth: number,
  outlineW: number,
): void {
  surface.lineStyle(innerWidth + outlineW * 1.4, OUTLINE_COLOR, 1);
  surface.lineBetween(x1, y1, x2, y2);
  surface.lineStyle(innerWidth, innerColor, 1);
  surface.lineBetween(x1, y1, x2, y2);
}

function drawGlowingEye(
  surface: VectorDrawSurface2D,
  x: number,
  y: number,
  r: number,
  eyeColor: number,
): void {
  surface.fillStyle(eyeColor, 1);
  surface.fillCircle(x, y, r);
  surface.fillStyle(HIGHLIGHT_COLOR, 0.85);
  surface.fillCircle(x - r * 0.25, y - r * 0.25, Math.max(0.7, r * 0.35));
}

function drawBaseShadowAndAura(ctx: DrawContext): void {
  const { surface, char, cx, cy, s } = ctx;
  const shadowW = char.isBoss ? 42 * s : char.bodyStyle === 'quadruped' ? 40 * s : 32 * s;
  const shadowH = char.isBoss ? 12 * s : 10 * s;

  if (char.isBoss) {
    surface.fillStyle(0xfacc15, 0.22);
    surface.fillEllipse(cx, cy + 18 * s, 48 * s, 16 * s);
    surface.lineStyle(Math.max(1.5, 1.8 * s), 0xfacc15, 0.92);
    surface.strokeEllipse(cx, cy + 18 * s, 48 * s, 16 * s);
  }

  surface.fillStyle(0x000000, 0.38);
  surface.fillEllipse(cx, cy + 20 * s, shadowW, shadowH);
}

function drawBackAccessories(ctx: DrawContext): void {
  const { surface, char, cx, cy, s, outlineW, accent } = ctx;

  if (char.weaponArchetype === 'bow') {
    const arrows: readonly [number, number, number, number][] = [
      [cx + 6 * s, cy - 6 * s, cx + 15 * s, cy - 23 * s],
      [cx + 9 * s, cy - 4 * s, cx + 19 * s, cy - 20 * s],
      [cx + 11 * s, cy - 2 * s, cx + 22 * s, cy - 16 * s],
    ];
    for (const [x1, y1, x2, y2] of arrows) {
      drawOutlinedStrokeLine(surface, x1, y1, x2, y2, 0xe2e8f0, 1.4 * s, outlineW * 0.6);
      surface.fillStyle(accent, 1);
      surface.fillCircle(x2, y2, 1.8 * s);
    }
    fillAndStrokePoints(
      surface,
      [
        { x: cx + 5 * s, y: cy - 10 * s },
        { x: cx + 13 * s, y: cy - 8 * s },
        { x: cx + 16 * s, y: cy + 6 * s },
        { x: cx + 9 * s, y: cy + 7 * s },
      ],
      0x78350f,
      outlineW,
    );
    surface.lineStyle(1.4 * s, char.secondaryColor, 1);
    surface.lineBetween(cx + 6 * s, cy - 7 * s, cx + 13 * s, cy - 5 * s);
  }

  if (char.bodyStyle === 'boss_wyrm') {
    fillAndStrokePoints(
      surface,
      [
        { x: cx + 2 * s, y: cy - 5 * s },
        { x: cx + 15 * s, y: cy - 26 * s },
        { x: cx + 27 * s, y: cy - 20 * s },
        { x: cx + 22 * s, y: cy - 3 * s },
        { x: cx + 7 * s, y: cy + 4 * s },
      ],
      char.secondaryColor,
      outlineW,
    );
    fillAndStrokePoints(
      surface,
      [
        { x: cx + 5 * s, y: cy + 1 * s },
        { x: cx + 23 * s, y: cy - 2 * s },
        { x: cx + 25 * s, y: cy + 11 * s },
        { x: cx + 9 * s, y: cy + 12 * s },
      ],
      0xfde68a,
      outlineW,
    );
    surface.lineStyle(1.8 * s, char.weaponColor, 0.95);
    surface.lineBetween(cx + 4 * s, cy - 5 * s, cx + 15 * s, cy - 24 * s);
    surface.lineBetween(cx + 15 * s, cy - 24 * s, cx + 25 * s, cy - 19 * s);
    surface.lineStyle(1.1 * s, 0x451a03, 0.72);
    surface.lineBetween(cx + 11 * s, cy - 15 * s, cx + 22 * s, cy - 14 * s);
    surface.lineBetween(cx + 10 * s, cy - 10 * s, cx + 20 * s, cy - 9 * s);
    surface.lineBetween(cx + 11 * s, cy + 4 * s, cx + 22 * s, cy + 3 * s);
    surface.lineBetween(cx + 12 * s, cy + 8 * s, cx + 21 * s, cy + 7 * s);
  }

  if (char.bodyStyle === 'boss_nature') {
    const vines: readonly [number, number, number, number][] = [
      [cx + 6 * s, cy - 4 * s, cx + 24 * s, cy - 18 * s],
      [cx + 8 * s, cy + 2 * s, cx + 25 * s, cy - 4 * s],
      [cx - 8 * s, cy - 7 * s, cx - 18 * s, cy - 22 * s],
    ];
    for (const [x1, y1, x2, y2] of vines) {
      drawOutlinedStrokeLine(surface, x1, y1, x2, y2, char.secondaryColor, 2.2 * s, outlineW * 0.7);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      surface.fillStyle(accent, 1);
      surface.fillCircle(x2, y2, 2.5 * s);
      surface.fillTriangle(mx, my - 3 * s, mx + 3 * s, my, mx - 1 * s, my + 2 * s);
    }
  }

  if (char.headgear === 'goggles') {
    fillAndStrokeRoundedRect(
      surface,
      cx + 5 * s,
      cy - 9 * s,
      12 * s,
      16 * s,
      4 * s,
      0xb45309,
      outlineW,
    );
    surface.fillStyle(0xfbbf24, 0.9);
    surface.fillRect(cx + 6.5 * s, cy - 5 * s, 9 * s, 2.5 * s);
    fillAndStrokeCircle(surface, cx + 11 * s, cy + 1 * s, 3.2 * s, accent, outlineW * 0.7);
    drawOutlinedStrokeLine(
      surface,
      cx + 10 * s,
      cy - 9 * s,
      cx + 5 * s,
      cy - 13 * s,
      0xd97706,
      2 * s,
      outlineW * 0.6,
    );
  }
}

function getHeadAnchor(
  bodyStyle: CharacterBodyStyle,
  cx: number,
  cy: number,
  s: number,
): VectorPoint {
  switch (bodyStyle) {
    case 'quadruped':
      return { x: cx - 15 * s, y: cy - 6 * s };
    case 'hulking':
      return { x: cx - 4 * s, y: cy - 12 * s };
    case 'boss_nature':
      return { x: cx - 2 * s, y: cy - 15 * s };
    case 'boss_colossus':
      return { x: cx - 3 * s, y: cy - 14 * s };
    case 'boss_wyrm':
      return { x: cx - 12 * s, y: cy - 16 * s };
    case 'agile':
    case 'robed':
    case 'armored':
      return { x: cx - 2 * s, y: cy - 13 * s };
    default: {
      const _exhaustive: never = bodyStyle;
      return _exhaustive;
    }
  }
}

function drawBodySilhouette(ctx: DrawContext): void {
  const { surface, spec, char, cx, cy, s, outlineW, accent } = ctx;
  const bodyStyle = char.bodyStyle;

  switch (bodyStyle) {
    case 'agile': {
      fillAndStrokePoints(
        surface,
        [
          { x: cx + 4 * s, y: cy - 8 * s },
          { x: cx + 13 * s, y: cy + 9 * s },
          { x: cx + 6 * s, y: cy + 12 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokeRoundedRect(surface, cx - 9 * s, cy + 6 * s, 5 * s, 12 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 2 * s, cy + 6 * s, 5 * s, 13 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 9 * s, y: cy - 8 * s },
          { x: cx + 8 * s, y: cy - 10 * s },
          { x: cx + 6 * s, y: cy + 8 * s },
          { x: cx - 8 * s, y: cy + 8 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      surface.fillStyle(char.secondaryColor, 1);
      surface.fillRect(cx - 8 * s, cy + 2 * s, 14 * s, 3.5 * s);
      surface.fillStyle(accent, 1);
      surface.fillRect(cx - 5 * s, cy + 2 * s, 4 * s, 3.5 * s);
      break;
    }

    case 'hulking': {
      fillAndStrokeRoundedRect(surface, cx - 11 * s, cy + 6 * s, 8 * s, 13 * s, 3 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 2 * s, cy + 6 * s, 8 * s, 13 * s, 3 * s, char.secondaryColor, outlineW);
      fillAndStrokeEllipse(surface, cx, cy - 1 * s, 29 * s, 23 * s, spec.primaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 13 * s, y: cy - 6 * s },
          { x: cx - 5 * s, y: cy - 13 * s },
          { x: cx + 8 * s, y: cy - 12 * s },
          { x: cx + 14 * s, y: cy - 3 * s },
          { x: cx + 2 * s, y: cy - 2 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      surface.lineStyle(2 * s, accent, 0.85);
      surface.lineBetween(cx - 7 * s, cy + 1 * s, cx - 1 * s, cy + 6 * s);
      surface.lineBetween(cx + 5 * s, cy, cx + 2 * s, cy + 6 * s);
      break;
    }

    case 'robed': {
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 9 * s, y: cy - 9 * s },
          { x: cx + 8 * s, y: cy - 9 * s },
          { x: cx + 14 * s, y: cy + 18 * s },
          { x: cx - 14 * s, y: cy + 18 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 5 * s, y: cy - 8 * s },
          { x: cx + 2 * s, y: cy - 8 * s },
          { x: cx + 4 * s, y: cy + 18 * s },
          { x: cx - 7 * s, y: cy + 18 * s },
        ],
        char.secondaryColor,
        outlineW * 0.8,
      );
      surface.lineStyle(1.6 * s, accent, 0.9);
      surface.lineBetween(cx - 12 * s, cy + 15 * s, cx + 12 * s, cy + 15 * s);
      surface.fillStyle(accent, 0.95);
      surface.fillCircle(cx - 2 * s, cy - 1 * s, 2 * s);
      surface.fillCircle(cx - 2 * s, cy + 7 * s, 1.8 * s);
      break;
    }

    case 'quadruped': {
      // Far legs
      fillAndStrokeRoundedRect(surface, cx - 8 * s, cy + 4 * s, 5 * s, 15 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 8 * s, cy + 4 * s, 5 * s, 15 * s, 2 * s, char.secondaryColor, outlineW);
      // Spiked tail
      drawOutlinedStrokeLine(surface, cx + 14 * s, cy - 2 * s, cx + 23 * s, cy - 12 * s, char.secondaryColor, 3.2 * s, outlineW * 0.7);
      drawOutlinedStrokeLine(surface, cx + 23 * s, cy - 12 * s, cx + 25 * s, cy - 18 * s, char.weaponColor, 2.2 * s, outlineW * 0.6);
      surface.fillStyle(accent, 1);
      surface.fillTriangle(cx + 18 * s, cy - 8 * s, cx + 23 * s, cy - 13 * s, cx + 17 * s, cy - 13 * s);
      // Horizontal beast body
      fillAndStrokeRoundedRect(
        surface,
        cx - 16 * s,
        cy - 8 * s,
        32 * s,
        15 * s,
        6 * s,
        spec.primaryColor,
        outlineW,
      );
      // Saddle plates & spine vents
      fillAndStrokeRoundedRect(
        surface,
        cx - 7 * s,
        cy - 9 * s,
        18 * s,
        7 * s,
        3 * s,
        char.secondaryColor,
        outlineW * 0.8,
      );
      surface.fillStyle(accent, 1);
      surface.fillCircle(cx - 1 * s, cy - 1 * s, 2.2 * s);
      surface.fillCircle(cx + 5 * s, cy - 1 * s, 1.8 * s);
      // Near legs
      fillAndStrokeRoundedRect(surface, cx - 14 * s, cy + 4 * s, 5.5 * s, 16 * s, 2 * s, spec.primaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 11 * s, cy + 4 * s, 5.5 * s, 16 * s, 2 * s, spec.primaryColor, outlineW);
      break;
    }

    case 'armored': {
      fillAndStrokeRoundedRect(surface, cx - 10 * s, cy + 6 * s, 7 * s, 13 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 2 * s, cy + 6 * s, 7 * s, 13 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 12 * s, y: cy - 9 * s },
          { x: cx + 11 * s, y: cy - 9 * s },
          { x: cx + 9 * s, y: cy + 9 * s },
          { x: cx - 10 * s, y: cy + 9 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      fillAndStrokeEllipse(surface, cx - 11 * s, cy - 7 * s, 9 * s, 8 * s, char.secondaryColor, outlineW);
      fillAndStrokeEllipse(surface, cx + 10 * s, cy - 7 * s, 9 * s, 8 * s, char.secondaryColor, outlineW);
      surface.fillStyle(char.secondaryColor, 1);
      surface.fillRect(cx - 10 * s, cy + 3 * s, 19 * s, 4 * s);
      surface.fillStyle(accent, 1);
      surface.fillTriangle(cx - 2 * s, cy - 5 * s, cx + 2 * s, cy - 1 * s, cx - 2 * s, cy + 2 * s);
      break;
    }

    case 'boss_nature': {
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 12 * s, y: cy + 4 * s },
          { x: cx + 11 * s, y: cy + 4 * s },
          { x: cx + 16 * s, y: cy + 19 * s },
          { x: cx + 5 * s, y: cy + 19 * s },
          { x: cx, y: cy + 13 * s },
          { x: cx - 6 * s, y: cy + 19 * s },
          { x: cx - 16 * s, y: cy + 19 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 15 * s, y: cy - 11 * s },
          { x: cx + 14 * s, y: cy - 11 * s },
          { x: cx + 11 * s, y: cy + 9 * s },
          { x: cx - 12 * s, y: cy + 9 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      fillAndStrokeEllipse(surface, cx - 13 * s, cy - 8 * s, 11 * s, 9 * s, char.secondaryColor, outlineW);
      fillAndStrokeEllipse(surface, cx + 13 * s, cy - 8 * s, 11 * s, 9 * s, char.secondaryColor, outlineW);
      surface.fillStyle(accent, 0.95);
      surface.fillCircle(cx - 1 * s, cy - 2 * s, 4 * s);
      surface.lineStyle(1.8 * s, accent, 0.85);
      surface.lineBetween(cx - 1 * s, cy - 6 * s, cx - 8 * s, cy - 10 * s);
      surface.lineBetween(cx - 1 * s, cy + 2 * s, cx + 7 * s, cy + 6 * s);
      break;
    }

    case 'boss_colossus': {
      fillAndStrokeRoundedRect(surface, cx - 13 * s, cy + 6 * s, 9 * s, 14 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 3 * s, cy + 6 * s, 9 * s, 14 * s, 2 * s, char.secondaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 17 * s, y: cy - 12 * s },
          { x: cx + 16 * s, y: cy - 12 * s },
          { x: cx + 13 * s, y: cy + 10 * s },
          { x: cx - 14 * s, y: cy + 10 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      fillAndStrokeRoundedRect(surface, cx - 20 * s, cy - 13 * s, 11 * s, 11 * s, 3 * s, char.secondaryColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx + 9 * s, cy - 13 * s, 11 * s, 11 * s, 3 * s, char.secondaryColor, outlineW);
      // Furnace chest grate
      fillAndStrokeRoundedRect(surface, cx - 8 * s, cy - 6 * s, 14 * s, 11 * s, 3 * s, 0x09090b, outlineW * 0.8);
      surface.fillStyle(accent, 1);
      surface.fillRect(cx - 6 * s, cy - 4 * s, 10 * s, 7 * s);
      surface.fillStyle(0xfacc15, 0.9);
      surface.fillRect(cx - 4 * s, cy - 2 * s, 6 * s, 3 * s);
      surface.lineStyle(2 * s, 0x18181b, 1);
      surface.lineBetween(cx - 3 * s, cy - 6 * s, cx - 3 * s, cy + 5 * s);
      surface.lineBetween(cx + 1 * s, cy - 6 * s, cx + 1 * s, cy + 5 * s);
      break;
    }

    case 'boss_wyrm': {
      // Lower coiled tail
      fillAndStrokeEllipse(surface, cx + 4 * s, cy + 14 * s, 28 * s, 11 * s, spec.primaryColor, outlineW);
      fillAndStrokeEllipse(surface, cx + 10 * s, cy + 6 * s, 18 * s, 12 * s, spec.primaryColor, outlineW);
      // S-curve chest & serpentine neck
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 9 * s, y: cy + 7 * s },
          { x: cx + 7 * s, y: cy + 7 * s },
          { x: cx + 12 * s, y: cy - 4 * s },
          { x: cx - 1 * s, y: cy - 15 * s },
          { x: cx - 13 * s, y: cy - 13 * s },
          { x: cx - 4 * s, y: cy - 3 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      // Parchment-gold belly scales
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 8 * s, y: cy + 6 * s },
          { x: cx - 1 * s, y: cy + 6 * s },
          { x: cx - 3 * s, y: cy - 3 * s },
          { x: cx - 11 * s, y: cy - 11 * s },
          { x: cx - 13 * s, y: cy - 6 * s },
        ],
        char.secondaryColor,
        outlineW * 0.65,
      );
      // Arcane dorsal spines
      surface.fillStyle(accent, 1);
      surface.fillTriangle(cx + 7 * s, cy - 9 * s, cx + 14 * s, cy - 12 * s, cx + 10 * s, cy - 3 * s);
      surface.fillTriangle(cx + 12 * s, cy + 1 * s, cx + 19 * s, cy - 1 * s, cx + 15 * s, cy + 6 * s);
      break;
    }

    default: {
      const _exhaustive: never = bodyStyle;
      return _exhaustive;
    }
  }
}

function cyOffset(base: number, delta: number, s: number): number {
  return base + delta * s;
}

function cxOffset(base: number, delta: number, s: number): number {
  return base + delta * s;
}

function drawHeadgearAndEyes(ctx: DrawContext, hx: number, hy: number): void {
  const { surface, spec, char, s, outlineW, accent, eyeColor } = ctx;
  const headgear: CharacterHeadgear = char.headgear;

  switch (headgear) {
    case 'none': {
      fillAndStrokeCircle(surface, hx, hy, 7.5 * s, spec.primaryColor, outlineW);
      drawGlowingEye(surface, hx - 4 * s, hy - 1 * s, 1.7 * s, eyeColor);
      drawGlowingEye(surface, hx, hy - 1 * s, 1.5 * s, eyeColor);
      break;
    }

    case 'hood': {
      fillAndStrokeCircle(surface, hx - 0.5 * s, hy, 6.8 * s, 0x020617, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 8 * s, y: hy - 2 * s },
          { x: hx - 1 * s, y: hy - 10 * s },
          { x: hx + 12 * s, y: hy - 5 * s },
          { x: hx + 7 * s, y: hy + 6 * s },
          { x: hx + 1 * s, y: hy + 6 * s },
          { x: hx + 2 * s, y: hy - 4 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      surface.lineStyle(1.4 * s, accent, 0.9);
      surface.lineBetween(hx - 7 * s, hy - 2 * s, hx - 1 * s, hy - 9 * s);
      drawGlowingEye(surface, hx - 4.5 * s, hy - 0.5 * s, 1.6 * s, eyeColor);
      drawGlowingEye(surface, hx - 1 * s, hy - 0.5 * s, 1.4 * s, eyeColor);
      break;
    }

    case 'mushroom_cap': {
      fillAndStrokeCircle(surface, hx, hy + 1 * s, 7 * s, char.secondaryColor, outlineW);
      fillAndStrokeEllipse(surface, hx, hy - 2 * s, 29 * s, 7 * s, eyeColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 17 * s, y: hy - 3 * s },
          { x: hx - 12 * s, y: hy - 12 * s },
          { x: hx - 2 * s, y: hy - 16 * s },
          { x: hx + 9 * s, y: hy - 14 * s },
          { x: hx + 17 * s, y: hy - 4 * s },
          { x: hx + 4 * s, y: hy - 2 * s },
          { x: hx - 8 * s, y: hy - 2 * s },
        ],
        accent,
        outlineW,
      );
      surface.fillStyle(0xf3e8ff, 0.92);
      surface.fillCircle(hx - 9 * s, hy - 8 * s, 2.3 * s);
      surface.fillCircle(hx - 1 * s, hy - 12 * s, 2.7 * s);
      surface.fillCircle(hx + 8 * s, hy - 8 * s, 2.2 * s);
      drawGlowingEye(surface, hx - 4 * s, hy + 1.5 * s, 1.7 * s, eyeColor);
      drawGlowingEye(surface, hx + 0.5 * s, hy + 1.5 * s, 1.5 * s, eyeColor);
      break;
    }

    case 'wide_hat': {
      fillAndStrokeCircle(surface, hx, hy + 0.5 * s, 7 * s, spec.primaryColor, outlineW);
      fillAndStrokeEllipse(surface, hx, hy - 3 * s, 30 * s, 7 * s, char.secondaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 7 * s, y: hy - 4 * s },
          { x: hx + 1 * s, y: hy - 17 * s },
          { x: hx + 7 * s, y: hy - 4 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 7 * s, y: hy - 5 * s },
          { x: hx - 13 * s, y: hy - 11 * s },
          { x: hx - 4 * s, y: hy - 10 * s },
        ],
        accent,
        outlineW * 0.7,
      );
      drawGlowingEye(surface, hx - 4 * s, hy + 1 * s, 1.6 * s, eyeColor);
      drawGlowingEye(surface, hx + 0.5 * s, hy + 1 * s, 1.4 * s, eyeColor);
      break;
    }

    case 'ears': {
      fillAndStrokePoints(
        surface,
        [
          { x: hx + 6 * s, y: hy - 6 * s },
          { x: hx - 10 * s, y: hy - 3 * s },
          { x: hx - 10 * s, y: hy + 4 * s },
          { x: hx + 6 * s, y: hy + 5 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx, y: hy - 5 * s },
          { x: hx + 6 * s, y: hy - 15 * s },
          { x: hx + 7 * s, y: hy - 3 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx + 4 * s, y: hy - 4 * s },
          { x: hx + 11 * s, y: hy - 13 * s },
          { x: hx + 9 * s, y: hy - 1 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      surface.lineStyle(1.4 * s, accent, 0.95);
      surface.lineBetween(hx + 2 * s, hy - 6 * s, hx + 5 * s, hy - 12 * s);
      drawGlowingEye(surface, hx - 3.5 * s, hy - 1 * s, 2 * s, eyeColor);
      break;
    }

    case 'feather_cap': {
      fillAndStrokeCircle(surface, hx, hy, 7.2 * s, spec.primaryColor, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 10 * s, y: hy - 2 * s },
          { x: hx - 2 * s, y: hy - 9 * s },
          { x: hx + 8 * s, y: hy - 7 * s },
          { x: hx + 7 * s, y: hy - 2 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx + 2 * s, y: cyOffset(hy, -6, s) },
          { x: hx + 14 * s, y: cyOffset(hy, -17, s) },
          { x: hx + 10 * s, y: cyOffset(hy, -7, s) },
        ],
        accent,
        outlineW * 0.8,
      );
      surface.lineStyle(1.2 * s, HIGHLIGHT_COLOR, 0.9);
      surface.lineBetween(hx + 3 * s, hy - 6 * s, cxOffset(hx, 12, s), hy - 15 * s);
      drawGlowingEye(surface, hx - 4 * s, hy + 0.5 * s, 1.6 * s, eyeColor);
      drawGlowingEye(surface, hx, hy + 0.5 * s, 1.4 * s, eyeColor);
      break;
    }

    case 'pointed_hood': {
      fillAndStrokeCircle(surface, hx - 0.5 * s, hy, 6.8 * s, 0x020617, outlineW);
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 8 * s, y: hy - 1 * s },
          { x: hx - 2 * s, y: hy - 12 * s },
          { x: hx + 5 * s, y: hy - 18 * s },
          { x: hx + 10 * s, y: hy - 13 * s },
          { x: hx + 8 * s, y: hy + 6 * s },
          { x: hx + 1 * s, y: hy + 6 * s },
          { x: hx + 1 * s, y: hy - 4 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      surface.lineStyle(1.5 * s, accent, 0.95);
      surface.lineBetween(hx - 7 * s, hy - 1 * s, hx - 1 * s, hy - 11 * s);
      drawGlowingEye(surface, hx - 4 * s, hy - 0.5 * s, 1.7 * s, eyeColor);
      drawGlowingEye(surface, hx - 0.5 * s, hy - 0.5 * s, 1.5 * s, eyeColor);
      break;
    }

    case 'knight_helm': {
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 9 * s, y: hy - 3 * s },
          { x: hx - 6 * s, y: hy - 10 * s },
          { x: hx + 7 * s, y: hy - 10 * s },
          { x: hx + 8 * s, y: hy + 6 * s },
          { x: hx - 8 * s, y: hy + 6 * s },
        ],
        0x64748b,
        outlineW,
      );
      fillAndStrokeRoundedRect(surface, hx - 3 * s, hy - 13 * s, 8 * s, 4 * s, 2 * s, char.secondaryColor, outlineW * 0.8);
      surface.fillStyle(0x020617, 1);
      surface.fillRect(hx - 8 * s, hy - 2.5 * s, 10 * s, 3.5 * s);
      surface.fillStyle(eyeColor, 1);
      surface.fillRect(hx - 7 * s, hy - 1.5 * s, 8 * s, 1.8 * s);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.8);
      surface.fillRect(hx - 6 * s, hy - 1.5 * s, 3 * s, 1 * s);
      break;
    }

    case 'goggles': {
      fillAndStrokeCircle(surface, hx, hy, 7.6 * s, char.secondaryColor, outlineW);
      surface.fillStyle(0x451a03, 1);
      surface.fillRect(hx - 6 * s, hy - 3 * s, 13 * s, 4 * s);
      fillAndStrokeCircle(surface, hx + 1.5 * s, hy - 1 * s, 3.5 * s, eyeColor, outlineW * 0.8, 1, 0xd97706);
      fillAndStrokeCircle(surface, hx - 4.5 * s, hy - 0.5 * s, 3.9 * s, eyeColor, outlineW * 0.85, 1, 0xd97706);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.9);
      surface.fillCircle(hx - 5.5 * s, hy - 1.8 * s, 1.2 * s);
      surface.fillCircle(hx + 0.7 * s, hy - 2 * s, 1 * s);
      break;
    }

    case 'antler_crown': {
      drawOutlinedStrokeLine(surface, hx - 3 * s, hy - 6 * s, hx - 10 * s, hy - 16 * s, char.weaponColor, 2.2 * s, outlineW * 0.65);
      drawOutlinedStrokeLine(surface, hx - 7 * s, hy - 11 * s, hx - 13 * s, hy - 12 * s, char.weaponColor, 1.8 * s, outlineW * 0.6);
      drawOutlinedStrokeLine(surface, hx + 4 * s, hy - 6 * s, hx + 12 * s, hy - 17 * s, char.weaponColor, 2.2 * s, outlineW * 0.65);
      drawOutlinedStrokeLine(surface, hx + 8 * s, hy - 12 * s, hx + 15 * s, hy - 13 * s, char.weaponColor, 1.8 * s, outlineW * 0.6);
      surface.fillStyle(accent, 1);
      surface.fillCircle(hx - 10 * s, hy - 16 * s, 2 * s);
      surface.fillCircle(hx + 12 * s, hy - 17 * s, 2 * s);
      fillAndStrokeCircle(surface, hx, hy, 8.2 * s, spec.primaryColor, outlineW);
      drawGlowingEye(surface, hx - 4 * s, hy - 0.5 * s, 1.8 * s, eyeColor);
      drawGlowingEye(surface, hx + 0.5 * s, hy - 0.5 * s, 1.6 * s, eyeColor);
      break;
    }

    case 'furnace_crown': {
      // Flames behind crown teeth
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 7 * s, y: hy - 6 * s },
          { x: hx - 4 * s, y: hy - 16 * s },
          { x: hx, y: hy - 10 * s },
          { x: hx + 4 * s, y: hy - 17 * s },
          { x: hx + 8 * s, y: hy - 6 * s },
        ],
        accent,
        outlineW * 0.7,
      );
      surface.fillStyle(0xfacc15, 0.95);
      surface.fillTriangle(hx - 4 * s, hy - 7 * s, hx - 2 * s, hy - 13 * s, hx + 1 * s, hy - 7 * s);
      surface.fillTriangle(hx + 1 * s, hy - 7 * s, hx + 4 * s, hy - 14 * s, hx + 6 * s, hy - 7 * s);
      fillAndStrokeCircle(surface, hx, hy, 8.4 * s, spec.primaryColor, outlineW);
      // Battlement iron crown
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 9 * s, y: hy - 4 * s },
          { x: hx - 9 * s, y: hy - 10 * s },
          { x: hx - 4 * s, y: hy - 10 * s },
          { x: hx - 4 * s, y: hy - 7 * s },
          { x: hx + 1 * s, y: hy - 7 * s },
          { x: hx + 1 * s, y: hy - 11 * s },
          { x: hx + 7 * s, y: hy - 11 * s },
          { x: hx + 9 * s, y: hy - 4 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      surface.fillStyle(eyeColor, 1);
      surface.fillRect(hx - 6 * s, hy - 1.5 * s, 4 * s, 2.2 * s);
      surface.fillRect(hx, hy - 1.5 * s, 3.5 * s, 2.2 * s);
      break;
    }

    case 'dragon_horns': {
      fillAndStrokePoints(
        surface,
        [
          { x: hx - 2 * s, y: hy - 6 * s },
          { x: hx + 7 * s, y: hy - 17 * s },
          { x: hx + 3 * s, y: hy - 5 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx + 2 * s, y: hy - 5 * s },
          { x: hx + 13 * s, y: hy - 15 * s },
          { x: hx + 6 * s, y: hy - 2 * s },
        ],
        char.secondaryColor,
        outlineW,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: hx + 6 * s, y: hy - 6 * s },
          { x: hx - 13 * s, y: hy - 2 * s },
          { x: hx - 12 * s, y: hy + 4 * s },
          { x: hx + 6 * s, y: hy + 6 * s },
        ],
        spec.primaryColor,
        outlineW,
      );
      surface.fillStyle(char.weaponColor, 0.95);
      surface.fillRect(hx - 11 * s, hy + 2.5 * s, 10 * s, 2 * s);
      drawGlowingEye(surface, hx - 4 * s, hy - 1.5 * s, 2 * s, eyeColor);
      break;
    }

    default: {
      const _exhaustive: never = headgear;
      return _exhaustive;
    }
  }
}

function drawWeaponArchetype(ctx: DrawContext): void {
  const { surface, char, cx, cy, s, outlineW, accent } = ctx;
  const weapon: WeaponVisualArchetype = char.weaponArchetype;

  switch (weapon) {
    case 'twin_daggers': {
      // Upper reverse-grip dagger
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 8 * s, y: cy - 3 * s },
          { x: cx - 25 * s, y: cy - 15 * s },
          { x: cx - 19 * s, y: cy - 5 * s },
          { x: cx - 10 * s, y: cy - 1 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      surface.lineStyle(1.4 * s, HIGHLIGHT_COLOR, 0.95);
      surface.lineBetween(cx - 10 * s, cy - 4 * s, cx - 24 * s, cy - 14 * s);
      fillAndStrokeCircle(surface, cx - 8 * s, cy - 2 * s, 2.5 * s, accent, outlineW * 0.7);

      // Lower forward dagger
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 9 * s, y: cy + 5 * s },
          { x: cx - 27 * s, y: cy + 12 * s },
          { x: cx - 17 * s, y: cy + 12 * s },
          { x: cx - 9 * s, y: cy + 8 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      surface.lineStyle(1.4 * s, HIGHLIGHT_COLOR, 0.95);
      surface.lineBetween(cx - 11 * s, cy + 6 * s, cx - 25 * s, cy + 11.5 * s);
      fillAndStrokeCircle(surface, cx - 8 * s, cy + 6 * s, 2.5 * s, accent, outlineW * 0.7);
      break;
    }

    case 'spore_club': {
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 5 * s, y: cy + 10 * s },
          { x: cx - 18 * s, y: cy - 1 * s },
          { x: cx - 26 * s, y: cy - 8 * s },
          { x: cx - 22 * s, y: cy - 14 * s },
          { x: cx - 13 * s, y: cy - 8 * s },
          { x: cx - 2 * s, y: cy + 7 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      const spores: readonly VectorPoint[] = [
        { x: cx - 23 * s, y: cy - 9 * s },
        { x: cx - 18 * s, y: cy - 11 * s },
        { x: cx - 17 * s, y: cy - 4 * s },
        { x: cx - 25 * s, y: cy - 5 * s },
      ];
      for (const sp of spores) {
        fillAndStrokeCircle(surface, sp.x, sp.y, 2.7 * s, accent, outlineW * 0.65);
        surface.fillStyle(HIGHLIGHT_COLOR, 0.9);
        surface.fillCircle(sp.x - 0.6 * s, sp.y - 0.6 * s, 0.9 * s);
      }
      break;
    }

    case 'herbal_staff': {
      drawOutlinedStrokeLine(surface, cx - 17 * s, cy + 20 * s, cx - 17 * s, cy - 16 * s, char.weaponColor, 2.8 * s, outlineW * 0.7);
      drawOutlinedStrokeLine(surface, cx - 17 * s, cy - 16 * s, cx - 25 * s, cy - 19 * s, char.weaponColor, 2.5 * s, outlineW * 0.7);
      surface.lineStyle(1.4 * s, 0xe2e8f0, 0.95);
      surface.lineBetween(cx - 25 * s, cy - 18 * s, cx - 25 * s, cy - 11 * s);
      fillAndStrokeCircle(surface, cx - 25 * s, cy - 8 * s, 4.5 * s, accent, outlineW);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.9);
      surface.fillCircle(cx - 26 * s, cy - 9 * s, 1.7 * s);
      break;
    }

    case 'claws_fangs': {
      // Sharp silver fangs at beast jaws
      const jx = cx - 23 * s;
      const jy = cy - 4 * s;
      fillAndStrokePoints(
        surface,
        [
          { x: jx - 2 * s, y: jy },
          { x: jx + 1 * s, y: jy },
          { x: jx - 1 * s, y: jy + 4.5 * s },
        ],
        HIGHLIGHT_COLOR,
        outlineW * 0.65,
      );
      fillAndStrokePoints(
        surface,
        [
          { x: jx + 2 * s, y: jy },
          { x: jx + 5 * s, y: jy },
          { x: jx + 3 * s, y: jy + 4 * s },
        ],
        HIGHLIGHT_COLOR,
        outlineW * 0.65,
      );
      // Sweeping metallic fore-claws
      const claws: readonly [number, number, number, number][] = [
        [cx - 14 * s, cy + 8 * s, cx - 28 * s, cy + 11 * s],
        [cx - 14 * s, cy + 11 * s, cx - 29 * s, cy + 15 * s],
        [cx - 13 * s, cy + 14 * s, cx - 26 * s, cy + 18 * s],
      ];
      for (const [x1, y1, x2, y2] of claws) {
        drawOutlinedStrokeLine(surface, x1, y1, x2, y2, char.weaponColor, 2.2 * s, outlineW * 0.65);
        surface.lineStyle(1 * s, HIGHLIGHT_COLOR, 0.95);
        surface.lineBetween(x1 - 2 * s, y1, x2, y2);
      }
      break;
    }

    case 'bow': {
      // Large curved bow (~65% height)
      const bowPts: readonly VectorPoint[] = [
        { x: cx - 13 * s, y: cy - 21 * s },
        { x: cx - 22 * s, y: cy - 12 * s },
        { x: cx - 25 * s, y: cy },
        { x: cx - 22 * s, y: cy + 12 * s },
        { x: cx - 13 * s, y: cy + 20 * s },
      ];
      for (let i = 0; i < bowPts.length - 1; i += 1) {
        const a = bowPts[i];
        const b = bowPts[i + 1];
        if (!a || !b) continue;
        drawOutlinedStrokeLine(surface, a.x, a.y, b.x, b.y, char.weaponColor, 2.6 * s, outlineW * 0.65);
      }
      // Bowstring
      surface.lineStyle(1.3 * s, 0xe2e8f0, 0.95);
      surface.lineBetween(cx - 13 * s, cy - 20 * s, cx - 11 * s, cy);
      surface.lineBetween(cx - 11 * s, cy, cx - 13 * s, cy + 19 * s);
      // Nocked arrow pointing left
      drawOutlinedStrokeLine(surface, cx - 11 * s, cy, cx - 27 * s, cy, HIGHLIGHT_COLOR, 1.8 * s, outlineW * 0.55);
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 29 * s, y: cy },
          { x: cx - 23 * s, y: cy - 3.5 * s },
          { x: cx - 23 * s, y: cy + 3.5 * s },
        ],
        accent,
        outlineW * 0.7,
      );
      break;
    }

    case 'tome_wand': {
      // Floating open grimoire
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 28 * s, y: cy + 3 * s },
          { x: cx - 20 * s, y: cy + 1 * s },
          { x: cx - 12 * s, y: cy + 4 * s },
          { x: cx - 14 * s, y: cy + 15 * s },
          { x: cx - 21 * s, y: cy + 13 * s },
          { x: cx - 29 * s, y: cy + 15 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      surface.fillStyle(0xfef3c7, 1);
      surface.fillRect(cx - 26 * s, cy + 4 * s, 5 * s, 8 * s);
      surface.fillRect(cx - 19 * s, cy + 4.5 * s, 5 * s, 8 * s);
      surface.lineStyle(1.1 * s, accent, 0.9);
      surface.lineBetween(cx - 25 * s, cy + 7 * s, cx - 22 * s, cy + 7 * s);
      surface.lineBetween(cx - 18 * s, cy + 8 * s, cx - 15 * s, cy + 8 * s);

      // Arcane wand
      drawOutlinedStrokeLine(surface, cx - 6 * s, cy - 1 * s, cx - 23 * s, cy - 15 * s, 0x78350f, 2.4 * s, outlineW * 0.65);
      fillAndStrokeCircle(surface, cx - 24 * s, cy - 16 * s, 4 * s, accent, outlineW * 0.8);
      surface.fillStyle(HIGHLIGHT_COLOR, 1);
      surface.fillCircle(cx - 24 * s, cy - 16 * s, 1.8 * s);
      break;
    }

    case 'sword_shield': {
      // Raised rune-etched broadsword
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 17 * s, y: cy - 3 * s },
          { x: cx - 26 * s, y: cy - 23 * s },
          { x: cx - 21 * s, y: cy - 24 * s },
          { x: cx - 13 * s, y: cy - 5 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      surface.lineStyle(1.4 * s, accent, 0.95);
      surface.lineBetween(cx - 16 * s, cy - 6 * s, cx - 23 * s, cy - 21 * s);
      surface.lineStyle(1.2 * s, HIGHLIGHT_COLOR, 0.95);
      surface.lineBetween(cx - 18 * s, cy - 5 * s, cx - 25 * s, cy - 22 * s);
      drawOutlinedStrokeLine(surface, cx - 19 * s, cy - 1 * s, cx - 11 * s, cy - 5 * s, 0xfacc15, 2.2 * s, outlineW * 0.6);

      // Heraldic tower shield
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 20 * s, y: cy - 3 * s },
          { x: cx - 6 * s, y: cy - 3 * s },
          { x: cx - 6 * s, y: cy + 11 * s },
          { x: cx - 13 * s, y: cy + 18 * s },
          { x: cx - 20 * s, y: cy + 11 * s },
        ],
        char.weaponColor,
        outlineW,
      );
      surface.fillStyle(char.secondaryColor, 1);
      surface.fillRect(cx - 18 * s, cy - 1 * s, 10 * s, 12 * s);
      surface.fillStyle(accent, 1);
      surface.fillTriangle(cx - 13 * s, cy + 1 * s, cx - 9 * s, cy + 5 * s, cx - 13 * s, cy + 10 * s);
      surface.fillTriangle(cx - 13 * s, cy + 1 * s, cx - 17 * s, cy + 5 * s, cx - 13 * s, cy + 10 * s);
      break;
    }

    case 'alchemical_vial': {
      // Belt vial
      fillAndStrokeRoundedRect(surface, cx - 9 * s, cy + 5 * s, 5 * s, 7 * s, 2 * s, accent, outlineW * 0.7);
      // Raised bubbling glass flask
      fillAndStrokeCircle(surface, cx - 21 * s, cy - 2 * s, 6.8 * s, char.weaponColor, outlineW);
      fillAndStrokeRoundedRect(surface, cx - 23.5 * s, cy - 12 * s, 5 * s, 5 * s, 1 * s, 0xe2e8f0, outlineW * 0.8);
      // Flame / bubbles erupting above flask
      surface.fillStyle(accent, 1);
      surface.fillTriangle(cx - 24 * s, cy - 12 * s, cx - 21 * s, cy - 19 * s, cx - 18 * s, cy - 12 * s);
      surface.fillCircle(cx - 21 * s, cy - 3 * s, 2.8 * s);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.9);
      surface.fillCircle(cx - 23.5 * s, cy - 4 * s, 1.5 * s);
      break;
    }

    case 'thorn_staff': {
      drawOutlinedStrokeLine(surface, cx - 18 * s, cy + 20 * s, cx - 18 * s, cy - 12 * s, 0x78350f, 3 * s, outlineW * 0.75);
      drawOutlinedStrokeLine(surface, cx - 18 * s, cy - 12 * s, cx - 26 * s, cy - 21 * s, char.weaponColor, 2.4 * s, outlineW * 0.7);
      drawOutlinedStrokeLine(surface, cx - 18 * s, cy - 12 * s, cx - 13 * s, cy - 21 * s, char.weaponColor, 2.4 * s, outlineW * 0.7);
      // Glowing emerald orb cradled in fork
      surface.fillStyle(accent, 0.35);
      surface.fillCircle(cx - 19.5 * s, cy - 18 * s, 7.5 * s);
      fillAndStrokeCircle(surface, cx - 19.5 * s, cy - 18 * s, 5 * s, accent, outlineW);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.95);
      surface.fillCircle(cx - 21 * s, cy - 19.5 * s, 1.8 * s);
      break;
    }

    case 'colossus_hammer': {
      // Heavy diagonal haft
      drawOutlinedStrokeLine(surface, cx - 4 * s, cy + 16 * s, cx - 21 * s, cy - 12 * s, 0x57534e, 3.6 * s, outlineW * 0.8);
      // Massive forge anvil hammerhead
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 29 * s, y: cy - 19 * s },
          { x: cx - 13 * s, y: cy - 22 * s },
          { x: cx - 11 * s, y: cy - 8 * s },
          { x: cx - 27 * s, y: cy - 5 * s },
        ],
        0x3f3f46,
        outlineW,
      );
      // Glowing molten striking face
      fillAndStrokePoints(
        surface,
        [
          { x: cx - 29 * s, y: cy - 19 * s },
          { x: cx - 24 * s, y: cy - 20 * s },
          { x: cx - 22 * s, y: cy - 6 * s },
          { x: cx - 27 * s, y: cy - 5 * s },
        ],
        char.weaponColor,
        outlineW * 0.8,
      );
      surface.lineStyle(2 * s, HIGHLIGHT_COLOR, 0.9);
      surface.lineBetween(cx - 27.5 * s, cy - 17 * s, cx - 26 * s, cy - 7 * s);
      break;
    }

    case 'wyrm_scrolls': {
      // Orbiting parchment scrolls
      const scrollPositions: readonly VectorPoint[] = [
        { x: cx - 23 * s, y: cy + 2 * s },
        { x: cx - 18 * s, y: cy + 15 * s },
      ];
      for (const sc of scrollPositions) {
        fillAndStrokeRoundedRect(surface, sc.x - 6 * s, sc.y - 3.5 * s, 12 * s, 7 * s, 2 * s, 0xfef3c7, outlineW * 0.8);
        surface.fillStyle(char.weaponColor, 1);
        surface.fillRect(sc.x - 7 * s, sc.y - 4.5 * s, 2.5 * s, 9 * s);
        surface.fillRect(sc.x + 4.5 * s, sc.y - 4.5 * s, 2.5 * s, 9 * s);
        surface.lineStyle(1.1 * s, accent, 0.9);
        surface.lineBetween(sc.x - 3 * s, sc.y, sc.x + 3 * s, sc.y);
      }
      // Crackling arcane orb before jaws
      surface.fillStyle(accent, 0.35);
      surface.fillCircle(cx - 26 * s, cy - 14 * s, 7.5 * s);
      fillAndStrokeCircle(surface, cx - 26 * s, cy - 14 * s, 4.8 * s, accent, outlineW);
      surface.fillStyle(HIGHLIGHT_COLOR, 0.95);
      surface.fillCircle(cx - 26.5 * s, cy - 14.5 * s, 2 * s);
      break;
    }

    default: {
      const _exhaustive: never = weapon;
      return _exhaustive;
    }
  }
}

/**
 * Rysuje wielowarstwową sylwetkę postaci/bossa na abstrakcyjnej powierzchni 2D
 * (skierowaną domyślnie w lewo 'W', czysta geometria bez Phasera i DOM).
 */
export function drawCharacterToSurface(
  surface: VectorDrawSurface2D,
  spec: VisualSpec,
  size = CHARACTER_TEXTURE_SIZE,
): void {
  const char: CharacterVisualSpec = spec.character ?? {
    bodyStyle: spec.shape === 'boss' ? 'boss_colossus' : 'agile',
    headgear: 'none',
    weaponArchetype: 'sword_shield',
    secondaryColor: spec.accentColor ?? 0x334155,
    weaponColor: spec.accentColor ?? 0xe2e8f0,
    eyeColor: spec.accentColor ?? 0xfef08a,
    isBoss: spec.shape === 'boss',
  };

  const s = size / 64;
  const cx = size * 0.52;
  const cy = size * 0.56;
  const ctx: DrawContext = {
    surface,
    spec,
    char,
    cx,
    cy,
    s,
    outlineW: Math.max(1.5, 2 * s),
    accent: spec.accentColor ?? 0xf8fafc,
    eyeColor: char.eyeColor ?? spec.accentColor ?? 0xfef08a,
  };

  drawBaseShadowAndAura(ctx);
  drawBackAccessories(ctx);
  drawBodySilhouette(ctx);
  const head = getHeadAnchor(char.bodyStyle, cx, cy, s);
  drawHeadgearAndEyes(ctx, head.x, head.y);
  drawWeaponArchetype(ctx);
}
