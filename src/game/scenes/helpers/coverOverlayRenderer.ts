import type Phaser from 'phaser';
import type { VisibilityCoverReport } from '../../core/coverLos';

const COVER_LABELS_PL: Record<VisibilityCoverReport['effectiveCover'], string> = {
  none: 'Brak osłony',
  half: 'Półosłona',
  full: 'Pełna osłona',
};

/**
 * Rysuje 4 promienie widoczności (narożnik–narożnik) na warstwie Graphics oraz etykietę szansy trafienia.
 */
export function renderCoverAndSightlines(
  gfx: Phaser.GameObjects.Graphics,
  badge: Phaser.GameObjects.Text,
  report: VisibilityCoverReport | null,
  tileSize: number,
  origin: { readonly x: number; readonly y: number },
): void {
  gfx.clear();

  if (!report) {
    badge.setVisible(false);
    return;
  }

  for (const ray of report.rays) {
    const startX = origin.x + ray.start.x * tileSize;
    const startY = origin.y + ray.start.y * tileSize;
    const endX = origin.x + ray.end.x * tileSize;
    const endY = origin.y + ray.end.y * tileSize;

    if (ray.status === 'clear') {
      gfx.lineStyle(2.5, 0x22c55e, 0.9);
      gfx.lineBetween(startX, startY, endX, endY);
    } else if (ray.status === 'half_cover') {
      for (const hcTile of ray.halfCoverTiles) {
        gfx.fillStyle(0xf59e0b, 0.18);
        gfx.fillRect(
          origin.x + hcTile.x * tileSize + 2,
          origin.y + hcTile.y * tileSize + 2,
          tileSize - 4,
          tileSize - 4,
        );
        gfx.lineStyle(1.5, 0xf59e0b, 0.7);
        gfx.strokeRect(
          origin.x + hcTile.x * tileSize + 2,
          origin.y + hcTile.y * tileSize + 2,
          tileSize - 4,
          tileSize - 4,
        );
      }
      gfx.lineStyle(2.5, 0xf59e0b, 0.92);
      gfx.lineBetween(startX, startY, endX, endY);
    } else {
      const stopPt = ray.blockingPoint ?? ray.end;
      const stopX = origin.x + stopPt.x * tileSize;
      const stopY = origin.y + stopPt.y * tileSize;

      gfx.lineStyle(2, 0xef4444, 0.85);
      gfx.lineBetween(startX, startY, stopX, stopY);
      gfx.lineStyle(2.5, 0xef4444, 1);
      gfx.lineBetween(stopX - 4, stopY - 4, stopX + 4, stopY + 4);
      gfx.lineBetween(stopX - 4, stopY + 4, stopX + 4, stopY - 4);
    }
  }

  const labelX = origin.x + (report.targetPos.x + 0.5) * tileSize;
  const labelY = origin.y + report.targetPos.y * tileSize - 10;

  if (report.canShoot) {
    const pct = Math.round(report.computedHitChance * 100);
    badge.setText(`${pct}% (${COVER_LABELS_PL[report.effectiveCover]})`);
    badge.setBackgroundColor(report.effectiveCover === 'none' ? '#14532d' : '#78350f');
  } else {
    badge.setText(report.isVisible ? 'POZA ZASIĘGIEM' : 'ZASŁONIĘTY (0%)');
    badge.setBackgroundColor('#7f1d1d');
  }
  badge.setPosition(labelX, labelY);
  badge.setVisible(true);
}
