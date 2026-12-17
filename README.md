# GraBookReaders

![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Phaser](https://img.shields.io/badge/Phaser-3.88-8B5CF6)
![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-3.0-6E9F18?logo=vitest&logoColor=white)

Koncept gry i grywalny prototyp łączący zarządzanie księgarnią z turową strategią roguelite w widoku z góry. Projekt powstał w TypeScript z użyciem Phaser 3, Vite i Vitest w celu przetestowania pętli rozgrywki, mechanik walki na siatce oraz architektury silnika i narzędzi balansujących.

## Założenia rozgrywki

Rozgrywka dzieli się na 6 faz (`GamePhase`) tworzących zamkniętą pętlę:

1. **Księgarnia (`bookshop`)** - układanie książek na półkach, dekoracje z aurami, obsługa fali klientów, zamówienia specjalne i meta-ulepszenia.
2. **Rytuał Snu (`dream_ritual`)** - wybór książek (spalanych przy rozpoczęciu wyprawy) i wylosowanie kandydatów bohaterów.
3. **Mapa Snu (`dream_map`)** - przechodzenie przez warstwową mapę DAG (5-7 warstw) prowadzącą do Bossa.
4. **Arena Snu (`dream_arena`)** - walka turowa na siatce 2D (MP, AP, Mana, 3 bronie, zdolności, obiekty interaktywne, telegrafy AoE, wielofazowi Bossowie).
5. **Obóz NPC (`dream_vendor`)** - spotkania z Kowalem, Magiem i Sklepikarzem w trakcie wyprawy.
6. **Podsumowanie Snu (`dream_summary`)** - przeliczenie telemetrii z wyprawy i pozostałych zasobów na 1-4 nowe książki (`I-XX`) o cechach wynikających z przebiegu gry.

## Wymagania i uruchomienie

Wymagany Node.js 20+ oraz npm.

```bash
npm install
npm run dev
```

Serwer deweloperski startuje domyślnie pod adresem `http://localhost:5173`.

### Komendy

- `npm run dev` - lokalny serwer deweloperski (Vite)
- `npm run build` - sprawdzenie typów (`tsc --noEmit`) i build produkcyjny do `dist/`
- `npm run preview` - podgląd zbudowanej wersji z `dist/`
- `npm run typecheck` - samo sprawdzenie typów TypeScript
- `npm test` - jednorazowe uruchomienie testów (Vitest)
- `npm run test:watch` - testy w trybie watch

## Narzędzia deweloperskie (tryb DEV)

Podczas pracy z `npm run dev` dostępne są narzędzia do edycji treści i balansowania (nie trafiają do produkcyjnego builda w `dist/`):

- **Dev Studio** (`http://localhost:5173/dev.html`) - 19 edytorów treści z atomowym zapisem do plików JSON i kopiami zapasowymi (`.devtools-backups`), 12 sekcji konfiguracji balansu, 4 bezgłowe symulatory (m.in. TTK walki, Monte Carlo syntezy książek, ekonomia księgarni) oraz hot-reload treści przez `/__dev_api/*`.
- **Live Drawer (`F9`)** - nakładka deweloperska dostępna bezpośrednio w grze do podglądu stanu i testowania w sandboxie.

## Architektura

Logika gry jest w pełni oddzielona od Phasera i warstwy DOM:

- `src/game/core/` - czysta logika domeny bez importów Phaser i DOM: siatka 2D, 2-poziomowe osłony i 4-liniowy LOS (Amanatides-Woo DDA z obsługą Diagonal Pinch), A*/Dijkstra, deterministyczny RNG (Mulberry32), walka, AI, ekonomia księgarni, serializacja zapisu (`SaveGameState` v2).
- `src/game/content/` - 25 plików JSON (`data/`), kompilacja 19 polimorficznych rejestrów treści oraz `customHandlers/`.
- `src/game/visual/` - rysowanie kafelków, obiektów i postaci 64x64 w czystym TypeScript, współdzielone między Phaserem a Dev Studio.
- `src/game/scenes/` - sceny Phaser 3 (`Boot`, `Bookshop`, `DreamMap`, `Arena`) i kolejka animacji walki.
- `src/ui/` - warstwa nakładek HTML/CSS (Vanilla TS) dla wszystkich 6 faz gry.
- `src/game/runtime.ts` i `src/game/events.ts` - Composition Root i typowana szyna zdarzeń łącząca warstwy.
- `src/devtools/` i `vite-plugins/` - Dev Studio, Live Drawer oraz middleware Vite dla lokalnego API zapisu JSON.

## Dokumentacja

Szczegółowe opisy techniczne znajdują się w katalogu `docs/`:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - warstwy, graf zależności, pętla gry, system osłon/LOS i RNG
- [docs/STRUCTURE_MAP.md](docs/STRUCTURE_MAP.md) - mapa wszystkich modułów, punktów wejścia i testów
- [docs/DATA_CONTRACTS.md](docs/DATA_CONTRACTS.md) - kontrakty danych i schemat `SaveGameState`
- [docs/EXTENDING_CONTENT.md](docs/EXTENDING_CONTENT.md) - dodawanie nowych treści do 19 rejestrów

## Stack

- TypeScript 5.7 (`strict`, `noUncheckedIndexedAccess`, `isolatedModules`)
- Phaser 3.88
- Vite 6
- Vitest 3
- Vanilla TypeScript / HTML / CSS
