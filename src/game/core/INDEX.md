# Warstwa Core (`src/game/core/`)

## Cel modułu
Zawiera 100% deterministyczną, niezależną od silnika logikę gry GraBookReaders (siatka, osłony, pathfinding, RNG, konfiguracja balansu, kompilator blueprintów, silniki domenowe, symulatory offline, kontroler sandboxa oraz sesję gry).

## Publiczne API
- `grid.ts`: `GridMap`, `GridPos`, `TileKind`, `CoverLevel`, `TILE_PROPERTIES`, `TerrainTileTable`, `getTileProperties`.
- `coverLos.ts`: `evaluateVisibilityAndCover`, `computeHitChance`, `createGridCoverView`, `selectAimCornerPair`, `classifyMissFromCoverReport`, `DEFAULT_COVER_LOS_BALANCE`.
- `pathfinding.ts`: `computeReachableTiles`, `reconstructPath`, `findPathAStar`, `hasLineOfSight`, `getTilesInPattern`.
- `rng.ts`: `SeededRng` (Mulberry32, `getState/setState`, `fork`, `pickWeighted`, `shuffle`).
- `balance/*`: `GameBalanceConfig` (12 sekcji), `DEFAULT_BALANCE_CONFIG`, `deepFreezeBalanceConfig`, `compileTerrainTable`, `validateBalanceConfig`, `evaluateNumericCurve` (`NumericCurveSpec`).
- `blueprints/*`: `ContentPack`, `CustomHandlerCatalog`, `compileContentPack`, `validateContentPackSafe`, 7 modułów kompilatorów (`domainCompiler`, `heroContentCompiler`, `enemyCompiler`, `aiCompiler`, `interactableCompiler`, `bookshopCompiler`, `vendorCompiler`), DSL (`formula.ts`, `condition.ts`, `combatHooks.ts`), `referenceExtractor.ts`.
- `shared/*`: kanoniczne kontrakty danych (`types.ts`, `ids.ts`, `roman.ts`, `bookHelpers.ts`, `combatTypes.ts`, `dreamTypes.ts`, `domainEvents.ts`, `errors.ts`).
- `registry/*`: `ContentRegistry`, 19 interfejsów `*Definition` (`definitions.ts`), `GameRegistries`, `REGISTRY_METADATA`, `validateGameRegistries`.
- `books/*`: `createBookInstance`, `createStarterPamphlet`, `scoreDreamRun`, `synthesizeBooksFromDream`, `simulateDreamSynthesis`, `computeCommonBookCount`, `computeSpecialBookChance`.
- `hero/*`: `calculateHeroStats`, `calculateDerivedStats`, `previewHeroLevelTable`, `isShieldActive`, `getSwitchWeaponApCost`, `applyStatus`, `tickStatuses`, `runAbility`, `inferAbilityVfx`, `consumeBooksForRitual`, `generateHeroCandidates`, `rerollHeroCandidates`.
- `combat/*`: `initArenaCombat`, `stepArenaCombat`, `createEnemyInstance`, `spawnEnemyInstance`, `spawnBossInstance`, `calculateEnemyCombatStats`, `getScaledEnemyDamageRange`, `buildAiContext`, `movementEconomy.ts`.
- `dream/*`: `generateDreamMap`, `enterDreamMapNode`, `completeDreamMapNode`, `generateArena`, `instantiateArenaFromPreset`, `computeWalkableBfs`, `openVendorCamp`, `executeVendorOffer`, `createInitialDreamTelemetry`, `recordTelemetryEntries`.
- `bookshop/*`: `createInitialBookshopAndMeta`, `evaluateShelfBookPrice`, `placeBookOnShelf`, `autoStockShelves`, `buyFurniture`, `simulateShopDay`, `simulateBookshopDays`, `fulfillCommission`, `purchaseMetaUpgrade`, `quickSellBook`, `claimEmergencyBook`.
- `devtools/*`: `simulateEncounter`, `simulateBossScalingCurve`, `DevSandboxController`.
- `persistence/*`: `serializeSaveState`, `deserializeSaveState`, `sanitizeSaveState`, `migrateSaveData` (Schemat v2), `SaveStorageAdapter`, `MemoryStorageAdapter`.
- `session/*`: `GameSession` (6 faz gry, 30 komend `GameCommand`, `reloadContent`, `applySnapshot`).

## Punkty rozszerzeń
- 19 interfejsów `*Definition` w `registry/definitions.ts` kompilowanych z blueprintów `ContentPack` przez `compileContentPack`.
- 12 sekcji `GameBalanceConfig` w `balance/` z krzywymi `NumericCurveSpec`.
- Polimorficzny system hooków `CombatHookProvider`, deklaratywne reguły DSL (`dsl/*`) oraz `CustomHandlerCatalog`.

## Zależności
- Wyłącznie standardowa biblioteka TypeScript/ES2022.
- Wewnątrz `core/` obowiązuje ścisły graf jednokierunkowy bez cykli (`shared/ids.ts` jest liściem).

## Zakazy
- **ZERO** importów z `phaser`, `src/game/content/**`, `src/game/scenes/**`, `src/ui/**` oraz `src/devtools/**`.
- **ZERO** odwołań do `window`, `document`, `localStorage`.
- **ZERO** wielkich `switch` po ID treści.

## Mapa plików
| Plik / Folder | Rola | Kluczowe eksporty |
|---|---|---|
| `grid.ts` | Siatka 2D, kafelki i poziomy osłon | `GridMap`, `TileKind`, `CoverLevel`, `TILE_PROPERTIES`, `TerrainTileTable` |
| `coverLos.ts` | 4-liniowa widoczność DDA, szansa trafienia i klasyfikacja pudeł | `evaluateVisibilityAndCover`, `classifyMissFromCoverReport` |
| `pathfinding.ts` | Zasięg ruchu, A*, wzorce AoE, wrapper LOS | `computeReachableTiles`, `findPathAStar`, `getTilesInPattern` |
| `rng.ts` | Deterministyczny generator liczb losowych | `SeededRng` |
| `balance/` | 12 sekcji konfiguracji balansu, krzywe `NumericCurveSpec`, walidator K-14 | `balanceConfig.ts`, `curves.ts`, `balance*Types.ts` |
| `blueprints/` | Kontrakty `ContentPack`, DSL formuł/warunków/hooków i kompilatory 19 rejestrów | `compiler.ts`, `contentPackTypes.ts`, `dsl/*`, `*Compiler.ts`, `referenceExtractor.ts` |
| `shared/` | Kontrakty JSON, prefiksy ID, helpery książek, zdarzenia, błędy | `types.ts`, `ids.ts`, `bookHelpers.ts`, `domainEvents.ts`, `roman.ts` |
| `registry/` | Generyczny rejestr treści, definicje i metadane 19 rejestrów | `ContentRegistry`, `definitions.ts`, `GameRegistries` |
| `books/` | Książki I–XX, wycena, synteza i symulator Monte Carlo | `bookFactory.ts`, `dreamScoring.ts`, `bookSynthesis.ts` |
| `hero/` | Statystyki, progresja poziomów, 3 bronie, statusy, zdolności, rytuał | `statCalculator.ts`, `equipment.ts`, `abilityRunner.ts`, `heroGenerator.ts` |
| `combat/` | Turowy silnik walki, ekonomia Ruchu za AP, 10-krokowy atak, AI, Bossowie | `combatEngine.ts`, `movementEconomy.ts`, `actionResolver.ts`, `aiRunner.ts`, `enemyFactory.ts` |
| `dream/` | Mapa DAG, generator aren BFS, presety aren, NPC, telemetria snu | `dreamMapGenerator.ts`, `arenaGenerator.ts`, `arenaPresets.ts`, `vendorSystem.ts`, `dreamTelemetry.ts` |
| `bookshop/` | Księgarnia: półki, aury, klienci, zlecenia, meta-ulepszenia i symulator dni | `bookshopEngine.ts`, `bookshopPricing.ts`, `customerSimulation.ts`, `metaUpgrades.ts`, `bookshopSimulator.ts` |
| `devtools/` | Silnik bezgłowego symulatora TTK oraz czysto domenowy kontroler sandboxa | `combatSimulator.ts`, `DevSandboxController.ts` |
| `persistence/` | Serializacja JSON, migracje wersji, sanitizacja `tryGet`, adaptery zapisu | `saveSerializer.ts`, `migrations.ts`, `storageAdapter.ts` |
| `session/` | Maszyna stanów 6 faz, 30 komend `GameCommand`, hot-reload i snapshoty | `GameSession.ts` |
