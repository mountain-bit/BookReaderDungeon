import type { SaveGameState } from '../../game/core/shared/types';

export interface UiPanel {
  readonly element: HTMLElement;
  render(state: SaveGameState): void;
  destroy(): void;
}
