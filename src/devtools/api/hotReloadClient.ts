import type { GameBalanceConfig as CoreGameBalanceConfig } from '../../game/core/balance/balanceConfig';
import type { GameRegistries } from '../../game/core/registry/GameRegistries';
import type { TypedEventBus } from '../../game/events';
import { normalizeBalanceConfig, normalizeContentPack } from './devApiClient';
import { DevSyncChannel } from './devSyncChannel';
import type { ContentPackJson, GameBalanceConfig } from './types';

export interface CompiledContentBundle {
  readonly registries: GameRegistries;
  readonly balance?: CoreGameBalanceConfig;
}

export type CompilePackFn = (
  pack: ContentPackJson,
  balance: GameBalanceConfig,
) => CompiledContentBundle;

export interface HotReloadableRuntime {
  readonly bus?: TypedEventBus;
  getState?(): { readonly phase?: string };
  reloadContent?(
    registries: GameRegistries,
    balance?: CoreGameBalanceConfig,
    invalidatedVisualIds?: readonly string[],
  ): unknown;
}

export interface HotReloadClientOptions {
  readonly contentUrl?: string;
  readonly channelName?: string;
  readonly onSandboxAction?: (action: string, payload: unknown) => void;
  readonly onVisualInvalidate?: (visualIds: readonly string[]) => void;
}

interface ViteHotContextLike {
  on(event: string, cb: (payload: unknown) => void): void;
  off?(event: string, cb: (payload: unknown) => void): void;
}

/**
 * Podpina klienta hot-reload treści do uruchomionej gry w trybie dev:
 * 1) nasłuchuje Vite HMR `gbr:content-updated` po zapisie na dysk i przeładowuje dane z `/__dev_api/content`,
 * 2) nasłuchuje `BroadcastChannel('gbr-devtools-sync')` (`studio:push_preview`) dla podglądu na żywo bez zapisu.
 */
export function attachHotReloadClient(
  runtime: HotReloadableRuntime,
  compilePackFn: CompilePackFn,
  options: HotReloadClientOptions = {},
): () => void {
  const syncChannel = new DevSyncChannel(options.channelName);
  const contentUrl = options.contentUrl ?? '/__dev_api/content';
  let currentRevision = 'unknown';

  const applyCompiled = (
    pack: ContentPackJson,
    balance: GameBalanceConfig,
    sourceLabel: string,
    invalidatedVisualIds?: readonly string[],
  ): void => {
    const compiled = compilePackFn(pack, balance);
    runtime.reloadContent?.(
      compiled.registries,
      compiled.balance ?? (balance as unknown as CoreGameBalanceConfig),
      invalidatedVisualIds,
    );
    if (invalidatedVisualIds && invalidatedVisualIds.length > 0) {
      options.onVisualInvalidate?.(invalidatedVisualIds);
    }
    runtime.bus?.emit('toast', {
      kind: 'info',
      message: `Przeładowano treść (${sourceLabel}).`,
    });
  };

  const unsubscribeChannel = syncChannel.subscribe((msg) => {
    if (msg.type === 'studio:push_preview') {
      try {
        applyCompiled(
          normalizeContentPack(msg.pack),
          normalizeBalanceConfig(msg.balance),
          'podgląd na żywo',
          msg.invalidatedVisualIds,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Błąd kompilacji podglądu';
        runtime.bus?.emit('toast', { kind: 'error', message });
      }
      return;
    }

    if (msg.type === 'studio:ping') {
      const phase = runtime.getState?.().phase;
      syncChannel.pingGameStatus(phase, currentRevision);
      return;
    }

    if (msg.type === 'studio:sandbox_action') {
      options.onSandboxAction?.(msg.action, msg.payload);
    }
  });

  const handleHmrUpdate = (payload: unknown): void => {
    const meta = payload as { revision?: string; changedFiles?: readonly string[] } | undefined;
    if (meta?.revision) {
      currentRevision = meta.revision;
    }

    void fetch(contentUrl, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Nie udało się pobrać ${contentUrl} (${res.status})`);
        }
        return (await res.json()) as {
          pack: unknown;
          balance: unknown;
          revision?: string;
        };
      })
      .then((data) => {
        if (!data.pack) return;
        if (data.revision) {
          currentRevision = data.revision;
        }
        applyCompiled(
          normalizeContentPack(data.pack),
          normalizeBalanceConfig(data.balance),
          `zapis ${currentRevision}`,
        );
        syncChannel.pingGameStatus(runtime.getState?.().phase, currentRevision);
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : 'Błąd hot-reload treści';
        runtime.bus?.emit('toast', { kind: 'error', message });
      });
  };

  const viteHot = (import.meta as unknown as { hot?: ViteHotContextLike }).hot;
  viteHot?.on('gbr:content-updated', handleHmrUpdate);

  // Powiadom otwarte studio o starcie gry
  syncChannel.pingGameStatus(runtime.getState?.().phase, currentRevision);

  return () => {
    unsubscribeChannel();
    viteHot?.off?.('gbr:content-updated', handleHmrUpdate);
    syncChannel.close();
  };
}
