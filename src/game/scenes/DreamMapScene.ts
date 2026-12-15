import Phaser from 'phaser';
import type { DreamMapNode, DreamNodeType } from '../core/shared/types';
import { getSceneRuntime } from './helpers/runtimeBridge';
import { SCENE_KEYS } from './helpers/sceneRouting';

const NODE_TYPE_LABELS: Record<DreamNodeType, string> = {
  combat_arena: 'W',
  resource_grove: 'Z',
  elite_arena: 'E',
  vendor_camp: 'K',
  boss_arena: 'B',
};

const NODE_STATUS_COLORS: Record<DreamMapNode['status'], number> = {
  locked: 0x334155,
  available: 0xfbbf24,
  active: 0x38bdf8,
  cleared: 0x22c55e,
  skipped: 0x1e293b,
};

function parseColorHex(hex: string | undefined, fallback = 0x64748b): number {
  if (!hex) return fallback;
  const parsed = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export class DreamMapScene extends Phaser.Scene {
  private edgesGfx!: Phaser.GameObjects.Graphics;
  private nodesContainer!: Phaser.GameObjects.Container;
  private unsubscribers: Array<() => void> = [];

  constructor() {
    super(SCENE_KEYS.dreamMap);
  }

  create(): void {
    const runtime = getSceneRuntime(this);
    this.cameras.main.setBackgroundColor(0x0b1021);

    this.edgesGfx = this.add.graphics().setDepth(5);
    this.nodesContainer = this.add.container(0, 0).setDepth(10);

    const onResize = () => {
      this.renderMap();
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);

    this.unsubscribers.push(
      runtime.bus.on('state:changed', () => {
        this.renderMap();
      }),
      runtime.bus.on('content:reloaded', () => {
        this.renderMap();
      }),
      () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const unsub of this.unsubscribers) {
        unsub();
      }
      this.unsubscribers = [];
    });

    this.renderMap();
  }

  private renderMap(): void {
    const runtime = getSceneRuntime(this);
    const state = runtime.getState();
    const registries = runtime.getRegistries();
    const mapState = state.activeDream?.mapState;

    this.edgesGfx.clear();
    this.nodesContainer.removeAll(true);

    if (!mapState) return;

    const w = this.scale.width;
    const h = this.scale.height;
    const padX = Math.max(90, w * 0.14);
    const usableW = Math.max(240, w - padX * 2);
    const colStep =
      mapState.totalLayers > 1 ? usableW / (mapState.totalLayers - 1) : 0;

    const positionsById = new Map<string, { readonly x: number; readonly y: number }>();
    for (let layer = 0; layer < mapState.totalLayers; layer += 1) {
      const rowIds = mapState.layerNodeIds[layer] ?? [];
      const rowCount = rowIds.length;
      const rowHeight = Math.min(110, (h - 140) / Math.max(1, rowCount));
      const startY = h / 2 - ((rowCount - 1) * rowHeight) / 2;

      for (let slot = 0; slot < rowCount; slot += 1) {
        const id = rowIds[slot];
        if (!id) continue;
        positionsById.set(id, {
          x: padX + layer * colStep,
          y: startY + slot * rowHeight,
        });
      }
    }

    // 1. Krawędzie DAG pomiędzy warstwami
    for (const node of Object.values(mapState.nodesById)) {
      const fromPos = positionsById.get(node.id);
      if (!fromPos) continue;

      for (const nextId of node.nextNodeIds) {
        const toPos = positionsById.get(nextId);
        if (!toPos) continue;
        const target = mapState.nodesById[nextId];
        const isHot =
          (node.status === 'cleared' || node.status === 'active') &&
          (target?.status === 'available' || target?.status === 'cleared' || target?.status === 'active');

        this.edgesGfx.lineStyle(isHot ? 3.5 : 2, isHot ? 0xfbbf24 : 0x475569, isHot ? 0.95 : 0.65);
        this.edgesGfx.lineBetween(fromPos.x, fromPos.y, toPos.x, toPos.y);
      }
    }

    // 2. Medaliony węzłów mapy snu
    for (const node of Object.values(mapState.nodesById)) {
      const pos = positionsById.get(node.id);
      if (!pos) continue;

      const domDef = registries.domains.tryGet(node.themeDomainId);
      const fill = parseColorHex(domDef?.colorHex, 0x64748b);
      const ringColor = NODE_STATUS_COLORS[node.status];
      const radius = node.type === 'boss_arena' ? 28 : 22;

      const container = this.add.container(pos.x, pos.y);
      const gfx = this.add.graphics();
      const alpha = node.status === 'skipped' || node.status === 'locked' ? 0.55 : 0.95;

      gfx.fillStyle(fill, alpha);
      gfx.fillCircle(0, 0, radius);
      gfx.lineStyle(node.status === 'available' ? 4 : 2.5, ringColor, 1);
      gfx.strokeCircle(0, 0, radius);

      const glyph = this.add
        .text(0, 0, NODE_TYPE_LABELS[node.type], {
          fontFamily: 'system-ui, sans-serif',
          fontSize: node.type === 'boss_arena' ? '18px' : '15px',
          fontStyle: 'bold',
          color: '#f8fafc',
        })
        .setOrigin(0.5, 0.5);

      const caption = this.add
        .text(0, radius + 14, `${domDef?.name ?? ''} (Poz.${node.difficultyLevel})`, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '11px',
          color: node.status === 'available' ? '#fde047' : '#cbd5e1',
          backgroundColor: '#0f172a',
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0.5);

      container.add([gfx, glyph, caption]);

      if (node.status === 'available') {
        this.tweens.add({
          targets: container,
          scale: 1.08,
          yoyo: true,
          repeat: -1,
          duration: 750,
          ease: 'Sine.easeInOut',
        });
      }

      container.setInteractive(new Phaser.Geom.Circle(0, 0, radius + 4), Phaser.Geom.Circle.Contains);
      container.on(Phaser.Input.Events.POINTER_OVER, () => {
        runtime.bus.emit('dreammap:node_hovered', { nodeId: node.id });
      });
      container.on(Phaser.Input.Events.POINTER_OUT, () => {
        runtime.bus.emit('dreammap:node_hovered', { nodeId: null });
      });
      container.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
        if (pointer.button !== 0) return;
        if (node.status === 'available') {
          runtime.bus.emit('command:request', {
            type: 'dream/enter_node',
            nodeId: node.id,
          });
        }
      });

      this.nodesContainer.add(container);
    }
  }
}
