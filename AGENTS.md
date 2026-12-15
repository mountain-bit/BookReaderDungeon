# AGENTS.md — Manifest pracy dla agentów AI w projekcie GraBookReaders

Projekt gry **GraBookReaders**: hybryda zarządzania księgarnią oraz turowej strategii roguelite.
Stack: **TypeScript 5.7** (`strict`, `noUncheckedIndexedAccess`, `isolatedModules`), **Vite 6**, **Phaser 3.88**, **Vitest 3**, Vanilla TS DOM UI.

## Komendy weryfikacji
```bash
npm run typecheck  # sprawdzenie typów (tsc --noEmit)
npm test           # testy jednostkowe i integracyjne (Vitest)
npm run build      # pełny build produkcyjny (tsc + vite build)
npm run dev        # lokalny serwer deweloperski
```

## Mapa 5 warstw projektu
1. `src/game/core/` — czysta logika domeny, silniki, rejestry, symulacja, zapis.
2. `src/game/content/` — definicje treści (19 rejestrów polimorficznych) bez logiki silnika.
3. `src/game/scenes/` — warstwa renderująca Phaser 3, kamery, animacje i wejście wskaźnika.
4. `src/ui/` — warstwa nakładek HTML/DOM (Vanilla TS), panele i modale.
5. `src/game/runtime.ts` + `src/game/events.ts` — Composition Root i szyna zdarzeń łącząca warstwy.

## 6 twardych zakazów architektonicznych
1. **ZERO** importów `phaser` oraz **ZERO** `window`/`document`/`localStorage` w `src/game/core/**`, `src/game/content/**` oraz `src/game/events.ts`.
2. **ZERO** importów z `src/game/content/**` wewnątrz `src/game/core/**` (wyłącznie DI przez `GameRegistries`).
3. **ZERO** importów `phaser` w `src/ui/**` oraz **ZERO** bezpośredniego dotykania DOM w `src/game/scenes/**`.
4. **ZERO** metod, funkcji czy klas wewnątrz `SaveGameState` i typów `*Instance`/`*State` (100% JSON) oraz **ZERO** mutowania definicji `*Definition`.
5. **ZERO** wielkich `switch (def.id)` w silnikach — zachowania realizujemy polimorficznie przez metody i hooki w `*Definition`.
6. Ścisła zgodność z `noUncheckedIndexedAccess: true`: gwarantowane definicje przez `registry.get(id)`, niepewne dane (np. save) przez `registry.tryGet(id)`.

## Nawigacja po dokumentacji
- Architektura i graf zależności: `docs/ARCHITECTURE.md`
- Centralna mapa plików i modułów: `docs/STRUCTURE_MAP.md`
- Dodawanie nowej treści (19 rejestrów): `docs/EXTENDING_CONTENT.md`
- Kontrakty danych i SaveGameState: `docs/DATA_CONTRACTS.md`
- Lokalne indeksy warstw: `src/game/core/INDEX.md`, `src/game/content/INDEX.md`, `src/game/scenes/INDEX.md` (docelowo także `ui/INDEX.md`).

## Definition of Done (Checklista)
- [ ] Kod jest w 100% zgodny z powyższymi 6 zakazami i nie wprowadza cykli importów.
- [ ] Dodanie/usunięcie pliku lub zmiana publicznego API zostały odzwierciedlone w najbliższym `INDEX.md` (i `docs/STRUCTURE_MAP.md` przy nowym podmodule).
- [ ] Nowe mechaniki i regresje są pokryte testami w Vitest (`*.test.ts`).
- [ ] Bramka weryfikacji przechodzi bez błędów: `npm run typecheck`, `npm test`, `npm run build`.
