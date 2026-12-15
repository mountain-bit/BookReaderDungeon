import Phaser from 'phaser';
import type { GridPos } from '../../core/grid';
import type { EntityInstanceId, SaveGameState } from '../../core/shared/types';
import type {
  ArenaPlaybackStatePayload,
  PlaybackSpeedMultiplier,
  TypedEventBus,
} from '../../events';
import {
  playAbilityStep,
  playAttackStep,
  playBossPhase,
  playCounterAttack,
  playDefeatStep,
  playDefendStep,
  playHarvestStep,
  playHeroDefeatedStep,
  playMoveStep,
  playSimpleEventStep,
  playStatusTick,
  playSummonStep,
  playTelegraphDetonate,
  playTelegraphMark,
  playTurnBanner,
  setActiveActorHighlight,
  type EntitySpriteRig,
  type VfxContext,
} from './arenaVfx';
import type { PlaybackStep } from './combatPlaybackPlan';
import {
  applyEventToVisualSnapshot,
  cloneVisualBoardSnapshot,
  toVisualVitalsPayload,
  type VisualBoardSnapshot,
} from './visualBoardState';

export interface PlaybackQueueCallbacks {
  getRig(entityId: EntityInstanceId): EntitySpriteRig | undefined;
  getAllRigs(): Iterable<EntitySpriteRig>;
  tileToWorldCenter(pos: GridPos): { x: number; y: number };
  tilePointToWorld(pt: { readonly x: number; readonly y: number }): { x: number; y: number };
  readonly tileSize: number;
  renderSnapshotState(snap: VisualBoardSnapshot): void;
  updateEntityHpBar(
    entityId: EntityInstanceId,
    currentHp: number,
    maxHp?: number,
    animate?: boolean,
  ): void;
  panCameraTo(x: number, y: number): void;
  onComplete(finalState: SaveGameState): void;
}

interface PendingTimerHandle {
  readonly timer: Phaser.Time.TimerEvent;
  readonly resolve: () => void;
}

interface PendingTweenHandle {
  readonly tween: Phaser.Tweens.Tween;
  readonly resolve: () => void;
}

/**
 * Sekwencer animacji bojowych dla `ArenaScene`.
 * Wykonuje `PlaybackStep[]` sekwencyjnie, synchronizuje `VisualBoardSnapshot` i HUD,
 * wspiera zmianę prędkości `1x / 2x` w locie, bezpieczne `skip()` oraz `destroy()`.
 */
export class CombatPlaybackQueue {
  private readonly scene: Phaser.Scene;
  private readonly bus: TypedEventBus;
  private readonly vfxLayer: Phaser.GameObjects.Container;
  private readonly bannerLayer: Phaser.GameObjects.Container;
  private readonly callbacks: PlaybackQueueCallbacks;

  private speedMultiplier: PlaybackSpeedMultiplier = 1;
  private playing = false;
  private cancelled = false;
  private destroyed = false;
  private activeRunId = 0;

  private snapshot: VisualBoardSnapshot | null = null;
  private finalState: SaveGameState | null = null;
  private currentPlaybackState: ArenaPlaybackStatePayload = {
    playing: false,
    phaseBanner: null,
    activeActorId: null,
    activeActorName: null,
    isEnemyTurn: false,
    speedMultiplier: 1,
    pendingDefeatTransition: false,
  };

  private readonly activeTimers = new Set<PendingTimerHandle>();
  private readonly activeTweens = new Set<PendingTweenHandle>();
  private readonly trackedVfx = new Set<Phaser.GameObjects.GameObject>();

  constructor(params: {
    readonly scene: Phaser.Scene;
    readonly bus: TypedEventBus;
    readonly vfxLayer: Phaser.GameObjects.Container;
    readonly bannerLayer: Phaser.GameObjects.Container;
    readonly callbacks: PlaybackQueueCallbacks;
  }) {
    this.scene = params.scene;
    this.bus = params.bus;
    this.vfxLayer = params.vfxLayer;
    this.bannerLayer = params.bannerLayer;
    this.callbacks = params.callbacks;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getSpeedMultiplier(): PlaybackSpeedMultiplier {
    return this.speedMultiplier;
  }

  getCurrentSnapshot(): VisualBoardSnapshot | null {
    return this.snapshot;
  }

  setSpeedMultiplier(speed: PlaybackSpeedMultiplier): void {
    if (this.speedMultiplier === speed) return;
    this.speedMultiplier = speed;
    this.currentPlaybackState = {
      ...this.currentPlaybackState,
      speedMultiplier: speed,
    };
    if (this.playing) {
      this.bus.emit('arena:playback_state', this.currentPlaybackState);
    }
  }

  toggleSpeedMultiplier(): void {
    this.setSpeedMultiplier(this.speedMultiplier === 1 ? 2 : 1);
  }

  start(
    steps: readonly PlaybackStep[],
    initialSnapshot: VisualBoardSnapshot,
    finalState: SaveGameState,
    pendingDefeatTransition: boolean,
  ): void {
    if (this.destroyed) return;

    if (this.playing) {
      this.activeRunId += 1;
      this.cancelled = true;
      this.cancelAllActiveAnimations();
    }

    this.activeRunId += 1;
    const runId = this.activeRunId;

    this.playing = true;
    this.cancelled = false;
    this.snapshot = cloneVisualBoardSnapshot(initialSnapshot);
    this.finalState = finalState;

    // Emitujemy playing: true synchronicznie (krytyczne dla R-2 w BootScene!)
    this.emitPlaybackState({
      playing: true,
      phaseBanner: null,
      activeActorId: null,
      activeActorName: null,
      isEnemyTurn: false,
      speedMultiplier: this.speedMultiplier,
      pendingDefeatTransition,
    });
    this.bus.emit('arena:visual_vitals', toVisualVitalsPayload(this.snapshot));

    void this.runSequence(runId, steps);
  }

  skip(): void {
    if (this.destroyed || !this.playing || !this.finalState) return;

    const finalState = this.finalState;
    this.activeRunId += 1;
    this.playing = false;
    this.cancelled = true;
    this.snapshot = null;
    this.finalState = null;

    this.cancelAllActiveAnimations();
    setActiveActorHighlight(this.createVfxContext(this.activeRunId), null, this.callbacks.getAllRigs());
    this.callbacks.onComplete(finalState);

    this.emitPlaybackState({
      playing: false,
      phaseBanner: null,
      activeActorId: null,
      activeActorName: null,
      isEnemyTurn: false,
      speedMultiplier: this.speedMultiplier,
      pendingDefeatTransition: false,
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.activeRunId += 1;
    this.playing = false;
    this.cancelled = true;
    this.snapshot = null;
    this.finalState = null;
    this.cancelAllActiveAnimations();
  }

  private isRunAborted(runId: number): boolean {
    return this.destroyed || this.cancelled || runId !== this.activeRunId;
  }

  private emitPlaybackState(payload: ArenaPlaybackStatePayload): void {
    this.currentPlaybackState = payload;
    this.bus.emit('arena:playback_state', payload);
  }

  private createVfxContext(runId: number): VfxContext {
    const queue = this;
    return {
      scene: this.scene,
      vfxLayer: this.vfxLayer,
      bannerLayer: this.bannerLayer,
      getRig: (id) => this.callbacks.getRig(id),
      tileToWorldCenter: (pos) => this.callbacks.tileToWorldCenter(pos),
      tilePointToWorld: (pt) => this.callbacks.tilePointToWorld(pt),
      tileSize: this.callbacks.tileSize,
      wait: (ms) => this.waitScaled(runId, ms),
      tweenAsync: (config) => this.tweenScaled(runId, config),
      trackVfx: <T extends Phaser.GameObjects.GameObject>(obj: T): T => {
        this.trackedVfx.add(obj);
        obj.once(Phaser.GameObjects.Events.DESTROY, () => {
          this.trackedVfx.delete(obj);
        });
        return obj;
      },
      panCameraTo: (x, y) => this.callbacks.panCameraTo(x, y),
      updateEntityHpBar: (id, hp, maxHp, animate) =>
        this.callbacks.updateEntityHpBar(id, hp, maxHp, animate),
      get durationScale(): number {
        return queue.speedMultiplier === 2 ? 0.5 : 1;
      },
      isCancelled: () => this.isRunAborted(runId),
    };
  }

  private waitScaled(runId: number, ms: number): Promise<void> {
    if (this.isRunAborted(runId) || ms <= 0) {
      return Promise.resolve();
    }
    const duration = Math.max(10, Math.round(ms * (this.speedMultiplier === 2 ? 0.5 : 1)));
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.activeTimers.delete(handle);
        resolve();
      };
      const timer = this.scene.time.delayedCall(duration, done);
      const handle: PendingTimerHandle = { timer, resolve: done };
      this.activeTimers.add(handle);
    });
  }

  private tweenScaled(
    runId: number,
    config: Phaser.Types.Tweens.TweenBuilderConfig,
  ): Promise<void> {
    if (this.isRunAborted(runId)) {
      return Promise.resolve();
    }
    const scale = this.speedMultiplier === 2 ? 0.5 : 1;
    const baseDuration = typeof config.duration === 'number' ? config.duration : 200;
    const scaledDuration = Math.max(12, Math.round(baseDuration * scale));
    const userOnComplete = config.onComplete;

    return new Promise<void>((resolve) => {
      let settled = false;
      const done = (tween?: Phaser.Tweens.Tween, targets?: unknown[]) => {
        if (settled) return;
        settled = true;
        this.activeTweens.delete(handle);
        if (userOnComplete && tween) {
          userOnComplete(tween, targets ?? []);
        }
        resolve();
      };

      const tween = this.scene.tweens.add({
        ...config,
        duration: scaledDuration,
        onComplete: (tw, targets) => done(tw, targets as unknown[]),
      });

      const handle: PendingTweenHandle = {
        tween,
        resolve: () => done(),
      };
      this.activeTweens.add(handle);
    });
  }

  private cancelAllActiveAnimations(): void {
    for (const handle of [...this.activeTimers]) {
      handle.timer.remove(false);
      handle.resolve();
    }
    this.activeTimers.clear();

    for (const handle of [...this.activeTweens]) {
      handle.tween.stop();
      handle.resolve();
    }
    this.activeTweens.clear();

    for (const obj of [...this.trackedVfx]) {
      if (obj.scene) {
        obj.destroy();
      }
    }
    this.trackedVfx.clear();

    if (this.vfxLayer.scene) {
      this.vfxLayer.removeAll(true);
    }
    if (this.bannerLayer.scene) {
      this.bannerLayer.removeAll(true);
    }
  }

  private async runSequence(runId: number, steps: readonly PlaybackStep[]): Promise<void> {
    const vfxCtx = this.createVfxContext(runId);

    for (const step of steps) {
      if (this.isRunAborted(runId)) return;
      const snap = this.snapshot;
      if (!snap) break;

      let committed = false;
      const commitStep = (): void => {
        if (committed || this.isRunAborted(runId) || !this.snapshot) return;
        committed = true;

        for (const evt of step.emittedEvents) {
          applyEventToVisualSnapshot(this.snapshot, evt);
        }
        this.callbacks.renderSnapshotState(this.snapshot);
        this.bus.emit('arena:visual_vitals', toVisualVitalsPayload(this.snapshot));
        for (const evt of step.emittedEvents) {
          this.bus.emit('arena:visual_event_played', evt);
        }
      };

      switch (step.kind) {
        case 'enemy_turn_banner': {
          commitStep();
          this.emitPlaybackState({
            ...this.currentPlaybackState,
            phaseBanner: 'TURA PRZECIWNIKÓW',
            activeActorId: null,
            activeActorName: null,
            isEnemyTurn: true,
          });
          await playTurnBanner(vfxCtx, {
            text: 'TURA PRZECIWNIKÓW',
            variant: 'enemy',
          });
          break;
        }

        case 'turn_banner': {
          commitStep();
          const evt = step.event;
          if (evt.isHero) {
            setActiveActorHighlight(vfxCtx, null, this.callbacks.getAllRigs());
            const bannerText = `TURA GRACZA — TURA ${evt.turn}`;
            this.emitPlaybackState({
              ...this.currentPlaybackState,
              phaseBanner: bannerText,
              activeActorId: evt.activeEntityId,
              activeActorName: evt.actorName,
              isEnemyTurn: false,
            });
            await playTurnBanner(vfxCtx, {
              text: bannerText,
              variant: 'player',
            });
          } else {
            setActiveActorHighlight(vfxCtx, evt.activeEntityId, this.callbacks.getAllRigs());
            this.emitPlaybackState({
              ...this.currentPlaybackState,
              phaseBanner: null,
              activeActorId: evt.activeEntityId,
              activeActorName: evt.actorName,
              isEnemyTurn: true,
            });
            await vfxCtx.wait(95);
          }
          break;
        }

        case 'turn_end_pause': {
          commitStep();
          await vfxCtx.wait(step.durationMs);
          break;
        }

        case 'move': {
          await playMoveStep(vfxCtx, step.event);
          commitStep();
          break;
        }

        case 'defend': {
          commitStep();
          await playDefendStep(vfxCtx, step.event);
          break;
        }

        case 'attack': {
          await playAttackStep(vfxCtx, step.event, commitStep);
          commitStep();
          break;
        }

        case 'counter_attack': {
          await playCounterAttack(vfxCtx, step.event, commitStep);
          commitStep();
          break;
        }

        case 'ability': {
          await playAbilityStep(vfxCtx, step, commitStep);
          commitStep();
          break;
        }

        case 'telegraph_mark': {
          commitStep();
          await playTelegraphMark(vfxCtx, step.event);
          break;
        }

        case 'telegraph_detonate': {
          await playTelegraphDetonate(vfxCtx, step, commitStep);
          commitStep();
          break;
        }

        case 'status_tick': {
          await playStatusTick(vfxCtx, step, commitStep);
          commitStep();
          break;
        }

        case 'boss_phase': {
          await playBossPhase(vfxCtx, step, commitStep);
          commitStep();
          break;
        }

        case 'summon': {
          await playSummonStep(vfxCtx, step.event, commitStep);
          commitStep();
          break;
        }

        case 'defeat': {
          await playDefeatStep(vfxCtx, step.event, commitStep);
          commitStep();
          break;
        }

        case 'hero_defeated': {
          await playHeroDefeatedStep(vfxCtx, step.event, commitStep);
          commitStep();
          break;
        }

        case 'harvest': {
          await playHarvestStep(vfxCtx, step, commitStep);
          commitStep();
          break;
        }

        case 'simple_event': {
          await playSimpleEventStep(vfxCtx, step, commitStep);
          commitStep();
          break;
        }
      }
    }

    if (this.isRunAborted(runId)) return;

    const finalState = this.finalState;
    this.playing = false;
    this.snapshot = null;
    this.finalState = null;

    setActiveActorHighlight(vfxCtx, null, this.callbacks.getAllRigs());
    if (finalState) {
      this.callbacks.onComplete(finalState);
    }

    this.emitPlaybackState({
      playing: false,
      phaseBanner: null,
      activeActorId: null,
      activeActorName: null,
      isEnemyTurn: false,
      speedMultiplier: this.speedMultiplier,
      pendingDefeatTransition: false,
    });
  }
}
