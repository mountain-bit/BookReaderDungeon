# Warstwa Content (`src/game/content/`)

## Cel modułu
Przechowuje deklaratywne dane treści gry w 25 plikach JSON (`src/game/content/data/**`), opcjonalne handlery rozszerzeń TypeScript (`src/game/content/customHandlers/**`), warstwę kompilacji dla 19 rejestrów oraz funkcję `createGameRegistries()` budującą zamrożony zestaw rejestrów z `DEFAULT_CONTENT_PACK`.

## Publiczne API
- `index.ts`: `DEFAULT_CONTENT_PACK`, `DEFAULT_BALANCE_CONFIG_FROM_JSON`, `DEFAULT_CUSTOM_HANDLERS`, `createGameRegistries(): GameRegistries`
- Eksportowane tablice skompilowanych definicji (`*_DEFINITIONS`) oraz funkcje `register*` w podfolderach domenowych.
- `customHandlers/index.ts`: `DEFAULT_CUSTOM_HANDLERS: CustomHandlerCatalog`.

## Punkty rozszerzeń
- Edycja lub dodanie nowych wpisów odbywa się w plikach JSON `src/game/content/data/*.json` (lub przez Studio DevTools pod `/dev.html`) oraz w bibliotekach `src/game/content/data/libraries/*.json`.
- Nietypowe mechaniki wykraczające poza deklaratywny DSL podpinamy przez `customHandlerId` w `src/game/content/customHandlers/*`.
- Wszystkie definicje przechodzą walidację prefiksów, schematu i referencji krzyżowych (`compileContentPack()` / `validateGameRegistries()`).

## Zależności
- `src/game/core/shared/*`
- `src/game/core/registry/*`
- `src/game/core/balance/*`
- `src/game/core/blueprints/*`

## Zakazy
- **ZERO** importów `phaser` oraz **ZERO** `window`, `document`, `localStorage`.
- **ZERO** logiki pętli gry, scen czy zależności od `src/devtools/**`.

## Mapa plików
| Folder / Plik | Rejestr / Rola | Dane źródłowe | Status |
|---|---|---|---|
| `index.ts` | Bootstrap `DEFAULT_CONTENT_PACK` + kompilacja 19/19 | `data/manifest.json`, `data/balanceConfig.json` | Zmigrowany na JSON + Compiler |
| `data/` | 25 plików JSON (19 rejestrów, 4 biblioteki, `manifest.json`, `balanceConfig.json`) | Bare JSON arrays `[]` + obiekty konfiguracji | Komplet 25/25 |
| `customHandlers/` | Ręczne handlery TS (escape hatch dla skomplikowanych zachowań) | `heroHandlers.ts`, `aiHandlers.ts`, `interactableHandlers.ts`, `bookshopVendorHandlers.ts` | Komplet |
| `domains/` | `domains` (`domain:`) | `data/domains.json` | JSON + `domainCompiler` |
| `classes/`, `weapons/`, `armors/`, `shields/`, `items/`, `feats/`, `abilities/`, `statuses/` | 8 rejestrów bohatera i RPG | `data/{classes,weapons,armors,shields,items,feats,abilities,statuses}.json` | JSON + `heroContentCompiler` |
| `ai/`, `enemies/`, `bosses/` | `aiBehaviors`, `enemies`, `bosses` + profile broni wrogów | `data/{aiBehaviors,enemies,bosses}.json`, `libraries/enemyWeaponProfiles.json` | JSON + `aiCompiler`/`enemyCompiler` |
| `interactables/` | `interactables` (`interactable:`) | `data/interactables.json` | JSON + `interactableCompiler` |
| `vendors/` | `vendors` (`vendor:`) | `data/vendors.json` | JSON + `vendorCompiler` |
| `bookshop/{shelves,decorations,upgrades,customers,events}/` | 5 rejestrów księgarni i meta-progresji | `data/{shelves,decorations,upgrades,customers,shopEvents}.json` | JSON + `bookshopCompiler` |
| `registryIntegrity.test.ts` | Test integralności | Komplet 19/19 rejestrów + walka + sen + księgarnia | Zaliczone |
