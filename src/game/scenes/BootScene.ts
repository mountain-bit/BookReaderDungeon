import Phaser from 'phaser';
import { getSceneRuntime, switchSceneForPhase } from './helpers/runtimeBridge';
import { SCENE_KEYS } from './helpers/sceneRouting';
import { generateAllTextures, regenerateVisualTextures } from './helpers/textureGenerator';

export { TILE_SIZE } from './helpers/textureGenerator';

export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENE_KEYS.boot);
  }

  create(): void {
    const runtime = getSceneRuntime(this);
    generateAllTextures(this, runtime.getRegistries());

    let sawHeroDefeated = false;
    let isPlaybackPlaying = false;
    let deferredSummaryScene = false;

    const unsubscribeDomain = runtime.bus.on('domain:event', (evt) => {
      if (evt.type === 'HeroDefeated') {
        sawHeroDefeated = true;
      }
    });

    const unsubscribePlayback = runtime.bus.on('arena:playback_state', (payload) => {
      isPlaybackPlaying = payload.playing;
      if (!payload.playing && deferredSummaryScene) {
        deferredSummaryScene = false;
        sawHeroDefeated = false;
        switchSceneForPhase(this.game.scene, 'dream_summary');
      }
    });

    const unsubscribeState = runtime.bus.on('state:changed', (state) => {
      if (state.phase !== 'dream_summary') {
        sawHeroDefeated = false;
        deferredSummaryScene = false;
      }
    });

    const unsubscribePhase = runtime.bus.on('phase:changed', ({ prev, next }) => {
      if (prev === 'dream_arena' && next === 'dream_summary' && sawHeroDefeated) {
        deferredSummaryScene = true;
        queueMicrotask(() => {
          if (deferredSummaryScene && !isPlaybackPlaying) {
            deferredSummaryScene = false;
            sawHeroDefeated = false;
            switchSceneForPhase(this.game.scene, 'dream_summary');
          }
        });
        return;
      }

      sawHeroDefeated = false;
      deferredSummaryScene = false;
      switchSceneForPhase(this.game.scene, next);
    });

    const unsubscribeContent = runtime.bus.on('content:reloaded', (evt) => {
      const targetScene = this.game.scene.getScenes(true)[0] ?? this;
      regenerateVisualTextures(targetScene, evt.registries, evt.invalidatedVisualIds);
    });

    this.game.events.once(Phaser.Core.Events.DESTROY, () => {
      unsubscribeDomain();
      unsubscribePlayback();
      unsubscribeState();
      unsubscribePhase();
      unsubscribeContent();
    });

    switchSceneForPhase(this.game.scene, runtime.getState().phase);
  }
}
