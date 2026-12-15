# Warstwa Scen Phaser 3 (`src/game/scenes/`)

## Cel modułu
Odpowiada wyłącznie za renderowanie świata gry w Phaser 3 (księgarnia, mapa snu, taktyczna arena), zarządzanie kamerą, animacje z `DomainEvent` oraz przekazywanie wejścia wskaźnika/klawiatury przez `runtime.bus` (`'command:request'`).

## Publiczne API
- `BootScene` — generowanie tekstur startowych oraz wszystkich tekstur `VisualSpec` (w tym postaci 64×64 z `CharacterVisualSpec`) + routing `phase:changed` z bezpiecznym odroczeniem `dream_summary` po `HeroDefeated`.
- `BookshopScene` — widok siatki księgarni, półek ze zróżnicowanymi grzbietami książek (zwykłe vs złote specjalne), dekoracji z zasięgiem aur Manhattan i podglądu mebli.
- `DreamMapScene` — widok warstwowego grafu DAG mapy snu z krawędziami, kolorami domen i klikalnymi węzłami `'available'`.
- `ArenaScene` — widok 7 `TileKind`, zróżnicowanych 64×64 spritów wrogów z bronią (bez intencji), wielostrefowego zasięgu ruchu za AP, kolorowanych żywiołem telegrafów, 4-liniowego LOS i sekwencyjnego odtwarzania walki (`CombatPlaybackQueue` + `EntitySpriteRig`).
- `helpers/*` — `sceneRouting.ts`, `runtimeBridge.ts`, `textureGenerator.ts`, `characterSpriteRenderer.ts`, `coverOverlayRenderer.ts`, `moveOverlayRenderer.ts`, `visualBoardState.ts`, `combatPlaybackPlan.ts`, `arenaVfx.ts`, `combatPlaybackQueue.ts`, `floatingEffects.ts`.

## Punkty rozszerzeń
- Nowe obiekty z `VisualSpec` lub wrogowie z `CharacterVisualSpec` w `src/game/content/*` automatycznie otrzymują tekstury w `textureGenerator.ts` i `characterSpriteRenderer.ts`.
- Efekty wizualne nowych zdolności deklarujemy przez `AbilityDefinition.vfx` i obsługujemy w `arenaVfx.ts`.

## Zależności
- `phaser` (z wyłączeniem czystych helperów TS: `sceneRouting.ts`, `visualBoardState.ts`, `combatPlaybackPlan.ts`).
- `src/game/events.ts`, `src/game/runtime.ts`, `src/game/core/grid.ts`, `src/game/core/coverLos.ts`, `src/game/core/pathfinding.ts`, `src/game/core/combat/*`, `src/game/core/bookshop/*`, `src/game/core/hero/*`, `src/game/core/shared/*`.

## Zakazy
- **ZERO** bezpośredniego dotykania DOM (`document`, `window`, `localStorage`) ani importów `src/devtools/**`.
- **ZERO** importów `phaser` w czystych helperach testowanych bez DOM (`sceneRouting.ts`, `visualBoardState.ts`, `combatPlaybackPlan.ts`).
- **ZERO** mutacji `SaveGameState` czy implementacji zasad walki/ekonomii w kodzie scen (wyłącznie odczyt + `'command:request'`).
- Reakcja na hot-reload treści wyłącznie przez zdarzenie `'content:reloaded'` szyny `runtime.bus` (`regenerateVisualTextures` w `BootScene` + ponowny render scen).

## Mapa plików
| Plik | Rola | Kluczowe eksporty |
|---|---|---|
| `BootScene.ts` | Start, generacja i hot-reload tekstur (`regenerateVisualTextures`), routing faz i odroczenie zgonu bohatera | `BootScene`, `TILE_SIZE` |
| `BookshopScene.ts` | Renderowanie księgarni, półek, aur dekoracji i trybu mebli | `BookshopScene` |
| `DreamMapScene.ts` | Renderowanie warstwowego grafu DAG i wybór węzłów | `DreamMapScene` |
| `ArenaScene.ts` | Taktyczna siatka walki, trwałe rigi `EntitySpriteRig`, `interactionRange`, `depletedVisual`, 4-ray LOS i playback | `ArenaScene` |
| `helpers/sceneRouting.ts` | Pure-TS mapowanie `GamePhase` -> klucz sceny | `SCENE_KEYS`, `phaseToSceneKey` |
| `helpers/runtimeBridge.ts` | Dostęp do `GameRuntime` z `game.registry` i przełączanie scen | `attachRuntimeToGame`, `getSceneRuntime`, `switchSceneForPhase` |
| `helpers/textureGenerator.ts` | Adapter tekstur Phasera delegujący rysowanie do `src/game/visual/` (w tym `depletedVisual` i `regenerateVisualTextures`) | `TILE_SIZE`, `generateAllTextures`, `regenerateVisualTextures`, `getVisualTextureKey`, `getDepletedVisualTextureKey` |
| `helpers/characterSpriteRenderer.ts` | Adapter `VectorDrawSurface2D` dla Phasera delegujący do `src/game/visual/characterSpriteDrawer.ts` | `CHARACTER_TEXTURE_SIZE`, `createPhaserDrawSurface`, `drawCharacterSprite` |
| `helpers/coverOverlayRenderer.ts` | Rysowanie 4 promieni widoczności (zielony/bursztyn/czerwony) + `%` trafienia | `renderCoverAndSightlines` |
| `helpers/moveOverlayRenderer.ts` | Strefy zasięgu ruchu (`0/1/2/3+ AP`) i podgląd ścieżki pod kursorem | `getMoveZoneColor`, `renderMovementZones`, `renderMovePathPreview` |
| `helpers/visualBoardState.ts` | Pure-TS migawka wizualna areny (`VisualBoardSnapshot`) dla animacji | `createVisualBoardSnapshot`, `applyEventToVisualSnapshot`, `toVisualVitalsPayload` |
| `helpers/combatPlaybackPlan.ts` | Pure-TS planer kroków animacji walki i geometria pudeł | `buildCombatPlaybackPlan`, `computeMissTrajectoryGeometry` |
| `helpers/arenaVfx.ts` | Choreografia animacji Phaser (banery tur, ciosy, pociski, czary, `floatingText`, pudła) | `playTurnBanner`, `playMoveStep`, `playAttackStep`, `playAbilityStep` |
| `helpers/combatPlaybackQueue.ts` | Sekwencer kolejki animacji (`1×/2×`, `skip()`, synchronizacja `visual_vitals`) | `CombatPlaybackQueue` |
| `helpers/floatingEffects.ts` | Unoszący się tekst obrażeń, leczenia, krytów, faz bossa | `spawnFloatingText`, `playArenaDomainEvent` |
