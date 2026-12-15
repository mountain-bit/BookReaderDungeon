# Warstwa HTML/DOM UI (`src/ui/`)

## Cel modułu
Dostarcza pełną warstwę interfejsu użytkownika (HUD, panele boczne, modale i powiadomienia) w czystym Vanilla TypeScript DOM nad płótnem Phaser 3. Wszystkie interakcje gracza zamienia na komendy `GameCommand` lub zdarzenia trybu UI publikowane na szynie `runtime.bus` (`'command:request'`, `'arena:targeting_changed'`, `'bookshop:mode_changed'`).

## Publiczne API
- `UIManager` — główny kontroler montowany na `#ui-root`, zarządzający górnym paskiem narzędzi (`Zapisz`, `Nowa Gra`), `ToastHost`, przełączaniem paneli dla 6 faz `GamePhase`, odświeżaniem po `'content:reloaded'` oraz odroczeniem `dream_summary` do końca animacji zgonu bohatera.
- `components/*` — reużywalne klocki DOM: `domHelpers.ts`, `BookCard.ts` (zwykłe vs rzadkie książki domenowe), `StatBar.ts`, `ToastHost.ts`.
- `panels/*` — 6 wyspecjalizowanych widoków faz gry implementujących kontrakt `UiPanel`:
  - `BookshopPanel` (`bookshop` — w tym zlecenia ogólne i specjalne)
  - `RitualPanel` (`dream_ritual` — z oznaczeniem `Ruch / 1 AP`)
  - `DreamMapPanel` (`dream_map`)
  - `ArenaPanel` (`dream_arena` — ekonomia `Ruch / 1 AP` + bank ruchu, inspektor broni/zasięgu/AP wroga bez intencji, blokada docka podczas tury wrogów, kontrolki `Tempo: 1×/2×` i `Pomiń`, zsynchronizowany HUD i Dziennik Walki z `visual_vitals` / `visual_event_played`)
  - `VendorPanel` (`dream_vendor`)
  - `SummaryPanel` (`dream_summary` — podział na rzadkie księgi specjalne i gwarantowane zwykłe książki)

## Punkty rozszerzeń
- Nowe fazy gry podpinamy poprzez dodanie klasy implementującej `UiPanel` w `src/ui/panels/` i rejestrację w `UIManager.createPanelForPhase`.
- Nowe elementy treści (domeny, klasy, bronie, półki, dekoracje, meta-ulepszenia, vendorzy, statusy) renderują się automatycznie na podstawie zamrożonych rejestrów `runtime.getRegistries()`.

## Zależności
- `src/game/runtime.ts`, `src/game/events.ts`.
- Czyste funkcje pomocnicze odczytu z `src/game/core/` (`bookshopPricing`, `metaUpgrades`, `heroGenerator`, `statCalculator`, `equipment`, `grid`, `coverLos`, `rng`, `registry/*`, `shared/*`).

## Zakazy
- **ZERO** importów `phaser` oraz `src/devtools/**`.
- **ZERO** importów z `src/game/content/**` (wszystkie definicje wyłącznie przez `runtime.getRegistries()`).
- **ZERO** mutacji `SaveGameState` ani `*Definition` — każda zmiana stanu przechodzi wyłącznie przez `runtime.bus.emit('command:request', ...)` lub metody `runtime`.

## Mapa plików
| Plik | Rola | Kluczowe eksporty |
|---|---|---|
| `UIManager.ts` | Orkiestrator fazy UI, pasek górny i `ToastHost` | `UIManager` |
| `components/domHelpers.ts` | Typowane pomocniki budowy DOM | `el`, `btn`, `badge`, `clearChildren`, `formatPercent` |
| `components/BookCard.ts` | Karta książki (poziom rzymski, cechy domen, moc, cena, akcje) | `renderBookCard` |
| `components/StatBar.ts` | Paski postępu (HP/Mana/udział domen) i kropki AP/MP | `createProgressBar`, `createPipRow` |
| `components/ToastHost.ts` | Kolejka powiadomień (info/success/warning/error) | `ToastHost` |
| `panels/types.ts` | Wspólny interfejs panelu fazy gry | `UiPanel` |
| `panels/BookshopPanel.ts` | Zarządzanie księgarnią, półkami, meblami, ulepszeniami i zleceniami | `BookshopPanel` |
| `panels/RitualPanel.ts` | Modal 2-etapowego Rytuału Snu (wybór książek -> wybór bohatera) | `RitualPanel` |
| `panels/DreamMapPanel.ts` | HUD mapy snu, legenda węzłów, szybkie wejście i stan bohatera | `DreamMapPanel` |
| `panels/ArenaPanel.ts` | HUD taktyczny: 3 sloty broni, zdolności, 4-ray Cover/LOS i dziennik | `ArenaPanel` |
| `panels/VendorPanel.ts` | Modal obozu handlarzy (Kowal, Mag, Sklepikarz) i wybór slotu broni | `VendorPanel` |
| `panels/SummaryPanel.ts` | Modal podsumowania snu, rozbicie punktacji i odbiór wyśnionych książek | `SummaryPanel` |
