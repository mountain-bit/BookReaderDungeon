import type Phaser from 'phaser';
import type { ReachableMoveTile } from '../../core/combat/movementEconomy';
import type { GridPos } from '../../core/grid';

export interface MoveZoneColorPalette {
  readonly fill: number;
  readonly stroke: number;
  readonly badgeBg: string;
}

/**
 * Zwraca paletę kolorów strefy ruchu na podstawie kosztu AP.
 */
export function getMoveZoneColor(apCost: number): MoveZoneColorPalette {
  if (apCost <= 0) {
    return { fill: 0x34d399, stroke: 0x6ee7b7, badgeBg: '#065f46' };
  }
  if (apCost <= 1) {
    return { fill: 0x38bdf8, stroke: 0x7dd3fc, badgeBg: '#0369a1' };
  }
  if (apCost <= 2) {
    return { fill: 0xf59e0b, stroke: 0xfbbf24, badgeBg: '#92400e' };
  }
  return { fill: 0xf97316, stroke: 0xfb923c, badgeBg: '#9a3412' };
}

/**
 * Renderuje kolorowane strefy zasięgu ruchu (0 AP, 1 AP, 2 AP, 3+ AP) na warstwie Graphics.
 */
export function renderMovementZones(
  gfx: Phaser.GameObjects.Graphics,
  reachableMap: ReadonlyMap<string, ReachableMoveTile>,
  tileSize: number,
  gridOrigin: { readonly x: number; readonly y: number },
): void {
  for (const entry of reachableMap.values()) {
    if (entry.node.cost <= 0) continue;
    const palette = getMoveZoneColor(entry.apCost);
    const rx = gridOrigin.x + entry.node.pos.x * tileSize + 2;
    const ry = gridOrigin.y + entry.node.pos.y * tileSize + 2;
    gfx.fillStyle(palette.fill, 0.2);
    gfx.lineStyle(1.2, palette.stroke, 0.6);
    gfx.fillRect(rx, ry, tileSize - 4, tileSize - 4);
    gfx.strokeRect(rx, ry, tileSize - 4, tileSize - 4);
  }
}

function buildMoveBadgeSpec(
  moveTile: ReachableMoveTile,
  isCleared: boolean,
  heroRemainingAp: number,
  palette: MoveZoneColorPalette,
): { readonly text: string; readonly bg: string; readonly unaffordable: boolean } {
  if (isCleared) {
    return { text: 'Ruch: 0 AP', bg: '#065f46', unaffordable: false };
  }
  if (moveTile.apCost > heroRemainingAp) {
    return { text: `Brak AP (${moveTile.apCost} AP)`, bg: '#7f1d1d', unaffordable: true };
  }
  if (moveTile.apCost <= 0) {
    return { text: 'Ruch: 0 AP (bank)', bg: '#065f46', unaffordable: false };
  }
  if (moveTile.apCost === 1) {
    const text =
      moveTile.nextMpBank > 0 ? `Ruch: 1 AP (+${moveTile.nextMpBank} pkt)` : 'Ruch: 1 AP';
    return { text, bg: '#0369a1', unaffordable: false };
  }
  const text =
    moveTile.nextMpBank > 0
      ? `Sprint: ${moveTile.apCost} AP (+${moveTile.nextMpBank} pkt)`
      : `Sprint: ${moveTile.apCost} AP`;
  return { text, bg: palette.badgeBg, unaffordable: false };
}

/**
 * Rysuje ścieżkę ruchu (polilinia + punkty kroków) oraz etykietę kosztu AP nad wskazanym polem.
 */
export function renderMovePathPreview(
  gfx: Phaser.GameObjects.Graphics,
  hitBadge: Phaser.GameObjects.Text,
  heroPos: GridPos,
  moveTile: ReachableMoveTile,
  isCleared: boolean,
  heroRemainingAp: number,
  tileSize: number,
  gridOrigin: { readonly x: number; readonly y: number },
): void {
  gfx.clear();

  const effectiveApCost = isCleared ? 0 : moveTile.apCost;
  const palette = getMoveZoneColor(effectiveApCost);
  const badgeSpec = buildMoveBadgeSpec(moveTile, isCleared, heroRemainingAp, palette);
  const strokeColor = badgeSpec.unaffordable ? 0xef4444 : palette.stroke;

  const pathSteps: readonly GridPos[] =
    moveTile.node.path && moveTile.node.path.length > 0
      ? moveTile.node.path
      : [moveTile.node.pos];

  const centerX = (pos: GridPos): number => gridOrigin.x + (pos.x + 0.5) * tileSize;
  const centerY = (pos: GridPos): number => gridOrigin.y + (pos.y + 0.5) * tileSize;

  gfx.lineStyle(2.5, strokeColor, 0.92);
  gfx.beginPath();
  gfx.moveTo(centerX(heroPos), centerY(heroPos));
  for (const step of pathSteps) {
    gfx.lineTo(centerX(step), centerY(step));
  }
  gfx.strokePath();

  gfx.fillStyle(strokeColor, 0.92);
  for (let i = 0; i < pathSteps.length; i += 1) {
    const step = pathSteps[i];
    if (!step) continue;
    const isLast = i === pathSteps.length - 1;
    gfx.fillCircle(centerX(step), centerY(step), isLast ? 4.5 : 2.8);
  }

  const destX = centerX(moveTile.node.pos);
  const destY = centerY(moveTile.node.pos);
  gfx.lineStyle(1.5, strokeColor, 0.85);
  gfx.strokeCircle(destX, destY, 7.5);

  const labelX = destX;
  const labelY = gridOrigin.y + moveTile.node.pos.y * tileSize - 10;
  hitBadge.setText(badgeSpec.text);
  hitBadge.setBackgroundColor(badgeSpec.bg);
  hitBadge.setPosition(labelX, labelY);
  hitBadge.setVisible(true);
}
