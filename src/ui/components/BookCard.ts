import type { GameRegistries } from '../../game/core/registry/GameRegistries';
import {
  getBookRarity,
  isSpecialDomainBook,
  toRomanLevel,
  type BookInstance,
} from '../../game/core/shared/types';
import { badge, el } from './domHelpers';

export interface BookCardOptions {
  readonly selected?: boolean;
  readonly onSelect?: () => void;
  readonly askingPrice?: number;
  readonly demandDelta?: number;
  readonly synergies?: readonly string[];
  readonly subtitle?: string;
  readonly actions?: readonly HTMLElement[];
}

export function renderBookCard(
  book: BookInstance,
  registries: Pick<GameRegistries, 'domains'>,
  options: BookCardOptions = {},
): HTMLElement {
  const primaryDomain =
    book.primaryDomainId !== null ? registries.domains.tryGet(book.primaryDomainId) : undefined;
  const isSpecial = isSpecialDomainBook(book);
  const rarity = getBookRarity(book);
  const accentHex = isSpecial ? (primaryDomain?.colorHex ?? '#f59e0b') : '#64748b';

  const classes = ['book-card'];
  if (!isSpecial || rarity === 'common') {
    classes.push('book-card--common');
  } else if (rarity === 'masterwork') {
    classes.push('book-card--special', 'book-card--masterwork');
  } else {
    classes.push('book-card--special');
  }
  if (options.onSelect) classes.push('selectable');
  if (options.selected) classes.push('selected');

  const card = el('div', {
    className: classes.join(' '),
    style: { borderLeftColor: accentHex },
    onClick: options.onSelect,
  });

  const badges = el('div', { className: 'book-card-badges' });
  if (rarity === 'masterwork') {
    badges.appendChild(el('span', { className: 'book-rarity-badge', text: '✦ Arcydzieło' }));
  } else if (rarity === 'special') {
    badges.appendChild(el('span', { className: 'book-rarity-badge', text: '★ Specjalna' }));
  }
  badges.appendChild(
    el('span', { className: 'book-level-badge', text: `Poz. ${toRomanLevel(book.level)}` }),
  );

  const header = el(
    'div',
    { className: 'book-card-header' },
    el('div', { className: 'book-card-title', text: book.title }),
    badges,
  );
  card.appendChild(header);

  if (options.subtitle) {
    card.appendChild(el('div', { className: 'muted', text: options.subtitle }));
  }

  const traitsRow = el('div', { className: 'row-wrap' });
  if (!isSpecial) {
    traitsRow.appendChild(
      el('span', {
        className: 'trait-pill trait-pill--plain',
        text: 'Zwykły tom (bez oznaczeń)',
      }),
    );
  } else {
    for (const trait of book.traits) {
      const def = registries.domains.tryGet(trait.domainId);
      const label = `${def?.name ?? trait.domainId} ${toRomanLevel(trait.level)}`;
      traitsRow.appendChild(
        badge(label, {
          colorHex: def?.colorHex ?? '#94a3b8',
          title: def?.description,
          className: 'trait-pill',
        }),
      );
    }
  }
  card.appendChild(traitsRow);

  const priceLabel =
    options.askingPrice !== undefined
      ? `Cena: ${options.askingPrice}g (baza ${book.baseValue}g)`
      : `Wartość: ${book.baseValue}g`;

  const metaLeft = el('span', { text: `Moc: ${book.powerScore}` });
  const metaRight = el('span', { className: 'gold-text', text: priceLabel });
  card.appendChild(el('div', { className: 'book-card-meta' }, metaLeft, metaRight));

  if (options.demandDelta !== undefined && options.demandDelta !== 0) {
    const sign = options.demandDelta > 0 ? '+' : '';
    const pct = Math.round(options.demandDelta * 100);
    const demandColor = options.demandDelta > 0 ? '#34d399' : '#f87171';
    card.appendChild(
      el('div', {
        className: 'muted',
        style: { color: demandColor, fontSize: '11px' },
        text: `Popyt: ${sign}${pct}%${
          options.synergies && options.synergies.length > 0
            ? ` • ${options.synergies.join(', ')}`
            : ''
        }`,
      }),
    );
  } else if (options.synergies && options.synergies.length > 0) {
    card.appendChild(
      el('div', {
        className: 'muted',
        style: { color: '#93c5fd', fontSize: '11px' },
        text: `Synergie: ${options.synergies.join(', ')}`,
      }),
    );
  }

  if (options.actions && options.actions.length > 0) {
    const actionsEl = el('div', { className: 'book-card-actions' }, ...options.actions);
    card.appendChild(actionsEl);
  }

  return card;
}
