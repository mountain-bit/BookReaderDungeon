# 📚 GraBookReaders

> **Koncept gry / prototyp** hybrydy zarządzania księgarnią i turowej strategii roguelite — sprzedawaj książki za dnia, spalaj je w rytuale snu w nocy, walcz na taktycznej siatce i zamieniaj swoje czyny w nowe tomy na półki.

![Status](https://img.shields.io/badge/Status-Koncept%20%2F%20Prototyp-F59E0B)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Phaser](https://img.shields.io/badge/Phaser-3.88-8B5CF6)
![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-3.0-6E9F18?logo=vitest&logoColor=white)

> [!NOTE]
> Projekt jest **konceptem gry i grywalnym prototypem** stworzonym w celu weryfikacji pętli rozgrywki, mechanik taktycznych oraz architektury silnika i narzędzi balansujących.

---

## ✨ O projekcie

**GraBookReaders** to prototyp gry łączącej spokojną ekonomię prowadzenia magicznej księgarni z głęboką, deterministyczną walką turową roguelite w widoku z góry. Każda wyprawa we śnie jest napędzana książkami z Twoich półek — a jej przebieg i telemetria pozwalają zsyntetyzować zupełnie nowe tomy (`I–XX`), które wracają do sklepu i napędzają kolejną pętlę rozwoju.

### Pętla rozgrywki (6 faz)

```text
  ┌──────────────┐     ┌────────────────┐     ┌──────────────┐
  │ 1. Księgarnia│ ──► │ 2. Rytuał Snu  │ ──► │ 3. Mapa Snu  │
  │  (bookshop)  │     │ (dream_ritual) │     │ (dream_map)  │
  └──────────────┘     └────────────────┘     └──────┬───────┘
         ▲                                           │
         │                                           ▼
  ┌──────┴───────┐     ┌────────────────┐     ┌──────────────┐
  │6. Podsumowanie│ ◄── │  5. Obóz NPC   │ ◄── │ 4. Arena Snu │
  │(dream_summary)│     │ (dream_vendor) │     │(dream_arena) │
  └──────────────┘     └────────────────┘     └──────────────┘
```

1. **Księgarnia (`bookshop`)** — układanie książek na półkach, dekoracje z aurami, obsługa fali klientów, zamówienia specjalne i meta-ulepszenia.
2. **Rytuał Snu (`dream_ritual`)** — wybór książek (spalanych przy rozpoczęciu rytuału) oraz losowanie kandydatów bohaterów.
3. **Mapa Snu (`dream_map`)** — nawigacja po warstwowej mapie DAG (5–7 warstw) prowadzącej do starcia z Bossem.
4. **Arena Snu (`dream_arena`)** — turowa walka na siatce 2D (MP, AP, Mana, 3 bronie, zdolności, obiekty interaktywne, telegrafy AoE, wielofazowi Bossowie).
5. **Obóz NPC (`dream_vendor`)** — spotkania z Kowalem, Magiem i Sklepikarzem w trakcie wyprawy.
6. **Podsumowanie Snu (`dream_summary`)** — przeliczenie telemetrii i pozostałych zasobów na `1–4` nowych książek `I–XX` o cechach domenowych wynikających z akcji gracza.

---

## 🚀 Szybki start

### Wymagania
- **Node.js** 20+
- **npm** 10+

### Instalacja i uruchomienie

```bash
# 1. Instalacja zależności
npm install

# 2. Uruchomienie serwera deweloperskiego (domyślnie http://localhost:5173)
npm run dev
```

### Dostępne komendy

| Komenda | Opis |
| :--- | :--- |
| `npm run dev` | Uruchamia lokalny serwer deweloperski Vite (`http://localhost:5173`) |
| `npm run build` | Sprawdza typy TypeScript (`tsc --noEmit`) i buduje paczkę produkcyjną (`dist/`) |
| `npm run preview` | Lokalny podgląd zbudowanej wersji produkcyjnej |
| `npm run typecheck` | Weryfikacja typów TypeScript w trybie ścisłym (`strict`, `noUncheckedIndexedAccess`) |
| `npm test` | Jednorazowe uruchomienie pełnego zestawu testów w Vitest |
| `npm run test:watch` | Uruchomienie testów Vitest w trybie watch |

---

## 🛠️ Dev Studio i narzędzia deweloperskie

W trybie deweloperskim (`npm run dev`) projekt udostępnia kompletny zestaw narzędzi projektowych i balansujących (całkowicie pomijany w buildzie produkcyjnym `dist/`):

- **Dev Studio (`/dev.html`)** — otwórz `http://localhost:5173/dev.html`, aby uzyskać dostęp do:
  - **19 edytorów treści** z atomowym zapisem do plików JSON i automatycznymi kopiami zapasowymi (`.devtools-backups`),
  - **12 sekcji konfiguracji balansu** i krzywych numerycznych,
  - **4 symulatorów bezgłowych** (m.in. symulator walki TTK, synteza książek Monte Carlo, ekonomia księgarni),
  - **Hot-reloadu treści na żywo** przez lokalne API Vite (`/__dev_api/*`).
- **Live Drawer (`F9`)** — wbudowana nakładka deweloperska w grze do podglądu stanu sesji i szybkiego testowania w sandboxie.

---

## 🏗️ Architektura i kluczowe rozwiązania

Projekt opiera się na ścisłym rozdziale 5 warstw i acyklicznym grafie zależności, dzięki czemu cała logika domeny jest w 100% niezależna od Phasera i przeglądarkowego DOM:

- **Deterministyczny silnik (`SeededRng`)** — algorytm Mulberry32 z serializacją stanu (`getState`/`setState`) oraz rozwidlaniem ziaren (`fork(salt)`).
- **System 2-poziomowych osłon i 4-liniowego LOS** — półosłony (`half`) i pełne osłony (`full`), 4 promienie `2×2` (algorytm Amanatides-Woo 2D DDA + obsługa *Diagonal Pinch*), A*/Dijkstra oraz 6 wzorców AoE.
- **Architektura `Definition` vs `Instance` + 19 rejestrów polimorficznych** — niemutowalne, zamrażane definicje z hookami polimorficznymi (zero gigantycznych `switch (def.id)`) oraz płaskie, w 100% JSON-owe stany zapisu (`SaveGameState` v2 z migracjami).
- **Kompilator blueprintów i DSL** — definicje treści w 25 plikach JSON (`src/game/content/data/`) kompilowane do typowanych rejestrów.
- **Współdzielony renderer 2D (`src/game/visual/`)** — rysowanie kafelków, obiektów i postaci 64×64 w czystym TypeScript, współdzielone między Phaserem a Dev Studio.

### Struktura katalogów

```text
src/
├── game/
│   ├── core/          # Czysta logika domeny (0 importów Phaser/DOM): siatka, LOS, AI, walka, księgarnia, zapis
│   ├── content/       # 25 plików JSON, customHandlers i kompilacja 19 rejestrów treści
│   ├── visual/        # Współdzielone rysowanie 2D (pure TS)
│   ├── scenes/        # Sceny Phaser 3 (Boot, Bookshop, DreamMap, Arena) i kolejka animacji
│   ├── events.ts      # Typowana szyna zdarzeń (TypedEventBus)
│   └── runtime.ts     # Composition Root łączący warstwy i hot-reload
├── ui/                # Nakładka HTML/DOM (Vanilla TS) dla wszystkich 6 faz gry
├── devtools/          # Dev Studio (/dev.html) oraz Live Drawer (F9) — tylko DEV
└── styles/            # Style CSS warstwy UI
vite-plugins/          # Middleware Vite dla /__dev_api/* (atomowy zapis JSON i HMR)
docs/                  # Dokumentacja techniczna projektu
```

---

## 📚 Dokumentacja techniczna

- [Architektura systemu (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md) — warstwy, graf zależności, pętla gry, LOS i deterministyczny RNG.
- [Centralna mapa struktur (`docs/STRUCTURE_MAP.md`)](docs/STRUCTURE_MAP.md) — pełny wykaz modułów, punktów wejścia i testów.
- [Kontrakty danych (`docs/DATA_CONTRACTS.md`)](docs/DATA_CONTRACTS.md) — schemat `SaveGameState` i typy domenowe.
- [Rozszerzanie treści (`docs/EXTENDING_CONTENT.md`)](docs/EXTENDING_CONTENT.md) — poradnik dodawania zawartości do 19 rejestrów.
- [Manifest pracy (`AGENTS.md`)](AGENTS.md) — twarde zasady architektoniczne i checklista weryfikacji.

---

## 🧪 Stack technologiczny

- **Język:** TypeScript 5.7 (`strict`, `noUncheckedIndexedAccess`, `isolatedModules`)
- **Silnik renderowania:** Phaser 3.88
- **UI:** Vanilla TypeScript + HTML/CSS
- **Bundler:** Vite 6
- **Testy:** Vitest 3
