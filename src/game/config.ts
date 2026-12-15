import Phaser from 'phaser';
import type { GameRuntime } from './runtime';
import { ArenaScene } from './scenes/ArenaScene';
import { BookshopScene } from './scenes/BookshopScene';
import { BootScene } from './scenes/BootScene';
import { DreamMapScene } from './scenes/DreamMapScene';
import { attachRuntimeToGame } from './scenes/helpers/runtimeBridge';

export function createGameConfig(
  parent: string | HTMLElement,
  runtime: GameRuntime,
): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#0f141d',
    pixelArt: false,
    antialias: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: window.innerWidth,
      height: window.innerHeight,
    },
    callbacks: {
      preBoot: (game) => {
        attachRuntimeToGame(game, runtime);
      },
    },
    scene: [BootScene, BookshopScene, DreamMapScene, ArenaScene],
  };
}
