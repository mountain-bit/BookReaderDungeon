import { getWeaponDefinitionOrUnarmed } from '../../game/core/hero/equipment';
import { calculateHeroStats } from '../../game/core/hero/statCalculator';
import type { VendorContext } from '../../game/core/registry/definitions';
import { SeededRng } from '../../game/core/rng';
import type {
  DomainId,
  DreamItemCategory,
  DreamItemId,
  SaveGameState,
  VendorOffer,
  WeaponSlotIndex,
} from '../../game/core/shared/types';
import type { GameRuntime } from '../../game/runtime';
import { badge, btn, clearChildren, el } from '../components/domHelpers';
import type { UiPanel } from './types';

const CATEGORY_LABELS: Readonly<Record<DreamItemCategory, string>> = {
  ore: 'Ruda',
  herb: 'Zioło',
  wood: 'Drewno',
  essence: 'Esencja',
  trophy: 'Trofeum',
  relic: 'Relikt',
};

export class VendorPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;
  private selectedWeaponSlot: WeaponSlotIndex = 0;

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-modal-backdrop' });
  }

  render(state: SaveGameState): void {
    clearChildren(this.element);

    const dream = state.activeDream;
    const hero = dream?.hero;
    const vendorState = dream?.activeVendorState;
    if (!dream || !hero || !vendorState) return;

    const registries = this.runtime.getRegistries();
    const selectedVendorDef = registries.vendors.tryGet(vendorState.selectedVendorId);
    const offers = vendorState.offersByVendor[vendorState.selectedVendorId] ?? [];
    const node = dream.mapState?.nodesById[vendorState.arenaNodeId];
    const calc = calculateHeroStats(hero, registries);

    const vendorCtx: VendorContext = {
      hero,
      resources: dream.resources,
      difficultyLevel: node?.difficultyLevel ?? 1,
      themeDomainId: node?.themeDomainId ?? registries.domains.ids()[0] ?? 'domain:biology',
      registries,
      rng: new SeededRng(dream.dreamSeed),
      nextUid: () => 'preview',
    };

    const header = el(
      'div',
      { className: 'ui-modal-header' },
      el(
        'div',
        undefined,
        el('div', { className: 'ui-modal-title', text: 'Obóz Handlarzy Snu' }),
        el('div', {
          className: 'ui-modal-subtitle',
          text: `${hero.name} • HP ${hero.currentHp}/${calc.derived.maxHp} • Mana ${hero.currentMana}/${calc.derived.maxMana}`,
        }),
      ),
      badge(`Esencja Snu: ${dream.resources.dreamEssence}`, { colorHex: '#c4b5fd' }),
    );

    const body = el('div', { className: 'ui-modal-body' });

    // Plecak surowców
    const bagRow = el('div', { className: 'row-wrap' });
    const itemEntries = Object.entries(dream.resources.items).filter(
      ([, qty]) => qty !== undefined && qty > 0,
    );
    if (itemEntries.length === 0) {
      bagRow.appendChild(el('span', { className: 'empty-state', text: 'Brak surowców w plecaku.' }));
    } else {
      for (const [rawId, qty] of itemEntries) {
        if (!qty) continue;
        const itemDef = registries.items.tryGet(rawId as DreamItemId);
        bagRow.appendChild(
          badge(`${itemDef?.name ?? rawId} ×${qty}`, {
            colorHex: '#38bdf8',
            title: itemDef?.description,
          }),
        );
      }
    }
    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Plecak zasobów wyprawy' }),
        bagRow,
      ),
    );

    // Zakładki sprzedawców
    const vendorTabs = el('div', { className: 'row-wrap' });
    for (const vendorId of vendorState.availableVendorIds) {
      const def = registries.vendors.tryGet(vendorId);
      vendorTabs.appendChild(
        btn(
          `${def?.name ?? vendorId}${def ? ` (${def.title})` : ''}`,
          () => {
            this.runtime.bus.emit('command:request', {
              type: 'vendor/select_vendor',
              vendorId,
            });
          },
          {
            variant: vendorId === vendorState.selectedVendorId ? 'primary' : 'default',
            active: vendorId === vendorState.selectedVendorId,
          },
        ),
      );
    }
    body.appendChild(vendorTabs);

    // Powitanie sprzedawcy + selektor docelowego slotu broni
    if (selectedVendorDef) {
      const primaryDomain = registries.domains.tryGet(selectedVendorDef.primaryDomainId);
      const slotRow = el('div', { className: 'row-wrap' });
      const slots: readonly WeaponSlotIndex[] = [0, 1, 2];
      for (const slot of slots) {
        const wInst = hero.loadout.weapons[slot] ?? null;
        const wDef = getWeaponDefinitionOrUnarmed(wInst, registries);
        const enh = wInst && wInst.enhancementLevel > 0 ? ` +${wInst.enhancementLevel}` : '';
        slotRow.appendChild(
          btn(
            `Slot ${slot + 1}: ${wInst ? `${wDef.name}${enh}` : 'Pusty'}`,
            () => {
              this.selectedWeaponSlot = slot;
              this.render(state);
            },
            { size: 'sm', active: this.selectedWeaponSlot === slot },
          ),
        );
      }

      body.appendChild(
        el(
          'div',
          { className: 'card-box highlight' },
          el(
            'div',
            { className: 'row-between' },
            el('strong', { text: `${selectedVendorDef.name} — ${selectedVendorDef.title}` }),
            badge(primaryDomain?.name ?? selectedVendorDef.primaryDomainId, {
              colorHex: primaryDomain?.colorHex ?? '#f59e0b',
            }),
          ),
          el('div', { className: 'muted', text: `„${selectedVendorDef.greeting}”` }),
          el('div', { className: 'section-title', text: 'Docelowy slot broni (dla kucia, ulepszeń i zaklęć)' }),
          slotRow,
        ),
      );
    }

    // Lista ofert
    const offersGrid = el('div', { className: 'grid-2' });
    for (const offer of offers) {
      offersGrid.appendChild(this.renderOfferCard(offer, selectedVendorDef, vendorCtx));
    }
    body.appendChild(offersGrid);

    const footer = el(
      'div',
      { className: 'ui-modal-footer' },
      el('span', { className: 'muted', text: `Wykonane wymiany w tym obozie: ${vendorState.tradesExecuted}` }),
      btn(
        'Opuść Obóz i wróć na Mapę Snu',
        () => {
          this.runtime.bus.emit('command:request', { type: 'vendor/leave' });
        },
        { variant: 'primary' },
      ),
    );

    this.element.appendChild(el('div', { className: 'ui-modal' }, header, body, footer));
  }

  destroy(): void {
    this.element.remove();
  }

  private renderOfferCard(
    offer: VendorOffer,
    vendorDef: ReturnType<GameRuntime['getRegistries']>['vendors'] extends { tryGet(id: infer _I): infer R }
      ? R
      : never,
    ctx: VendorContext,
  ): HTMLElement {
    const registries = this.runtime.getRegistries();
    const check = vendorDef
      ? vendorDef.canExecuteOffer(ctx, offer, this.selectedWeaponSlot)
      : { ok: false, reason: 'Brak definicji sprzedawcy.' };

    const priceRow = el('div', { className: 'row-wrap' });
    if (offer.price.dreamEssence && offer.price.dreamEssence > 0) {
      priceRow.appendChild(badge(`Esencja: ${offer.price.dreamEssence}`, { colorHex: '#c4b5fd' }));
    }
    if (offer.price.items) {
      for (const req of offer.price.items) {
        const itemDef = registries.items.tryGet(req.itemId);
        priceRow.appendChild(
          badge(`${itemDef?.name ?? req.itemId} ×${req.quantity}`, { colorHex: '#fbbf24' }),
        );
      }
    }
    if (offer.price.anyCategoryItems) {
      for (const req of offer.price.anyCategoryItems) {
        priceRow.appendChild(
          badge(`Dowolne: ${CATEGORY_LABELS[req.category]} ×${req.quantity}`, {
            colorHex: '#38bdf8',
          }),
        );
      }
    }
    if (priceRow.childNodes.length === 0) {
      priceRow.appendChild(badge('Darmowe', { colorHex: '#34d399' }));
    }

    const domainRow = el('div', { className: 'row-wrap' });
    for (const [rawId, pts] of Object.entries(offer.domainAffinity)) {
      if (!pts) continue;
      const dom = registries.domains.tryGet(rawId as DomainId);
      domainRow.appendChild(
        badge(`+${pts} ${dom?.name ?? rawId}`, { colorHex: dom?.colorHex ?? '#818cf8' }),
      );
    }

    const card = el(
      'div',
      { className: 'card-box' },
      el(
        'div',
        { className: 'row-between' },
        el('strong', { text: offer.title }),
        offer.purchased ? badge('Kupione', { colorHex: '#34d399' }) : null,
      ),
      el('div', { className: 'muted', text: offer.description }),
      priceRow,
      domainRow.childNodes.length > 0 ? domainRow : null,
    );

    if (!offer.purchased) {
      card.appendChild(
        el(
          'div',
          { className: 'row-between' },
          el('span', {
            className: 'muted',
            style: { fontSize: '11px', color: check.ok ? '#6ee7b7' : '#fca5a5' },
            text: check.ok ? 'Dostępne do realizacji' : check.reason ?? 'Niedostępne',
          }),
          btn(
            'Wykonaj',
            () => {
              this.runtime.bus.emit('command:request', {
                type: 'vendor/execute_offer',
                offerId: offer.offerId,
                targetWeaponSlot: this.selectedWeaponSlot,
              });
            },
            { size: 'sm', variant: 'accent', disabled: !check.ok },
          ),
        ),
      );
    }

    return card;
  }
}
