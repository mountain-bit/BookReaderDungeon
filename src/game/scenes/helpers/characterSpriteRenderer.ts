import type Phaser from 'phaser';
import type { VisualSpec } from '../../core/shared/types';
import { CHARACTER_TEXTURE_SIZE, drawCharacterToSurface } from '../../visual/characterSpriteDrawer';
import type { VectorDrawSurface2D, VectorPoint } from '../../visual/vectorSurface';

export { CHARACTER_TEXTURE_SIZE };

/**
 * Tworzy adapter `VectorDrawSurface2D` delegujący prymitywy rysowania do `Phaser.GameObjects.Graphics`.
 */
export function createPhaserDrawSurface(gfx: Phaser.GameObjects.Graphics): VectorDrawSurface2D {
  return {
    fillStyle(color: number, alpha?: number): void {
      gfx.fillStyle(color, alpha);
    },
    lineStyle(lineWidth: number, color: number, alpha?: number): void {
      gfx.lineStyle(lineWidth, color, alpha);
    },
    fillPoints(points: readonly VectorPoint[], closeShape?: boolean): void {
      gfx.fillPoints(
        points.map((p) => ({ x: p.x, y: p.y })),
        closeShape,
      );
    },
    strokePoints(points: readonly VectorPoint[], closeShape?: boolean): void {
      gfx.strokePoints(
        points.map((p) => ({ x: p.x, y: p.y })),
        closeShape,
      );
    },
    fillCircle(x: number, y: number, radius: number): void {
      gfx.fillCircle(x, y, radius);
    },
    strokeCircle(x: number, y: number, radius: number): void {
      gfx.strokeCircle(x, y, radius);
    },
    fillEllipse(x: number, y: number, width: number, height: number): void {
      gfx.fillEllipse(x, y, width, height);
    },
    strokeEllipse(x: number, y: number, width: number, height: number): void {
      gfx.strokeEllipse(x, y, width, height);
    },
    fillRoundedRect(x: number, y: number, width: number, height: number, radius?: number): void {
      gfx.fillRoundedRect(x, y, width, height, radius);
    },
    strokeRoundedRect(x: number, y: number, width: number, height: number, radius?: number): void {
      gfx.strokeRoundedRect(x, y, width, height, radius);
    },
    fillRect(x: number, y: number, width: number, height: number): void {
      gfx.fillRect(x, y, width, height);
    },
    strokeRect(x: number, y: number, width: number, height: number): void {
      gfx.strokeRect(x, y, width, height);
    },
    fillTriangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
      gfx.fillTriangle(x1, y1, x2, y2, x3, y3);
    },
    lineBetween(x1: number, y1: number, x2: number, y2: number): void {
      gfx.lineBetween(x1, y1, x2, y2);
    },
  };
}

/**
 * Rysuje wielowarstwową sylwetkę postaci/bossa w Phaser Graphics (skierowaną domyślnie w lewo 'W').
 * Gałęzie wyłącznie po typach wariantów `VisualSpec.character` (zero switch po ID definicji).
 */
export function drawCharacterSprite(
  gfx: Phaser.GameObjects.Graphics,
  spec: VisualSpec,
  size = CHARACTER_TEXTURE_SIZE,
): void {
  drawCharacterToSurface(createPhaserDrawSurface(gfx), spec, size);
}
