import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import { doesBookMatchAnyDomain } from '../blueprints/bookPredicates';
import type { SeededRng } from '../rng';
import type { GameRegistries } from '../registry/GameRegistries';
import type {
  CustomerArchetypeDefinition,
  CustomerFlowModifier,
  CustomerOfferDecision,
} from '../registry/definitions';
import type { DomainEvent } from '../shared/domainEvents';
import { InvalidActionError } from '../shared/errors';
import {
  isSpecialDomainBook,
  type BookCommissionState,
  type BookInstance,
  type BookInstanceId,
  type BookLevel,
  type BookSaleRecord,
  type BookshopState,
  type CustomerArchetypeId,
  type CustomerVisitState,
  type DomainId,
  type MetaProgressionState,
  type ShelfInstance,
  type ShopEventId,
} from '../shared/types';
import { extractBookFromShop } from './bookshopLayout';
import {
  computeShopTier,
  computeShelfAuraReputationBonus,
  evaluateShelfBookPrice,
  recalculateBeautyScore,
} from './bookshopPricing';

export interface StandardCustomerOfferOptions {
  readonly preferredDomains: readonly DomainId[];
  readonly preferredLevelRange: { readonly min: BookLevel; readonly max: BookLevel };
  readonly specialWillingnessBoost?: boolean;
  readonly prefersSpecialBooks?: boolean;
  readonly domainMatchBuyProbBonus?: number;
  readonly levelRangeMatchBuyProbBonus?: number;
  readonly reasonTag?: string;
}

/**
 * Standardowa, sparametryzowana balansem ocena oferty książki przez odwiedzającego klienta.
 */
export function evaluateStandardCustomerBookOffer(
  ctx: Parameters<CustomerArchetypeDefinition['evaluateBookOffer']>[0],
  options: StandardCustomerOfferOptions,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): CustomerOfferDecision {
  const evalCfg = balance.bookshopEconomy.customerOfferEvaluation;
  const asking = ctx.priceBreakdown.finalAskingPrice;
  const isSpecial = isSpecialDomainBook(ctx.book);
  const isGeneralist = options.preferredDomains.length === 0;
  const hasPreferredDomain =
    !isGeneralist && doesBookMatchAnyDomain(ctx.book, options.preferredDomains);
  const domainMatch = isGeneralist || hasPreferredDomain;
  const hasSpecialBoost =
    isSpecial &&
    (hasPreferredDomain ||
      Boolean(options.specialWillingnessBoost) ||
      Boolean(options.prefersSpecialBooks));

  const maxWillingToPay = Math.max(
    evalCfg.minWillingToPayGold,
    Math.round(
      hasSpecialBoost
        ? ctx.visit.budgetGold * evalCfg.specialWillingnessMultiplier
        : ctx.visit.budgetGold,
    ),
  );
  if (asking > maxWillingToPay * evalCfg.maxAskingToWillingRatio) {
    return {
      interested: false,
      utilityScore: 0,
      buyProbability: 0,
      maxWillingToPay,
      effectiveOfferPrice: asking,
      bonusReputation: 0,
      reasonTag: 'too_expensive',
    };
  }

  const inLevelRange =
    ctx.book.level >= options.preferredLevelRange.min &&
    ctx.book.level <= options.preferredLevelRange.max;
  const effectiveOfferPrice = Math.min(asking, maxWillingToPay);

  const domainBonus = options.domainMatchBuyProbBonus ?? evalCfg.domainMatchBuyProbBonus;
  const levelBonus = options.levelRangeMatchBuyProbBonus ?? evalCfg.levelRangeMatchBuyProbBonus;

  let baseProb = evalCfg.baseBuyProbability + ctx.priceBreakdown.totalDemandDelta;
  if (domainMatch) baseProb += domainBonus;
  if (inLevelRange) baseProb += levelBonus;
  if (asking > maxWillingToPay) baseProb -= evalCfg.overBudgetBuyProbPenalty;
  if (hasSpecialBoost) baseProb += evalCfg.specialWillingnessBuyProbBonus;

  const utility =
    (domainMatch ? evalCfg.utilityDomainMatchScore : evalCfg.utilityDomainMismatchScore) +
    (inLevelRange ? evalCfg.utilityLevelRangeMatchScore : evalCfg.utilityLevelRangeMismatchScore) +
    effectiveOfferPrice * evalCfg.utilityPriceWeight +
    ctx.priceBreakdown.totalDemandDelta * evalCfg.utilityDemandDeltaWeight +
    (hasSpecialBoost ? evalCfg.utilitySpecialBoostScore : 0);

  return {
    interested: true,
    utilityScore: Number(utility.toFixed(2)),
    buyProbability: Number(
      Math.max(evalCfg.minBuyProbability, Math.min(evalCfg.maxBuyProbability, baseProb)).toFixed(4),
    ),
    maxWillingToPay,
    effectiveOfferPrice,
    bonusReputation: hasSpecialBoost ? evalCfg.specialBoostBonusReputation : 0,
    reasonTag: options.reasonTag ?? ctx.visit.archetypeId,
  };
}

export interface SimulateShopDayInput {
  readonly bookshop: BookshopState;
  readonly booksById: Readonly<Record<BookInstanceId, BookInstance>>;
  readonly meta: MetaProgressionState;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextUid: () => string;
  readonly balance?: GameBalanceConfig;
}

export interface SimulateShopDayResult {
  readonly bookshop: BookshopState;
  readonly booksById: Record<BookInstanceId, BookInstance>;
  readonly events: readonly DomainEvent[];
}

export interface FulfillCommissionInput {
  readonly bookshop: BookshopState;
  readonly booksById: Readonly<Record<BookInstanceId, BookInstance>>;
  readonly commissionId: string;
  readonly bookId: BookInstanceId;
  readonly balance?: GameBalanceConfig;
}

export interface FulfillCommissionResult {
  readonly bookshop: BookshopState;
  readonly booksById: Record<BookInstanceId, BookInstance>;
  readonly events: readonly DomainEvent[];
}

/**
 * Losuje wydarzenie dnia księgarni spośród spełniających warunki minDay, requiredShopTier oraz canOccur.
 */
export function rollDailyShopEvent(
  bookshop: BookshopState,
  meta: MetaProgressionState,
  registries: Pick<GameRegistries, 'shopEvents'>,
  rng: SeededRng,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): ShopEventId {
  const evCfg = balance.bookshopEconomy.shopEvents;
  const all = registries.shopEvents.getAll();
  const eligible = all.filter(
    (ev) =>
      bookshop.day >= ev.minDay &&
      bookshop.shopTier >= (ev.requiredShopTier ?? evCfg.defaultRequiredShopTier) &&
      (ev.canOccur ? ev.canOccur({ bookshop, meta }) : true),
  );
  const pool = eligible.length > 0 ? eligible : all;
  if (pool.length === 0) {
    throw new InvalidActionError('EMPTY_SHOP_EVENTS', 'Brak zdefiniowanych wydarzeń dnia księgarni.');
  }
  const picked = rng.pickWeighted(
    pool.map((ev) => ({ item: ev, weight: Math.max(evCfg.minWeight, ev.weight) })),
  );
  return picked.id;
}

/**
 * Agreguje modyfikatory ruchu klientów z ustawionych dekoracji oraz aktywnego wydarzenia dnia.
 */
export function aggregateCustomerFlowModifiers(
  bookshop: BookshopState,
  registries: Pick<GameRegistries, 'decorations' | 'shopEvents'>,
): {
  readonly extraVisitors: number;
  readonly archetypeWeightMultipliers: Partial<Record<CustomerArchetypeId, number>>;
  readonly budgetMultiplierDelta: number;
  readonly patienceBonus: number;
} {
  let extraVisitors = 0;
  let budgetMultiplierDelta = 0;
  let patienceBonus = 0;
  const archetypeWeightMultipliers: Partial<Record<CustomerArchetypeId, number>> = {};

  const mergeModifier = (mod: CustomerFlowModifier | undefined) => {
    if (!mod) return;
    extraVisitors += mod.extraVisitors ?? 0;
    budgetMultiplierDelta += mod.budgetMultiplierDelta ?? 0;
    patienceBonus += mod.patienceBonus ?? 0;
    if (mod.archetypeWeightMultipliers) {
      for (const [id, mult] of Object.entries(mod.archetypeWeightMultipliers)) {
        if (mult !== undefined && mult > 0) {
          const key = id as CustomerArchetypeId;
          archetypeWeightMultipliers[key] = (archetypeWeightMultipliers[key] ?? 1) * mult;
        }
      }
    }
  };

  for (const decor of bookshop.decorations) {
    const def = registries.decorations.tryGet(decor.decorationId);
    if (def?.modifyCustomerFlow) {
      mergeModifier(def.modifyCustomerFlow({ bookshop, decoration: decor }));
    }
  }

  const evDef = registries.shopEvents.tryGet(bookshop.dailyEventId);
  if (evDef?.modifyCustomerFlow) {
    mergeModifier(evDef.modifyCustomerFlow({ bookshop }));
  }

  return {
    extraVisitors,
    archetypeWeightMultipliers,
    budgetMultiplierDelta,
    patienceBonus,
  };
}

/**
 * Symuluje pełny dzień otwarcia księgarni: falę klientów, zakupy z półek, zlecenia specjalne i awans dnia.
 */
export function simulateShopDay(
  input: SimulateShopDayInput,
  balanceArg?: GameBalanceConfig,
): SimulateShopDayResult {
  const balance = balanceArg ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const vCfg = balance.bookshopEconomy.visitors;
  const cCfg = balance.bookshopEconomy.commissions;
  const { meta, registries, rng, nextUid } = input;
  let currentShop: BookshopState = {
    ...input.bookshop,
    beautyScore: recalculateBeautyScore(input.bookshop, registries),
  };
  const nextBooksById: Record<BookInstanceId, BookInstance> = { ...input.booksById };
  const events: DomainEvent[] = [];

  const flow = aggregateCustomerFlowModifiers(currentShop, registries);
  const beautyBonus =
    vCfg.beautyPerExtraVisitor > 0
      ? Math.floor(currentShop.beautyScore / vCfg.beautyPerExtraVisitor)
      : 0;
  const repBonus =
    vCfg.reputationPerExtraVisitor > 0
      ? Math.floor(currentShop.reputation / vCfg.reputationPerExtraVisitor)
      : 0;
  const rawVisitors =
    vCfg.baseVisitors +
    currentShop.shopTier * vCfg.visitorsPerShopTier +
    beautyBonus +
    repBonus +
    flow.extraVisitors;
  const visitorCount = Math.max(vCfg.minVisitors, Math.min(vCfg.maxVisitors, rawVisitors));

  const allCustomers = registries.customers.getAll();
  const eligibleCustomers = allCustomers.filter(
    (c) =>
      currentShop.reputation >= c.requiredReputation &&
      currentShop.shopTier >= c.requiredShopTier,
  );
  const customerPool = eligibleCustomers.length > 0 ? eligibleCustomers : allCustomers;

  const salesLog: BookSaleRecord[] = [];
  const visits: CustomerVisitState[] = [];
  let goldEarnedTotal = 0;
  let repEarnedTotal = 0;
  let newCommissionsCount = 0;
  const commissions: BookCommissionState[] = [...currentShop.activeCommissions];

  for (let i = 0; i < visitorCount && customerPool.length > 0; i += 1) {
    const archetypeDef = rng.pickWeighted(
      customerPool.map((c) => ({
        item: c,
        weight: Math.max(
          0.1,
          c.spawnWeight * (flow.archetypeWeightMultipliers[c.id] ?? 1),
        ),
      })),
    );

    const profile = archetypeDef.rollVisitProfile({
      rng,
      bookshop: currentShop,
      meta,
      budgetMultiplierBonus: flow.budgetMultiplierDelta,
      patienceBonus: flow.patienceBonus,
    });
    const visitId = nextUid();
    const visitBase: CustomerVisitState = {
      visitId,
      ...profile,
      targetBookId: null,
    };

    // Oceń wszystkie książki aktualnie wystawione na półkach
    let bestOffer: {
      readonly book: BookInstance;
      readonly shelf: ShelfInstance;
      readonly slotIndex: number;
      readonly utilityScore: number;
      readonly buyProbability: number;
      readonly effectiveOfferPrice: number;
      readonly bonusReputation: number;
    } | null = null;

    for (const shelf of currentShop.shelves) {
      const shelfDef = registries.shelves.get(shelf.shelfId);
      for (let slotIndex = 0; slotIndex < shelf.slotBookIds.length; slotIndex += 1) {
        const bId = shelf.slotBookIds[slotIndex];
        if (!bId) continue;
        const book = nextBooksById[bId];
        if (!book) continue;

        const breakdown = evaluateShelfBookPrice(book, shelf, currentShop, registries, balance);
        const decision = archetypeDef.evaluateBookOffer({
          visit: visitBase,
          book,
          shelf,
          shelfDef,
          priceBreakdown: breakdown,
          bookshop: currentShop,
        });

        if (!decision.interested) continue;
        if (
          !bestOffer ||
          decision.utilityScore > bestOffer.utilityScore ||
          (decision.utilityScore === bestOffer.utilityScore &&
            decision.effectiveOfferPrice > bestOffer.effectiveOfferPrice)
        ) {
          bestOffer = {
            book,
            shelf,
            slotIndex,
            utilityScore: decision.utilityScore,
            buyProbability: decision.buyProbability,
            effectiveOfferPrice: decision.effectiveOfferPrice,
            bonusReputation: decision.bonusReputation,
          };
        }
      }
    }

    if (bestOffer && rng.chance(bestOffer.buyProbability)) {
      const shelfDef = registries.shelves.get(bestOffer.shelf.shelfId);
      const onSold = shelfDef.onBookSold?.({
        book: bestOffer.book,
        shelf: bestOffer.shelf,
        goldEarned: bestOffer.effectiveOfferPrice,
      });
      const auraRep = computeShelfAuraReputationBonus(
        bestOffer.book,
        bestOffer.shelf,
        currentShop,
        registries,
      );

      const saleGold = Math.max(1, bestOffer.effectiveOfferPrice + (onSold?.bonusGold ?? 0));
      const saleRep = Math.max(
        0,
        archetypeDef.reputationOnSale +
          bestOffer.bonusReputation +
          auraRep +
          (onSold?.bonusReputation ?? 0),
      );

      delete nextBooksById[bestOffer.book.id];
      currentShop = {
        ...extractBookFromShop(currentShop, bestOffer.book.id),
        gold: currentShop.gold + saleGold,
        reputation: currentShop.reputation + saleRep,
      };
      goldEarnedTotal += saleGold;
      repEarnedTotal += saleRep;

      salesLog.push({
        bookId: bestOffer.book.id,
        bookTitle: bestOffer.book.title,
        bookLevel: bestOffer.book.level,
        primaryDomainId: bestOffer.book.primaryDomainId,
        shelfInstanceId: bestOffer.shelf.instanceId,
        customerVisitId: visitId,
        customerArchetypeId: archetypeDef.id,
        goldEarned: saleGold,
        reputationEarned: saleRep,
      });
      events.push({
        type: 'BookSold',
        bookId: bestOffer.book.id,
        goldEarned: saleGold,
        customerVisitId: visitId,
      });
      visits.push({ ...visitBase, targetBookId: bestOffer.book.id });
    } else {
      visits.push(visitBase);
      if (
        commissions.length < cCfg.maxActiveCommissions &&
        archetypeDef.generateCommission &&
        rng.chance(archetypeDef.commissionChance)
      ) {
        const draft = archetypeDef.generateCommission({
          rng,
          bookshop: currentShop,
          meta,
        });
        if (draft) {
          const commission: BookCommissionState = {
            commissionId: nextUid(),
            customerArchetypeId: archetypeDef.id,
            requiredDomainId: draft.requiredDomainId,
            minBookLevel: draft.minBookLevel,
            minTraitLevel: draft.minTraitLevel,
            createdOnDay: currentShop.day,
            expiresOnDay: currentShop.day + Math.max(cCfg.minDurationDays, draft.durationDays),
            rewardGold: draft.rewardGold,
            rewardReputation: draft.rewardReputation,
          };
          commissions.push(commission);
          newCommissionsCount += 1;
          events.push({ type: 'CommissionCreated', commission });
        }
      }
    }
  }

  // Hooki końca dnia dekoracji oraz wydarzenia
  let endDayGoldBonus = 0;
  let endDayRepBonus = 0;
  for (const decor of currentShop.decorations) {
    const dDef = registries.decorations.tryGet(decor.decorationId);
    const res = dDef?.onDayEnd?.({
      bookshop: currentShop,
      decoration: decor,
      booksById: nextBooksById,
    });
    if (res) {
      endDayGoldBonus += res.bonusGold ?? 0;
      endDayRepBonus += res.bonusReputation ?? 0;
    }
  }
  const evDef = registries.shopEvents.tryGet(currentShop.dailyEventId);
  const evEndRes = evDef?.onDayEnd?.({ bookshop: currentShop });
  if (evEndRes) {
    endDayGoldBonus += evEndRes.bonusGold ?? 0;
    endDayRepBonus += evEndRes.bonusReputation ?? 0;
  }

  goldEarnedTotal += endDayGoldBonus;
  repEarnedTotal += endDayRepBonus;

  const closedDay = currentShop.day;
  const nextDay = closedDay + 1;
  const nextGold = currentShop.gold + endDayGoldBonus;
  const nextRep = currentShop.reputation + endDayRepBonus;
  const nextShopTier = computeShopTier(nextRep, balance);
  const validCommissions = commissions.filter((c) => c.expiresOnDay >= nextDay);

  const interimForNextEvent: BookshopState = {
    ...currentShop,
    day: nextDay,
    gold: nextGold,
    reputation: nextRep,
    shopTier: nextShopTier,
    activeCommissions: validCommissions,
  };
  const nextDailyEventId = rollDailyShopEvent(
    interimForNextEvent,
    meta,
    registries,
    rng,
    balance,
  );

  const finalBookshop: BookshopState = {
    ...interimForNextEvent,
    dayPhase: 'open_summary',
    dailyEventId: nextDailyEventId,
    activeCustomers: visits,
    dailySalesLog: salesLog,
    dailySalesGold: goldEarnedTotal,
    dailyBooksSold: salesLog.length,
    dailyReputationEarned: repEarnedTotal,
    emergencyBookGrantedToday: false,
  };

  events.push({
    type: 'BookshopDayClosed',
    day: closedDay,
    booksSold: salesLog.length,
    goldEarned: goldEarnedTotal,
    reputationEarned: repEarnedTotal,
    newCommissionsCount,
  });
  events.push({
    type: 'BookshopDayStarted',
    day: nextDay,
    dailyEventId: nextDailyEventId,
  });

  return {
    bookshop: finalBookshop,
    booksById: nextBooksById,
    events,
  };
}

/**
 * Realizuje aktywne zlecenie specjalne klienta podaną książką spełniającą wymogi domeny i poziomu.
 */
export function fulfillCommission(
  input: FulfillCommissionInput,
  balanceArg?: GameBalanceConfig,
): FulfillCommissionResult {
  const balance = balanceArg ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const { bookshop, commissionId, bookId } = input;
  const commission = bookshop.activeCommissions.find((c) => c.commissionId === commissionId);
  if (!commission) {
    throw new InvalidActionError('COMMISSION_NOT_FOUND', `Nie znaleziono zlecenia "${commissionId}".`);
  }

  const book = input.booksById[bookId];
  if (!book) {
    throw new InvalidActionError('BOOK_NOT_FOUND', `Książka "${bookId}" nie istnieje.`);
  }
  if (book.level < commission.minBookLevel) {
    throw new InvalidActionError(
      'COMMISSION_LEVEL_TOO_LOW',
      `Zlecenie wymaga książki poziomu co najmniej ${commission.minBookLevel}.`,
    );
  }
  if (commission.requiredDomainId !== null) {
    const hasMatchingTrait = book.traits.some(
      (t) => t.domainId === commission.requiredDomainId && t.level >= commission.minTraitLevel,
    );
    if (!hasMatchingTrait) {
      throw new InvalidActionError(
        'COMMISSION_TRAIT_MISSING',
        `Książka nie posiada wymaganego poziomu cechy "${commission.requiredDomainId}" (min. ${commission.minTraitLevel}).`,
      );
    }
  }

  const nextBooksById: Record<BookInstanceId, BookInstance> = { ...input.booksById };
  delete nextBooksById[bookId];

  const strippedShop = extractBookFromShop(bookshop, bookId);
  const nextRep = strippedShop.reputation + commission.rewardReputation;
  const nextShop: BookshopState = {
    ...strippedShop,
    gold: strippedShop.gold + commission.rewardGold,
    reputation: nextRep,
    shopTier: computeShopTier(nextRep, balance),
    activeCommissions: strippedShop.activeCommissions.filter((c) => c.commissionId !== commissionId),
  };

  return {
    bookshop: nextShop,
    booksById: nextBooksById,
    events: [
      {
        type: 'CommissionFulfilled',
        commissionId,
        bookId,
        rewardGold: commission.rewardGold,
        rewardReputation: commission.rewardReputation,
      },
    ],
  };
}
