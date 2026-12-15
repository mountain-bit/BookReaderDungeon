export interface VectorPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Czysty interfejs rysowania wektorowego 2D (bez zależności od Phasera ani DOM).
 * Może być implementowany przez adapter Phaser Graphics, HTML Canvas 2D lub mocki testowe.
 */
export interface VectorDrawSurface2D {
  fillStyle(color: number, alpha?: number): void;
  lineStyle(lineWidth: number, color: number, alpha?: number): void;
  fillPoints(points: readonly VectorPoint[], closeShape?: boolean): void;
  strokePoints(points: readonly VectorPoint[], closeShape?: boolean): void;
  fillCircle(x: number, y: number, radius: number): void;
  strokeCircle(x: number, y: number, radius: number): void;
  fillEllipse(x: number, y: number, width: number, height: number): void;
  strokeEllipse(x: number, y: number, width: number, height: number): void;
  fillRoundedRect(x: number, y: number, width: number, height: number, radius?: number): void;
  strokeRoundedRect(x: number, y: number, width: number, height: number, radius?: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  fillTriangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void;
  lineBetween(x1: number, y1: number, x2: number, y2: number): void;
}

/**
 * Konwertuje 24-bitowy kolor liczbowy RGB (np. 0x38bdf8) i wartość alpha [0..1]
 * na string CSS `rgba(r, g, b, a)` w czystym JS (bez DOM).
 */
export function hexToRgba(hex: number, alpha = 1): string {
  const safeHex = Number.isFinite(hex) ? (Math.trunc(hex) >>> 0) & 0xffffff : 0;
  const r = (safeHex >> 16) & 0xff;
  const g = (safeHex >> 8) & 0xff;
  const b = safeHex & 0xff;
  const safeAlpha = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
}
