import type Phaser from 'phaser';
import type { TileKind } from '../../core/grid';
import type { GameRegistries } from '../../core/registry/GameRegistries';
import type { VisualSpec } from '../../core/shared/types';
import {
  drawBookshopFloorToSurface,
  drawHoverOverlayToSurface,
  drawTileToSurface,
  drawVisualSpecToSurface,
} from '../../visual/visualSpecDrawer';
import {
  CHARACTER_TEXTURE_SIZE,
  createPhaserDrawSurface,
  drawCharacterSprite,
} from './characterSpriteRenderer';

export const TILE_SIZE = 48;
export const BOOKSHOP_FLOOR_KEY = 'bookshop:floor';
export const FALLBACK_ENTITY_KEY = 'entity:fallback';
export const HOVER_KEY = 'ui:hover';

const TILE_KINDS: readonly TileKind[] = [
  'floor',
  'wall',
  'low_cover',
  'water',
  'brush',
  'hazard',
  'exit_portal',
];

interface VisualEntryLike {
  readonly id: string;
  readonly visual?: VisualSpec;
}

export function getTileTextureKey(tile: TileKind): string {
  return `tile:${tile}`;
}

export function getVisualTextureKey(defId: string): string {
  return `visual:${defId}`;
}

export function getDepletedVisualTextureKey(defId: string): string {
  return `visual:${defId}:depleted`;
}

function getEntryDepletedVisual(entry: VisualEntryLike): VisualSpec | undefined {
  return (entry as { depletedVisual?: VisualSpec }).depletedVisual;
}

function collectVisualEntries(registries: GameRegistries): readonly VisualEntryLike[] {
  return [
    ...registries.domains.getAll(),
    ...registries.classes.getAll(),
    ...registries.weapons.getAll(),
    ...registries.armors.getAll(),
    ...registries.shields.getAll(),
    ...registries.items.getAll(),
    ...registries.feats.getAll(),
    ...registries.abilities.getAll(),
    ...registries.statuses.getAll(),
    ...registries.enemies.getAll(),
    ...registries.aiBehaviors.getAll(),
    ...registries.bosses.getAll(),
    ...registries.interactables.getAll(),
    ...registries.vendors.getAll(),
    ...registries.shelves.getAll(),
    ...registries.decorations.getAll(),
    ...registries.upgrades.getAll(),
    ...registries.customers.getAll(),
    ...registries.shopEvents.getAll(),
  ];
}

function removeTextureIfExists(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) {
    scene.textures.remove(key);
  }
}

function renderVisualEntries(
  scene: Phaser.Scene,
  entries: readonly VisualEntryLike[],
  overwrite: boolean,
): void {
  const itemsToDraw: Array<{ readonly key: string; readonly spec: VisualSpec }> = [];
  for (const entry of entries) {
    if (entry.visual) {
      itemsToDraw.push({ key: getVisualTextureKey(entry.id), spec: entry.visual });
    }
    const depletedVisual = getEntryDepletedVisual(entry);
    if (depletedVisual) {
      itemsToDraw.push({ key: getDepletedVisualTextureKey(entry.id), spec: depletedVisual });
    }
  }
  if (itemsToDraw.length === 0) return;

  const gfx = scene.make.graphics({ x: 0, y: 0 }, false);
  const surface = createPhaserDrawSurface(gfx);

  for (const item of itemsToDraw) {
    if (scene.textures.exists(item.key)) {
      if (!overwrite) continue;
      scene.textures.remove(item.key);
    }
    gfx.clear();
    if (item.spec.character) {
      drawCharacterSprite(gfx, item.spec, CHARACTER_TEXTURE_SIZE);
      gfx.generateTexture(item.key, CHARACTER_TEXTURE_SIZE, CHARACTER_TEXTURE_SIZE);
    } else {
      drawVisualSpecToSurface(surface, item.spec, TILE_SIZE);
      gfx.generateTexture(item.key, TILE_SIZE, TILE_SIZE);
    }
  }

  gfx.destroy();
}

function generateTileTextures(scene: Phaser.Scene): void {
  const gfx = scene.make.graphics({ x: 0, y: 0 }, false);
  const surface = createPhaserDrawSurface(gfx);
  const s = TILE_SIZE;

  const ensureTile = (key: string, drawFn: () => void) => {
    if (scene.textures.exists(key)) return;
    gfx.clear();
    drawFn();
    gfx.generateTexture(key, s, s);
  };

  for (const tile of TILE_KINDS) {
    ensureTile(getTileTextureKey(tile), () => {
      drawTileToSurface(surface, tile, s);
    });
  }

  ensureTile(BOOKSHOP_FLOOR_KEY, () => {
    drawBookshopFloorToSurface(surface, s);
  });

  ensureTile(FALLBACK_ENTITY_KEY, () => {
    drawVisualSpecToSurface(
      surface,
      { shape: 'circle', primaryColor: 0x38bdf8, accentColor: 0xf8fafc },
      s,
    );
  });

  ensureTile(HOVER_KEY, () => {
    drawHoverOverlayToSurface(surface, s);
  });

  gfx.destroy();
}

/**
 * Generuje wszystkie tekstury kafelków oraz wpisów z rejestrów na podstawie polimorficznego VisualSpec
 * (oraz opcjonalnego depletedVisual dla obiektów wyczerpanych).
 */
export function generateAllTextures(scene: Phaser.Scene, registries: GameRegistries): void {
  generateTileTextures(scene);
  renderVisualEntries(scene, collectVisualEntries(registries), false);
}

/**
 * Usuwa i generuje ponownie tekstury `visual:<id>` oraz `visual:<id>:depleted`
 * dla wskazanych ID (lub wszystkich wpisów z wizualizacją, gdy pominięto `targetIds`).
 */
export function regenerateVisualTextures(
  scene: Phaser.Scene,
  registries: GameRegistries,
  targetIds?: readonly string[],
): void {
  const allEntries = collectVisualEntries(registries);
  const targetSet = targetIds ? new Set(targetIds) : null;

  if (targetSet) {
    if (targetSet.size === 0) return;
    for (const id of targetSet) {
      removeTextureIfExists(scene, getVisualTextureKey(id));
      removeTextureIfExists(scene, getDepletedVisualTextureKey(id));
    }
  } else {
    for (const entry of allEntries) {
      const depletedVisual = getEntryDepletedVisual(entry);
      if (!entry.visual && !depletedVisual) continue;
      removeTextureIfExists(scene, getVisualTextureKey(entry.id));
      removeTextureIfExists(scene, getDepletedVisualTextureKey(entry.id));
    }
  }

  const entriesToRender = targetSet
    ? allEntries.filter((entry) => targetSet.has(entry.id))
    : allEntries;

  renderVisualEntries(scene, entriesToRender, true);
}
