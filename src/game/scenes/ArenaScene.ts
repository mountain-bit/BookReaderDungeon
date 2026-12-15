import Phaser from 'phaser';
import { compileTerrainTable } from '../core/balance/balanceConfig';
import { buildCombatBoardView } from '../core/combat/combatHelpers';
import { calculateEnemyCombatStats, enemyToActorSnapshot } from '../core/combat/enemyFactory';
import {
  computeHeroReachableMoveMap,
  type ReachableMoveTile,
} from '../core/combat/movementEconomy';
import {
  createGridCoverView,
  evaluateVisibilityAndCover,
  type CoverGridView,
  type VisibilityCoverReport,
} from '../core/coverLos';
import {
  getTile,
  getTileProperties,
  inBounds,
  manhattanDistance,
  posEquals,
  posKey,
  type CoverLevel,
  type GridPos,
} from '../core/grid';
import {
  getActiveWeapon,
  getWeaponDefinitionOrUnarmed,
  getWeaponInSlot,
  isShieldActive,
} from '../core/hero/equipment';
import {
  collectHeroHookProviders,
  createDefaultAttackDraft,
  runBeforeAttackHooks,
} from '../core/hero/modifiers';
import {
  getTilesInPattern,
  type TargetPattern,
} from '../core/pathfinding';
import type { GameRegistries } from '../core/registry/GameRegistries';
import { SeededRng } from '../core/rng';
import type { DomainEvent } from '../core/shared/domainEvents';
import type {
  ArenaRuntimeState,
  DamageType,
  EntityInstanceId,
  SaveGameState,
  StatusInstance,
} from '../core/shared/types';
import type { ArenaTargetingMode, MoveHoverPreview } from '../events';
import type { EntitySpriteRig } from './helpers/arenaVfx';
import { buildCombatPlaybackPlan } from './helpers/combatPlaybackPlan';
import { CombatPlaybackQueue } from './helpers/combatPlaybackQueue';
import { renderCoverAndSightlines } from './helpers/coverOverlayRenderer';
import { renderMovementZones, renderMovePathPreview } from './helpers/moveOverlayRenderer';
import { getSceneRuntime } from './helpers/runtimeBridge';
import { SCENE_KEYS } from './helpers/sceneRouting';
import {
  FALLBACK_ENTITY_KEY,
  getDepletedVisualTextureKey,
  getTileTextureKey,
  getVisualTextureKey,
  HOVER_KEY,
  TILE_SIZE,
} from './helpers/textureGenerator';
import {
  createVisualBoardSnapshot,
  toVisualVitalsPayload,
  type VisualBoardSnapshot,
  type VisualEntitySnapshot,
} from './helpers/visualBoardState';

const CAMERA_PAN_SPEED = 420;

function getTelegraphPalette(damageType: DamageType): { readonly fill: number; readonly stroke: number } {
  switch (damageType) {
    case 'fire':
      return { fill: 0xf97316, stroke: 0xfdba74 };
    case 'poison':
    case 'nature':
      return { fill: 0x22c55e, stroke: 0x4ade80 };
    case 'arcane':
      return { fill: 0xa855f7, stroke: 0xd8b4fe };
    default:
      return { fill: 0xef4444, stroke: 0xf87171 };
  }
}

interface InteractableNode {
  readonly sprite: Phaser.GameObjects.Image;
  readonly coverBadge?: Phaser.GameObjects.Text;
}

export class ArenaScene extends Phaser.Scene {
  private tileContainer!: Phaser.GameObjects.Container;
  private highlightGfx!: Phaser.GameObjects.Graphics;
  private interactablesContainer!: Phaser.GameObjects.Container;
  private entitiesContainer!: Phaser.GameObjects.Container;
  private vfxLayer!: Phaser.GameObjects.Container;
  private sightlineGfx!: Phaser.GameObjects.Graphics;
  private hitBadge!: Phaser.GameObjects.Text;
  private hoverSprite!: Phaser.GameObjects.Image;
  private bannerLayer!: Phaser.GameObjects.Container;

  private gridOrigin = { x: 0, y: 0 };
  private hoveredTile: GridPos | null = null;
  private targetingMode: ArenaTargetingMode = { kind: 'default' };
  private currentReachableMap = new Map<string, ReachableMoveTile>();
  private unsubscribers: Array<() => void> = [];

  private visualSnapshot: VisualBoardSnapshot | null = null;
  private pendingBatchEvents: DomainEvent[] = [];
  private playbackQueue!: CombatPlaybackQueue;

  private readonly tileSprites = new Map<string, Phaser.GameObjects.Image>();
  private readonly tileCoverBadges = new Map<string, Phaser.GameObjects.Text>();
  private readonly interactableNodes = new Map<string, InteractableNode>();
  private readonly entityRigs = new Map<EntityInstanceId, EntitySpriteRig>();

  private keys!: {
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  };

  constructor() {
    super(SCENE_KEYS.arena);
  }

  create(): void {
    const runtime = getSceneRuntime(this);
    this.cameras.main.setBackgroundColor(0x0b1120);

    this.visualSnapshot = null;
    this.pendingBatchEvents = [];
    this.tileSprites.clear();
    this.tileCoverBadges.clear();
    this.interactableNodes.clear();
    this.entityRigs.clear();

    this.tileContainer = this.add.container(0, 0).setDepth(1);
    this.highlightGfx = this.add.graphics().setDepth(8);
    this.interactablesContainer = this.add.container(0, 0).setDepth(12);
    this.entitiesContainer = this.add.container(0, 0).setDepth(15);
    this.vfxLayer = this.add.container(0, 0).setDepth(22);
    this.hoverSprite = this.add
      .image(0, 0, HOVER_KEY)
      .setOrigin(0, 0)
      .setDepth(25)
      .setVisible(false);
    this.sightlineGfx = this.add.graphics().setDepth(40);
    this.hitBadge = this.add
      .text(0, 0, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f8fafc',
        backgroundColor: '#14532d',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(50)
      .setVisible(false);
    this.bannerLayer = this.add.container(0, 0).setDepth(80).setScrollFactor(0);

    this.playbackQueue = new CombatPlaybackQueue({
      scene: this,
      bus: runtime.bus,
      vfxLayer: this.vfxLayer,
      bannerLayer: this.bannerLayer,
      callbacks: {
        getRig: (entityId) => this.entityRigs.get(entityId),
        getAllRigs: () => this.entityRigs.values(),
        tileToWorldCenter: (pos) => this.tileToWorldCenter(pos),
        tilePointToWorld: (pt) => this.tilePointToWorld(pt),
        tileSize: TILE_SIZE,
        renderSnapshotState: (snap) => this.renderSnapshotState(snap),
        updateEntityHpBar: (id, hp, maxHp, animate) =>
          this.updateEntityHpBar(id, hp, maxHp, animate),
        panCameraTo: (x, y) => this.panCameraIfOutsideCenter(x, y),
        onComplete: (finalState) => this.syncToState(finalState),
      },
    });

    if (this.input.keyboard) {
      this.keys = this.input.keyboard.addKeys({
        w: Phaser.Input.Keyboard.KeyCodes.W,
        a: Phaser.Input.Keyboard.KeyCodes.A,
        s: Phaser.Input.Keyboard.KeyCodes.S,
        d: Phaser.Input.Keyboard.KeyCodes.D,
        up: Phaser.Input.Keyboard.KeyCodes.UP,
        down: Phaser.Input.Keyboard.KeyCodes.DOWN,
        left: Phaser.Input.Keyboard.KeyCodes.LEFT,
        right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      }) as typeof this.keys;

      const onKeyEndTurn = () => {
        if (this.playbackQueue.isPlaying()) return;
        if (runtime.getState().phase === 'dream_arena') {
          runtime.bus.emit('command:request', { type: 'arena/end_turn' });
        }
      };
      const onWeapon1 = () => this.switchSlot(0);
      const onWeapon2 = () => this.switchSlot(1);
      const onWeapon3 = () => this.switchSlot(2);
      const onEsc = () => {
        this.targetingMode = { kind: 'default' };
        runtime.bus.emit('arena:targeting_changed', this.targetingMode);
      };

      this.input.keyboard.on('keydown-SPACE', onKeyEndTurn);
      this.input.keyboard.on('keydown-E', onKeyEndTurn);
      this.input.keyboard.on('keydown-ONE', onWeapon1);
      this.input.keyboard.on('keydown-TWO', onWeapon2);
      this.input.keyboard.on('keydown-THREE', onWeapon3);
      this.input.keyboard.on('keydown-ESC', onEsc);

      this.unsubscribers.push(
        () => this.input.keyboard?.off('keydown-SPACE', onKeyEndTurn),
        () => this.input.keyboard?.off('keydown-E', onKeyEndTurn),
        () => this.input.keyboard?.off('keydown-ONE', onWeapon1),
        () => this.input.keyboard?.off('keydown-TWO', onWeapon2),
        () => this.input.keyboard?.off('keydown-THREE', onWeapon3),
        () => this.input.keyboard?.off('keydown-ESC', onEsc),
      );
    }

    const onPointerMove = (pointer: Phaser.Input.Pointer) => {
      if (this.playbackQueue.isPlaying()) {
        this.hoveredTile = null;
        this.updateHoverAndCoverOverlay();
        return;
      }
      const arena = runtime.getState().activeDream?.activeArenaState;
      if (!arena) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const gx = Math.floor((world.x - this.gridOrigin.x) / TILE_SIZE);
      const gy = Math.floor((world.y - this.gridOrigin.y) / TILE_SIZE);
      this.hoveredTile = inBounds(arena.grid, gx, gy) ? { x: gx, y: gy } : null;
      this.updateHoverAndCoverOverlay();
    };

    const onPointerDown = (pointer: Phaser.Input.Pointer) => {
      if (pointer.button !== 0 || this.playbackQueue.isPlaying()) return;
      onPointerMove(pointer);
      if (this.hoveredTile) {
        this.handleTileClick(this.hoveredTile);
      }
    };

    const onWheel = (
      _pointer: Phaser.Input.Pointer,
      _currentlyOver: Phaser.GameObjects.GameObject[],
      _dx: number,
      dy: number,
    ) => {
      const cam = this.cameras.main;
      const nextZoom = Phaser.Math.Clamp(cam.zoom - dy * 0.001, 0.65, 1.85);
      cam.setZoom(nextZoom);
    };

    const onResize = () => {
      if (this.playbackQueue.isPlaying()) return;
      this.syncToState(runtime.getState());
    };

    this.input.on(Phaser.Input.Events.POINTER_MOVE, onPointerMove);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, onPointerDown);
    this.input.on('wheel', onWheel);
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);

    this.unsubscribers.push(
      runtime.bus.on('domain:event', (evt) => {
        this.pendingBatchEvents.push(evt);
      }),
      runtime.bus.on('arena:playback_control', (payload) => {
        if (payload.action === 'set_speed') {
          this.playbackQueue.setSpeedMultiplier(payload.speed);
        } else if (payload.action === 'toggle_speed') {
          this.playbackQueue.toggleSpeedMultiplier();
        } else if (payload.action === 'skip') {
          this.playbackQueue.skip();
        }
      }),
      runtime.bus.on('state:changed', (state) => {
        this.handleStateChanged(state);
      }),
      runtime.bus.on('content:reloaded', () => {
        if (!this.playbackQueue.isPlaying()) {
          this.syncToState(runtime.getState());
        }
      }),
      runtime.bus.on('arena:targeting_changed', (mode) => {
        this.targetingMode = mode;
        this.renderHighlights();
        this.updateHoverAndCoverOverlay();
      }),
      () => this.input.off(Phaser.Input.Events.POINTER_MOVE, onPointerMove),
      () => this.input.off(Phaser.Input.Events.POINTER_DOWN, onPointerDown),
      () => this.input.off('wheel', onWheel),
      () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.playbackQueue.destroy();
      for (const unsub of this.unsubscribers) {
        unsub();
      }
      this.unsubscribers = [];
      this.pendingBatchEvents = [];
      this.visualSnapshot = null;
      this.tileSprites.clear();
      this.tileCoverBadges.clear();
      this.interactableNodes.clear();
      this.entityRigs.clear();
    });

    this.pendingBatchEvents = [];
    this.syncToState(runtime.getState());
  }

  override update(_time: number, delta: number): void {
    if (!this.keys) return;
    const step = (CAMERA_PAN_SPEED * (delta / 1000)) / this.cameras.main.zoom;
    if (this.keys.a.isDown || this.keys.left.isDown) this.cameras.main.scrollX -= step;
    if (this.keys.d.isDown || this.keys.right.isDown) this.cameras.main.scrollX += step;
    if (this.keys.w.isDown || this.keys.up.isDown) this.cameras.main.scrollY -= step;
    if (this.keys.s.isDown || this.keys.down.isDown) this.cameras.main.scrollY += step;
  }

  private tileToWorldCenter(pos: GridPos): { x: number; y: number } {
    return {
      x: this.gridOrigin.x + (pos.x + 0.5) * TILE_SIZE,
      y: this.gridOrigin.y + (pos.y + 0.5) * TILE_SIZE,
    };
  }

  private tilePointToWorld(pt: { readonly x: number; readonly y: number }): { x: number; y: number } {
    return {
      x: this.gridOrigin.x + pt.x * TILE_SIZE,
      y: this.gridOrigin.y + pt.y * TILE_SIZE,
    };
  }

  private panCameraIfOutsideCenter(x: number, y: number): void {
    const cam = this.cameras.main;
    const view = cam.worldView;
    const minX = view.x + view.width * 0.175;
    const maxX = view.x + view.width * 0.825;
    const minY = view.y + view.height * 0.175;
    const maxY = view.y + view.height * 0.825;

    if (x < minX || x > maxX || y < minY || y > maxY) {
      const dur = this.playbackQueue.getSpeedMultiplier() === 2 ? 120 : 220;
      cam.pan(x, y, dur, 'Cubic.Out', true);
    }
  }

  private switchSlot(slot: 0 | 1 | 2): void {
    if (this.playbackQueue.isPlaying()) return;
    const runtime = getSceneRuntime(this);
    if (runtime.getState().phase !== 'dream_arena') return;
    runtime.bus.emit('command:request', { type: 'arena/switch_weapon', slot });
  }

  private handleTileClick(tile: GridPos): void {
    if (this.playbackQueue.isPlaying()) return;

    const runtime = getSceneRuntime(this);
    const dream = runtime.getState().activeDream;
    const arena = dream?.activeArenaState;
    if (!dream || !arena || !dream.hero) return;

    if (this.targetingMode.kind === 'attack') {
      runtime.bus.emit('command:request', {
        type: 'arena/attack',
        slot: this.targetingMode.slot,
        target: tile,
      });
      this.targetingMode = { kind: 'default' };
      runtime.bus.emit('arena:targeting_changed', this.targetingMode);
      return;
    }

    if (this.targetingMode.kind === 'ability') {
      runtime.bus.emit('command:request', {
        type: 'arena/cast_ability',
        abilityId: this.targetingMode.abilityId,
        target: tile,
      });
      this.targetingMode = { kind: 'default' };
      runtime.bus.emit('arena:targeting_changed', this.targetingMode);
      return;
    }

    const clickedInter = arena.interactables.find(
      (i) => posEquals(i.pos, tile) && i.usesRemaining > 0,
    );
    if (this.targetingMode.kind === 'interact') {
      if (clickedInter) {
        runtime.bus.emit('command:request', {
          type: 'arena/interact',
          interactableInstanceId: clickedInter.instanceId,
          target: tile,
        });
      }
      this.targetingMode = { kind: 'default' };
      runtime.bus.emit('arena:targeting_changed', this.targetingMode);
      return;
    }

    // Tryb domyślny: kontekstowy klik (wróg -> atak, obiekt -> interakcja, portal -> wyjście, pole -> ruch)
    const clickedEnemy = arena.enemies.find((e) => e.currentHp > 0 && posEquals(e.pos, tile));
    if (clickedEnemy) {
      runtime.bus.emit('command:request', {
        type: 'arena/attack',
        target: tile,
      });
      return;
    }

    if (clickedInter) {
      const interDef = runtime.getRegistries().interactables.tryGet(clickedInter.interactableId);
      const interactionRange = interDef?.interactionRange ?? 1;
      if (manhattanDistance(arena.heroPos, clickedInter.pos) <= interactionRange) {
        runtime.bus.emit('command:request', {
          type: 'arena/interact',
          interactableInstanceId: clickedInter.instanceId,
          target: tile,
        });
        return;
      }
    }

    if (arena.exitPortalUnlocked && posEquals(arena.exitPortalPos, tile)) {
      runtime.bus.emit('command:request', { type: 'arena/exit_portal' });
      return;
    }

    if (!posEquals(arena.heroPos, tile)) {
      runtime.bus.emit('command:request', { type: 'arena/move', target: tile });
    }
  }

  private handleStateChanged(state: SaveGameState): void {
    const batch = this.pendingBatchEvents.splice(0);
    const arena = state.activeDream?.activeArenaState;

    if (
      !this.visualSnapshot ||
      (arena && this.visualSnapshot.arenaNodeId !== arena.arenaNodeId)
    ) {
      if (this.playbackQueue.isPlaying()) {
        this.playbackQueue.skip();
      }
      this.syncToState(state);
      return;
    }

    const steps = buildCombatPlaybackPlan(batch);
    if (steps.length > 0 && this.visualSnapshot) {
      const pendingDefeatTransition =
        batch.some((e) => e.type === 'HeroDefeated') || state.phase === 'dream_summary';
      this.playbackQueue.start(steps, this.visualSnapshot, state, pendingDefeatTransition);
      this.renderHighlights();
      this.updateHoverAndCoverOverlay();
      return;
    }

    if (this.playbackQueue.isPlaying()) {
      this.playbackQueue.skip();
    }
    this.syncToState(state);
  }

  private syncToState(state: SaveGameState): void {
    const runtime = getSceneRuntime(this);
    const snap = createVisualBoardSnapshot(state, runtime.getRegistries());
    this.visualSnapshot = snap;

    this.rebuildBoardFromSnapshot(snap);
    if (snap) {
      runtime.bus.emit('arena:visual_vitals', toVisualVitalsPayload(snap));
    }
    this.renderHighlights();
    this.updateHoverAndCoverOverlay();
  }

  private rebuildBoardFromSnapshot(snap: VisualBoardSnapshot | null): void {
    this.tileContainer.removeAll(true);
    this.interactablesContainer.removeAll(true);
    this.entitiesContainer.removeAll(true);
    this.tileSprites.clear();
    this.tileCoverBadges.clear();
    this.interactableNodes.clear();
    this.entityRigs.clear();

    if (!snap) {
      return;
    }

    const runtime = getSceneRuntime(this);
    const registries = runtime.getRegistries();
    const tileTable = compileTerrainTable(runtime.getBalance().terrain);
    const totalW = snap.grid.width * TILE_SIZE;
    const totalH = snap.grid.height * TILE_SIZE;
    this.gridOrigin = {
      x: Math.floor((this.scale.width - totalW) / 2),
      y: Math.floor((this.scale.height - totalH) / 2),
    };

    // 1. Kafelki 7 typów + znaczniki osłon
    for (let y = 0; y < snap.grid.height; y += 1) {
      for (let x = 0; x < snap.grid.width; x += 1) {
        const tileKind = getTile(snap.grid, x, y);
        if (!tileKind) continue;
        const key = `${x},${y}`;
        const px = this.gridOrigin.x + x * TILE_SIZE;
        const py = this.gridOrigin.y + y * TILE_SIZE;
        const sprite = this.add.image(px, py, getTileTextureKey(tileKind)).setOrigin(0, 0);
        this.tileContainer.add(sprite);
        this.tileSprites.set(key, sprite);

        const cover = getTileProperties(tileKind, tileTable).coverLevel;
        if (
          cover === 'half' ||
          (cover === 'full' && x > 0 && y > 0 && x < snap.grid.width - 1 && y < snap.grid.height - 1)
        ) {
          const badge = this.add
            .text(px + TILE_SIZE - 5, py + 4, cover === 'full' ? '■' : '◐', {
              fontFamily: 'system-ui, sans-serif',
              fontSize: '10px',
              color: cover === 'full' ? '#f87171' : '#fbbf24',
            })
            .setOrigin(1, 0);
          this.tileContainer.add(badge);
          this.tileCoverBadges.set(key, badge);
        }
      }
    }

    // 2. Obiekty interaktywne
    for (const inter of snap.interactables) {
      const def = registries.interactables.tryGet(inter.interactableId);
      const center = this.tileToWorldCenter(inter.pos);
      const depletedKey = getDepletedVisualTextureKey(inter.interactableId);
      const hasDepletedTex = this.textures.exists(depletedKey);
      const baseKey = getVisualTextureKey(inter.interactableId);
      const texKey =
        inter.usesRemaining <= 0 && hasDepletedTex
          ? depletedKey
          : this.textures.exists(baseKey)
            ? baseKey
            : FALLBACK_ENTITY_KEY;
      const sprite = this.add
        .image(center.x, center.y, texKey)
        .setAlpha(inter.usesRemaining > 0 || hasDepletedTex ? 1 : 0.45);
      this.interactablesContainer.add(sprite);

      let coverBadge: Phaser.GameObjects.Text | undefined;
      if (
        def &&
        def.coverLevel !== 'none' &&
        (inter.usesRemaining > 0 || def.keepCoverWhenDepleted === true)
      ) {
        coverBadge = this.add
          .text(center.x + 15, center.y - 16, def.coverLevel === 'full' ? '■' : '◐', {
            fontFamily: 'system-ui, sans-serif',
            fontSize: '10px',
            color: def.coverLevel === 'full' ? '#f87171' : '#fbbf24',
          })
          .setOrigin(0.5, 0.5);
        this.interactablesContainer.add(coverBadge);
      }

      this.interactableNodes.set(inter.instanceId, { sprite, coverBadge });
    }

    // 3. Bohater oraz wrogowie/bossowie jako EntitySpriteRig (K-1: bez intentBadge; K-3: sztywne kotwice)
    for (const ent of snap.entities.values()) {
      if (!ent.alive) continue;
      const rig = this.createEntityRig(ent, registries);
      this.entityRigs.set(ent.entityId, rig);
    }
  }

  private createEntityRig(
    ent: VisualEntitySnapshot,
    registries: GameRegistries,
  ): EntitySpriteRig {
    const center = this.tileToWorldCenter(ent.pos);
    const isBoss = ent.definitionKind === 'boss';
    const root = this.add.container(center.x, center.y).setScale(1);

    const turnRing = this.add
      .circle(0, 0, isBoss ? 27 : 21, 0x000000, 0)
      .setStrokeStyle(2.5, 0xf87171, 0)
      .setVisible(false);
    root.add(turnRing);

    const texKey = getVisualTextureKey(ent.definitionId);
    const spriteSize = ent.isHero ? TILE_SIZE : isBoss ? TILE_SIZE + 12 : TILE_SIZE + 4;
    const bodySprite = this.add
      .image(0, 0, this.textures.exists(texKey) ? texKey : FALLBACK_ENTITY_KEY)
      .setDisplaySize(spriteSize, spriteSize)
      .setFlipX(ent.facing === 'E');
    root.add(bodySprite);

    const barW = TILE_SIZE - 10;
    const barY = ent.isHero ? -24 : isBoss ? -30 : -26;
    const hpColor = ent.isHero ? 0x22c55e : isBoss ? 0xfacc15 : 0xef4444;
    const hpBg = this.add.rectangle(0, barY, barW, 5, 0x0f172a);
    const ratio = Math.max(0, Math.min(1, ent.currentHp / Math.max(1, ent.maxHp)));
    const initialW = ratio <= 0 ? 0 : Math.max(2, barW * ratio);
    const hpFg = this.add.rectangle(-barW / 2, barY, barW, 5, hpColor).setOrigin(0, 0.5);
    hpFg.displayWidth = initialW;
    root.add([hpBg, hpFg]);

    let shieldIcon: Phaser.GameObjects.Text | undefined;
    if (ent.isHero) {
      shieldIcon = this.add
        .text(14, -16, '🛡', { fontSize: '12px' })
        .setOrigin(0.5, 0.5)
        .setVisible(ent.defending);
      root.add(shieldIcon);
    }

    let phaseBadge: Phaser.GameObjects.Text | undefined;
    if (isBoss) {
      phaseBadge = this.add
        .text(-16, barY - 6, `F${(ent.bossPhaseIndex ?? 0) + 1}`, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#fde047',
          backgroundColor: '#451a03',
          padding: { x: 2, y: 0 },
        })
        .setOrigin(0, 1);
      root.add(phaseBadge);
    }

    const statusY = isBoss ? 28 : 24;
    const statusDotsContainer = this.add.container(0, statusY);
    root.add(statusDotsContainer);
    this.syncStatusDots(statusDotsContainer, ent.statuses, registries);

    this.entitiesContainer.add(root);

    return {
      entityId: ent.entityId,
      isHero: ent.isHero,
      isBoss,
      root,
      turnRing,
      bodySprite,
      hpBg,
      hpFg,
      barW,
      barY,
      shieldIcon,
      phaseBadge,
      statusDotsContainer,
    };
  }

  private syncStatusDots(
    container: Phaser.GameObjects.Container,
    statuses: readonly StatusInstance[],
    registries: GameRegistries,
  ): void {
    container.removeAll(true);
    const count = Math.min(4, statuses.length);
    for (let i = 0; i < count; i += 1) {
      const st = statuses[i];
      const stDef = st ? registries.statuses.tryGet(st.statusId) : undefined;
      const color = stDef
        ? Number.parseInt(stDef.color.replace('#', ''), 16) || 0xc084fc
        : 0xc084fc;
      const dot = this.add.circle(-12 + i * 7, 0, 3, color);
      container.add(dot);
    }
  }

  private updateEntityHpBar(
    entityId: EntityInstanceId,
    currentHp: number,
    maxHpOverride?: number,
    animate = false,
  ): void {
    const rig = this.entityRigs.get(entityId);
    if (!rig || !rig.hpFg.scene) return;

    const snap = this.playbackQueue.getCurrentSnapshot() ?? this.visualSnapshot;
    const ent = snap?.entities.get(entityId);
    const maxHp = Math.max(1, maxHpOverride ?? ent?.maxHp ?? 1);
    const ratio = Math.max(0, Math.min(1, currentHp / maxHp));
    const targetW = ratio <= 0 ? 0 : Math.max(2, rig.barW * ratio);

    this.tweens.killTweensOf(rig.hpFg);
    if (animate) {
      const duration = this.playbackQueue.getSpeedMultiplier() === 2 ? 95 : 180;
      this.tweens.add({
        targets: rig.hpFg,
        displayWidth: targetW,
        duration,
        ease: 'Cubic.Out',
      });
    } else {
      rig.hpFg.displayWidth = targetW;
    }
  }

  private renderSnapshotState(snap: VisualBoardSnapshot): void {
    this.visualSnapshot = snap;
    const runtime = getSceneRuntime(this);
    const registries = runtime.getRegistries();
    const tileTable = compileTerrainTable(runtime.getBalance().terrain);

    // 1. Odśwież kafelki po ewentualnym TileChanged
    for (let y = 0; y < snap.grid.height; y += 1) {
      for (let x = 0; x < snap.grid.width; x += 1) {
        const tileKind = getTile(snap.grid, x, y);
        if (!tileKind) continue;
        const key = `${x},${y}`;
        const sprite = this.tileSprites.get(key);
        const texKey = getTileTextureKey(tileKind);
        if (sprite && sprite.texture.key !== texKey) {
          sprite.setTexture(texKey);
          const oldBadge = this.tileCoverBadges.get(key);
          if (oldBadge) {
            oldBadge.destroy();
            this.tileCoverBadges.delete(key);
          }
          const cover = getTileProperties(tileKind, tileTable).coverLevel;
          if (
            cover === 'half' ||
            (cover === 'full' && x > 0 && y > 0 && x < snap.grid.width - 1 && y < snap.grid.height - 1)
          ) {
            const px = this.gridOrigin.x + x * TILE_SIZE;
            const py = this.gridOrigin.y + y * TILE_SIZE;
            const badge = this.add
              .text(px + TILE_SIZE - 5, py + 4, cover === 'full' ? '■' : '◐', {
                fontFamily: 'system-ui, sans-serif',
                fontSize: '10px',
                color: cover === 'full' ? '#f87171' : '#fbbf24',
              })
              .setOrigin(1, 0);
            this.tileContainer.add(badge);
            this.tileCoverBadges.set(key, badge);
          }
        }
      }
    }

    // 2. Odśwież obiekty interaktywne po InteractableHarvested
    const activeInterIds = new Set(snap.interactables.map((i) => i.instanceId));
    for (const [id, node] of [...this.interactableNodes.entries()]) {
      if (!activeInterIds.has(id)) {
        node.sprite.destroy();
        node.coverBadge?.destroy();
        this.interactableNodes.delete(id);
      }
    }
    for (const inter of snap.interactables) {
      const node = this.interactableNodes.get(inter.instanceId);
      if (node) {
        const def = registries.interactables.tryGet(inter.interactableId);
        const depletedKey = getDepletedVisualTextureKey(inter.interactableId);
        const hasDepletedTex = this.textures.exists(depletedKey);
        if (inter.usesRemaining <= 0) {
          if (hasDepletedTex && node.sprite.texture.key !== depletedKey) {
            node.sprite.setTexture(depletedKey);
          }
          node.sprite.setAlpha(hasDepletedTex ? 1 : 0.45);
          if (node.coverBadge) {
            node.coverBadge.setVisible(def?.keepCoverWhenDepleted === true);
          }
        } else {
          const baseKey = getVisualTextureKey(inter.interactableId);
          if (this.textures.exists(baseKey) && node.sprite.texture.key !== baseKey) {
            node.sprite.setTexture(baseKey);
          }
          node.sprite.setAlpha(1);
          node.coverBadge?.setVisible(true);
        }
      }
    }

    // 3. Odśwież jednostki (przyzwania, zgony, postawa obronna, faza bossa, statusy)
    for (const ent of snap.entities.values()) {
      const existingRig = this.entityRigs.get(ent.entityId);
      if (!ent.alive) {
        if (existingRig) {
          this.tweens.killTweensOf(existingRig.hpFg);
          existingRig.root.destroy();
          this.entityRigs.delete(ent.entityId);
        }
        continue;
      }

      if (!existingRig) {
        const created = this.createEntityRig(ent, registries);
        this.entityRigs.set(ent.entityId, created);
      } else {
        existingRig.shieldIcon?.setVisible(ent.defending);
        if (existingRig.phaseBadge && ent.bossPhaseIndex !== undefined) {
          existingRig.phaseBadge.setText(`F${ent.bossPhaseIndex + 1}`);
        }
        this.syncStatusDots(existingRig.statusDotsContainer, ent.statuses, registries);
      }
    }

    this.renderHighlights();
  }

  private renderHighlights(): void {
    const runtime = getSceneRuntime(this);
    const dream = runtime.getState().activeDream;
    const arena = dream?.activeArenaState;
    const hero = dream?.hero;
    const registries = runtime.getRegistries();
    const activeSnap = this.playbackQueue?.isPlaying()
      ? this.playbackQueue.getCurrentSnapshot()
      : this.visualSnapshot;

    this.highlightGfx.clear();
    if (!activeSnap) {
      this.currentReachableMap = new Map();
      return;
    }

    const isPlaying = this.playbackQueue?.isPlaying() ?? false;

    // 1. Strefy zasięgu ruchu gracza (ukryte podczas odtwarzania animacji)
    if (!isPlaying && arena && hero) {
      const isCleared = arena.activePhase === 'arena_cleared';
      if (
        this.targetingMode.kind === 'default' &&
        ((!isCleared && arena.activePhase === 'player_turn') || isCleared)
      ) {
        this.currentReachableMap = computeHeroReachableMoveMap(arena, hero, registries);
        renderMovementZones(this.highlightGfx, this.currentReachableMap, TILE_SIZE, this.gridOrigin);
      } else {
        this.currentReachableMap = new Map();
      }
    } else {
      this.currentReachableMap = new Map();
    }

    // 2. Pulsujące strefy telegrafowane (ze snapshota wizualnego)
    if (activeSnap.activeTelegraphs.length > 0) {
      for (const tele of activeSnap.activeTelegraphs) {
        const { fill, stroke } = getTelegraphPalette(tele.damageType);
        this.highlightGfx.fillStyle(fill, 0.3);
        this.highlightGfx.lineStyle(2, stroke, 0.9);
        for (const t of tele.tiles) {
          const rx = this.gridOrigin.x + t.x * TILE_SIZE + 3;
          const ry = this.gridOrigin.y + t.y * TILE_SIZE + 3;
          this.highlightGfx.fillRect(rx, ry, TILE_SIZE - 6, TILE_SIZE - 6);
          this.highlightGfx.strokeRect(rx, ry, TILE_SIZE - 6, TILE_SIZE - 6);
        }
      }
    }

    // 3. Podgląd AoE zdolności pod kursorem (ukryty podczas odtwarzania animacji)
    if (!isPlaying && arena && this.targetingMode.kind === 'ability' && this.hoveredTile) {
      const tileTable = compileTerrainTable(runtime.getBalance().terrain);
      const abDef = registries.abilities.tryGet(this.targetingMode.abilityId);
      if (abDef) {
        let pattern: TargetPattern = { shape: 'single' };
        if (abDef.targeting.kind === 'aoe_radius') {
          pattern = { shape: 'circle_manhattan', radius: abDef.targeting.radius, includeOrigin: true };
        } else if (abDef.targeting.kind === 'line') {
          pattern = { shape: 'line', length: abDef.targeting.range, stopAtWall: abDef.targeting.stopAtWall };
        } else if (abDef.targeting.kind === 'cone') {
          pattern = { shape: 'cone', length: abDef.targeting.range, spread: abDef.targeting.spread };
        }
        const originTarget = abDef.targeting.kind === 'self' ? arena.heroPos : this.hoveredTile;
        const aoeTiles = getTilesInPattern(
          arena.grid,
          arena.heroPos,
          originTarget,
          pattern,
          undefined,
          tileTable,
        );

        this.highlightGfx.fillStyle(0xa855f7, 0.3);
        this.highlightGfx.lineStyle(2, 0xd8b4fe, 0.9);
        for (const t of aoeTiles) {
          const rx = this.gridOrigin.x + t.x * TILE_SIZE + 2;
          const ry = this.gridOrigin.y + t.y * TILE_SIZE + 2;
          this.highlightGfx.fillRect(rx, ry, TILE_SIZE - 4, TILE_SIZE - 4);
          this.highlightGfx.strokeRect(rx, ry, TILE_SIZE - 4, TILE_SIZE - 4);
        }
      }
    }
  }

  private updateHoverAndCoverOverlay(): void {
    const runtime = getSceneRuntime(this);

    if (this.playbackQueue?.isPlaying()) {
      this.hoverSprite.setVisible(false);
      renderCoverAndSightlines(this.sightlineGfx, this.hitBadge, null, TILE_SIZE, this.gridOrigin);
      runtime.bus.emit('arena:tile_hovered', {
        pos: null,
        coverReport: null,
        hoveredEnemyId: null,
        hoveredInteractableId: null,
        movePreview: null,
      });
      return;
    }

    const dream = runtime.getState().activeDream;
    const arena: ArenaRuntimeState | null | undefined = dream?.activeArenaState;
    const hero = dream?.hero;
    const registries = runtime.getRegistries();

    if (!arena || !hero || !this.hoveredTile) {
      this.hoverSprite.setVisible(false);
      renderCoverAndSightlines(this.sightlineGfx, this.hitBadge, null, TILE_SIZE, this.gridOrigin);
      runtime.bus.emit('arena:tile_hovered', {
        pos: null,
        coverReport: null,
        hoveredEnemyId: null,
        hoveredInteractableId: null,
        movePreview: null,
      });
      return;
    }

    const hoverPos = this.hoveredTile;
    this.hoverSprite
      .setPosition(
        this.gridOrigin.x + hoverPos.x * TILE_SIZE,
        this.gridOrigin.y + hoverPos.y * TILE_SIZE,
      )
      .setVisible(true);

    const hoveredEnemy = arena.enemies.find(
      (e) => e.currentHp > 0 && posEquals(e.pos, hoverPos),
    );
    const hoveredInter = arena.interactables.find(
      (i) => i.usesRemaining > 0 && posEquals(i.pos, hoverPos),
    );

    const balance = runtime.getBalance();
    const tileTable = compileTerrainTable(balance.terrain);
    const buildHoverCoverView = (excludeUnitKeys: ReadonlySet<string>): CoverGridView => {
      const interactableCovers = new Map<string, CoverLevel>();
      for (const inter of arena.interactables) {
        const def = registries.interactables.tryGet(inter.interactableId);
        if (
          def &&
          def.coverLevel !== 'none' &&
          (inter.usesRemaining > 0 || def.keepCoverWhenDepleted === true)
        ) {
          interactableCovers.set(posKey(inter.pos), def.coverLevel);
        }
      }
      const unitPositions = new Set<string>([posKey(arena.heroPos)]);
      for (const enemy of arena.enemies) {
        if (enemy.currentHp > 0) {
          unitPositions.add(posKey(enemy.pos));
        }
      }
      return createGridCoverView(arena.grid, {
        interactableCovers,
        unitPositions,
        excludeUnitKeys,
        tileTable,
        unitProvidesCover: balance.combat.coverLos.unitProvidesCover,
      });
    };

    let report: VisibilityCoverReport | null = null;
    if (hoveredEnemy && (this.targetingMode.kind === 'default' || this.targetingMode.kind === 'attack')) {
      const slot =
        this.targetingMode.kind === 'attack'
          ? this.targetingMode.slot
          : hero.loadout.activeWeaponSlot;
      const weaponInst =
        this.targetingMode.kind === 'attack'
          ? getWeaponInSlot(hero, slot)
          : getActiveWeapon(hero);
      const weaponDef = getWeaponDefinitionOrUnarmed(weaponInst, registries);
      const enemyStats = calculateEnemyCombatStats(hoveredEnemy, registries);
      const board = buildCombatBoardView(arena, hero, registries);
      const providers = collectHeroHookProviders(hero, registries, {
        attackingWeapon: weaponInst,
        includeShield: isShieldActive(hero, registries),
      });

      const draft = createDefaultAttackDraft({
        ignoresHalfCover: weaponDef.ignoresHalfCover ?? false,
        ignoresUnitCover: weaponDef.ignoresUnitCover ?? false,
        bypassCoverCheck: weaponDef.bypassCoverCheck ?? false,
      });
      runBeforeAttackHooks(
        providers,
        {
          attacker: board.hero,
          target: enemyToActorSnapshot(hoveredEnemy, registries),
          weapon: weaponInst ?? undefined,
          weaponDef,
          board,
          rng: new SeededRng(1),
        },
        draft,
      );

      const coverView = buildHoverCoverView(
        new Set([posKey(arena.heroPos), posKey(hoveredEnemy.pos)]),
      );
      report = evaluateVisibilityAndCover(
        coverView,
        arena.heroPos,
        hoveredEnemy.pos,
        {
          minRange: weaponDef.minRange,
          maxRange: weaponDef.maxRange,
          requiresLineOfSight: weaponDef.requiresLineOfSight,
          baseAccuracy: weaponDef.baseAccuracy ?? balance.combat.coverLos.defaultWeaponAccuracy,
          bonusAccuracy: draft.bonusAccuracy,
          defenderEvasion: enemyStats.derived.evasionChance,
          optimalRange:
            weaponDef.optimalRange !== undefined
              ? weaponDef.optimalRange + draft.optimalRangeBonus
              : undefined,
          rangeFalloffPerTile:
            weaponDef.rangeFalloffPerTile ?? balance.combat.coverLos.defaultRangeFalloffPerTile,
          ignoresHalfCover: draft.ignoresHalfCover,
          ignoresUnitCover: draft.ignoresUnitCover,
          coverPenaltyMultiplier: draft.coverPenaltyMultiplier,
          bypassCoverCheck: draft.bypassCoverCheck,
          unavoidable: draft.unavoidable,
          tileTable,
        },
        balance.combat,
      );
    } else if (hoveredEnemy && this.targetingMode.kind === 'ability') {
      const abDef = registries.abilities.tryGet(this.targetingMode.abilityId);
      if (abDef) {
        const enemyStats = calculateEnemyCombatStats(hoveredEnemy, registries);
        const coverView = buildHoverCoverView(
          new Set([posKey(arena.heroPos), posKey(hoveredEnemy.pos)]),
        );
        if (abDef.targeting.kind === 'single_enemy') {
          report = evaluateVisibilityAndCover(
            coverView,
            arena.heroPos,
            hoveredEnemy.pos,
            {
              minRange: abDef.targeting.minRange,
              maxRange: abDef.targeting.maxRange,
              requiresLineOfSight: abDef.targeting.requiresLos,
              baseAccuracy: abDef.baseAccuracy ?? balance.combat.coverLos.defaultAbilityAccuracy,
              defenderEvasion: enemyStats.derived.evasionChance,
              optimalRange: abDef.optimalRange,
              rangeFalloffPerTile:
                abDef.rangeFalloffPerTile ?? balance.combat.coverLos.defaultRangeFalloffPerTile,
              ignoresHalfCover: abDef.ignoresHalfCover ?? false,
              ignoresUnitCover: abDef.ignoresUnitCover ?? false,
              bypassCoverCheck: abDef.bypassCoverCheck ?? false,
              unavoidable: abDef.unavoidable ?? false,
              tileTable,
            },
            balance.combat,
          );
        } else if (
          abDef.unavoidable !== true &&
          (abDef.targeting.kind === 'line' ||
            abDef.targeting.kind === 'aoe_radius' ||
            abDef.targeting.kind === 'cone')
        ) {
          const pattern: TargetPattern =
            abDef.targeting.kind === 'line'
              ? { shape: 'line', length: abDef.targeting.range, stopAtWall: abDef.targeting.stopAtWall }
              : abDef.targeting.kind === 'cone'
                ? { shape: 'cone', length: abDef.targeting.range, spread: abDef.targeting.spread }
                : { shape: 'circle_manhattan', radius: abDef.targeting.radius, includeOrigin: true };
          const affected = getTilesInPattern(
            arena.grid,
            arena.heroPos,
            hoverPos,
            pattern,
            undefined,
            tileTable,
          );
          if (affected.some((t) => posEquals(t, hoveredEnemy.pos))) {
            const maxR =
              abDef.targeting.kind === 'aoe_radius'
                ? abDef.targeting.maxRange + abDef.targeting.radius
                : abDef.targeting.range;
            report = evaluateVisibilityAndCover(
              coverView,
              arena.heroPos,
              hoveredEnemy.pos,
              {
                minRange: 0,
                maxRange: maxR,
                requiresLineOfSight: false,
                baseAccuracy: abDef.baseAccuracy ?? balance.combat.coverLos.defaultAbilityAccuracy,
                defenderEvasion: enemyStats.derived.evasionChance,
                optimalRange: abDef.optimalRange,
                rangeFalloffPerTile:
                  abDef.rangeFalloffPerTile ?? balance.combat.coverLos.defaultRangeFalloffPerTile,
                ignoresHalfCover: abDef.ignoresHalfCover ?? false,
                ignoresUnitCover: abDef.ignoresUnitCover ?? false,
                bypassCoverCheck: abDef.bypassCoverCheck ?? false,
                unavoidable: false,
                tileTable,
              },
              balance.combat,
            );
          }
        }
      }
    }

    if (this.targetingMode.kind === 'ability') {
      this.renderHighlights();
    }

    let movePreview: MoveHoverPreview | null = null;
    const reachableEntry =
      report === null && this.targetingMode.kind === 'default' && !hoveredEnemy
        ? this.currentReachableMap.get(posKey(hoverPos))
        : undefined;

    if (report !== null) {
      renderCoverAndSightlines(this.sightlineGfx, this.hitBadge, report, TILE_SIZE, this.gridOrigin);
    } else if (reachableEntry) {
      const isCleared = arena.activePhase === 'arena_cleared';
      movePreview = {
        reachable: true,
        pathCost: reachableEntry.node.cost,
        apCost: reachableEntry.apCost,
        remainingMpAfter: reachableEntry.nextMpBank,
        freeExploration: isCleared,
      };
      renderMovePathPreview(
        this.sightlineGfx,
        this.hitBadge,
        arena.heroPos,
        reachableEntry,
        isCleared,
        arena.heroRemainingAp,
        TILE_SIZE,
        this.gridOrigin,
      );
    } else {
      renderCoverAndSightlines(this.sightlineGfx, this.hitBadge, null, TILE_SIZE, this.gridOrigin);
    }

    runtime.bus.emit('arena:tile_hovered', {
      pos: hoverPos,
      coverReport: report,
      hoveredEnemyId: hoveredEnemy ? hoveredEnemy.entityId : null,
      hoveredInteractableId: hoveredInter ? hoveredInter.instanceId : null,
      movePreview,
    });
  }
}
