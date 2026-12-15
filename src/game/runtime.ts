import { createGameRegistries } from './content';
import type { GameBalanceConfig } from './core/balance/balanceConfig';
import type { SaveLoadResult } from './core/persistence/saveSerializer';
import type { SaveStorageAdapter } from './core/persistence/storageAdapter';
import type { GameRegistries } from './core/registry/GameRegistries';
import { GameSession, type DispatchResult } from './core/session/GameSession';
import type { GameCommand, SaveGameState } from './core/shared/types';
import { eventBus as defaultEventBus, type TypedEventBus } from './events';
import { LocalStorageAdapter } from './storage/LocalStorageAdapter';

export interface CreateGameRuntimeOptions {
  readonly registries?: GameRegistries;
  readonly balance?: GameBalanceConfig;
  readonly storage?: SaveStorageAdapter;
  readonly bus?: TypedEventBus;
  readonly masterSeed?: number;
  readonly autoLoad?: boolean;
  readonly nowIso?: () => string;
}

export interface GameRuntime {
  readonly session: GameSession;
  readonly bus: TypedEventBus;
  getState(): SaveGameState;
  getRegistries(): GameRegistries;
  getBalance(): GameBalanceConfig;
  dispatch(command: GameCommand): DispatchResult;
  reloadContent(
    registries: GameRegistries,
    balance?: GameBalanceConfig,
    invalidatedVisualIds?: readonly string[],
  ): readonly string[];
  importSaveJson(rawJson: string): SaveLoadResult;
  applySnapshot(
    nextState: SaveGameState,
    options?: { readonly persist?: boolean },
  ): { readonly state: SaveGameState; readonly warnings: readonly string[] };
  newGame(masterSeed?: number): SaveGameState;
  save(): void;
  load(): SaveLoadResult;
  dispose(): void;
}

/**
 * Composition Root łączący zamrożone rejestry treści, czystą sesję `core/` oraz szynę zdarzeń.
 */
export function createGameRuntime(options: CreateGameRuntimeOptions = {}): GameRuntime {
  const registries = options.registries ?? createGameRegistries();
  const storage = options.storage ?? new LocalStorageAdapter();
  const bus = options.bus ?? defaultEventBus;

  const session = new GameSession({
    registries,
    balance: options.balance,
    storage,
    masterSeed: options.masterSeed,
    nowIso: options.nowIso,
  });

  if (options.autoLoad !== false) {
    const loaded = session.loadFromStorage();
    if (!loaded.ok) {
      session.saveToStorage();
    }
  }

  const dispatch = (command: GameCommand): DispatchResult => {
    const result = session.dispatch(command);
    for (const evt of result.events) {
      bus.emit('domain:event', evt);
      if (evt.type === 'PhaseChanged') {
        bus.emit('phase:changed', { prev: evt.prev, next: evt.next });
      } else if (evt.type === 'ToastEmitted') {
        bus.emit('toast', { kind: evt.kind, message: evt.message });
      }
    }
    bus.emit('state:changed', result.state);
    return result;
  };

  const unsubscribeCommand = bus.on('command:request', (cmd) => {
    dispatch(cmd);
  });

  bus.emit('state:changed', session.getState());

  return {
    session,
    bus,
    getState: () => session.getState(),
    getRegistries: () => session.getRegistries(),
    getBalance: () => session.getBalance(),
    dispatch,
    reloadContent: (
      nextRegistries: GameRegistries,
      nextBalance?: GameBalanceConfig,
      invalidatedVisualIds?: readonly string[],
    ) => {
      const prevPhase = session.getState().phase;
      const res = session.reloadContent(nextRegistries, nextBalance);
      bus.emit('content:reloaded', {
        registries: session.getRegistries(),
        balance: session.getBalance(),
        ...(invalidatedVisualIds !== undefined ? { invalidatedVisualIds } : {}),
        warnings: res.warnings,
      });
      if (res.state.phase !== prevPhase) {
        bus.emit('phase:changed', { prev: prevPhase, next: res.state.phase });
      }
      bus.emit('state:changed', res.state);
      for (const w of res.warnings) {
        bus.emit('toast', { kind: 'warning', message: w });
      }
      return res.warnings;
    },
    importSaveJson: (rawJson: string) => {
      const prevPhase = session.getState().phase;
      const res = session.importSaveJson(rawJson);
      if (res.ok) {
        if (res.state.phase !== prevPhase) {
          bus.emit('phase:changed', { prev: prevPhase, next: res.state.phase });
        }
        bus.emit('state:changed', res.state);
        for (const w of res.warnings) {
          bus.emit('toast', { kind: 'warning', message: w });
        }
      } else {
        bus.emit('toast', { kind: 'error', message: res.error });
      }
      return res;
    },
    applySnapshot: (nextState: SaveGameState, snapOptions?: { readonly persist?: boolean }) => {
      const prevPhase = session.getState().phase;
      const res = session.applySnapshot(nextState, snapOptions);
      if (res.state.phase !== prevPhase) {
        bus.emit('phase:changed', { prev: prevPhase, next: res.state.phase });
      }
      bus.emit('state:changed', res.state);
      for (const w of res.warnings) {
        bus.emit('toast', { kind: 'warning', message: w });
      }
      return res;
    },
    newGame: (masterSeed?: number) => {
      const prev = session.getState().phase;
      const state = session.startNewGame(masterSeed);
      bus.emit('phase:changed', { prev, next: 'bookshop' });
      bus.emit('state:changed', state);
      return state;
    },
    save: () => session.saveToStorage(),
    load: () => {
      const prevPhase = session.getState().phase;
      const res = session.loadFromStorage();
      if (res.ok) {
        if (res.state.phase !== prevPhase) {
          bus.emit('phase:changed', { prev: prevPhase, next: res.state.phase });
        }
        bus.emit('state:changed', res.state);
        for (const w of res.warnings) {
          bus.emit('toast', { kind: 'warning', message: w });
        }
      } else {
        bus.emit('toast', { kind: 'error', message: res.error });
      }
      return res;
    },
    dispose: () => {
      unsubscribeCommand();
    },
  };
}
