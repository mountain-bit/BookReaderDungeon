import { describe, expect, it } from 'vitest';
import { phaseToSceneKey, SCENE_KEYS } from './sceneRouting';

describe('Trasowanie faz gry na sceny Phaser 3 (sceneRouting)', () => {
  it('mapuje każdą z 6 faz GamePhase na właściwą scenę renderującą', () => {
    expect(phaseToSceneKey('bookshop')).toBe(SCENE_KEYS.bookshop);
    expect(phaseToSceneKey('dream_ritual')).toBe(SCENE_KEYS.bookshop);
    expect(phaseToSceneKey('dream_summary')).toBe(SCENE_KEYS.bookshop);
    expect(phaseToSceneKey('dream_map')).toBe(SCENE_KEYS.dreamMap);
    expect(phaseToSceneKey('dream_vendor')).toBe(SCENE_KEYS.dreamMap);
    expect(phaseToSceneKey('dream_arena')).toBe(SCENE_KEYS.arena);
  });
});
