import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../../game/content/customHandlers/bookshopVendorHandlers';
import {
  DEFAULT_BALANCE_CONFIG,
  type BookshopEconomyBalanceConfig,
  type BookshopPricingBalanceConfig,
  type CustomerOfferEvaluationBalanceConfig,
  type GameBalanceConfig as CoreGameBalanceConfig,
  type VendorEconomyBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import { compileContentPack } from '../../../game/core/blueprints/compiler';
import { createBookInstance } from '../../../game/core/books/bookFactory';
import {
  computeShopTier,
  evaluateShelfBookPrice,
} from '../../../game/core/bookshop/bookshopPricing';
import {
  computeBuyItemEssencePrice,
  computeSellItemEssenceGain,
  scaleVendorEssencePrice,
} from '../../../game/core/dream/vendorSystem';
import { SeededRng } from '../../../game/core/rng';
import { clampBookLevel, toRomanLevel } from '../../../game/core/shared/roman';
import type {
  BookDomainTrait,
  BookLevel,
  BookshopState,
  DecorationId,
  DomainId,
  ShelfId,
  ShelfInstance,
  ShopEventId,
  ShopPricePolicy,
} from '../../../game/core/shared/types';
import { toCoreContentPack, type GameBalanceConfig } from '../../api/types';
import {
  badge,
  btn,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { BalanceEditorSection, StudioContext } from '../../studio/moduleRegistry';
import { focusNumberInput } from './BookshopContentEditors';

function toCoreBalance(balance: GameBalanceConfig): CoreGameBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG;
  const raw = balance as unknown as Partial<CoreGameBalanceConfig>;
  return {
    ...def,
    ...raw,
    bookshopPricing: {
      ...def.bookshopPricing,
      ...(raw.bookshopPricing ?? {}),
      policyMultipliers: {
        ...def.bookshopPricing.policyMultipliers,
        ...(raw.bookshopPricing?.policyMultipliers ?? {}),
      },
    },
    bookshopEconomy: {
      ...def.bookshopEconomy,
      ...(raw.bookshopEconomy ?? {}),
      initialBookshop: {
        ...def.bookshopEconomy.initialBookshop,
        ...(raw.bookshopEconomy?.initialBookshop ?? {}),
        starterShelfPos: {
          ...def.bookshopEconomy.initialBookshop.starterShelfPos,
          ...(raw.bookshopEconomy?.initialBookshop?.starterShelfPos ?? {}),
        },
      },
      initialMeta: {
        ...def.bookshopEconomy.initialMeta,
        ...(raw.bookshopEconomy?.initialMeta ?? {}),
      },
      visitors: {
        ...def.bookshopEconomy.visitors,
        ...(raw.bookshopEconomy?.visitors ?? {}),
      },
      commissions: {
        ...def.bookshopEconomy.commissions,
        ...(raw.bookshopEconomy?.commissions ?? {}),
      },
      shopEvents: {
        ...def.bookshopEconomy.shopEvents,
        ...(raw.bookshopEconomy?.shopEvents ?? {}),
      },
      customerOfferEvaluation: {
        ...def.bookshopEconomy.customerOfferEvaluation,
        ...(raw.bookshopEconomy?.customerOfferEvaluation ?? {}),
      },
    },
    vendors: {
      ...def.vendors,
      ...(raw.vendors ?? {}),
    },
  };
}

function updateBalanceSection<K extends 'bookshopPricing' | 'bookshopEconomy' | 'vendors'>(
  balance: GameBalanceConfig,
  sectionKey: K,
  nextSection: CoreGameBalanceConfig[K],
  onChange: (next: GameBalanceConfig, opts?: { readonly coalesceKey?: string }) => void,
  coalesceKey?: string,
): void {
  onChange(
    {
      ...balance,
      [sectionKey]: nextSection as unknown as Record<string, unknown>,
    },
    coalesceKey ? { coalesceKey } : undefined,
  );
}

// ===== 1. Sekcja `bookshopPricing` + Live Book Price Breakdown Calculator =====

interface PriceCalcPreviewState {
  bookLevel: BookLevel;
  domainId: string;
  shelfId: string;
  decorationId: string;
  eventId: string;
  policy: ShopPricePolicy;
  beautyScore: number;
  reputation: number;
}

const priceCalcState: PriceCalcPreviewState = {
  bookLevel: 5,
  domainId: '',
  shelfId: '',
  decorationId: '',
  eventId: '',
  policy: 'fair',
  beautyScore: 16,
  reputation: 60,
};

const POLICY_OPTIONS: readonly SelectOption<ShopPricePolicy>[] = [
  { value: 'discount', label: 'Okazja (discount)' },
  { value: 'fair', label: 'Uczciwa (fair)' },
  { value: 'premium', label: 'Premium (premium)' },
];

function renderLivePriceBreakdownCalculator(
  coreBalance: CoreGameBalanceConfig,
  ctx: StudioContext,
): HTMLElement {
  const pack = ctx.store.getState().draftPack;
  const domains = pack.registries.domains;
  const shelves = pack.registries.shelves;
  const decorations = pack.registries.decorations;
  const events = pack.registries.shopEvents;

  if (!priceCalcState.shelfId || !shelves.some((s) => s.id === priceCalcState.shelfId)) {
    priceCalcState.shelfId = shelves[0]?.id ?? '';
  }
  if (!priceCalcState.eventId || !events.some((e) => e.id === priceCalcState.eventId)) {
    priceCalcState.eventId = events[0]?.id ?? '';
  }
  if (priceCalcState.domainId && !domains.some((d) => d.id === priceCalcState.domainId)) {
    priceCalcState.domainId = '';
  }
  if (
    priceCalcState.decorationId &&
    !decorations.some((d) => d.id === priceCalcState.decorationId)
  ) {
    priceCalcState.decorationId = '';
  }

  const outputBox = el('div', { className: 'dev-field-row' });

  const recompute = () => {
    clearChildren(outputBox);

    if (shelves.length === 0 || events.length === 0) {
      outputBox.appendChild(
        badge('Dodaj co najmniej jedną półkę i wydarzenie dnia, aby przeliczyć podgląd ceny.', 'warn'),
      );
      return;
    }

    const compiled = compileContentPack(toCoreContentPack(pack), {
      balance: coreBalance,
      handlers: BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
    });

    const traits: readonly BookDomainTrait[] = priceCalcState.domainId
      ? [{ domainId: priceCalcState.domainId as DomainId, level: priceCalcState.bookLevel }]
      : [];
    const book = createBookInstance(
      {
        id: 'preview:book',
        level: priceCalcState.bookLevel,
        traits,
        origin: { source: 'dream', dayCreated: 1 },
      },
      compiled.registries,
      new SeededRng(101),
      compiled.balance.books,
    );

    const shelfId = (priceCalcState.shelfId || compiled.registries.shelves.ids()[0]) as ShelfId;
    const shelf: ShelfInstance = {
      instanceId: 'preview:shelf',
      shelfId,
      gridPos: { x: 2, y: 1 },
      slotBookIds: [book.id],
    };

    const decors = priceCalcState.decorationId
      ? [
          {
            instanceId: 'preview:decor',
            decorationId: priceCalcState.decorationId as DecorationId,
            gridPos: { x: 2, y: 2 },
          },
        ]
      : [];

    const tier = computeShopTier(priceCalcState.reputation, compiled.balance);
    const mockShop: BookshopState = {
      day: 1,
      dayPhase: 'prep',
      gold: 100,
      reputation: priceCalcState.reputation,
      shopTier: tier,
      shopGridWidth: 8,
      shopGridHeight: 6,
      beautyScore: priceCalcState.beautyScore,
      pricePolicy: priceCalcState.policy,
      dailyEventId: (priceCalcState.eventId || compiled.registries.shopEvents.ids()[0]) as ShopEventId,
      storageBookIds: [],
      shelves: [shelf],
      decorations: decors,
      activeCustomers: [],
      activeCommissions: [],
      dailySalesLog: [],
      dailySalesGold: 0,
      dailyBooksSold: 0,
      dailyReputationEarned: 0,
      emergencyBookGrantedToday: false,
    };

    const bd = evaluateShelfBookPrice(
      book,
      shelf,
      mockShop,
      compiled.registries,
      compiled.balance,
    );
    const quickSell = Math.max(
      1,
      Math.round(book.baseValue * compiled.balance.bookshopPricing.quickSellBaseValueRatio),
    );

    outputBox.append(
      el(
        'div',
        { className: 'dev-row-between' },
        el('strong', { text: `${book.title} (${toRomanLevel(book.level)})` }),
        el(
          'div',
          { className: 'dev-row' },
          badge(`Tier ${tier}`, 'accent'),
          badge(`Cena końcowa: ${bd.finalAskingPrice}g`, 'ok'),
          badge(`QuickSell: ${quickSell}g`, 'default'),
        ),
      ),
      el(
        'div',
        { className: 'dev-table-wrap' },
        el(
          'table',
          { className: 'dev-table' },
          el(
            'thead',
            undefined,
            el(
              'tr',
              undefined,
              el('th', { text: 'Bazowa' }),
              el('th', { text: 'Półka' }),
              el('th', { text: 'Aura' }),
              el('th', { text: 'Piękno' }),
              el('th', { text: 'Reputacja' }),
              el('th', { text: 'Polityka' }),
              el('th', { text: 'Wydarzenie' }),
              el('th', { text: 'Δ Popyt' }),
            ),
          ),
          el(
            'tbody',
            undefined,
            el(
              'tr',
              undefined,
              el('td', { text: `${bd.baseValue}g` }),
              el('td', { text: `×${bd.shelfMultiplier.toFixed(2)}` }),
              el('td', { text: `×${bd.auraMultiplier.toFixed(2)}` }),
              el('td', { text: `×${bd.beautyMultiplier.toFixed(2)}` }),
              el('td', { text: `×${bd.reputationMultiplier.toFixed(2)}` }),
              el('td', { text: `×${bd.policyMultiplier.toFixed(2)}` }),
              el('td', { text: `×${bd.eventMultiplier.toFixed(2)}` }),
              el('td', {
                text: `${bd.totalDemandDelta >= 0 ? '+' : ''}${(bd.totalDemandDelta * 100).toFixed(1)}%`,
              }),
            ),
          ),
        ),
      ),
      bd.appliedSynergies.length > 0
        ? el(
            'div',
            { className: 'dev-chip-list' },
            ...bd.appliedSynergies.map((s) => badge(s, 'accent')),
          )
        : el('div', { className: 'dev-field-hint', text: 'Brak aktywnych synergii dla tej konfiguracji.' }),
    );
  };

  const controls = el(
    'div',
    { className: 'dev-grid-3' },
    fieldRow(
      'Poziom książki (1..20)',
      numberInput(
        priceCalcState.bookLevel,
        (v) => {
          priceCalcState.bookLevel = clampBookLevel(v);
          recompute();
        },
        { min: 1, max: 20, step: 1 },
      ),
    ),
    fieldRow(
      'Domena książki',
      selectInput(
        priceCalcState.domainId,
        [
          { value: '', label: '— Zwykła (brak domeny) —' },
          ...domains.map((d) => ({ value: d.id, label: d.name })),
        ],
        (val) => {
          priceCalcState.domainId = val;
          recompute();
        },
      ),
    ),
    fieldRow(
      'Półka ekspozycji',
      selectInput(
        priceCalcState.shelfId,
        shelves.map((s) => ({ value: s.id, label: s.name })),
        (val) => {
          priceCalcState.shelfId = val;
          recompute();
        },
      ),
    ),
    fieldRow(
      'Sąsiednia dekoracja (odl. 1)',
      selectInput(
        priceCalcState.decorationId,
        [
          { value: '', label: '— Brak dekoracji —' },
          ...decorations.map((d) => ({ value: d.id, label: d.name })),
        ],
        (val) => {
          priceCalcState.decorationId = val;
          recompute();
        },
      ),
    ),
    fieldRow(
      'Polityka cenowa',
      selectInput(priceCalcState.policy, POLICY_OPTIONS, (val) => {
        priceCalcState.policy = val;
        recompute();
      }),
    ),
    fieldRow(
      'Wydarzenie dnia',
      selectInput(
        priceCalcState.eventId,
        events.map((e) => ({ value: e.id, label: e.name })),
        (val) => {
          priceCalcState.eventId = val;
          recompute();
        },
      ),
    ),
    fieldRow(
      'Piękno sklepu (beautyScore)',
      numberInput(
        priceCalcState.beautyScore,
        (v) => {
          priceCalcState.beautyScore = Math.max(0, Math.round(v));
          recompute();
        },
        { min: 0, step: 2 },
      ),
    ),
    fieldRow(
      'Reputacja sklepu',
      numberInput(
        priceCalcState.reputation,
        (v) => {
          priceCalcState.reputation = Math.max(0, Math.round(v));
          recompute();
        },
        { min: 0, step: 10 },
      ),
    ),
  );

  recompute();
  return sectionCard(
    'Kalkulator wyceny książki na żywo (BookPriceBreakdown)',
    badge('Symulacja live', 'accent'),
    controls,
    outputBox,
  );
}

export const bookshopPricingBalanceSection: BalanceEditorSection = {
  sectionId: 'bookshopPricing',
  title: '10. Wycena Księgarni',
  description: 'Polityki cenowe, mnożniki piękna i reputacji, minima mnożników oraz progi Tierów.',
  renderSection(container, balance, ctx, onChange) {
    const core = toCoreBalance(balance);
    const pricing = core.bookshopPricing;

    const patchPricing = (
      partial: Partial<BookshopPricingBalanceConfig>,
      coalesceKey?: string,
    ) => {
      updateBalanceSection(
        balance,
        'bookshopPricing',
        { ...pricing, ...partial },
        onChange,
        coalesceKey,
      );
    };

    const policiesCard = sectionCard('Mnożniki polityk cenowych (policyMultipliers)', null);
    for (const policyKey of ['discount', 'fair', 'premium'] as const) {
      const mod = pricing.policyMultipliers[policyKey];
      policiesCard.appendChild(
        el(
          'div',
          { className: 'dev-grid-3', style: { alignItems: 'center' } },
          el('strong', { text: policyKey.toUpperCase() }),
          fieldRow(
            'Mnożnik ceny (priceMultiplier)',
            focusNumberInput(
              `bal.pricing.pol.${policyKey}.price`,
              mod.priceMultiplier,
              (priceMultiplier) =>
                patchPricing(
                  {
                    policyMultipliers: {
                      ...pricing.policyMultipliers,
                      [policyKey]: { ...mod, priceMultiplier },
                    },
                  },
                  `bal.pricing.pol.${policyKey}.price`,
                ),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Delta popytu (demandDelta)',
            focusNumberInput(
              `bal.pricing.pol.${policyKey}.demand`,
              mod.demandDelta,
              (demandDelta) =>
                patchPricing(
                  {
                    policyMultipliers: {
                      ...pricing.policyMultipliers,
                      [policyKey]: { ...mod, demandDelta },
                    },
                  },
                  `bal.pricing.pol.${policyKey}.demand`,
                ),
              { step: 0.02 },
            ),
          ),
        ),
      );
    }
    container.appendChild(policiesCard);

    container.appendChild(
      sectionCard(
        'Mnożniki piękna, reputacji i ograniczenia dolne',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'beautyMultiplierPerPoint',
            focusNumberInput(
              'bal.pricing.beautyPerPt',
              pricing.beautyMultiplierPerPoint,
              (beautyMultiplierPerPoint) =>
                patchPricing({ beautyMultiplierPerPoint }, 'bal.pricing.beautyPerPt'),
              { min: 0, step: 0.001 },
            ),
          ),
          fieldRow(
            'beautyMultiplierMaxBonus',
            focusNumberInput(
              'bal.pricing.beautyMax',
              pricing.beautyMultiplierMaxBonus,
              (beautyMultiplierMaxBonus) =>
                patchPricing({ beautyMultiplierMaxBonus }, 'bal.pricing.beautyMax'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'reputationMultiplierPerPoint',
            focusNumberInput(
              'bal.pricing.repPerPt',
              pricing.reputationMultiplierPerPoint,
              (reputationMultiplierPerPoint) =>
                patchPricing({ reputationMultiplierPerPoint }, 'bal.pricing.repPerPt'),
              { min: 0, step: 0.0005 },
            ),
          ),
          fieldRow(
            'reputationMultiplierMaxBonus',
            focusNumberInput(
              'bal.pricing.repMax',
              pricing.reputationMultiplierMaxBonus,
              (reputationMultiplierMaxBonus) =>
                patchPricing({ reputationMultiplierMaxBonus }, 'bal.pricing.repMax'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'minShelfMultiplier',
            focusNumberInput(
              'bal.pricing.minShelf',
              pricing.minShelfMultiplier,
              (minShelfMultiplier) => patchPricing({ minShelfMultiplier }, 'bal.pricing.minShelf'),
              { min: 0.05, step: 0.05 },
            ),
          ),
          fieldRow(
            'minAuraMultiplier',
            focusNumberInput(
              'bal.pricing.minAura',
              pricing.minAuraMultiplier,
              (minAuraMultiplier) => patchPricing({ minAuraMultiplier }, 'bal.pricing.minAura'),
              { min: 0.05, step: 0.05 },
            ),
          ),
          fieldRow(
            'minEventMultiplier',
            focusNumberInput(
              'bal.pricing.minEvent',
              pricing.minEventMultiplier,
              (minEventMultiplier) => patchPricing({ minEventMultiplier }, 'bal.pricing.minEvent'),
              { min: 0.05, step: 0.05 },
            ),
          ),
          fieldRow(
            'minAskingPrice (g)',
            focusNumberInput(
              'bal.pricing.minAsking',
              pricing.minAskingPrice,
              (minAskingPrice) => patchPricing({ minAskingPrice }, 'bal.pricing.minAsking'),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'quickSellBaseValueRatio',
            focusNumberInput(
              'bal.pricing.quickSell',
              pricing.quickSellBaseValueRatio,
              (quickSellBaseValueRatio) =>
                patchPricing({ quickSellBaseValueRatio }, 'bal.pricing.quickSell'),
              { min: 0.05, max: 2, step: 0.05 },
            ),
          ),
        ),
      ),
    );

    const thresholds = pricing.shopTierReputationThresholds;
    const thresholdsCard = sectionCard(
      'Progi reputacji poziomów księgarni (shopTierReputationThresholds)',
      btn(
        '+ Dodaj Tier',
        () => {
          const last = thresholds[thresholds.length - 1] ?? 0;
          patchPricing({ shopTierReputationThresholds: [...thresholds, last + 200] });
        },
        { size: 'sm', variant: 'primary' },
      ),
    );
    thresholds.forEach((thr, idx) => {
      thresholdsCard.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          badge(`Tier ${idx + 1}`, 'accent'),
          el(
            'div',
            { style: { flex: '1' } },
            focusNumberInput(
              `bal.pricing.tier.${idx}`,
              thr,
              (nextVal) => {
                const next = thresholds.map((v, i) => (i === idx ? nextVal : v));
                patchPricing({ shopTierReputationThresholds: next }, `bal.pricing.tier.${idx}`);
              },
              { min: 0, step: 25, integer: true },
            ),
          ),
          btn(
            'Usuń',
            () => {
              if (thresholds.length <= 1) return;
              patchPricing({
                shopTierReputationThresholds: thresholds.filter((_, i) => i !== idx),
              });
            },
            { size: 'sm', variant: 'danger', disabled: thresholds.length <= 1 },
          ),
        ),
      );
    });
    container.appendChild(thresholdsCard);

    container.appendChild(renderLivePriceBreakdownCalculator(core, ctx));
  },
};

// ===== 2. Sekcja `bookshopEconomy` =====

export const bookshopEconomyBalanceSection: BalanceEditorSection = {
  sectionId: 'bookshopEconomy',
  title: '11. Symulacja Dnia & Zlecenia',
  description: 'Parametry startowe księgarni i meta-progresji, generator odwiedzających oraz ocena ofert.',
  renderSection(container, balance, ctx, onChange) {
    const core = toCoreBalance(balance);
    const econ = core.bookshopEconomy;

    const patchEcon = (
      partial: Partial<BookshopEconomyBalanceConfig>,
      coalesceKey?: string,
    ) => {
      updateBalanceSection(
        balance,
        'bookshopEconomy',
        { ...econ, ...partial },
        onChange,
        coalesceKey,
      );
    };

    const initShop = econ.initialBookshop;
    const patchInitShop = (
      partial: Partial<BookshopEconomyBalanceConfig['initialBookshop']>,
      ck?: string,
    ) => {
      patchEcon({ initialBookshop: { ...initShop, ...partial } }, ck);
    };

    container.appendChild(
      sectionCard(
        'Stan startowy księgarni (initialBookshop)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Złoto startowe (startingGold)',
            focusNumberInput(
              'bal.econ.initShop.gold',
              initShop.startingGold,
              (startingGold) => patchInitShop({ startingGold }, 'bal.econ.initShop.gold'),
              { min: 0, step: 10, integer: true },
            ),
          ),
          fieldRow(
            'Reputacja startowa',
            focusNumberInput(
              'bal.econ.initShop.rep',
              initShop.startingReputation,
              (startingReputation) =>
                patchInitShop({ startingReputation }, 'bal.econ.initShop.rep'),
              { min: 0, step: 5, integer: true },
            ),
          ),
          fieldRow(
            'Startowy Shop Tier',
            focusNumberInput(
              'bal.econ.initShop.tier',
              initShop.startingShopTier,
              (startingShopTier) => patchInitShop({ startingShopTier }, 'bal.econ.initShop.tier'),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Szerokość siatki (startingGridWidth)',
            focusNumberInput(
              'bal.econ.initShop.w',
              initShop.startingGridWidth,
              (startingGridWidth) => patchInitShop({ startingGridWidth }, 'bal.econ.initShop.w'),
              { min: 2, max: 24, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Wysokość siatki (startingGridHeight)',
            focusNumberInput(
              'bal.econ.initShop.h',
              initShop.startingGridHeight,
              (startingGridHeight) => patchInitShop({ startingGridHeight }, 'bal.econ.initShop.h'),
              { min: 2, max: 24, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Książki startowe (starterBookCount)',
            focusNumberInput(
              'bal.econ.initShop.books',
              initShop.starterBookCount,
              (starterBookCount) => patchInitShop({ starterBookCount }, 'bal.econ.initShop.books'),
              { min: 0, max: 12, step: 1, integer: true },
            ),
          ),
        ),
        fieldRow(
          'Półka startowa (starterShelfId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'shelves',
            value: initShop.starterShelfId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (nextId) patchInitShop({ starterShelfId: nextId as ShelfId });
            },
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Pozycja półki startowej X',
            focusNumberInput(
              'bal.econ.initShop.posX',
              initShop.starterShelfPos.x,
              (x) =>
                patchInitShop(
                  { starterShelfPos: { ...initShop.starterShelfPos, x } },
                  'bal.econ.initShop.posX',
                ),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Pozycja półki startowej Y',
            focusNumberInput(
              'bal.econ.initShop.posY',
              initShop.starterShelfPos.y,
              (y) =>
                patchInitShop(
                  { starterShelfPos: { ...initShop.starterShelfPos, y } },
                  'bal.econ.initShop.posY',
                ),
              { min: 0, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    const initMeta = econ.initialMeta;
    const patchInitMeta = (
      partial: Partial<BookshopEconomyBalanceConfig['initialMeta']>,
      ck?: string,
    ) => {
      patchEcon({ initialMeta: { ...initMeta, ...partial } }, ck);
    };
    container.appendChild(
      sectionCard(
        'Limity startowe meta-progresji (initialMeta)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'maxDreamBookSlots',
            focusNumberInput(
              'bal.econ.meta.slots',
              initMeta.maxDreamBookSlots,
              (maxDreamBookSlots) => patchInitMeta({ maxDreamBookSlots }, 'bal.econ.meta.slots'),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'heroCandidateCount',
            focusNumberInput(
              'bal.econ.meta.cands',
              initMeta.heroCandidateCount,
              (heroCandidateCount) => patchInitMeta({ heroCandidateCount }, 'bal.econ.meta.cands'),
              { min: 1, max: 10, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'rerollsPerDream',
            focusNumberInput(
              'bal.econ.meta.rerolls',
              initMeta.rerollsPerDream,
              (rerollsPerDream) => patchInitMeta({ rerollsPerDream }, 'bal.econ.meta.rerolls'),
              { min: 0, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'startingHeroBonusLevels',
            focusNumberInput(
              'bal.econ.meta.heroLvl',
              initMeta.startingHeroBonusLevels,
              (startingHeroBonusLevels) =>
                patchInitMeta({ startingHeroBonusLevels }, 'bal.econ.meta.heroLvl'),
              { min: 0, max: 20, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'maxStorageBooks',
            focusNumberInput(
              'bal.econ.meta.storage',
              initMeta.maxStorageBooks,
              (maxStorageBooks) => patchInitMeta({ maxStorageBooks }, 'bal.econ.meta.storage'),
              { min: 1, max: 200, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    const vis = econ.visitors;
    const patchVis = (partial: Partial<BookshopEconomyBalanceConfig['visitors']>, ck?: string) => {
      patchEcon({ visitors: { ...vis, ...partial } }, ck);
    };
    container.appendChild(
      sectionCard(
        'Odwiedzający księgarnię (visitors)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'baseVisitors',
            focusNumberInput(
              'bal.econ.vis.base',
              vis.baseVisitors,
              (baseVisitors) => patchVis({ baseVisitors }, 'bal.econ.vis.base'),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'visitorsPerShopTier',
            focusNumberInput(
              'bal.econ.vis.perTier',
              vis.visitorsPerShopTier,
              (visitorsPerShopTier) => patchVis({ visitorsPerShopTier }, 'bal.econ.vis.perTier'),
              { min: 0, step: 0.5 },
            ),
          ),
          fieldRow(
            'beautyPerExtraVisitor',
            focusNumberInput(
              'bal.econ.vis.beauty',
              vis.beautyPerExtraVisitor,
              (beautyPerExtraVisitor) => patchVis({ beautyPerExtraVisitor }, 'bal.econ.vis.beauty'),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'reputationPerExtraVisitor',
            focusNumberInput(
              'bal.econ.vis.rep',
              vis.reputationPerExtraVisitor,
              (reputationPerExtraVisitor) =>
                patchVis({ reputationPerExtraVisitor }, 'bal.econ.vis.rep'),
              { min: 0, step: 5, integer: true },
            ),
          ),
          fieldRow(
            'minVisitors',
            focusNumberInput(
              'bal.econ.vis.min',
              vis.minVisitors,
              (minVisitors) => patchVis({ minVisitors }, 'bal.econ.vis.min'),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'maxVisitors',
            focusNumberInput(
              'bal.econ.vis.max',
              vis.maxVisitors,
              (maxVisitors) => patchVis({ maxVisitors }, 'bal.econ.vis.max'),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'minBudgetMultiplier',
            focusNumberInput(
              'bal.econ.vis.minBudget',
              vis.minBudgetMultiplier,
              (minBudgetMultiplier) => patchVis({ minBudgetMultiplier }, 'bal.econ.vis.minBudget'),
              { min: 0.1, step: 0.05 },
            ),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Zlecenia i wydarzenia dnia (commissions & shopEvents)',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'commissions.maxActiveCommissions',
            focusNumberInput(
              'bal.econ.comm.max',
              econ.commissions.maxActiveCommissions,
              (maxActiveCommissions) =>
                patchEcon(
                  { commissions: { ...econ.commissions, maxActiveCommissions } },
                  'bal.econ.comm.max',
                ),
              { min: 0, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'commissions.minDurationDays',
            focusNumberInput(
              'bal.econ.comm.minDays',
              econ.commissions.minDurationDays,
              (minDurationDays) =>
                patchEcon(
                  { commissions: { ...econ.commissions, minDurationDays } },
                  'bal.econ.comm.minDays',
                ),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'shopEvents.minWeight',
            focusNumberInput(
              'bal.econ.ev.minWeight',
              econ.shopEvents.minWeight,
              (minWeight) =>
                patchEcon({ shopEvents: { ...econ.shopEvents, minWeight } }, 'bal.econ.ev.minWeight'),
              { min: 0.01, step: 0.05 },
            ),
          ),
          fieldRow(
            'shopEvents.defaultRequiredShopTier',
            focusNumberInput(
              'bal.econ.ev.defTier',
              econ.shopEvents.defaultRequiredShopTier,
              (defaultRequiredShopTier) =>
                patchEcon(
                  { shopEvents: { ...econ.shopEvents, defaultRequiredShopTier } },
                  'bal.econ.ev.defTier',
                ),
              { min: 1, step: 1, integer: true },
            ),
          ),
        ),
      ),
    );

    const evalCfg = econ.customerOfferEvaluation;
    const patchEval = (
      partial: Partial<CustomerOfferEvaluationBalanceConfig>,
      ck?: string,
    ) => {
      patchEcon({ customerOfferEvaluation: { ...evalCfg, ...partial } }, ck);
    };
    const evalFields: readonly {
      key: keyof CustomerOfferEvaluationBalanceConfig;
      step: number;
      min?: number;
      max?: number;
      integer?: boolean;
    }[] = [
      { key: 'specialWillingnessMultiplier', step: 0.05, min: 0.5 },
      { key: 'minWillingToPayGold', step: 1, min: 1, integer: true },
      { key: 'maxAskingToWillingRatio', step: 0.05, min: 0.5 },
      { key: 'baseBuyProbability', step: 0.02, min: 0, max: 1 },
      { key: 'domainMatchBuyProbBonus', step: 0.02, min: -1, max: 1 },
      { key: 'levelRangeMatchBuyProbBonus', step: 0.02, min: -1, max: 1 },
      { key: 'overBudgetBuyProbPenalty', step: 0.02, min: 0, max: 1 },
      { key: 'specialWillingnessBuyProbBonus', step: 0.02, min: -1, max: 1 },
      { key: 'minBuyProbability', step: 0.02, min: 0, max: 1 },
      { key: 'maxBuyProbability', step: 0.02, min: 0, max: 1 },
      { key: 'utilityDomainMatchScore', step: 1 },
      { key: 'utilityDomainMismatchScore', step: 1 },
      { key: 'utilityLevelRangeMatchScore', step: 1 },
      { key: 'utilityLevelRangeMismatchScore', step: 1 },
      { key: 'utilityPriceWeight', step: 0.05 },
      { key: 'utilityDemandDeltaWeight', step: 1 },
      { key: 'utilitySpecialBoostScore', step: 1 },
      { key: 'specialBoostBonusReputation', step: 1, min: 0, integer: true },
    ];

    container.appendChild(
      sectionCard(
        'Ocena ofert przez klientów (customerOfferEvaluation)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          ...evalFields.map((f) =>
            fieldRow(
              f.key,
              focusNumberInput(
                `bal.econ.eval.${f.key}`,
                evalCfg[f.key],
                (v) => patchEval({ [f.key]: v }, `bal.econ.eval.${f.key}`),
                { step: f.step, min: f.min, max: f.max, integer: f.integer },
              ),
            ),
          ),
        ),
      ),
    );
  },
};

// ===== 3. Sekcja `vendors` =====

export const vendorsBalanceSection: BalanceEditorSection = {
  sectionId: 'vendors',
  title: '12. Handlarze & Esencja',
  description: 'Skalowanie cen Esencji Snu z trudnością, kursy skupu/sprzedaży surowców i leczenie.',
  renderSection(container, balance, _ctx, onChange) {
    const core = toCoreBalance(balance);
    const vCfg = core.vendors;

    const patchVendors = (
      partial: Partial<VendorEconomyBalanceConfig>,
      coalesceKey?: string,
    ) => {
      updateBalanceSection(balance, 'vendors', { ...vCfg, ...partial }, onChange, coalesceKey);
    };

    container.appendChild(
      sectionCard(
        'Parametry ekonomii handlarzy NPC',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Skala ceny Esencji na trudność (essencePriceScalePerDifficulty)',
            focusNumberInput(
              'bal.vendors.scale',
              vCfg.essencePriceScalePerDifficulty,
              (essencePriceScalePerDifficulty) =>
                patchVendors({ essencePriceScalePerDifficulty }, 'bal.vendors.scale'),
              { min: 0, step: 0.05 },
            ),
          ),
          fieldRow(
            'Maks. ofert na handlarza (defaultMaxOffersPerVendor)',
            focusNumberInput(
              'bal.vendors.maxOffers',
              vCfg.defaultMaxOffersPerVendor,
              (defaultMaxOffersPerVendor) =>
                patchVendors({ defaultMaxOffersPerVendor }, 'bal.vendors.maxOffers'),
              { min: 1, max: 12, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Mnożnik ceny kupna przedmiotu (buyItemTradeValueMultiplier)',
            focusNumberInput(
              'bal.vendors.buyMult',
              vCfg.buyItemTradeValueMultiplier,
              (buyItemTradeValueMultiplier) =>
                patchVendors({ buyItemTradeValueMultiplier }, 'bal.vendors.buyMult'),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Minimalna cena kupna w Esencji (buyItemMinEssencePrice)',
            focusNumberInput(
              'bal.vendors.buyMin',
              vCfg.buyItemMinEssencePrice,
              (buyItemMinEssencePrice) =>
                patchVendors({ buyItemMinEssencePrice }, 'bal.vendors.buyMin'),
              { min: 1, step: 1, integer: true },
            ),
          ),
          fieldRow(
            'Mnożnik zysku sprzedaży (sellItemEssenceMultiplier)',
            focusNumberInput(
              'bal.vendors.sellMult',
              vCfg.sellItemEssenceMultiplier,
              (sellItemEssenceMultiplier) =>
                patchVendors({ sellItemEssenceMultiplier }, 'bal.vendors.sellMult'),
              { min: 0.1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Domyślne leczenie PŻ (defaultHealHpRatio 0..1)',
            focusNumberInput(
              'bal.vendors.healHp',
              vCfg.defaultHealHpRatio,
              (defaultHealHpRatio) => patchVendors({ defaultHealHpRatio }, 'bal.vendors.healHp'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
          fieldRow(
            'Domyślna odnowa Many (defaultRestoreManaRatio 0..1)',
            focusNumberInput(
              'bal.vendors.healMp',
              vCfg.defaultRestoreManaRatio,
              (defaultRestoreManaRatio) =>
                patchVendors({ defaultRestoreManaRatio }, 'bal.vendors.healMp'),
              { min: 0, max: 1, step: 0.05 },
            ),
          ),
        ),
      ),
    );

    // Podgląd skalowania cen dla poziomów trudności 1..5
    const previewTable = el('table', { className: 'dev-table' });
    previewTable.append(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Trudność' }),
          el('th', { text: 'Oferta baz. 10 Es.' }),
          el('th', { text: 'Kupno przedmiotu (trade=20)' }),
          el('th', { text: 'Sprzedaż przedmiotu (trade=20)' }),
        ),
      ),
      el(
        'tbody',
        undefined,
        ...[1, 2, 3, 4, 5].map((diff) =>
          el(
            'tr',
            undefined,
            el('td', { text: `Poziom ${diff}` }),
            el('td', { text: `${scaleVendorEssencePrice(10, diff, core)} Es.` }),
            el('td', { text: `${computeBuyItemEssencePrice(20, diff, core)} Es.` }),
            el('td', { text: `+${computeSellItemEssenceGain(20, core)} Es.` }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Podgląd przeliczeń Esencji Snu (Trudność 1–5)',
        badge('Live', 'accent'),
        el('div', { className: 'dev-table-wrap' }, previewTable),
      ),
    );
  },
};

export const BOOKSHOP_AND_VENDOR_BALANCE_SECTIONS: readonly BalanceEditorSection[] = [
  bookshopPricingBalanceSection,
  bookshopEconomyBalanceSection,
  vendorsBalanceSection,
];
