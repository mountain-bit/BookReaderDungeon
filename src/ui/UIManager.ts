import type { GamePhase, SaveGameState } from '../game/core/shared/types';
import type { GameRuntime } from '../game/runtime';
import { btn, clearChildren, el } from './components/domHelpers';
import { ToastHost } from './components/ToastHost';
import { ArenaPanel } from './panels/ArenaPanel';
import { BookshopPanel } from './panels/BookshopPanel';
import { DreamMapPanel } from './panels/DreamMapPanel';
import { RitualPanel } from './panels/RitualPanel';
import { SummaryPanel } from './panels/SummaryPanel';
import type { UiPanel } from './panels/types';
import { VendorPanel } from './panels/VendorPanel';

const PHASE_TITLES: Readonly<Record<GamePhase, string>> = {
  bookshop: 'Księgarnia',
  dream_ritual: 'Rytuał Snu',
  dream_map: 'Mapa Snu',
  dream_arena: 'Arena Walki',
  dream_vendor: 'Obóz Handlarzy',
  dream_summary: 'Podsumowanie Snu',
};

export class UIManager {
  private readonly root: HTMLElement;
  private readonly runtime: GameRuntime;
  private readonly topbarPhaseEl: HTMLElement;
  private readonly topbarMetaEl: HTMLElement;
  private readonly newGameBtn: HTMLButtonElement;
  private readonly stageEl: HTMLElement;
  private readonly toastHost: ToastHost;
  private readonly unsubscribers: Array<() => void> = [];

  private activePhase: GamePhase | null = null;
  private activePanel: UiPanel | null = null;
  private confirmNewGameTimer: number | null = null;
  private awaitingNewGameConfirm = false;
  private sawHeroDefeated = false;
  private isPlaybackPlaying = false;
  private pendingSummaryState: SaveGameState | null = null;
  private destroyed = false;

  constructor(root: HTMLElement, runtime: GameRuntime) {
    this.root = root;
    this.runtime = runtime;
    clearChildren(this.root);

    this.topbarPhaseEl = el('span', { className: 'ui-phase-pill', text: 'Ładowanie' });
    this.topbarMetaEl = el('span', { className: 'ui-topbar-meta', text: '' });

    const saveBtn = btn(
      'Zapisz',
      () => {
        this.runtime.save();
        this.runtime.bus.emit('toast', { kind: 'success', message: 'Stan gry został zapisany.' });
      },
      { size: 'sm' },
    );

    this.newGameBtn = btn(
      'Nowa Gra',
      () => {
        this.handleNewGameClick();
      },
      { size: 'sm', variant: 'danger' },
    );

    const topbar = el(
      'header',
      { className: 'ui-topbar' },
      el(
        'div',
        { className: 'ui-topbar-left' },
        el('span', { className: 'ui-brand', text: 'GraBookReaders' }),
        this.topbarPhaseEl,
        this.topbarMetaEl,
      ),
      el('div', { className: 'ui-topbar-right' }, saveBtn, this.newGameBtn),
    );

    this.stageEl = el('main', { className: 'ui-stage' });
    this.toastHost = new ToastHost();

    this.root.appendChild(topbar);
    this.root.appendChild(this.stageEl);
    this.root.appendChild(this.toastHost.element);

    this.unsubscribers.push(
      runtime.bus.on('domain:event', (evt) => {
        if (evt.type === 'HeroDefeated') {
          this.sawHeroDefeated = true;
        }
      }),
      runtime.bus.on('arena:playback_state', (payload) => {
        this.isPlaybackPlaying = payload.playing;
        if (!payload.playing && this.pendingSummaryState) {
          const s = this.pendingSummaryState;
          this.pendingSummaryState = null;
          this.sawHeroDefeated = false;
          this.render(s);
        }
      }),
      runtime.bus.on('state:changed', (state) => {
        if (state.phase !== 'dream_summary') {
          this.sawHeroDefeated = false;
          this.pendingSummaryState = null;
          this.render(state);
          return;
        }
        if (this.sawHeroDefeated && this.activePhase === 'dream_arena') {
          this.pendingSummaryState = state;
          queueMicrotask(() => {
            if (!this.destroyed && this.pendingSummaryState && !this.isPlaybackPlaying) {
              const s = this.pendingSummaryState;
              this.pendingSummaryState = null;
              this.sawHeroDefeated = false;
              this.render(s);
            }
          });
          return;
        }
        this.render(state);
      }),
      runtime.bus.on('toast', ({ kind, message }) => {
        this.toastHost.show(kind, message);
      }),
      runtime.bus.on('content:reloaded', () => {
        this.render(this.runtime.getState());
      }),
    );

    this.render(runtime.getState());
  }

  render(state: SaveGameState): void {
    this.topbarPhaseEl.textContent = PHASE_TITLES[state.phase];

    const booksCount = Object.keys(state.booksById).length;
    const dreamEssence =
      state.activeDream !== null ? ` • Esencja: ${state.activeDream.resources.dreamEssence}` : '';
    this.topbarMetaEl.textContent = `Dzień ${state.bookshop.day} • ${state.bookshop.gold}g • Książki: ${booksCount}${dreamEssence}`;

    if (this.activePhase !== state.phase || !this.activePanel) {
      this.activePanel?.destroy();
      this.activePanel = this.createPanelForPhase(state.phase);
      this.activePhase = state.phase;
      this.stageEl.appendChild(this.activePanel.element);
    }

    this.activePanel.render(state);
  }

  destroy(): void {
    this.destroyed = true;
    this.pendingSummaryState = null;
    this.sawHeroDefeated = false;
    this.isPlaybackPlaying = false;
    this.resetNewGameConfirm();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.activePanel?.destroy();
    this.activePanel = null;
    this.activePhase = null;
    this.toastHost.destroy();
    clearChildren(this.root);
  }

  private createPanelForPhase(phase: GamePhase): UiPanel {
    switch (phase) {
      case 'bookshop':
        return new BookshopPanel(this.runtime);
      case 'dream_ritual':
        return new RitualPanel(this.runtime);
      case 'dream_map':
        return new DreamMapPanel(this.runtime);
      case 'dream_arena':
        return new ArenaPanel(this.runtime);
      case 'dream_vendor':
        return new VendorPanel(this.runtime);
      case 'dream_summary':
        return new SummaryPanel(this.runtime);
    }
  }

  private handleNewGameClick(): void {
    if (!this.awaitingNewGameConfirm) {
      this.awaitingNewGameConfirm = true;
      this.newGameBtn.textContent = 'Potwierdź Nową Grę';
      this.confirmNewGameTimer = window.setTimeout(() => {
        this.resetNewGameConfirm();
      }, 3500);
      return;
    }

    this.resetNewGameConfirm();
    this.runtime.newGame();
    this.runtime.bus.emit('toast', {
      kind: 'info',
      message: 'Rozpoczęto nową grę. Powodzenia w księgarni!',
    });
  }

  private resetNewGameConfirm(): void {
    if (this.confirmNewGameTimer !== null) {
      window.clearTimeout(this.confirmNewGameTimer);
      this.confirmNewGameTimer = null;
    }
    this.awaitingNewGameConfirm = false;
    this.newGameBtn.textContent = 'Nowa Gra';
  }
}
