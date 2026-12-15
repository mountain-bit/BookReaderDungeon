import { evaluateShelfBookPrice } from '../../game/core/bookshop/bookshopPricing';
import { canPurchaseMetaUpgrade } from '../../game/core/bookshop/metaUpgrades';
import {
  isSpecialDomainBook,
  toRomanLevel,
  type BookCommissionState,
  type BookInstance,
  type SaveGameState,
  type ShelfInstance,
  type ShopPricePolicy,
} from '../../game/core/shared/types';
import type { BookshopInteractionMode } from '../../game/events';
import type { GameRuntime } from '../../game/runtime';
import { renderBookCard } from '../components/BookCard';
import { badge, btn, clearChildren, el } from '../components/domHelpers';
import type { UiPanel } from './types';

type RightTab = 'furniture' | 'upgrades' | 'orders';

const PRICE_POLICIES: readonly { readonly id: ShopPricePolicy; readonly label: string; readonly hint: string }[] = [
  { id: 'discount', label: 'Rabat (-15%)', hint: 'Niższe ceny, +16% popytu' },
  { id: 'fair', label: 'Uczciwa', hint: 'Standardowe ceny i popyt' },
  { id: 'premium', label: 'Premium (+25%)', hint: 'Wyższe ceny, -14% popytu' },
];

function findMatchingBooksForCommission(
  commission: BookCommissionState,
  booksById: Readonly<Record<string, BookInstance>>,
): BookInstance[] {
  const requiredDomainId = commission.requiredDomainId;
  const matches = Object.values(booksById).filter((book) => {
    if (book.level < commission.minBookLevel) return false;
    if (requiredDomainId === null) return true;
    return book.traits.some(
      (t) => t.domainId === requiredDomainId && t.level >= commission.minTraitLevel,
    );
  });

  if (requiredDomainId === null) {
    matches.sort((a, b) => {
      const aSpecial = isSpecialDomainBook(a) ? 1 : 0;
      const bSpecial = isSpecialDomainBook(b) ? 1 : 0;
      if (aSpecial !== bSpecial) return aSpecial - bSpecial;
      return a.level - b.level || a.baseValue - b.baseValue || a.id.localeCompare(b.id);
    });
  } else {
    matches.sort(
      (a, b) => a.level - b.level || a.baseValue - b.baseValue || a.id.localeCompare(b.id),
    );
  }

  return matches;
}

export class BookshopPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;
  private readonly unsubscribers: Array<() => void> = [];

  private activeRightTab: RightTab = 'furniture';
  private selectedShelfId: string | null = null;
  private interactionMode: BookshopInteractionMode = { kind: 'inspect' };
  private lastState: SaveGameState | null = null;

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-panel-root' });

    this.unsubscribers.push(
      runtime.bus.on('bookshop:shelf_selected', ({ shelfInstanceId }) => {
        this.selectedShelfId = shelfInstanceId;
        if (this.lastState) this.render(this.lastState);
      }),
      runtime.bus.on('bookshop:mode_changed', (mode) => {
        this.interactionMode = mode;
        if (this.lastState) this.render(this.lastState);
      }),
    );
  }

  render(state: SaveGameState): void {
    this.lastState = state;
    clearChildren(this.element);

    const { bookshop } = state;
    if (
      this.selectedShelfId &&
      !bookshop.shelves.some((s) => s.instanceId === this.selectedShelfId)
    ) {
      this.selectedShelfId = null;
    }
    if (!this.selectedShelfId && bookshop.shelves.length > 0) {
      this.selectedShelfId = bookshop.shelves[0]?.instanceId ?? null;
    }

    if (this.interactionMode.kind !== 'inspect') {
      this.element.appendChild(this.buildPlacementBanner());
    }

    this.element.appendChild(this.buildLeftSidebar(state));
    this.element.appendChild(this.buildRightSidebar(state));
  }

  destroy(): void {
    if (this.interactionMode.kind !== 'inspect') {
      this.runtime.bus.emit('bookshop:mode_changed', { kind: 'inspect' });
    }
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.element.remove();
  }

  private buildPlacementBanner(): HTMLElement {
    const registries = this.runtime.getRegistries();
    let label = 'Kliknij wolne pole na podłodze księgarni, aby ustawić mebel.';
    if (this.interactionMode.kind === 'place_furniture') {
      const defName =
        this.interactionMode.furnitureKind === 'shelf'
          ? registries.shelves.tryGet(this.interactionMode.defId)?.name ?? this.interactionMode.defId
          : registries.decorations.tryGet(this.interactionMode.defId)?.name ??
            this.interactionMode.defId;
      label = `Ustawianie: ${defName} — kliknij wolne pole w księgarni`;
    } else if (this.interactionMode.kind === 'move_furniture') {
      label = 'Przenoszenie mebla — kliknij nowe wolne pole na podłodze księgarni';
    }

    return el(
      'div',
      { className: 'ui-floating-banner' },
      el('span', { text: label }),
      btn(
        'Anuluj',
        () => {
          this.runtime.bus.emit('bookshop:mode_changed', { kind: 'inspect' });
        },
        { variant: 'danger', size: 'sm' },
      ),
    );
  }

  private buildLeftSidebar(state: SaveGameState): HTMLElement {
    const registries = this.runtime.getRegistries();
    const { bookshop, meta, booksById } = state;
    const totalBooksCount = Object.keys(booksById).length;
    const dailyEvent = registries.shopEvents.tryGet(bookshop.dailyEventId);

    const header = el(
      'div',
      { className: 'ui-sidebar-header stack-sm' },
      el(
        'div',
        { className: 'row-between' },
        el('strong', { text: `Księgarnia — Dzień ${bookshop.day}` }),
        badge(`Poziom ${bookshop.shopTier}`, { colorHex: '#f59e0b' }),
      ),
      el(
        'div',
        { className: 'kv-grid' },
        this.kv('Złoto', `${bookshop.gold}g`, 'gold-text'),
        this.kv('Reputacja', String(bookshop.reputation)),
        this.kv('Piękno', `✦ ${bookshop.beautyScore}`),
        this.kv('Książki', `${totalBooksCount} (mag. ${bookshop.storageBookIds.length}/${meta.maxStorageBooks})`),
      ),
    );

    const body = el('div', { className: 'ui-sidebar-body' });

    // Wydarzenie dnia
    if (dailyEvent) {
      body.appendChild(
        el(
          'div',
          { className: 'card-box highlight' },
          el('div', { className: 'section-title', text: `Wydarzenie dnia: ${dailyEvent.name}` }),
          el('div', { className: 'muted', text: dailyEvent.description }),
        ),
      );
    }

    // Główne akcje dnia
    const actionsBox = el('div', { className: 'stack-sm' });
    actionsBox.appendChild(
      btn(
        'Otwórz Księgarnię (Symuluj Dzień)',
        () => {
          this.runtime.bus.emit('command:request', { type: 'bookshop/open_shop' });
        },
        { variant: 'primary' },
      ),
    );
    actionsBox.appendChild(
      btn(
        'Rozpocznij Sen (Rytuał)',
        () => {
          this.runtime.bus.emit('command:request', { type: 'ritual/open' });
        },
        {
          variant: 'accent',
          disabled: totalBooksCount === 0,
          title: totalBooksCount === 0 ? 'Potrzebujesz co najmniej 1 książki.' : undefined,
        },
      ),
    );

    const secondaryActions = el(
      'div',
      { className: 'row-wrap' },
      btn(
        'Auto-rozłóż',
        () => {
          this.runtime.bus.emit('command:request', { type: 'bookshop/auto_stock' });
        },
        { size: 'sm', disabled: bookshop.storageBookIds.length === 0 },
      ),
    );

    if (totalBooksCount === 0 && !bookshop.emergencyBookGrantedToday) {
      secondaryActions.appendChild(
        btn(
          'Odbierz Broszurę Zapasową',
          () => {
            this.runtime.bus.emit('command:request', { type: 'bookshop/claim_emergency_book' });
          },
          { variant: 'success', size: 'sm' },
        ),
      );
    }
    actionsBox.appendChild(secondaryActions);
    body.appendChild(actionsBox);

    // Polityka cenowa
    const policyRow = el('div', { className: 'row-wrap' });
    for (const policy of PRICE_POLICIES) {
      policyRow.appendChild(
        btn(
          policy.label,
          () => {
            this.runtime.bus.emit('command:request', {
              type: 'bookshop/set_price_policy',
              policy: policy.id,
            });
          },
          {
            size: 'sm',
            active: bookshop.pricePolicy === policy.id,
            title: policy.hint,
          },
        ),
      );
    }
    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Polityka cenowa' }),
        policyRow,
      ),
    );

    // Inspektor półki
    body.appendChild(this.buildShelfInspector(state));

    // Magazyn książek
    body.appendChild(this.buildStorageSection(state));

    return el('aside', { className: 'ui-sidebar left' }, header, body);
  }

  private buildShelfInspector(state: SaveGameState): HTMLElement {
    const registries = this.runtime.getRegistries();
    const { bookshop, booksById } = state;
    const section = el('div', { className: 'card-box' });

    section.appendChild(
      el(
        'div',
        { className: 'section-title' },
        el('span', { text: `Półki (${bookshop.shelves.length})` }),
      ),
    );

    if (bookshop.shelves.length === 0) {
      section.appendChild(el('div', { className: 'empty-state', text: 'Brak półek w księgarni.' }));
      return section;
    }

    const selectorRow = el('div', { className: 'row-wrap' });
    for (let i = 0; i < bookshop.shelves.length; i += 1) {
      const shelf = bookshop.shelves[i];
      if (!shelf) continue;
      const def = registries.shelves.tryGet(shelf.shelfId);
      const occupied = shelf.slotBookIds.filter((id) => id !== null).length;
      selectorRow.appendChild(
        btn(
          `${def?.name ?? 'Półka'} (${occupied}/${shelf.slotBookIds.length})`,
          () => {
            this.selectedShelfId = shelf.instanceId;
            this.runtime.bus.emit('bookshop:shelf_selected', {
              shelfInstanceId: shelf.instanceId,
            });
          },
          { size: 'sm', active: this.selectedShelfId === shelf.instanceId },
        ),
      );
    }
    section.appendChild(selectorRow);

    const selectedShelf =
      bookshop.shelves.find((s) => s.instanceId === this.selectedShelfId) ?? bookshop.shelves[0];
    if (!selectedShelf) return section;

    const shelfDef = registries.shelves.tryGet(selectedShelf.shelfId);
    const domainNames =
      shelfDef && shelfDef.preferredDomains.length > 0
        ? shelfDef.preferredDomains
            .map((id) => registries.domains.tryGet(id)?.name ?? id)
            .join(', ')
        : 'Wszystkie domeny';

    section.appendChild(
      el(
        'div',
        { className: 'row-between' },
        el('div', {
          className: 'muted',
          text: `Poz. (${selectedShelf.gridPos.x}, ${selectedShelf.gridPos.y}) • Preferencje: ${domainNames}`,
        }),
        btn(
          'Przenieś',
          () => {
            this.runtime.bus.emit('bookshop:mode_changed', {
              kind: 'move_furniture',
              furnitureKind: 'shelf',
              instanceId: selectedShelf.instanceId,
            });
          },
          { size: 'sm' },
        ),
      ),
    );

    const slotsList = el('div', { className: 'stack-sm' });
    for (let slotIdx = 0; slotIdx < selectedShelf.slotBookIds.length; slotIdx += 1) {
      const bookId = selectedShelf.slotBookIds[slotIdx];
      if (bookId) {
        const book = booksById[bookId];
        if (book) {
          const breakdown = evaluateShelfBookPrice(book, selectedShelf, bookshop, registries);
          slotsList.appendChild(
            renderBookCard(book, registries, {
              askingPrice: breakdown.finalAskingPrice,
              demandDelta: breakdown.totalDemandDelta,
              synergies: breakdown.appliedSynergies,
              actions: [
                btn(
                  'Zdejmij do magazynu',
                  () => {
                    this.runtime.bus.emit('command:request', {
                      type: 'bookshop/remove_book',
                      shelfInstanceId: selectedShelf.instanceId,
                      slotIndex: slotIdx,
                    });
                  },
                  { size: 'sm' },
                ),
              ],
            }),
          );
          continue;
        }
      }

      const firstStorageId = bookshop.storageBookIds[0];
      const slotRow = el(
        'div',
        {
          className: 'row-between',
          style: {
            padding: '6px 8px',
            borderRadius: '6px',
            border: '1px dashed rgba(148,163,184,0.3)',
          },
        },
        el('span', { className: 'muted', text: `Slot ${slotIdx + 1}: Wolny` }),
        firstStorageId
          ? btn(
              'Połóż z magazynu',
              () => {
                this.runtime.bus.emit('command:request', {
                  type: 'bookshop/place_book',
                  bookId: firstStorageId,
                  shelfInstanceId: selectedShelf.instanceId,
                  slotIndex: slotIdx,
                });
              },
              { size: 'sm', variant: 'success' },
            )
          : null,
      );
      slotsList.appendChild(slotRow);
    }

    section.appendChild(slotsList);
    return section;
  }

  private buildStorageSection(state: SaveGameState): HTMLElement {
    const registries = this.runtime.getRegistries();
    const { bookshop, booksById } = state;
    const wrapper = el('div', { className: 'stack-sm' });

    let specialInStorageCount = 0;
    for (const bookId of bookshop.storageBookIds) {
      const book = booksById[bookId];
      if (book && isSpecialDomainBook(book)) {
        specialInStorageCount += 1;
      }
    }
    const specialSuffix =
      specialInStorageCount > 0
        ? ` • ★ ${specialInStorageCount} ${
            specialInStorageCount === 1
              ? 'specjalna'
              : specialInStorageCount <= 4
                ? 'specjalne'
                : 'specjalnych'
          }`
        : '';

    wrapper.appendChild(
      el(
        'div',
        { className: 'section-title' },
        el('span', { text: `Magazyn (${bookshop.storageBookIds.length}${specialSuffix})` }),
      ),
    );

    if (bookshop.storageBookIds.length === 0) {
      wrapper.appendChild(
        el('div', { className: 'empty-state', text: 'Magazyn jest pusty. Wszystkie książki leżą na półkach.' }),
      );
      return wrapper;
    }

    const targetSlot = this.findPreferredFreeSlot(bookshop.shelves);

    for (const bookId of bookshop.storageBookIds) {
      const book = booksById[bookId];
      if (!book) continue;
      const quickGold = Math.max(1, Math.round(book.baseValue * 0.65));

      const actions: HTMLElement[] = [
        btn(
          'Na półkę',
          () => {
            if (!targetSlot) return;
            this.runtime.bus.emit('command:request', {
              type: 'bookshop/place_book',
              bookId: book.id,
              shelfInstanceId: targetSlot.shelfInstanceId,
              slotIndex: targetSlot.slotIndex,
            });
          },
          {
            size: 'sm',
            variant: 'primary',
            disabled: !targetSlot,
            title: targetSlot ? 'Wyłóż na wolne miejsce na półce' : 'Brak wolnych slotów na półkach',
          },
        ),
        btn(
          `Sprzedaj (${quickGold}g)`,
          () => {
            this.runtime.bus.emit('command:request', {
              type: 'bookshop/quick_sell_book',
              bookId: book.id,
            });
          },
          { size: 'sm', variant: 'ghost', title: 'Szybka sprzedaż za 65% wartości bazowej' },
        ),
      ];

      wrapper.appendChild(renderBookCard(book, registries, { actions }));
    }

    return wrapper;
  }

  private findPreferredFreeSlot(
    shelves: readonly ShelfInstance[],
  ): { readonly shelfInstanceId: string; readonly slotIndex: number } | null {
    const preferred = shelves.find((s) => s.instanceId === this.selectedShelfId);
    if (preferred) {
      const freeIdx = preferred.slotBookIds.findIndex((id) => id === null);
      if (freeIdx !== -1) {
        return { shelfInstanceId: preferred.instanceId, slotIndex: freeIdx };
      }
    }
    for (const shelf of shelves) {
      const freeIdx = shelf.slotBookIds.findIndex((id) => id === null);
      if (freeIdx !== -1) {
        return { shelfInstanceId: shelf.instanceId, slotIndex: freeIdx };
      }
    }
    return null;
  }

  private buildRightSidebar(state: SaveGameState): HTMLElement {
    const tabs: readonly { readonly id: RightTab; readonly label: string }[] = [
      { id: 'furniture', label: 'Meble' },
      { id: 'upgrades', label: 'Ulepszenia' },
      {
        id: 'orders',
        label: `Zlecenia (${state.bookshop.activeCommissions.length})`,
      },
    ];

    const tabBar = el('div', { className: 'tab-bar' });
    for (const tab of tabs) {
      const tabButton = el('button', {
        className: this.activeRightTab === tab.id ? 'tab-btn is-active' : 'tab-btn',
        text: tab.label,
        attrs: { type: 'button' },
        onClick: () => {
          this.activeRightTab = tab.id;
          this.render(state);
        },
      });
      tabBar.appendChild(tabButton);
    }

    const body = el('div', { className: 'ui-sidebar-body' });
    if (this.activeRightTab === 'furniture') {
      this.renderFurnitureTab(body, state);
    } else if (this.activeRightTab === 'upgrades') {
      this.renderUpgradesTab(body, state);
    } else {
      this.renderOrdersTab(body, state);
    }

    return el('aside', { className: 'ui-sidebar right' }, tabBar, body);
  }

  private renderFurnitureTab(container: HTMLElement, state: SaveGameState): void {
    const registries = this.runtime.getRegistries();
    const { bookshop } = state;

    container.appendChild(el('div', { className: 'section-title', text: 'Półki do kupienia' }));
    for (const shelfDef of registries.shelves.getAll()) {
      const canBuy =
        bookshop.gold >= shelfDef.purchaseCost && bookshop.shopTier >= shelfDef.requiredShopTier;
      const domainsText =
        shelfDef.preferredDomains.length > 0
          ? shelfDef.preferredDomains
              .map((id) => registries.domains.tryGet(id)?.name ?? id)
              .join(', ')
          : 'Uniwersalna';

      container.appendChild(
        el(
          'div',
          { className: 'card-box' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: shelfDef.name }),
            el('span', { className: 'gold-text', text: `${shelfDef.purchaseCost}g` }),
          ),
          el('div', { className: 'muted', text: shelfDef.description }),
          el(
            'div',
            { className: 'row-between' },
            el('span', {
              className: 'muted',
              text: `Sloty: ${shelfDef.slotCapacity} • ${domainsText} • Tier ${shelfDef.requiredShopTier}`,
            }),
            btn(
              'Kup i ustaw',
              () => {
                this.runtime.bus.emit('bookshop:mode_changed', {
                  kind: 'place_furniture',
                  furnitureKind: 'shelf',
                  defId: shelfDef.id,
                });
              },
              { size: 'sm', variant: 'primary', disabled: !canBuy },
            ),
          ),
        ),
      );
    }

    container.appendChild(el('div', { className: 'section-title', text: 'Dekoracje i aury' }));
    for (const decorDef of registries.decorations.getAll()) {
      const ownedCount = bookshop.decorations.filter((d) => d.decorationId === decorDef.id).length;
      const limitReached = decorDef.maxCount !== undefined && ownedCount >= decorDef.maxCount;
      const canBuy =
        !limitReached &&
        bookshop.gold >= decorDef.purchaseCost &&
        bookshop.shopTier >= decorDef.requiredShopTier;

      container.appendChild(
        el(
          'div',
          { className: 'card-box' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: decorDef.name }),
            el('span', { className: 'gold-text', text: `${decorDef.purchaseCost}g` }),
          ),
          el('div', { className: 'muted', text: decorDef.description }),
          el(
            'div',
            { className: 'row-between' },
            el('span', {
              className: 'muted',
              text: `Piękno +${decorDef.beautyContribution} • Aura ${decorDef.auraRadius} • Tier ${decorDef.requiredShopTier}${
                decorDef.maxCount !== undefined ? ` (${ownedCount}/${decorDef.maxCount})` : ''
              }`,
            }),
            btn(
              limitReached ? 'Limit' : 'Kup i ustaw',
              () => {
                this.runtime.bus.emit('bookshop:mode_changed', {
                  kind: 'place_furniture',
                  furnitureKind: 'decor',
                  defId: decorDef.id,
                });
              },
              { size: 'sm', variant: 'primary', disabled: !canBuy },
            ),
          ),
        ),
      );
    }

    if (bookshop.decorations.length > 0) {
      container.appendChild(el('div', { className: 'section-title', text: 'Posiadane dekoracje' }));
      for (const decor of bookshop.decorations) {
        const def = registries.decorations.tryGet(decor.decorationId);
        container.appendChild(
          el(
            'div',
            { className: 'row-between card-box' },
            el('span', {
              text: `${def?.name ?? decor.decorationId} (${decor.gridPos.x}, ${decor.gridPos.y})`,
            }),
            btn(
              'Przenieś',
              () => {
                this.runtime.bus.emit('bookshop:mode_changed', {
                  kind: 'move_furniture',
                  furnitureKind: 'decor',
                  instanceId: decor.instanceId,
                });
              },
              { size: 'sm' },
            ),
          ),
        );
      }
    }
  }

  private renderUpgradesTab(container: HTMLElement, state: SaveGameState): void {
    const registries = this.runtime.getRegistries();
    const { bookshop, meta } = state;

    container.appendChild(
      el('div', {
        className: 'muted',
        text: `Sloty książek w śnie: ${meta.maxDreamBookSlots} • Kandydaci: ${meta.heroCandidateCount} • Przerzuty: ${meta.rerollsPerDream} • Bonus poz.: +${meta.startingHeroBonusLevels}`,
      }),
    );

    for (const upgradeDef of registries.upgrades.getAll()) {
      const currentLevel = meta.upgradeLevels[upgradeDef.id] ?? 0;
      const check = canPurchaseMetaUpgrade(bookshop, meta, upgradeDef.id, registries);
      const maxed = currentLevel >= upgradeDef.maxLevel;

      container.appendChild(
        el(
          'div',
          { className: 'card-box' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: upgradeDef.name }),
            badge(`Poz. ${currentLevel}/${upgradeDef.maxLevel}`, {
              colorHex: maxed ? '#34d399' : '#818cf8',
            }),
          ),
          el('div', { className: 'muted', text: upgradeDef.description }),
          el('div', {
            className: 'muted',
            style: { color: '#c7d2fe' },
            text:
              currentLevel > 0
                ? `Obecny efekt: ${upgradeDef.getEffectSummary(currentLevel)}`
                : `Następny efekt: ${upgradeDef.getEffectSummary(1)}`,
          }),
          el(
            'div',
            { className: 'row-between' },
            el('span', {
              className: 'muted',
              text: maxed
                ? 'Maksymalny poziom'
                : check.ok
                  ? `Koszt: ${check.cost}g`
                  : check.reason ?? `Koszt: ${check.cost}g`,
            }),
            btn(
              maxed ? 'Ukończone' : `Kup (${check.cost}g)`,
              () => {
                this.runtime.bus.emit('command:request', {
                  type: 'bookshop/buy_upgrade',
                  upgradeId: upgradeDef.id,
                });
              },
              { size: 'sm', variant: 'accent', disabled: !check.ok },
            ),
          ),
        ),
      );
    }
  }

  private renderOrdersTab(container: HTMLElement, state: SaveGameState): void {
    const registries = this.runtime.getRegistries();
    const { bookshop, booksById } = state;

    container.appendChild(
      el('div', { className: 'section-title', text: `Aktywne zlecenia (${bookshop.activeCommissions.length})` }),
    );

    if (bookshop.activeCommissions.length === 0) {
      container.appendChild(
        el('div', {
          className: 'empty-state',
          text: 'Brak aktywnych zleceń. Otwieraj księgarnię, by zdobyć zamówienia od klientów.',
        }),
      );
    } else {
      for (const commission of bookshop.activeCommissions) {
        const domainDef =
          commission.requiredDomainId !== null
            ? registries.domains.tryGet(commission.requiredDomainId)
            : undefined;
        const customerDef = registries.customers.tryGet(commission.customerArchetypeId);
        const matchingBooks = findMatchingBooksForCommission(commission, booksById);
        const daysLeft = Math.max(0, commission.expiresOnDay - bookshop.day);

        const minTraitLevel = commission.minTraitLevel;
        const requirementRow =
          commission.requiredDomainId === null
            ? el('div', {
                className: 'muted',
                text: `Wymaga: dowolna księga poz. ≥ ${toRomanLevel(commission.minBookLevel)}`,
              })
            : el(
                'div',
                { className: 'muted' },
                `Wymaga: rzadka księga poz. ≥ ${toRomanLevel(commission.minBookLevel)} oraz `,
                badge(
                  `${domainDef?.name ?? commission.requiredDomainId}${
                    minTraitLevel !== 0 ? ` ≥ ${toRomanLevel(minTraitLevel)}` : ''
                  }`,
                  { colorHex: domainDef?.colorHex },
                ),
              );

        const card = el(
          'div',
          { className: 'card-box' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: customerDef?.name ?? 'Klient' }),
            badge(`Wygasa za ${daysLeft} d.`, { colorHex: daysLeft <= 1 ? '#f87171' : '#94a3b8' }),
          ),
          requirementRow,
          el('div', {
            className: 'gold-text',
            text: `Nagroda: ${commission.rewardGold}g • +${commission.rewardReputation} rep.`,
          }),
        );

        if (matchingBooks.length === 0) {
          card.appendChild(el('div', { className: 'empty-state', text: 'Brak pasującej książki.' }));
        } else {
          const matchRow = el('div', { className: 'row-wrap' });
          for (const book of matchingBooks.slice(0, 3)) {
            const specialPrefix = isSpecialDomainBook(book) ? '★ ' : '';
            matchRow.appendChild(
              btn(
                `Oddaj: ${specialPrefix}${book.title}`,
                () => {
                  this.runtime.bus.emit('command:request', {
                    type: 'bookshop/fulfill_commission',
                    commissionId: commission.commissionId,
                    bookId: book.id,
                  });
                },
                { size: 'sm', variant: 'success' },
              ),
            );
          }
          card.appendChild(matchRow);
        }

        container.appendChild(card);
      }
    }

    container.appendChild(el('div', { className: 'section-title', text: 'Ostatni raport sprzedaży' }));
    const reportCard = el(
      'div',
      { className: 'card-box' },
      el(
        'div',
        { className: 'kv-grid' },
        this.kv('Sprzedano', `${bookshop.dailyBooksSold} szt.`),
        this.kv('Utarg', `${bookshop.dailySalesGold}g`, 'gold-text'),
        this.kv('Reputacja', `+${bookshop.dailyReputationEarned}`),
        this.kv('Odwiedzający', `${bookshop.activeCustomers.length}`),
      ),
    );

    if (bookshop.dailySalesLog.length > 0) {
      for (const sale of bookshop.dailySalesLog) {
        const cust = registries.customers.tryGet(sale.customerArchetypeId);
        const prefix = sale.primaryDomainId !== null ? '★ ' : '';
        reportCard.appendChild(
          el(
            'div',
            { className: 'row-between', style: { fontSize: '11px' } },
            el('span', {
              text: `${prefix}${sale.bookTitle} (${toRomanLevel(sale.bookLevel)}) → ${cust?.name ?? 'Klient'}`,
            }),
            el('span', { className: 'gold-text', text: `+${sale.goldEarned}g` }),
          ),
        );
      }
    } else {
      reportCard.appendChild(el('div', { className: 'empty-state', text: 'Brak sprzedaży w ostatnim dniu.' }));
    }

    container.appendChild(reportCard);
  }

  private kv(label: string, value: string, valueClass?: string): HTMLElement {
    return el(
      'div',
      { className: 'kv-item' },
      el('span', { className: 'kv-label', text: label }),
      el('span', { className: valueClass ? `kv-value ${valueClass}` : 'kv-value', text: value }),
    );
  }
}
