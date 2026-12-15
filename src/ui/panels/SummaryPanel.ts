import { isSpecialDomainBook, type DomainId, type SaveGameState } from '../../game/core/shared/types';
import type { GameRuntime } from '../../game/runtime';
import { renderBookCard } from '../components/BookCard';
import { badge, btn, clearChildren, el, formatPercent } from '../components/domHelpers';
import { createProgressBar } from '../components/StatBar';
import type { UiPanel } from './types';

export class SummaryPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-modal-backdrop' });
  }

  render(state: SaveGameState): void {
    clearChildren(this.element);
    const summary = state.lastDreamSummary;
    if (!summary) return;

    const registries = this.runtime.getRegistries();
    const isVictory = summary.outcome === 'victory';
    const bd = summary.scoreBreakdown;
    const t = summary.telemetry;

    const header = el(
      'div',
      { className: 'ui-modal-header' },
      el(
        'div',
        undefined,
        el('div', {
          className: 'ui-modal-title',
          style: { color: isVictory ? '#34d399' : '#f87171' },
          text: isVictory
            ? 'Sen Ukończony — Zwycięstwo!'
            : 'Przebudzenie — Bohater Poległ',
        }),
        el('div', {
          className: 'ui-modal-subtitle',
          text: `Oczyszczone areny: ${t.arenasCleared}/${t.totalArenas} • Pokonani wrogowie: ${t.enemiesDefeated} • Bossowie: ${t.bossesDefeated.length} • Obiekty: ${t.interactablesUsed} • Wymiany: ${t.vendorTradesCount}`,
        }),
      ),
      badge(`Wynik: ${summary.totalScore} pkt`, {
        colorHex: isVictory ? '#34d399' : '#fbbf24',
      }),
    );

    const body = el('div', { className: 'ui-modal-body' });

    // Rozbicie punktacji i rozkład domen
    const topGrid = el('div', { className: 'grid-2' });

    const table = el(
      'table',
      { className: 'score-table' },
      this.scoreRow('Punkty za akcje w śnie', `+${bd.actionScore}`),
      this.scoreRow('Bonusy kamieni milowych', `+${bd.milestoneBonus}`),
      this.scoreRow('Niewydane zasoby i esencja', `+${bd.remainingResourceScore}`),
      this.scoreRow('Rezonans spalonych książek', `+${bd.consumedResonanceBonus}`),
      this.scoreRow('Suma bazowa', `${bd.rawSubtotal}`),
      this.scoreRow(
        `Mnożnik wyniku (${isVictory ? 'Zwycięstwo' : 'Porażka'})`,
        `×${bd.outcomeMultiplier.toFixed(2)}`,
      ),
      this.scoreRow('Wynik całkowity', `${bd.totalScore} pkt`, true),
    );

    topGrid.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Podsumowanie punktacji snu' }),
        table,
      ),
    );

    // Prawdopodobieństwo domen i szansa na księgę specjalną
    const domainsBox = el(
      'div',
      { className: 'card-box' },
      el('div', {
        className: 'section-title',
        text: 'Aktywność domenowa i szansa na księgę specjalną',
      }),
    );

    const specialChance = bd.specialBookChance ?? 0;
    domainsBox.appendChild(
      el(
        'div',
        { className: 'stack-sm' },
        el(
          'div',
          { className: 'row-wrap' },
          badge(`Szansa na księgę specjalną: ${formatPercent(specialChance)}`, {
            colorHex: specialChance > 0 ? '#facc15' : '#64748b',
          }),
        ),
        el('div', {
          className: 'muted',
          text: 'Każdy sen daje co najmniej 2 zwykłe księgi (więcej przy lepszym wyniku). Rzadkie księgi domenowe to dodatkowa premia za aktywność w śnie.',
        }),
      ),
    );

    const domainProbs = Object.entries(bd.domainProbabilities)
      .filter(([, prob]) => prob !== undefined && prob > 0)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));

    if (domainProbs.length === 0) {
      domainsBox.appendChild(
        el('div', {
          className: 'empty-state',
          text: 'Brak aktywności domenowej w tym śnie — wszystkie wyśnione księgi są zwykłe.',
        }),
      );
    } else {
      for (const [rawId, prob] of domainProbs) {
        if (prob === undefined) continue;
        const dom = registries.domains.tryGet(rawId as DomainId);
        domainsBox.appendChild(
          createProgressBar({
            label: dom?.name ?? rawId,
            current: Math.round(prob * 100),
            max: 100,
            color: dom?.colorHex ?? '#818cf8',
            sublabel: formatPercent(prob),
          }),
        );
      }
    }
    topGrid.appendChild(domainsBox);
    body.appendChild(topGrid);

    // Wyśnione książki
    const specialBooks = summary.generatedBooks.filter(isSpecialDomainBook);
    const commonBooks = summary.generatedBooks.filter((book) => !isSpecialDomainBook(book));

    body.appendChild(
      el('div', {
        className: 'section-title',
        text: `Wyśnione księgi (${summary.generatedBooks.length}: ${commonBooks.length} zwykłe${
          specialBooks.length > 0 ? `, ${specialBooks.length} ★ specjalne` : ''
        })`,
      }),
    );

    if (specialBooks.length > 0) {
      const specialGrid = el('div', { className: 'grid-2' });
      for (const book of specialBooks) {
        specialGrid.appendChild(renderBookCard(book, registries));
      }
      body.appendChild(
        el(
          'div',
          { className: 'card-box highlight' },
          el('div', {
            className: 'section-title',
            text: `★ Rzadkie księgi z oznaczeniem (${specialBooks.length})`,
          }),
          specialGrid,
        ),
      );
      if (commonBooks.length > 0) {
        body.appendChild(
          el('div', {
            className: 'section-title',
            text: `Zwykłe księgi bez oznaczeń (${commonBooks.length})`,
          }),
        );
      }
    } else {
      body.appendChild(
        el('div', {
          className: 'muted',
          text: 'W tym śnie nie udało się zdobyć rzadkiej księgi domenowej. Używaj zdolności, pokonuj bossów i pal księgi specjalne w rytuale, aby zwiększyć szansę.',
        }),
      );
    }

    if (commonBooks.length > 0) {
      const commonGrid = el('div', { className: 'grid-2' });
      for (const book of commonBooks) {
        commonGrid.appendChild(renderBookCard(book, registries));
      }
      body.appendChild(commonGrid);
    }

    const footer = el(
      'div',
      { className: 'ui-modal-footer' },
      el('span', {
        className: 'muted',
        text: 'Wyśnione książki trafią do Twojej księgarni — sprzedaj je klientom lub spal w kolejnym śnie.',
      }),
      btn(
        'Odbierz Książki i wróć do Księgarni',
        () => {
          this.runtime.bus.emit('command:request', { type: 'summary/claim' });
        },
        { variant: 'primary' },
      ),
    );

    this.element.appendChild(el('div', { className: 'ui-modal' }, header, body, footer));
  }

  destroy(): void {
    this.element.remove();
  }

  private scoreRow(label: string, value: string, isTotal = false): HTMLTableRowElement {
    return el(
      'tr',
      { className: isTotal ? 'total-row' : undefined },
      el('td', { text: label }),
      el('td', { text: value }),
    );
  }
}
