import './styles/main.css';
import Phaser from 'phaser';
import { createGameConfig } from './game/config';
import { createGameRuntime } from './game/runtime';
import { UIManager } from './ui/UIManager';

const runtime = createGameRuntime();
const uiRoot = document.getElementById('ui-root');
if (uiRoot) {
  new UIManager(uiRoot, runtime);
}

new Phaser.Game(createGameConfig('game-container', runtime));

if (import.meta.env.DEV) {
  void Promise.all([
    import('./devtools/api/hotReloadClient'),
    import('./devtools/api/types'),
    import('./devtools/drawer'),
    import('./game/content'),
    import('./game/core/blueprints/compiler'),
    import('./game/core/devtools/DevSandboxController'),
  ]).then(
    ([
      { attachHotReloadClient },
      { toCoreContentPack },
      { DevDrawer },
      { DEFAULT_CONTENT_PACK, DEFAULT_CUSTOM_HANDLERS },
      { compileContentPack },
      { DevSandboxController },
    ]) => {
      let activeHeroPresets = DEFAULT_CONTENT_PACK.libraries.heroBuildPresets;
      const sandbox = new DevSandboxController(runtime, {
        bookPresets: DEFAULT_CONTENT_PACK.libraries.bookPresets,
      });
      const drawer = new DevDrawer(runtime, { presets: DEFAULT_CONTENT_PACK.libraries });

      attachHotReloadClient(
        runtime,
        (pack, balance) => {
          const corePack = toCoreContentPack(pack);
          activeHeroPresets = corePack.libraries.heroBuildPresets;
          sandbox.setBookPresets(corePack.libraries.bookPresets);
          drawer.setPresets(corePack.libraries);
          const result = compileContentPack(corePack, {
            balance: balance as unknown as import('./game/core/balance/balanceConfig').GameBalanceConfig,
            handlers: DEFAULT_CUSTOM_HANDLERS,
            baseRegistriesFallback: runtime.getRegistries(),
          });
          return {
            registries: result.registries,
            balance: result.balance,
          };
        },
        {
          onSandboxAction: (action, payload) => {
            const rec =
              payload !== null && typeof payload === 'object'
                ? (payload as Record<string, unknown>)
                : {};
            if (action === 'grant_resources') {
              if (typeof rec.gold === 'number') {
                sandbox.giveGold(rec.gold);
              }
              if (typeof rec.reputation === 'number') {
                sandbox.setReputation(rec.reputation);
              }
            } else if (action === 'inject_book' && typeof rec.presetId === 'string') {
              sandbox.spawnBookFromPreset(
                rec.presetId,
                rec.placement === 'auto_shelf' ? 'auto_shelf' : 'storage',
              );
            } else if (action === 'load_arena_preset') {
              sandbox.startInstantArena(
                rec as unknown as import('./game/core/devtools/DevSandboxController').StartInstantArenaOptions,
              );
            } else if (action === 'set_hero_build') {
              const difficultyLevel =
                typeof rec.difficultyLevel === 'number' ? rec.difficultyLevel : 1;
              if (typeof rec.presetId === 'string') {
                const heroPreset = activeHeroPresets.find((p) => p.id === rec.presetId);
                if (heroPreset) {
                  sandbox.startInstantArena({ heroPreset, difficultyLevel });
                }
              } else if (rec.heroPreset !== undefined || typeof rec.classId === 'string') {
                sandbox.startInstantArena({
                  ...(rec as unknown as Partial<
                    import('./game/core/devtools/DevSandboxController').StartInstantArenaOptions
                  >),
                  difficultyLevel,
                });
              }
            }
          },
        },
      );
    },
  );
}
