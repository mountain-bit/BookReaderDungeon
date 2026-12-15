import { getWeaponDefinitionOrUnarmed } from '../../game/core/hero/equipment';
import { aggregateConsumedBooks } from '../../game/core/hero/heroGenerator';
import { calculateHeroStats } from '../../game/core/hero/statCalculator';
import {
  toRomanLevel,
  type BookInstance,
  type BookInstanceId,
  type DomainId,
  type HeroState,
  type SaveGameState,
} from '../../game/core/shared/types';
import type { GameRuntime } from '../../game/runtime';
import { renderBookCard } from '../components/BookCard';
import { badge, btn, clearChildren, el, formatPercent } from '../components/domHelpers';
import type { UiPanel } from './types';

export class RitualPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;
  private readonly selectedBookIds = new Set<BookInstanceId>();

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-modal-backdrop' });
  }

  render(state: SaveGameState): void {
    clearChildren(this.element);
    const dream = state.activeDream;
    if (!dream) return;

    if (!dream.ritualCommitted) {
      this.renderBookSelectionStep(state);
    } else {
      this.renderCandidateSelectionStep(state, dream.consumedBooks, dream.ritualCandidates, dream.rerollsRemaining);
    }
  }

  destroy(): void {
    this.selectedBookIds.clear();
    this.element.remove();
  }

  private renderBookSelectionStep(state: SaveGameState): void {
    const registries = this.runtime.getRegistries();
    const { booksById, bookshop, meta } = state;

    // Usuń nieaktualne ID książek z selekcji
    for (const id of [...this.selectedBookIds]) {
      if (!booksById[id]) {
        this.selectedBookIds.delete(id);
      }
    }

    const shelfBookIds = new Set<BookInstanceId>();
    for (const shelf of bookshop.shelves) {
      for (const id of shelf.slotBookIds) {
        if (id) shelfBookIds.add(id);
      }
    }

    const selectedBooks: BookInstance[] = [];
    for (const id of this.selectedBookIds) {
      const book = booksById[id];
      if (book) selectedBooks.push(book);
    }

    const preview =
      selectedBooks.length > 0 ? aggregateConsumedBooks(selectedBooks, meta) : null;

    const header = el(
      'div',
      { className: 'ui-modal-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'ui-modal-title', text: 'Rytuał Snu — Wybór Książek' }),
        el('div', {
          className: 'ui-modal-subtitle',
          text: `Wybierz 1–${meta.maxDreamBookSlots} książek do przeczytania przed snem. Wybrane książki zostaną zużyte, by ukształtować bohatera.`,
        }),
      ),
      badge(`Wybrano: ${selectedBooks.length} / ${meta.maxDreamBookSlots}`, {
        colorHex: selectedBooks.length > 0 ? '#fbbf24' : '#94a3b8',
      }),
    );

    const body = el('div', { className: 'ui-modal-body' });

    // Podgląd agregacji domen i poziomu
    const previewBox = el('div', { className: 'card-box highlight' });
    if (preview) {
      const domainKeys = Object.keys(preview.domainLevels);
      const domainBadges = el('div', { className: 'row-wrap' });
      if (domainKeys.length === 0) {
        domainBadges.appendChild(
          badge('Bez oznaczeń domenowych — czysty poziom startowy', {
            colorHex: '#64748b',
          }),
        );
      } else {
        for (const [rawDomainId, level] of Object.entries(preview.domainLevels)) {
          if (level === undefined) continue;
          const domainId = rawDomainId as DomainId;
          const def = registries.domains.tryGet(domainId);
          domainBadges.appendChild(
            badge(`${def?.name ?? domainId} ${toRomanLevel(level)}`, {
              colorHex: def?.colorHex ?? '#818cf8',
            }),
          );
        }
      }

      previewBox.appendChild(
        el(
          'div',
          { className: 'row-between' },
          el('strong', { text: `Przewidywany poziom startowy bohatera: ${preview.startingLevel}` }),
          el('span', { className: 'muted', text: `Łączna moc książek: ${preview.consumedBookPowerTotal}` }),
        ),
      );
      previewBox.appendChild(domainBadges);
      if (domainKeys.length === 0) {
        previewBox.appendChild(
          el('div', {
            className: 'muted',
            text: 'Zwykłe książki podnoszą poziom bohatera. Dodaj rzadką księgę specjalną, aby odblokować zdolności i premie domenowe.',
          }),
        );
      }
    } else {
      previewBox.appendChild(
        el('div', {
          className: 'muted',
          text: 'Kliknij karty książek poniżej, aby zobaczyć poziom startowy bohatera oraz kumulację cech domenowych.',
        }),
      );
    }
    body.appendChild(previewBox);

    // Siatka dostępnych książek
    const allBooks = Object.values(booksById).sort((a, b) => b.level - a.level || b.powerScore - a.powerScore);
    const booksGrid = el('div', { className: 'grid-2' });

    for (const book of allBooks) {
      const isSelected = this.selectedBookIds.has(book.id);
      const locationLabel = shelfBookIds.has(book.id) ? 'Na półce (zostanie zdjęta)' : 'W magazynie';
      booksGrid.appendChild(
        renderBookCard(book, registries, {
          selected: isSelected,
          subtitle: locationLabel,
          onSelect: () => {
            if (isSelected) {
              this.selectedBookIds.delete(book.id);
            } else if (this.selectedBookIds.size < meta.maxDreamBookSlots) {
              this.selectedBookIds.add(book.id);
            } else {
              this.runtime.bus.emit('toast', {
                kind: 'warning',
                message: `Możesz wybrać maksymalnie ${meta.maxDreamBookSlots} książki w jednym rytuale.`,
              });
              return;
            }
            this.render(state);
          },
        }),
      );
    }
    body.appendChild(booksGrid);

    const footer = el(
      'div',
      { className: 'ui-modal-footer' },
      btn(
        'Anuluj i wróć do Księgarni',
        () => {
          this.selectedBookIds.clear();
          this.runtime.bus.emit('command:request', { type: 'ritual/cancel' });
        },
        { variant: 'ghost' },
      ),
      btn(
        `Spal książki (${selectedBooks.length}) i wylosuj bohaterów`,
        () => {
          const ids = [...this.selectedBookIds];
          this.selectedBookIds.clear();
          this.runtime.bus.emit('command:request', {
            type: 'ritual/commit_books',
            bookIds: ids,
          });
        },
        {
          variant: 'primary',
          disabled: selectedBooks.length === 0,
        },
      ),
    );

    this.element.appendChild(el('div', { className: 'ui-modal' }, header, body, footer));
  }

  private renderCandidateSelectionStep(
    state: SaveGameState,
    consumedBooks: readonly BookInstance[],
    candidates: readonly HeroState[],
    rerollsRemaining: number,
  ): void {
    const header = el(
      'div',
      { className: 'ui-modal-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'ui-modal-title', text: 'Rytuał Snu — Wybierz Bohatera' }),
        el('div', {
          className: 'ui-modal-subtitle',
          text: `Przeczytane księgi (${consumedBooks.map((b) => b.title).join(', ')}) wyśniły ${candidates.length} kandydatów.`,
        }),
      ),
      btn(
        `Przerzuć kandydatów (${rerollsRemaining})`,
        () => {
          this.runtime.bus.emit('command:request', { type: 'ritual/reroll' });
        },
        {
          variant: 'accent',
          disabled: rerollsRemaining <= 0,
        },
      ),
    );

    const body = el('div', { className: 'ui-modal-body' });
    const grid = el('div', { className: 'grid-3' });

    for (let idx = 0; idx < candidates.length; idx += 1) {
      const candidate = candidates[idx];
      if (!candidate) continue;
      grid.appendChild(this.renderCandidateCard(candidate, idx, state));
    }

    body.appendChild(grid);

    const footer = el(
      'div',
      { className: 'ui-modal-footer' },
      el('span', {
        className: 'muted',
        text: 'Wybierz jednego z wyśnionych bohaterów, aby rozpocząć wyprawę po Mapie Snu.',
      }),
      el('span', {
        className: 'muted',
        text: `Księgi zostały już zużyte w rytuale (${consumedBooks.length} szt.).`,
      }),
    );

    this.element.appendChild(el('div', { className: 'ui-modal' }, header, body, footer));
  }

  private renderCandidateCard(
    hero: HeroState,
    candidateIndex: number,
    _state: SaveGameState,
  ): HTMLElement {
    const registries = this.runtime.getRegistries();
    const classDef = registries.classes.tryGet(hero.classId);
    const calc = calculateHeroStats(hero, registries);
    const d = calc.derived;
    const b = calc.effectiveBaseStats;

    const card = el('div', { className: 'card-box' });

    card.appendChild(
      el(
        'div',
        { className: 'row-between' },
        el(
          'div',
          undefined,
          el('strong', { style: { fontSize: '15px' }, text: hero.name }),
          el('div', { className: 'muted', text: classDef?.name ?? hero.classId }),
        ),
        badge(`Poz. ${hero.level}`, { colorHex: '#fbbf24' }),
      ),
    );

    if (classDef) {
      card.appendChild(
        el('div', {
          className: 'muted',
          style: { fontSize: '11px' },
          text: `${classDef.passiveName}: ${classDef.passiveDescription}`,
        }),
      );
    }

    // Statystyki pochodne
    card.appendChild(
      el(
        'div',
        { className: 'kv-grid' },
        this.kv('HP', `${d.maxHp}`),
        this.kv('Mana', `${d.maxMana}`),
        this.kv('Akcje (AP)', `${d.actionPointsPerTurn}`),
        this.kv('Ruch / 1 AP', `${d.movementPoints} pkt`),
        this.kv('Pancerz', `${d.armorRating}`),
        this.kv('Unik / Kryt', `${formatPercent(d.evasionChance)} / ${formatPercent(d.critChance)}`),
      ),
    );

    // 5 cech bazowych
    card.appendChild(
      el(
        'div',
        { className: 'row-wrap' },
        badge(`SZB ${b.speed}`),
        badge(`REF ${b.reflex}`),
        badge(`SIŁ ${b.strength}`),
        badge(`ZWN ${b.agility}`),
        badge(`INT ${b.intelligence}`),
      ),
    );

    // Domeny
    const domainEntries = Object.entries(hero.domainLevels).filter(([, lvl]) => lvl !== undefined);
    if (domainEntries.length > 0) {
      const domainRow = el('div', { className: 'row-wrap' });
      for (const [rawId, lvl] of domainEntries) {
        if (lvl === undefined) continue;
        const dom = registries.domains.tryGet(rawId as DomainId);
        domainRow.appendChild(
          badge(`${dom?.name ?? rawId} ${toRomanLevel(lvl)}`, {
            colorHex: dom?.colorHex ?? '#818cf8',
          }),
        );
      }
      card.appendChild(domainRow);
    }

    // Ekwipunek (3 sloty broni + zbroja + tarcza)
    const equipBox = el('div', { className: 'stack-sm' });
    equipBox.appendChild(el('div', { className: 'section-title', text: 'Ekwipunek' }));

    for (let slot = 0; slot < hero.loadout.weapons.length; slot += 1) {
      const wInst = hero.loadout.weapons[slot] ?? null;
      if (!wInst) continue;
      const wDef = getWeaponDefinitionOrUnarmed(wInst, registries);
      const enh = wInst.enhancementLevel > 0 ? ` +${wInst.enhancementLevel}` : '';
      equipBox.appendChild(
        el('div', {
          className: 'muted',
          text: `[${slot + 1}] ${wDef.name}${enh} • ${wDef.apCost} AP • ${wDef.baseDamageMin}-${wDef.baseDamageMax} obr. • zas. ${wDef.maxRange}`,
        }),
      );
    }

    const armorDef = hero.loadout.armor
      ? registries.armors.tryGet(hero.loadout.armor.armorId)
      : undefined;
    const shieldDef = hero.loadout.shield
      ? registries.shields.tryGet(hero.loadout.shield.shieldId)
      : undefined;

    equipBox.appendChild(
      el('div', {
        className: 'muted',
        text: `Zbroja: ${armorDef?.name ?? 'Brak'} | Tarcza: ${shieldDef?.name ?? 'Brak'}`,
      }),
    );
    card.appendChild(equipBox);

    // Featy i umiejętności
    if (hero.featIds.length > 0) {
      const featsRow = el('div', { className: 'row-wrap' });
      for (const featId of hero.featIds) {
        const feat = registries.feats.tryGet(featId);
        featsRow.appendChild(
          badge(`Feat: ${feat?.name ?? featId}`, {
            colorHex: '#f59e0b',
            title: feat?.description,
          }),
        );
      }
      card.appendChild(featsRow);
    }

    if (hero.abilityIds.length > 0) {
      const abilRow = el('div', { className: 'row-wrap' });
      for (const abilId of hero.abilityIds) {
        const abil = registries.abilities.tryGet(abilId);
        abilRow.appendChild(
          badge(abil?.name ?? abilId, {
            colorHex: '#818cf8',
            title: abil?.description,
          }),
        );
      }
      card.appendChild(abilRow);
    }

    card.appendChild(
      btn(
        'Wybierz Bohatera',
        () => {
          this.runtime.bus.emit('command:request', {
            type: 'ritual/select_hero',
            candidateIndex,
          });
        },
        { variant: 'primary' },
      ),
    );

    return card;
  }

  private kv(label: string, value: string): HTMLElement {
    return el(
      'div',
      { className: 'kv-item' },
      el('span', { className: 'kv-label', text: label }),
      el('span', { className: 'kv-value', text: value }),
    );
  }
}
