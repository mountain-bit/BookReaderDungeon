import type { TileKind } from '../core/grid';
import type { VisualShape, VisualSpec } from '../core/shared/types';
import { drawCharacterToSurface } from './characterSpriteDrawer';
import type { VectorDrawSurface2D, VectorPoint } from './vectorSurface';

/**
 * Rysuje polimorficzny `VisualSpec` na abstrakcyjnej powierzchni 2D:
 * jeśli `spec.character` jest zdefiniowane, deleguje do wielowarstwowego renderera postaci;
 * w przeciwnym razie rysuje jeden z 16 kształtów geometrycznych `VisualShape`.
 */
export function drawVisualSpecToSurface(
  surface: VectorDrawSurface2D,
  spec: VisualSpec,
  size = 48,
): void {
  if (spec.character) {
    drawCharacterToSurface(surface, spec, size);
    return;
  }

  const c = size / 2;
  const r = size * 0.34;
  const k = size / 48;
  const accent = spec.accentColor ?? 0xf8fafc;

  surface.fillStyle(spec.primaryColor, 1);
  surface.lineStyle(2.5 * k, accent, 0.95);

  const shape: VisualShape = spec.shape;
  switch (shape) {
    case 'circle':
    case 'customer':
    case 'npc': {
      surface.fillCircle(c, c, r);
      surface.strokeCircle(c, c, r);
      break;
    }
    case 'square':
    case 'crate':
    case 'shelf': {
      const pad = size * 0.16;
      const side = size - pad * 2;
      const corner = 6 * k;
      surface.fillRoundedRect(pad, pad, side, side, corner);
      surface.strokeRoundedRect(pad, pad, side, side, corner);
      if (shape === 'shelf') {
        surface.lineStyle(2 * k, 0x1e293b, 0.85);
        surface.lineBetween(pad + 3 * k, c, pad + side - 3 * k, c);
      }
      break;
    }
    case 'diamond': {
      const pts: readonly VectorPoint[] = [
        { x: c, y: c - r },
        { x: c + r, y: c },
        { x: c, y: c + r },
        { x: c - r, y: c },
      ];
      surface.fillPoints(pts, true);
      surface.strokePoints(pts, true);
      break;
    }
    case 'hex':
    case 'shrine':
    case 'boss': {
      const pts: VectorPoint[] = [];
      for (let i = 0; i < 6; i += 1) {
        const ang = (Math.PI / 3) * i - Math.PI / 6;
        pts.push({
          x: c + Math.cos(ang) * r,
          y: c + Math.sin(ang) * r,
        });
      }
      surface.fillPoints(pts, true);
      surface.strokePoints(pts, true);
      if (shape === 'boss') {
        surface.lineStyle(2 * k, 0xfacc15, 0.9);
        surface.strokeCircle(c, c, r * 0.55);
      }
      break;
    }
    case 'tree': {
      surface.fillStyle(0x78350f, 1);
      surface.fillRect(c - 4 * k, c + 4 * k, 8 * k, size * 0.28);
      surface.fillStyle(spec.primaryColor, 1);
      surface.fillCircle(c, c - 4 * k, r * 0.95);
      surface.strokeCircle(c, c - 4 * k, r * 0.95);
      break;
    }
    case 'ore': {
      const pts: readonly VectorPoint[] = [
        { x: c - r * 0.8, y: c + r * 0.7 },
        { x: c - r, y: c - r * 0.1 },
        { x: c - r * 0.2, y: c - r * 0.9 },
        { x: c + r * 0.8, y: c - r * 0.4 },
        { x: c + r, y: c + r * 0.6 },
      ];
      surface.fillPoints(pts, true);
      surface.strokePoints(pts, true);
      break;
    }
    case 'herb': {
      surface.fillCircle(c - 6 * k, c + 2 * k, r * 0.52);
      surface.fillCircle(c + 6 * k, c + 2 * k, r * 0.52);
      surface.fillCircle(c, c - 6 * k, r * 0.55);
      surface.strokeCircle(c, c - 2 * k, r * 0.75);
      break;
    }
    case 'vat': {
      surface.fillRoundedRect(c - r * 0.75, c - r * 0.65, r * 1.5, r * 1.45, 7 * k);
      surface.strokeRoundedRect(c - r * 0.75, c - r * 0.65, r * 1.5, r * 1.45, 7 * k);
      break;
    }
    case 'book':
    case 'decor': {
      const padX = size * 0.22;
      const padY = size * 0.16;
      const corner = 4 * k;
      surface.fillRoundedRect(padX, padY, size - padX * 2, size - padY * 2, corner);
      surface.strokeRoundedRect(padX, padY, size - padX * 2, size - padY * 2, corner);
      break;
    }
    default: {
      const _exhaustive: never = shape;
      return _exhaustive;
    }
  }
}

/**
 * Rysuje kafelek areny jednego z 7 typów `TileKind` na abstrakcyjnej powierzchni 2D.
 */
export function drawTileToSurface(
  surface: VectorDrawSurface2D,
  tile: TileKind,
  size = 48,
): void {
  const k = size / 48;

  switch (tile) {
    case 'floor': {
      surface.fillStyle(0x1b2432, 1);
      surface.fillRect(0, 0, size, size);
      surface.lineStyle(Math.max(1, k), 0x2a374b, 0.85);
      surface.strokeRect(0.5 * k, 0.5 * k, size - k, size - k);
      break;
    }
    case 'wall': {
      surface.fillStyle(0x1e293b, 1);
      surface.fillRect(0, 0, size, size);
      surface.fillStyle(0x475569, 1);
      surface.fillRoundedRect(3 * k, 3 * k, size - 6 * k, size - 10 * k, 4 * k);
      surface.lineStyle(2 * k, 0x64748b, 0.9);
      surface.strokeRoundedRect(3 * k, 3 * k, size - 6 * k, size - 10 * k, 4 * k);
      break;
    }
    case 'low_cover': {
      surface.fillStyle(0x1b2432, 1);
      surface.fillRect(0, 0, size, size);
      surface.fillStyle(0x78716c, 1);
      surface.fillRoundedRect(6 * k, 12 * k, size - 12 * k, size - 20 * k, 4 * k);
      surface.lineStyle(2 * k, 0xd6d3d1, 0.85);
      surface.strokeRoundedRect(6 * k, 12 * k, size - 12 * k, size - 20 * k, 4 * k);
      break;
    }
    case 'water': {
      surface.fillStyle(0x0c4a6e, 1);
      surface.fillRect(0, 0, size, size);
      surface.lineStyle(2 * k, 0x38bdf8, 0.5);
      surface.lineBetween(6 * k, 16 * k, size - 6 * k, 16 * k);
      surface.lineBetween(10 * k, 32 * k, size - 10 * k, 32 * k);
      break;
    }
    case 'brush': {
      surface.fillStyle(0x1a2e22, 1);
      surface.fillRect(0, 0, size, size);
      surface.fillStyle(0x2d6a4f, 0.85);
      surface.fillCircle(16 * k, 20 * k, 8 * k);
      surface.fillCircle(31 * k, 18 * k, 9 * k);
      surface.fillCircle(24 * k, 30 * k, 8 * k);
      break;
    }
    case 'hazard': {
      surface.fillStyle(0x3b1518, 1);
      surface.fillRect(0, 0, size, size);
      surface.fillStyle(0xea580c, 0.7);
      surface.fillCircle(size / 2, size / 2, 12 * k);
      surface.lineStyle(2 * k, 0xfacc15, 0.85);
      surface.strokeCircle(size / 2, size / 2, 12 * k);
      break;
    }
    case 'exit_portal': {
      surface.fillStyle(0x1b2432, 1);
      surface.fillRect(0, 0, size, size);
      surface.fillStyle(0x6d28d9, 0.85);
      surface.fillCircle(size / 2, size / 2, 17 * k);
      surface.lineStyle(3 * k, 0xc4b5fd, 1);
      surface.strokeCircle(size / 2, size / 2, 17 * k);
      break;
    }
    default: {
      const _exhaustive: never = tile;
      return _exhaustive;
    }
  }
}

/**
 * Rysuje kafelek drewnianej podłogi księgarni.
 */
export function drawBookshopFloorToSurface(surface: VectorDrawSurface2D, size = 48): void {
  const k = size / 48;
  surface.fillStyle(0x2a1f16, 1);
  surface.fillRect(0, 0, size, size);
  surface.lineStyle(Math.max(1, k), 0x423022, 0.9);
  surface.strokeRect(0.5 * k, 0.5 * k, size - k, size - k);
  surface.lineBetween(0, size / 2, size, size / 2);
}

/**
 * Rysuje złocistą ramkę podświetlenia najechanego kafelka.
 */
export function drawHoverOverlayToSurface(surface: VectorDrawSurface2D, size = 48): void {
  const k = size / 48;
  surface.lineStyle(2 * k, 0xfbbf24, 0.95);
  surface.strokeRect(2 * k, 2 * k, size - 4 * k, size - 4 * k);
  surface.fillStyle(0xfbbf24, 0.14);
  surface.fillRect(2 * k, 2 * k, size - 4 * k, size - 4 * k);
}
