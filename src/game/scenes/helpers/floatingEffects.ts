import type Phaser from 'phaser';
import type { GridPos } from '../../core/grid';
import type { DomainEvent } from '../../core/shared/domainEvents';
import type { EntityInstanceId } from '../../core/shared/types';

export interface FloatingTextOptions {
  readonly fontSize?: string;
  readonly riseY?: number;
  readonly duration?: number;
  readonly scale?: number;
  readonly depth?: number;
}

/**
 * Tworzy unoszący się tekst bojowy / ekonomiczny na płótnie Phaser.
 */
export function spawnFloatingText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  color = '#f8fafc',
  options?: FloatingTextOptions,
): void {
  const fontSize = options?.fontSize ?? '14px';
  const riseY = options?.riseY ?? 30;
  const duration = options?.duration ?? 900;
  const scale = options?.scale ?? 1;
  const depth = options?.depth ?? 60;

  const label = scene.add
    .text(x, y, text, {
      fontFamily: 'system-ui, sans-serif',
      fontSize,
      fontStyle: 'bold',
      color,
      stroke: '#0f172a',
      strokeThickness: 4,
    })
    .setOrigin(0.5, 0.5)
    .setScale(scale)
    .setDepth(depth);

  scene.tweens.add({
    targets: label,
    y: y - riseY,
    alpha: 0,
    duration,
    ease: 'Cubic.Out',
    onComplete: () => {
      label.destroy();
    },
  });
}

/**
 * Odtwarza animowane komunikaty na arenie dla DomainEvent bez dotykania logiki gry.
 */
export function playArenaDomainEvent(
  scene: Phaser.Scene,
  evt: DomainEvent,
  tileToWorldCenter: (pos: GridPos) => { readonly x: number; readonly y: number },
  entityPositions: ReadonlyMap<EntityInstanceId, GridPos>,
): void {
  switch (evt.type) {
    case 'AttackResolved': {
      const pos = entityPositions.get(evt.targetId);
      if (!pos) return;
      const world = tileToWorldCenter(pos);
      if (!evt.hit) {
        spawnFloatingText(scene, world.x, world.y - 14, 'Pudło!', '#94a3b8');
      } else if (evt.blocked) {
        spawnFloatingText(scene, world.x, world.y - 14, `Blok! -${evt.damage}`, '#60a5fa');
      } else if (evt.crit) {
        spawnFloatingText(scene, world.x, world.y - 16, `KRYT -${evt.damage}!`, '#facc15');
      } else {
        spawnFloatingText(scene, world.x, world.y - 14, `-${evt.damage}`, '#f87171');
      }
      break;
    }
    case 'EntityHealed': {
      const pos = entityPositions.get(evt.entityId);
      if (!pos) return;
      const world = tileToWorldCenter(pos);
      spawnFloatingText(scene, world.x, world.y - 14, `+${evt.amount} PŻ`, '#4ade80');
      break;
    }
    case 'StatusApplied': {
      const pos = entityPositions.get(evt.entityId);
      if (!pos) return;
      const world = tileToWorldCenter(pos);
      spawnFloatingText(scene, world.x, world.y - 26, evt.statusId.replace('status:', ''), '#c084fc');
      break;
    }
    case 'TelegraphTriggered': {
      const firstTile = evt.tiles[0];
      if (firstTile) {
        const world = tileToWorldCenter(firstTile);
        spawnFloatingText(scene, world.x, world.y - 18, 'WYBUCH!', '#fb923c');
      }
      scene.cameras.main.shake(140, 0.004);
      break;
    }
    case 'BossPhaseChanged': {
      const pos = entityPositions.get(evt.bossEntityId);
      if (pos) {
        const world = tileToWorldCenter(pos);
        spawnFloatingText(scene, world.x, world.y - 28, `FAZA: ${evt.title}`, '#facc15');
      }
      scene.cameras.main.shake(220, 0.006);
      break;
    }
    case 'InteractableHarvested': {
      const world = tileToWorldCenter(evt.pos);
      spawnFloatingText(scene, world.x, world.y - 14, 'Zebrano!', '#34d399');
      break;
    }
    case 'HeroLeveledUp': {
      const pos = entityPositions.get(evt.entityId);
      if (pos) {
        const world = tileToWorldCenter(pos);
        spawnFloatingText(scene, world.x, world.y - 24, `POZIOM ${evt.newLevel}!`, '#fde047');
      }
      break;
    }
    default:
      break;
  }
}
