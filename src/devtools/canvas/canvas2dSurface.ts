import {
  hexToRgba,
  type VectorDrawSurface2D,
  type VectorPoint,
} from '../../game/visual/vectorSurface';

export { hexToRgba, type VectorDrawSurface2D, type VectorPoint };

function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, safeW / 2, safeH / 2));

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + safeW - r, y);
  if (r > 0) {
    ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + r);
  }
  ctx.lineTo(x + safeW, y + safeH - r);
  if (r > 0) {
    ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - r, y + safeH);
  }
  ctx.lineTo(x + r, y + safeH);
  if (r > 0) {
    ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - r);
  }
  ctx.lineTo(x, y + r);
  if (r > 0) {
    ctx.quadraticCurveTo(x, y, x + r, y);
  }
  ctx.closePath();
}

function tracePolygonPath(
  ctx: CanvasRenderingContext2D,
  points: readonly VectorPoint[],
  closeShape: boolean,
): boolean {
  const first = points[0];
  if (!first) return false;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (pt) {
      ctx.lineTo(pt.x, pt.y);
    }
  }
  if (closeShape) {
    ctx.closePath();
  }
  return true;
}

/**
 * Tworzy adapter HTML5 Canvas 2D implementujący pełny kontrakt `VectorDrawSurface2D`
 * z `src/game/visual/vectorSurface.ts` (zero zależności od Phasera).
 */
export function createCanvas2dDrawSurface(ctx: CanvasRenderingContext2D): VectorDrawSurface2D {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  return {
    fillStyle(color: number, alpha = 1): void {
      ctx.fillStyle = hexToRgba(color, alpha);
    },

    lineStyle(lineWidth: number, color: number, alpha = 1): void {
      ctx.lineWidth = Math.max(0.5, lineWidth);
      ctx.strokeStyle = hexToRgba(color, alpha);
    },

    fillPoints(points: readonly VectorPoint[], closeShape = true): void {
      if (!tracePolygonPath(ctx, points, closeShape)) return;
      ctx.fill();
    },

    strokePoints(points: readonly VectorPoint[], closeShape = true): void {
      if (!tracePolygonPath(ctx, points, closeShape)) return;
      ctx.stroke();
    },

    fillCircle(x: number, y: number, radius: number): void {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.1, radius), 0, Math.PI * 2);
      ctx.fill();
    },

    strokeCircle(x: number, y: number, radius: number): void {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.1, radius), 0, Math.PI * 2);
      ctx.stroke();
    },

    fillEllipse(x: number, y: number, width: number, height: number): void {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(0.1, width / 2), Math.max(0.1, height / 2), 0, 0, Math.PI * 2);
      ctx.fill();
    },

    strokeEllipse(x: number, y: number, width: number, height: number): void {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(0.1, width / 2), Math.max(0.1, height / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    },

    fillRoundedRect(x: number, y: number, width: number, height: number, radius = 0): void {
      traceRoundedRectPath(ctx, x, y, width, height, radius);
      ctx.fill();
    },

    strokeRoundedRect(x: number, y: number, width: number, height: number, radius = 0): void {
      traceRoundedRectPath(ctx, x, y, width, height, radius);
      ctx.stroke();
    },

    fillRect(x: number, y: number, width: number, height: number): void {
      ctx.fillRect(x, y, width, height);
    },

    strokeRect(x: number, y: number, width: number, height: number): void {
      ctx.strokeRect(x, y, width, height);
    },

    fillTriangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.closePath();
      ctx.fill();
    },

    lineBetween(x1: number, y1: number, x2: number, y2: number): void {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    },
  };
}
