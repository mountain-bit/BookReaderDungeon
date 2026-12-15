# GraBookReaders

Szablon projektu gry strategicznej / roguelite z widokiem z góry (**TypeScript + Vite + Phaser 3 + Vitest**).

## Komendy

```bash
npm install        # instalacja zależności
npm run dev        # serwer deweloperski (Vite)
npm run build      # sprawdzenie typów + build produkcyjny
npm run typecheck  # samo sprawdzenie typów TypeScript
npm test           # uruchomienie testów jednostkowych (Vitest)
```

## Struktura projektu

- `src/game/core/` — czysta logika gry niezależna od silnika (siatka, deterministyczny RNG, przyszły pathfinding, walka, zasady tur) — łatwa do testowania w Vitest.
- `src/game/scenes/` — sceny Phaser 3 (`BootScene` do generowania/ładowania tekstur, `GameScene` do renderowania i sterowania).
- `src/game/events.ts` — typowana szyna zdarzeń (`eventBus`) łącząca Phasera z nakładką HTML HUD.
- `src/game/config.ts` — konfiguracja instancji `Phaser.Game`.
- `src/styles/main.css` i `index.html` — warstwa UI/HUD w HTML/CSS nad canvasem.
