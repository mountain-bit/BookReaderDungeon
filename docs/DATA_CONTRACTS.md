# Kontrakty Danych i Serializacja — GraBookReaders

Wszystkie obiekty stanu (`*State`, `*Instance`) są w 100% niemutowalnymi strukturami plain-JSON zdefiniowanymi w `src/game/core/shared/` (`ids.ts`, `roman.ts`, `bookHelpers.ts`, `combatTypes.ts`, `dreamTypes.ts`, `types.ts`, `domainEvents.ts`).

## 1. Prefiksy ID (`src/game/core/shared/ids.ts`)
- Treść: `domain:`, `class:`, `weapon:`, `armor:`, `shield:`, `item:`, `feat:`, `ability:`, `status:`, `enemy:`, `ai:`, `boss:`, `interactable:`, `vendor:`, `shelf:`, `decor:`, `upgrade:`, `customer:`, `shop_event:`.
- Instancje runtime: `inst:<typ>:<seq>` generowane deterministycznie z `SaveGameState.nextUid`.

## 2. Książki (`BookInstance` i `BookCommissionState`)
- `level`: `BookLevel` (`1..20`), formatowane helperem `toRomanLevel(level)` (`I..XX`).
- `traits`: tablica `0..3` unikalnych wpisów `{ domainId, level }`, posortowana malejąco po `level`.
  - `traits.length === 0` i `primaryDomainId === null` -> **zwykła książka bez oznaczeń** (po każdym śnie powstają co najmniej 2 zwykłe książki, aż do 5 przy wysokim wyniku).
  - `traits.length >= 1` i `primaryDomainId === traits[0].domainId` -> **rzadka księga domenowa** (wyższa wartość i moc; wyliczana przez `isSpecialDomainBook` / `getBookRarity` bez duplikowania pola w JSON).
- `BookCommissionState`: `requiredDomainId: DomainId | null` (`null` = zlecenie ogólne z `minTraitLevel: 0`).
- Wszystkie posiadane książki znajdują się w jednym źródle prawdy: `SaveGameState.booksById`. ID w `bookshop.storageBookIds` i `bookshop.shelves[*].slotBookIds` tworzą rozłączny podział dokładnie tego zbioru.

## 3. Bohater (`HeroState`), Ruch za AP (`movementEconomy.ts`) i Wrogowie (`EnemyInstanceState`)
- 5 statystyk bazowych (`StatKey`): `speed`, `reflex`, `strength`, `agility`, `intelligence`.
- `domainLevels`: skumulowane poziomy domen ze spalonych książek (odblokowują zdolności i statystyki progów `DomainUnlockTier`).
- `loadout`: 3 sloty broni (`[WeaponInstance | null, WeaponInstance | null, WeaponInstance | null]`), `activeWeaponSlot: 0 | 1 | 2`, `armor`, `shield`.
- `DerivedCombatStats`: `movementPoints` oznacza **liczbę punktów ruchu na 1 AP** (`actionPointsPerTurn`).
- `ArenaRuntimeState.heroRemainingMp`: **bank niewykorzystanych punktów ruchu bieżącej tury** (`0` na starcie tury + bonusy `grant_mp` lub nadwyżka z opłaconej akcji ruchu; zerowany na `endPlayerTurn`).
- `EnemyInstanceState.intent`: pole zachowane w JSON jako `null` — silnik walki i sanitizator zawsze utrzymują `intent: null` (intencje AI są ukryte przed graczem).

## 4. Osłony i Widoczność (`VisibilityCoverReport`)
- `CoverLevel`: `'none' | 'half' | 'full'`.
- `VisibilityCoverReport` zawiera dokładny status 4 linii (`rays` w kolejności `[nearLeft->farLeft, nearLeft->farRight, nearRight->farLeft, nearRight->farRight]`), długości euklidesowe, `isVisible` (`blockedRayCount < 4`), `canShoot`, `effectiveCover`, `computedHitChance`, `HitChanceBreakdown` oraz deterministyczną klasyfikację pudła `classifyMissFromCoverReport` (`'cover' | 'evaded' | 'inaccurate'`).

## 5. `SaveGameState` i Polityka Migracji
- Aktualna wersja schematu: **`SAVE_SCHEMA_VERSION = 2`** (migracja `v1 -> v2` zeruje stary `heroRemainingMp` w `player_turn` oraz wymusza `enemy.intent = null`).
- Przechowuje `masterSeed`, `rngState`, `nextUid`, `phase: GamePhase`, `booksById`, `bookshop`, `meta`, `activeDream`, `lastDreamSummary`.
- Przy wczytaniu starszego zapisu `migrations.ts` podnosi strukturę krok po kroku `vN -> vN+1`.
- Po migracji `saveSerializer.ts` sanitizuje referencje za pomocą `registry.tryGet(id)` — usunięcie treści w nowej wersji gry powoduje bezpieczną degradację (z ostrzeżeniem, w tym degradację książki z usuniętymi domenami do zwykłej książki `primaryDomainId: null`) zamiast błędu wczytania.

## 6. Komunikacja (`DomainEvent`, `GameCommand`, `GameEvents`)
- Silniki `core/` są czystymi funkcjami synchronicznymi zwracającymi nowy stan oraz `readonly DomainEvent[]` (w tym `EnemyTurnPhaseStarted`, `EntityDefended`, `AbilityMissed` oraz pola trajektorii/HP).
- `GameSession.dispatch(cmd: GameCommand)` orkiestruje wszystkie 6 faz gry przez typowane komendy (`bookshop/*`, `ritual/*`, `dream/*`, `arena/*`, `vendor/*`, `summary/claim`).
- `src/game/runtime.ts` mapuje `DomainEvent[]` na czystą szynę `TypedEventBus` (`GameEvents`), zawierającą także zdarzenia prezentacji i playbacku (`arena:playback_state`, `arena:playback_control`, `arena:visual_event_played`, `arena:visual_vitals`, `arena:tile_hovered` z `movePreview`).
