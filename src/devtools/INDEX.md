# Warstwa DevTools (`src/devtools/` + `/dev.html`)

## Cel modułu
Dostarcza pełny pakiet narzędzi deweloperskich dostępnych wyłącznie w trybie dev (`npm run dev`, zero bajtów w `dist/`):
1. **Dev Content & Balance Studio (`/dev.html`)** — samodzielna aplikacja Vanilla TS DOM do tworzenia i edycji wszystkich 19 rejestrów, 12 sekcji `GameBalanceConfig`, 4 bibliotek presetów oraz uruchamiania 4 dedykowanych symulatorów i testerów na żywo.
2. **In-Game Live Dev Drawer (`[F9]`)** — nakładka sandboxa wewnątrz uruchomionej gry (`mountDevDrawer`) oparta na `DevSandboxController` oraz synchronizacja hot-reload (`BroadcastChannel` + Vite HMR).

## Publiczne API
- `api/*`: `DevApiClient` (`/__dev_api/*`), `DevSyncChannel`, `attachHotReloadClient`, `fromCoreContentPack`, `toCoreContentPack`.
- `state/*`: `StudioStore` (Undo/Redo, walidacja krzyżowa `compileContentPack`, graf referencji, diff), `HistoryStack`, `DiffService`.
- `canvas/*`: `createCanvas2dDrawSurface` (adapter Canvas 2D dla `src/game/visual/`), `createVfxPreviewWidget`, `renderSvgLineChart`, `renderSvgBarChart`.
- `components/*`: reużywalne widgety (`IdPicker`, `IdInput`, `TagEditor`, `VisualSpecEditor`, `CurveEditorWidget`, `FormulaExprEditor`, `ConditionExprEditor`, `CombatHookEditor`, `DiffModal`, `ReferenceGraphPanel`, `ValidationPanel`).
- `studio/*`: `StudioShell`, `EditorModuleRegistry`, `StudioContext`, `main.ts` (bootstrap pod `/dev.html`).
- `editors/*`: 5 pakietów rejestracji (`books`, `hero`, `enemies`, `map`, `bookshop`) obejmujących wszystkie 19 rejestrów, 12 sekcji balansu oraz 4 biblioteki presetów.
- `simulators/*`: `DreamSynthesisSimulator`, `HeroBuildCalculator`, `CombatTtkSimulator`, `BookshopEconomySimulatorView`.
- `drawer/*`: `mountDevDrawer(runtime, options)` oraz `DevDrawer` (4 zakładki: *Księgarnia*, *Szybka Arena*, *Walka / Podgląd*, *Zapis & Hot-Reload*).

## Zależności
- `src/game/core/**` (`balance/`, `blueprints/`, `devtools/`, `books/`, `hero/`, `combat/`, `dream/`, `bookshop/`, `grid`, `coverLos`, `persistence/`).
- `src/game/visual/**` (współdzielone czyste wektory 2D bez Phasera).
- `src/game/content/customHandlers` (w Studio i hoście dev do kompilacji paczki z escape-hatch handlerami).

## Zakazy
- **ZERO** importów `phaser`.
- **ZERO** importów z `src/devtools/**` wewnątrz `src/game/**` (poza warunkowym dynamicznym `if (import.meta.env.DEV)` w `src/main.ts`) oraz wewnątrz `src/ui/**`.
- **ZERO** kodu DevTools i middleware `/__dev_api` w paczce produkcyjnej `dist/`.

## Mapa plików
| Folder / Plik | Rola | Kluczowe eksporty |
|---|---|---|
| `api/` | Klient HTTP Dev API, `BroadcastChannel`, adapter hot-reload w grze | `DevApiClient`, `DevSyncChannel`, `attachHotReloadClient` |
| `state/` | Zarządzanie stanem roboczym paczki, historia, graf zależności, diff | `StudioStore`, `HistoryStack`, `DiffService` |
| `canvas/` | Rysowanie 2D Canvas, podgląd VFX zdolności oraz wykresy SVG | `createCanvas2dDrawSurface`, `createVfxPreviewWidget`, `svgChart.ts` |
| `components/` | Widgety formularzy, DSL i paneli inspektora | `IdPicker`, `VisualSpecEditor`, `CurveEditorWidget`, `CombatHookEditor` |
| `studio/` | Powłoka 3-kolumnowa Dev Studio i rejestr modułów | `StudioShell`, `EditorModuleRegistry`, `main.ts` |
| `editors/books/` | Domeny, krzywe książek/syntezy, `bookPresets` | `registerBooksDevModules` |
| `editors/hero/` | Klasy, bronie, pancerze, tarcze, przedmioty, featy, zdolności, statusy, progresja poziomów, `heroBuildPresets` | `registerHeroDevModules` |
| `editors/enemies/` | Przeciwnicy, bossowie wielofazowi, 2-poziomowe AI, walka/skalowanie, `enemyWeaponProfiles` | `registerEnemyDevModules` |
| `editors/map/` | Obiekty na mapie, macierz terenu z testerem 4-ray LOS, generator aren, podgląd Mapy Snu, malarz `arenaPresets` | `registerMapDevModules` |
| `editors/bookshop/` | Vendorzy, półki, dekoracje, meta-ulepszenia, klienci, wydarzenia, wycena/ekonomia sklepu | `registerBookshopDevModules` |
| `simulators/` | Interaktywne symulatory i kalkulatory balansu | `DreamSynthesisSimulator`, `HeroBuildCalculator`, `CombatTtkSimulator`, `BookshopEconomySimulatorView` |
| `drawer/` | Nakładka sandboxa w grze pod `F9` | `DevDrawer`, `mountDevDrawer` (`setPresets` dla hot-reload) |
| `devtoolsAuditRegression.test.ts` | Testy regresyjne runtime DevTools (`numberInput`, fokus/scroll `StudioShell`, `DevDrawer`, `DevContentApiService`) | test suite Vitest |
