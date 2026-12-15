import type Phaser from 'phaser';
import type { GamePhase } from '../../core/shared/types';
import type { GameRuntime } from '../../runtime';
import { phaseToSceneKey, SCENE_KEYS, type ActiveSceneKey } from './sceneRouting';

export const RUNTIME_REGISTRY_KEY = 'gameRuntime';

const MANAGED_SCENE_KEYS: readonly string[] = [
  SCENE_KEYS.boot,
  SCENE_KEYS.bookshop,
  SCENE_KEYS.dreamMap,
  SCENE_KEYS.arena,
];

/**
 * Zapisuje referencję do GameRuntime w rejestrze instancji Phaser.Game (wywoływane w preBoot).
 */
export function attachRuntimeToGame(game: Phaser.Game, runtime: GameRuntime): void {
  game.registry.set(RUNTIME_REGISTRY_KEY, runtime);
}

/**
 * Pobiera GameRuntime powiązany ze sceną Phaser 3.
 */
export function getSceneRuntime(scene: Phaser.Scene): GameRuntime {
  const runtime = scene.game.registry.get(RUNTIME_REGISTRY_KEY) as GameRuntime | undefined;
  if (!runtime) {
    throw new Error('GameRuntime nie został zainicjalizowany w game.registry.');
  }
  return runtime;
}

/**
 * Przełącza aktywną scenę Phaser na docelową dla danej fazy gry, zatrzymując pozostałe sceny.
 */
export function switchSceneForPhase(
  sceneManager: Phaser.Scenes.SceneManager,
  phase: GamePhase,
): ActiveSceneKey {
  const targetKey = phaseToSceneKey(phase);

  for (const key of MANAGED_SCENE_KEYS) {
    if (key !== targetKey && sceneManager.isActive(key)) {
      sceneManager.stop(key);
    }
  }

  if (!sceneManager.isActive(targetKey)) {
    sceneManager.start(targetKey);
  }
  return targetKey;
}
