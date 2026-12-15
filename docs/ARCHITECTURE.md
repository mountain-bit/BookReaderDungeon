# Architektura systemu — GraBookReaders

## 1. Warstwy i acykliczny graf zależności
Projekt oddziela deterministyczną logikę gry od renderowania (Phaser 3) oraz warstwy HTML UI:

```text
core/shared/ids.ts   (liść grafu — 0 importów)
   ▲
core/grid.ts, core/rng.ts
   ▲
core/coverLos.ts, core/pathfinding.ts
   ▲
core/shared/*        (types, combatTypes, dreamTypes, domainEvents, roman, errors)
   ▲
core/registry/*      (ContentRegistry, definitions [19 interfejsów], GameRegistries, validation)
   ▲
   ├── core/books/*       ──► core/hero/* ──► core/combat/* ──► core/dream/*
   ├── core/bookshop/*    ◄── (korzysta tylko z core/books/bookFactory)
   └── core/persistence/*
         ▲
   core/session/GameSession.ts
         ▲
   src/game/runtime.ts ◄── src/game/content/* (zależy wyłącznie od core/shared i core/registry)
         ▲
   src/game/events.ts (pure-TS TypedEventBus) ──► src/game/scenes/* (Phaser 3) & src/ui/* (DOM)
```

## 2. Zasada `Definition` vs `Instance`/`State` oraz Polimorfizm
- **`*Definition`** (zdefiniowane w `core/registry/definitions.ts`, tworzone w `src/game/content/**`, trzymane w `ContentRegistry<T, TId>`): niemutowalne obiekty lub klasy posiadające metody i hooki polimorficzne (`CombatHookProvider`, `evaluateBookPlacement`, `decideTurn`, `executeInteract`, `generateOffers`, `applyToMeta`). Po załadowaniu wszystkie 19 rejestrów są zamrażane (`freeze()`).
- **`*Instance` / `*State`** (zdefiniowane w `core/shared/`): płaskie, niemodyfikowalne strukturami JSON obiekty przechowujące wyłącznie ID referencji (np. `weaponId`, `enemyId`, `shelfId`) oraz dynamiczny stan (np. `currentHp`, `stacks`, `usesRemaining`). Zero funkcji i klas.
- **Zero `switch` po ID:** silniki w `core/` wywołują metody na definicji pobranej przez `registries.<rejestr>.get(id)`.

## 3. Pętla gry i 6 faz `GamePhase`
1. `bookshop` — dzień w księgarni: układanie książek na półkach, dekoracje, obsługa fali klientów, zamówienia specjalne, ulepszenia meta.
2. `dream_ritual` — wybór `1..maxDreamBookSlots` książek (spalanych przy zatwierdzeniu) i wylosowanie kandydatów bohaterów.
3. `dream_map` — nawigacja po warstwowej mapie snu (DAG 5–7 warstw prowadzący do Bossa).
4. `dream_arena` — turowa walka na siatce (MP, AP, Mana, 3 bronie, zdolności, obiekty interaktywne, telegrafy AoE, wielofazowi Bossowie).
5. `dream_vendor` — obóz NPC w trakcie snu (Kowal, Mag, Sklepikarz).
6. `dream_summary` — przeliczenie telemetrii i pozostałych zasobów na `1..4` nowych książek `I–XX` o cechach domenowych wynikających z akcji gracza.

## 4. Deterministyczny `SeededRng`
- Silnik używa algorytmu Mulberry32 (`src/game/core/rng.ts`).
- `getState()` i `setState()` gwarantują powtarzalność w razie zapisu/wznowienia w środku tury czy po rerollu.
- `fork(salt)` tworzy niezależne sub-generatory (np. osobne ziarno dla każdej areny na mapie snu).

## 5. System 2-poziomowych osłon i 4-liniowego LOS (`coverLos.ts`)
- Zdefiniowane dwa typy osłon: `half` (półosłona: murek `low_cover`, zarośla `brush`, średnie obiekty, inne jednostki — obniża celność, nie blokuje widoczności) oraz `full` (pełna osłona: `wall`, nieścięte drzewo `ancient_tree` — blokuje strzał i widoczność).
- Od 2 bliższych celowi narożników pola atakującego prowadzone są linie do 2 dalszych narożników pola celu (4 promienie `2×2` z insetem `CORNER_EPSILON = 0.02`, symetria 45°, algorytm Amanatides-Woo 2D DDA + obsługa Diagonal Pinch).
- Cel jest widoczny, gdy co najmniej 1 z 4 linii nie trafia w pełną osłonę. Finalne `hitChance` integruje wagi 4 linii, ich dokładne długości euklidesowe względem `optimalRange` oraz `defenderEvasion` w jednym wspólnym rzucie.
- Domyślna opcja `ignoreAttackerAdjacentHalfCover: true` pozwala wychylać się nad przyległą statyczną półosłoną bez kary dla wychodzącego strzału.
