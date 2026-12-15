import type { ContentPackJson, GameBalanceConfig } from './types';

export const DEVTOOLS_CHANNEL_NAME = 'gbr-devtools-sync' as const;

export type DevSandboxActionType =
  | 'inject_book'
  | 'set_hero_build'
  | 'load_arena_preset'
  | 'grant_resources'
  | 'custom';

export type DevSyncMessage =
  | {
      readonly type: 'studio:push_preview';
      readonly timestamp: number;
      readonly pack: ContentPackJson;
      readonly balance: GameBalanceConfig;
      readonly invalidatedVisualIds?: readonly string[];
    }
  | {
      readonly type: 'studio:sandbox_action';
      readonly timestamp: number;
      readonly action: DevSandboxActionType | string;
      readonly payload?: unknown;
    }
  | {
      readonly type: 'studio:ping';
      readonly timestamp: number;
    }
  | {
      readonly type: 'game:status_ping';
      readonly timestamp: number;
      readonly phase?: string;
      readonly revision?: string;
    };

export type DevSyncListener = (message: DevSyncMessage) => void;

/**
 * Wrapper na BroadcastChannel('gbr-devtools-sync') do synchronizacji live między Studio i oknem gry.
 * Bezpiecznie degraduje w środowiskach bez BroadcastChannel (np. testy Node).
 */
export class DevSyncChannel {
  private readonly channel: BroadcastChannel | null;
  private readonly listeners = new Set<DevSyncListener>();
  private readonly onMessageBound: (event: MessageEvent<unknown>) => void;

  constructor(channelName: string = DEVTOOLS_CHANNEL_NAME) {
    this.channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;

    this.onMessageBound = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (typeof data !== 'object' || data === null || !('type' in data)) {
        return;
      }
      const msg = data as DevSyncMessage;
      for (const listener of [...this.listeners]) {
        listener(msg);
      }
    };

    if (this.channel) {
      this.channel.addEventListener('message', this.onMessageBound);
    }
  }

  isSupported(): boolean {
    return this.channel !== null;
  }

  send(message: DevSyncMessage): void {
    this.channel?.postMessage(message);
  }

  pushPreview(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
    invalidatedVisualIds?: readonly string[],
  ): void {
    this.send({
      type: 'studio:push_preview',
      timestamp: Date.now(),
      pack,
      balance,
      invalidatedVisualIds,
    });
  }

  sendSandboxAction(action: DevSandboxActionType | string, payload?: unknown): void {
    this.send({
      type: 'studio:sandbox_action',
      timestamp: Date.now(),
      action,
      payload,
    });
  }

  pingStudio(): void {
    this.send({
      type: 'studio:ping',
      timestamp: Date.now(),
    });
  }

  pingGameStatus(phase?: string, revision?: string): void {
    this.send({
      type: 'game:status_ping',
      timestamp: Date.now(),
      phase,
      revision,
    });
  }

  subscribe(listener: DevSyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    this.listeners.clear();
    if (this.channel) {
      this.channel.removeEventListener('message', this.onMessageBound);
      this.channel.close();
    }
  }
}
