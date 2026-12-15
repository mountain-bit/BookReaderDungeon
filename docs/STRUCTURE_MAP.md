# Centralna Mapa Struktur — GraBookReaders

| Ścieżka | Domena / Warstwa | Odpowiedzialność | Główny punkt wejścia | Testy | Status |
|---|---|---|---|---|---|
| `AGENTS.md` | Dokumentacja AI | Manifest zasad, zakazy, checklisty | `AGENTS.md` | — | Etap 0 |
| `docs/` | Dokumentacja AI | Architektura, mapa, kontrakty, rozszerzenia | `ARCHITECTURE.md` | — | Etap 0 |
| `src/game/core/grid.ts` | Core / Siatka | Siatka 2D, 7 `TileKind`, `CoverLevel`, `TILE_PROPERTIES`, `TerrainTileTable` | `grid.ts` | `grid.test.ts`, `pathfinding.test.ts` | Etap 0 + DevTools |
| `src/game/core/rng.ts` | Core / RNG | Deterministyczny Mulberry32, `getState/setState`, `pickWeighted` | `rng.ts` | `rng.test.ts` | Etap 0 |
| `src/game/core/coverLos.ts` | Core / Osłony i LOS | 4-liniowy system widoczności (DDA + Diagonal Pinch), `hitChance` i klasyfikacja pudeł | `coverLos.ts` | `coverLos.test.ts` | Etap 0 + DevTools |
| `src/game/core/pathfinding.ts` | Core / Pathfinding | Dijkstra ruchu, A*, wrapper LOS, 6 wzorców AoE | `pathfinding.ts` | `pathfinding.test.ts` | Etap 0 + DevTools |
| `src/game/core/balance/` | Core / Balans | 12 sekcji `GameBalanceConfig`, krzywe `NumericCurveSpec`, walidacja K-14 | `balanceConfig.ts` | `balanceConfig.test.ts` | DevTools Wave 1 |
| `src/game/core/blueprints/` | Core / Blueprinty i DSL | Kompilator `ContentPack`, AST formuł/warunków/hooków i 19 rejestrów | `compiler.ts` | `dsl.test.ts`, `combatHookCompiler.test.ts`, `heroContentCompiler.test.ts` | DevTools Wave 1–2 |
| `src/game/core/shared/` | Core / Kontrakty | 19 typów ID, rzymskie I–XX, `bookHelpers`, stany, `DomainEvent`, błędy | `types.ts`, `ids.ts`, `domainEvents.ts` | `ContentRegistry.test.ts` | Etap 0 + DevTools |
| `src/game/core/registry/` | Core / Rejestry | `ContentRegistry`, 19 interfejsów `*Definition`, `GameRegistries`, `REGISTRY_METADATA` | `GameRegistries.ts`, `definitions.ts` | `ContentRegistry.test.ts` | Etap 0 + DevTools |
| `src/game/core/books/` | Core / Książki | Książki I–XX, punktacja, synteza i symulator Monte Carlo | `bookSynthesis.ts`, `bookFactory.ts` | `bookSynthesis.test.ts`, `booksDevTools.test.ts` | Etap 1 + DevTools |
| `src/game/core/hero/` | Core / Bohater | Statystyki, progresja 1–20, 3 bronie, statusy, zdolności, rytuał | `statCalculator.ts`, `heroGenerator.ts`, `abilityRunner.ts` | `hero.test.ts` | Etap 1 + DevTools |
| `src/game/core/combat/` | Core / Walka i AI | Turowy silnik walki, ekonomia ruchu, 10-krokowy atak, 2-poziomowe AI, Bossowie | `combatEngine.ts`, `movementEconomy.ts`, `aiRunner.ts` | `combatEngine.test.ts`, `movementEconomy.test.ts` | Etap 2 + DevTools |
| `src/game/core/dream/` | Core / Świat Snu | Mapa DAG, generator aren BFS, presety aren, obiekty, NPC, telemetria | `dreamMapGenerator.ts`, `arenaGenerator.ts`, `arenaPresets.ts`, `vendorSystem.ts` | `dream.test.ts`, `mapTools.test.ts` | Etap 3 + DevTools |
| `src/game/core/bookshop/` | Core / Księgarnia | Półki, aury, wycena, fala klientów, zlecenia, meta-ulepszenia i symulator dni | `bookshopEngine.ts`, `bookshopSimulator.ts` | `bookshopEngine.test.ts` | Etap 4 + DevTools |
| `src/game/core/devtools/` | Core / Narzędzia Dev | Bezgłowy symulator TTK oraz kontroler sandboxa bez Phasera/DOM | `combatSimulator.ts`, `DevSandboxController.ts` | `combatSimulator.test.ts`, `sandboxAndEconomy.test.ts` | DevTools Wave 2 |
| `src/game/core/persistence/` | Core / Zapis | Schemat v2, migracje (`v1->v2`), sanitizacja `tryGet`, adaptery | `saveSerializer.ts` | `saveSerializer.test.ts` | Etap 5 + DevTools |
| `src/game/core/session/` | Core / Sesja | Maszyna stanów 6 faz, 30 komend `GameCommand`, `reloadContent`, `applySnapshot` | `GameSession.ts` | `GameSession.test.ts`, `hotReload.test.ts` | Etap 5 + DevTools |
| `src/game/visual/` | Współdzielona grafika 2D | Pure-TS rysowanie kafelków, obiektów i postaci 64×64 (`VectorDrawSurface2D`) | `characterSpriteDrawer.ts`, `visualSpecDrawer.ts` | `visualDrawers.test.ts` | DevTools Wave 1 |
| `src/game/content/` | Content i JSON | 25 plików JSON (`data/`), `customHandlers/` oraz kompilacja 19/19 rejestrów | `index.ts` | `registryIntegrity.test.ts` | Etap 4 + DevTools |
| `src/game/scenes/` | Prezentacja (Phaser) | Sceny (`Boot`, `Bookshop`, `DreamMap`, `Arena`), adaptery `src/game/visual/`, hot-reload tekstur i `CombatPlaybackQueue` | `BootScene.ts`, `ArenaScene.ts` | `sceneRouting.test.ts`, `combatPlaybackPlan.test.ts` | Etap 6 + DevTools |
| `src/game/events.ts` | Most zdarzeń | `TypedEventBus` (pure TS) + zdarzenie `'content:reloaded'` | `events.ts` | `runtime.test.ts`, `architectureBoundaries.test.ts` | Etap 6 + DevTools |
| `src/game/runtime.ts` | Composition Root | Łączy `content`, `core`, `storage`, `ui`, `scenes` oraz hot-reload / snapshoty | `runtime.ts` | `runtime.test.ts`, `hotReload.test.ts` | Etap 5 + DevTools |
| `src/ui/` | Nakładka HTML UI | `UIManager`, komponenty (`BookCard`, `StatBar`, `ToastHost`) i panele 6 faz | `UIManager.ts` | — | Etap 7 + DevTools |
| `src/devtools/` | Dev Studio i Live Drawer | `/dev.html` (19 edytorów, 12 sekcji balansu, 4 biblioteki, 4 symulatory) oraz nakładka gry `F9` (tylko DEV, zero w `dist/`) | `studio/main.ts`, `drawer/index.ts` | `studioState.test.ts` | DevTools Wave 1–4 |
| `vite-plugins/` | Middleware Dev Vite | Serwis `/__dev_api/*` (25 plików JSON, atomowy zapis, `.devtools-backups`, HMR `gbr:content-updated`) | `devContentApiPlugin.ts` | `devContentApiPlugin.test.ts` | DevTools Wave 1 |
