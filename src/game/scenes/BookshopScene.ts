import Phaser from 'phaser';
import { isShopTileOccupied } from '../core/bookshop/bookshopLayout';
import { manhattanDistance, type GridPos } from '../core/grid';
import type { DomainEvent } from '../core/shared/domainEvents';
import type { BookshopInteractionMode } from '../events';
import { spawnFloatingText } from './helpers/floatingEffects';
import { getSceneRuntime } from './helpers/runtimeBridge';
import { SCENE_KEYS } from './helpers/sceneRouting';
import {
  BOOKSHOP_FLOOR_KEY,
  FALLBACK_ENTITY_KEY,
  getVisualTextureKey,
  HOVER_KEY,
  TILE_SIZE,
} from './helpers/textureGenerator';

function parseColorHex(hex: string | undefined, fallback = 0x94a3b8): number {
  if (!hex) return fallback;
  const cleaned = hex.replace('#', '');
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export class BookshopScene extends Phaser.Scene {
  private floorContainer!: Phaser.GameObjects.Container;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private entitiesContainer!: Phaser.GameObjects.Container;
  private hoverSprite!: Phaser.GameObjects.Image;

  private gridOrigin = { x: 0, y: 0 };
  private hoveredTile: GridPos | null = null;
  private interactionMode: BookshopInteractionMode = { kind: 'inspect' };
  private unsubscribers: Array<() => void> = [];

  constructor() {
    super(SCENE_KEYS.bookshop);
  }

  create(): void {
    const runtime = getSceneRuntime(this);

    this.floorContainer = this.add.container(0, 0).setDepth(1);
    this.overlayGfx = this.add.graphics().setDepth(8);
    this.entitiesContainer = this.add.container(0, 0).setDepth(15);
    this.hoverSprite = this.add
      .image(0, 0, HOVER_KEY)
      .setOrigin(0, 0)
      .setDepth(25)
      .setVisible(false);

    this.cameras.main.setBackgroundColor(0x140e0a);

    const onPointerMove = (pointer: Phaser.Input.Pointer) => {
      const state = runtime.getState();
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const gx = Math.floor((world.x - this.gridOrigin.x) / TILE_SIZE);
      const gy = Math.floor((world.y - this.gridOrigin.y) / TILE_SIZE);
      const inGrid =
        gx >= 0 &&
        gy >= 0 &&
        gx < state.bookshop.shopGridWidth &&
        gy < state.bookshop.shopGridHeight;

      this.hoveredTile = inGrid ? { x: gx, y: gy } : null;
      this.renderOverlays();
    };

    const onPointerDown = (pointer: Phaser.Input.Pointer) => {
      if (pointer.button !== 0) return;
      onPointerMove(pointer);
      if (!this.hoveredTile) return;

      const tile = this.hoveredTile;
      const state = runtime.getState();
      if (this.interactionMode.kind === 'place_furniture') {
        runtime.bus.emit('command:request', {
          type: 'bookshop/buy_furniture',
          kind: this.interactionMode.furnitureKind,
          defId: this.interactionMode.defId,
          gridPos: tile,
        });
        this.interactionMode = { kind: 'inspect' };
        runtime.bus.emit('bookshop:mode_changed', this.interactionMode);
        return;
      }

      if (this.interactionMode.kind === 'move_furniture') {
        runtime.bus.emit('command:request', {
          type: 'bookshop/move_furniture',
          kind: this.interactionMode.furnitureKind,
          instanceId: this.interactionMode.instanceId,
          gridPos: tile,
        });
        this.interactionMode = { kind: 'inspect' };
        runtime.bus.emit('bookshop:mode_changed', this.interactionMode);
        return;
      }

      const clickedShelf = state.bookshop.shelves.find(
        (s) => s.gridPos.x === tile.x && s.gridPos.y === tile.y,
      );
      runtime.bus.emit('bookshop:shelf_selected', {
        shelfInstanceId: clickedShelf ? clickedShelf.instanceId : null,
      });
    };

    this.input.on(Phaser.Input.Events.POINTER_MOVE, onPointerMove);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, onPointerDown);

    const onResize = () => {
      this.renderShop();
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);

    this.unsubscribers.push(
      runtime.bus.on('state:changed', () => {
        this.renderShop();
      }),
      runtime.bus.on('content:reloaded', () => {
        this.renderShop();
      }),
      runtime.bus.on('bookshop:mode_changed', (mode) => {
        this.interactionMode = mode;
        this.renderOverlays();
      }),
      runtime.bus.on('domain:event', (evt) => {
        this.handleDomainEvent(evt);
      }),
      () => this.input.off(Phaser.Input.Events.POINTER_MOVE, onPointerMove),
      () => this.input.off(Phaser.Input.Events.POINTER_DOWN, onPointerDown),
      () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const unsub of this.unsubscribers) {
        unsub();
      }
      this.unsubscribers = [];
    });

    this.renderShop();
  }

  private renderShop(): void {
    const runtime = getSceneRuntime(this);
    const state = runtime.getState();
    const registries = runtime.getRegistries();
    const shop = state.bookshop;

    const totalW = shop.shopGridWidth * TILE_SIZE;
    const totalH = shop.shopGridHeight * TILE_SIZE;
    this.gridOrigin = {
      x: Math.floor((this.scale.width - totalW) / 2),
      y: Math.floor((this.scale.height - totalH) / 2),
    };

    this.floorContainer.removeAll(true);
    this.entitiesContainer.removeAll(true);

    // 1. Podłoga księgarni i obrys ścian
    for (let y = 0; y < shop.shopGridHeight; y += 1) {
      for (let x = 0; x < shop.shopGridWidth; x += 1) {
        const px = this.gridOrigin.x + x * TILE_SIZE;
        const py = this.gridOrigin.y + y * TILE_SIZE;
        const tileImg = this.add.image(px, py, BOOKSHOP_FLOOR_KEY).setOrigin(0, 0);
        this.floorContainer.add(tileImg);
      }
    }

    // 2. Półki + kolorowe grzbiety ułożonych książek
    for (const shelf of shop.shelves) {
      const cx = this.gridOrigin.x + (shelf.gridPos.x + 0.5) * TILE_SIZE;
      const cy = this.gridOrigin.y + (shelf.gridPos.y + 0.5) * TILE_SIZE;
      const key = getVisualTextureKey(shelf.shelfId);
      const sprite = this.add.image(cx, cy, this.textures.exists(key) ? key : FALLBACK_ENTITY_KEY);
      this.entitiesContainer.add(sprite);

      const cap = shelf.slotBookIds.length;
      const filled = shelf.slotBookIds.filter((id) => id !== null).length;
      for (let idx = 0; idx < cap; idx += 1) {
        const bookId = shelf.slotBookIds[idx];
        if (!bookId) continue;
        const book = state.booksById[bookId];
        const domDef =
          book && book.primaryDomainId !== null
            ? registries.domains.tryGet(book.primaryDomainId)
            : undefined;
        const spineX = cx - 12 + idx * 8;
        if (domDef) {
          const spineY = cy - 11;
          const spine = this.add.rectangle(
            spineX,
            spineY,
            6,
            14,
            parseColorHex(domDef.colorHex, 0xfbbf24),
          );
          spine.setStrokeStyle(1.5, 0xfacc15);
          this.entitiesContainer.add(spine);

          const crownPip = this.add.rectangle(spineX, spineY - 7, 2, 2, 0xfef08a);
          this.entitiesContainer.add(crownPip);
        } else {
          const spine = this.add.rectangle(spineX, cy - 10, 6, 11, 0xb08968);
          spine.setStrokeStyle(1, 0x1e293b);
          this.entitiesContainer.add(spine);
        }
      }

      const countTxt = this.add
        .text(cx, cy + 16, `${filled}/${cap}`, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#f8fafc',
          backgroundColor: '#1e293b',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5, 0.5);
      this.entitiesContainer.add(countTxt);
    }

    // 3. Dekoracje z punktami piękna
    for (const decor of shop.decorations) {
      const cx = this.gridOrigin.x + (decor.gridPos.x + 0.5) * TILE_SIZE;
      const cy = this.gridOrigin.y + (decor.gridPos.y + 0.5) * TILE_SIZE;
      const key = getVisualTextureKey(decor.decorationId);
      const sprite = this.add.image(cx, cy, this.textures.exists(key) ? key : FALLBACK_ENTITY_KEY);
      this.entitiesContainer.add(sprite);
    }

    // 4. Ostatni odwiedzający klienci wzdłuż wejścia na dole sali
    const previewCustomers = shop.activeCustomers.slice(0, 6);
    for (let i = 0; i < previewCustomers.length; i += 1) {
      const cust = previewCustomers[i];
      if (!cust) continue;
      const cx = this.gridOrigin.x + (0.6 + i * 1.1) * TILE_SIZE;
      const cy = this.gridOrigin.y + (shop.shopGridHeight + 0.65) * TILE_SIZE;
      const key = getVisualTextureKey(cust.archetypeId);
      const sprite = this.add
        .image(cx, cy, this.textures.exists(key) ? key : FALLBACK_ENTITY_KEY)
        .setScale(0.72);
      this.entitiesContainer.add(sprite);
    }

    this.renderOverlays();
  }

  private renderOverlays(): void {
    const runtime = getSceneRuntime(this);
    const state = runtime.getState();
    const registries = runtime.getRegistries();
    const shop = state.bookshop;

    this.overlayGfx.clear();

    // Obramowanie sali księgarni
    this.overlayGfx.lineStyle(3, 0x78350f, 0.9);
    this.overlayGfx.strokeRect(
      this.gridOrigin.x,
      this.gridOrigin.y,
      shop.shopGridWidth * TILE_SIZE,
      shop.shopGridHeight * TILE_SIZE,
    );

    if (!this.hoveredTile) {
      this.hoverSprite.setVisible(false);
      return;
    }

    const hx = this.gridOrigin.x + this.hoveredTile.x * TILE_SIZE;
    const hy = this.gridOrigin.y + this.hoveredTile.y * TILE_SIZE;
    this.hoverSprite.setPosition(hx, hy).setVisible(true);

    // Aura dekoracji pod kursorem
    const hoveredDecor = shop.decorations.find(
      (d) => d.gridPos.x === this.hoveredTile!.x && d.gridPos.y === this.hoveredTile!.y,
    );
    if (hoveredDecor) {
      const def = registries.decorations.tryGet(hoveredDecor.decorationId);
      if (def && def.auraRadius > 0) {
        this.overlayGfx.fillStyle(0xfacc15, 0.16);
        this.overlayGfx.lineStyle(1.5, 0xfacc15, 0.7);
        for (let y = 0; y < shop.shopGridHeight; y += 1) {
          for (let x = 0; x < shop.shopGridWidth; x += 1) {
            if (manhattanDistance(hoveredDecor.gridPos, { x, y }) <= def.auraRadius) {
              const rx = this.gridOrigin.x + x * TILE_SIZE + 2;
              const ry = this.gridOrigin.y + y * TILE_SIZE + 2;
              this.overlayGfx.fillRect(rx, ry, TILE_SIZE - 4, TILE_SIZE - 4);
              this.overlayGfx.strokeRect(rx, ry, TILE_SIZE - 4, TILE_SIZE - 4);
            }
          }
        }
      }
    }

    // Podgląd ustawiania / przestawiania mebla
    if (
      this.interactionMode.kind === 'place_furniture' ||
      this.interactionMode.kind === 'move_furniture'
    ) {
      const excludeId =
        this.interactionMode.kind === 'move_furniture'
          ? this.interactionMode.instanceId
          : undefined;
      const occupied = isShopTileOccupied(shop, this.hoveredTile, excludeId);
      const color = occupied ? 0xef4444 : 0x22c55e;
      this.overlayGfx.fillStyle(color, 0.28);
      this.overlayGfx.fillRect(hx + 2, hy + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      this.overlayGfx.lineStyle(2, color, 0.95);
      this.overlayGfx.strokeRect(hx + 2, hy + 2, TILE_SIZE - 4, TILE_SIZE - 4);
    }
  }

  private handleDomainEvent(evt: DomainEvent): void {
    const state = getSceneRuntime(this).getState();
    if (evt.type === 'BookSold') {
      const x = this.gridOrigin.x + (state.bookshop.shopGridWidth * TILE_SIZE) / 2;
      const y = this.gridOrigin.y + (state.bookshop.shopGridHeight * TILE_SIZE) / 2;
      spawnFloatingText(this, x, y, `+${evt.goldEarned}g`, '#fde047');
    } else if (evt.type === 'CommissionFulfilled') {
      const x = this.gridOrigin.x + (state.bookshop.shopGridWidth * TILE_SIZE) / 2;
      const y = this.gridOrigin.y + 24;
      spawnFloatingText(this, x, y, `Zlecenie +${evt.rewardGold}g!`, '#4ade80');
    }
  }
}
