import type { GamePhase } from '../../core/shared/types';

export const SCENE_KEYS = {
  boot: 'BootScene',
  bookshop: 'BookshopScene',
  dreamMap: 'DreamMapScene',
  arena: 'ArenaScene',
} as const;

export type ActiveSceneKey = 'BookshopScene' | 'DreamMapScene' | 'ArenaScene';

/**
 * Mapuje 6 faz gry na odpowiednią aktywną scenę Phaser 3 (nakładki UI dla rytuału/podsumowania/NPC pracują nad bazową sceną).
 */
export function phaseToSceneKey(phase: GamePhase): ActiveSceneKey {
  switch (phase) {
    case 'bookshop':
    case 'dream_ritual':
    case 'dream_summary':
      return SCENE_KEYS.bookshop;
    case 'dream_map':
    case 'dream_vendor':
      return SCENE_KEYS.dreamMap;
    case 'dream_arena':
      return SCENE_KEYS.arena;
  }
}
