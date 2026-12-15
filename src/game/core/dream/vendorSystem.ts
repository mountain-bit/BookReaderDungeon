import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import {
  enhanceArmor,
  enhanceShield,
  enhanceWeapon,
  equipArmor,
  equipShield,
  equipWeapon,
} from '../hero/equipment';
import { calculateDerivedStats, canHeroTakeFeat } from '../hero/statCalculator';
import type { SeededRng } from '../rng';
import type { GameRegistries } from '../registry/GameRegistries';
import type { VendorContext, VendorExecutionResult } from '../registry/definitions';
import { InvalidActionError } from '../shared/errors';
import type { DomainEvent } from '../shared/domainEvents';
import type {
  ActiveVendorState,
  ArenaNodeId,
  DomainId,
  DreamActionLogEntry,
  DreamItemId,
  HeroState,
  ResourceBag,
  VendorId,
  VendorOffer,
  VendorPrice,
  WeaponSlotIndex,
} from '../shared/types';

export interface ResourceCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface OpenVendorCampInput {
  readonly arenaNodeId: ArenaNodeId;
  readonly vendorIds: readonly VendorId[];
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly difficultyLevel: number;
  readonly themeDomainId: DomainId;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextUid: () => string;
  readonly balance?: GameBalanceConfig;
}

export interface OpenVendorCampResult {
  readonly vendorState: ActiveVendorState;
  readonly events: readonly DomainEvent[];
}

export interface ExecuteVendorOfferInput {
  readonly vendorState: ActiveVendorState;
  readonly offerId: string;
  readonly targetWeaponSlot?: WeaponSlotIndex;
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly difficultyLevel: number;
  readonly themeDomainId: DomainId;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextUid: () => string;
  readonly nextTelemetrySeq: () => number;
  readonly balance?: GameBalanceConfig;
}

export interface ExecuteVendorOfferResult {
  readonly vendorState: ActiveVendorState;
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly events: readonly DomainEvent[];
  readonly telemetryEntries: readonly DreamActionLogEntry[];
}

/**
 * Skaluje cenę Esencji Snu w zależności od poziomu trudności areny i konfiguracji balansu handlarzy.
 */
export function scaleVendorEssencePrice(
  baseEssence: number,
  difficultyLevel: number,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  if (baseEssence <= 0) return 0;
  const scale =
    1 + Math.max(0, difficultyLevel - 1) * balance.vendors.essencePriceScalePerDifficulty;
  return Math.max(1, Math.round(baseEssence * scale));
}

/**
 * Wylicza cenę zakupu surowca w Esencji Snu na podstawie `tradeValue` oraz konfiguracji balansu.
 */
export function computeBuyItemEssencePrice(
  tradeValue: number,
  difficultyLevel = 1,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const raw = Math.max(
    balance.vendors.buyItemMinEssencePrice,
    Math.round(tradeValue * balance.vendors.buyItemTradeValueMultiplier),
  );
  return scaleVendorEssencePrice(raw, difficultyLevel, balance);
}

/**
 * Wylicza przychód Esencji Snu ze sprzedaży przedmiotu handlarzowi.
 */
export function computeSellItemEssenceGain(
  tradeValue: number,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  return Math.max(1, Math.round(tradeValue * balance.vendors.sellItemEssenceMultiplier));
}

export function resolveUpgradeWeaponSlot(
  ctx: VendorContext,
  requested?: WeaponSlotIndex,
): WeaponSlotIndex | null {
  if (requested !== undefined && ctx.hero.loadout.weapons[requested] !== null) {
    return requested;
  }
  const active = ctx.hero.loadout.activeWeaponSlot;
  if (ctx.hero.loadout.weapons[active] !== null) {
    return active;
  }
  for (const s of [0, 1, 2] as const) {
    if (ctx.hero.loadout.weapons[s] !== null) return s;
  }
  return null;
}

export function resolveCraftWeaponSlot(
  ctx: VendorContext,
  requested?: WeaponSlotIndex,
): WeaponSlotIndex {
  if (requested !== undefined) return requested;
  for (const s of [0, 1, 2] as const) {
    if (ctx.hero.loadout.weapons[s] === null) return s;
  }
  return ctx.hero.loadout.activeWeaponSlot;
}

export function findFirstSellableItem(
  ctx: VendorContext,
  preferredItemId?: DreamItemId,
): DreamItemId | null {
  if (preferredItemId && (ctx.resources.items[preferredItemId] ?? 0) > 0) {
    return preferredItemId;
  }
  const available = (Object.keys(ctx.resources.items) as DreamItemId[])
    .filter((id) => (ctx.resources.items[id] ?? 0) > 0 && ctx.registries.items.has(id))
    .sort((a, b) => a.localeCompare(b));
  return available[0] ?? null;
}

function addResourceBagItem(
  items: Partial<Record<DreamItemId, number>>,
  itemId: DreamItemId,
  quantity: number,
): Partial<Record<DreamItemId, number>> {
  return {
    ...items,
    [itemId]: (items[itemId] ?? 0) + quantity,
  };
}

/**
 * Standardowa walidacja możliwości wykonania oferty handlarza NPC niezależna od konkretnego sprzedawcy.
 */
export function canExecuteStandardVendorOffer(
  ctx: VendorContext,
  offer: VendorOffer,
  targetWeaponSlot?: WeaponSlotIndex,
): ResourceCheckResult {
  const resCheck = hasEnoughResources(ctx.resources, offer.price, ctx.registries);
  if (!resCheck.ok) return resCheck;

  switch (offer.effectKind) {
    case 'upgrade_weapon':
    case 'enchant_weapon_domain': {
      const slot = resolveUpgradeWeaponSlot(ctx, targetWeaponSlot ?? offer.payload.targetWeaponSlot);
      if (slot === null) {
        return {
          ok: false,
          reason:
            offer.effectKind === 'enchant_weapon_domain'
              ? 'Brak broni do zaklęcia.'
              : 'Bohater nie ma broni w żadnym slocie.',
        };
      }
      return { ok: true };
    }
    case 'upgrade_armor':
      return ctx.hero.loadout.armor
        ? { ok: true }
        : { ok: false, reason: 'Bohater nie ma założonej zbroi.' };
    case 'upgrade_shield':
      return ctx.hero.loadout.shield
        ? { ok: true }
        : { ok: false, reason: 'Bohater nie ma założonej tarczy.' };
    case 'learn_ability': {
      if (offer.payload.abilityId && ctx.hero.abilityIds.includes(offer.payload.abilityId)) {
        return { ok: false, reason: 'Bohater zna już tę umiejętność.' };
      }
      return { ok: true };
    }
    case 'learn_feat': {
      if (!offer.payload.featId) return { ok: true };
      const featDef = ctx.registries.feats.tryGet(offer.payload.featId);
      if (!featDef || ctx.hero.featIds.includes(offer.payload.featId)) {
        return { ok: false, reason: 'Bohater posiada już ten talent.' };
      }
      if (!canHeroTakeFeat(ctx.hero, featDef, ctx.registries)) {
        return { ok: false, reason: 'Bohater nie spełnia wymagań tego talentu.' };
      }
      return { ok: true };
    }
    case 'sell_item_for_essence': {
      const sellId = findFirstSellableItem(ctx, offer.payload.itemId);
      if (!sellId) {
        return { ok: false, reason: 'Brak surowców do sprzedania w plecaku.' };
      }
      return { ok: true };
    }
    default:
      return { ok: true };
  }
}

/**
 * Standardowe wykonanie efektu oferty handlarza NPC z obsługą balansu i wszystkich efektów `VendorOfferEffectKind`.
 */
export function executeStandardVendorOffer(
  vendorName: string,
  ctx: VendorContext,
  offer: VendorOffer,
  targetWeaponSlot?: WeaponSlotIndex,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): VendorExecutionResult {
  const effectiveSlotPref = targetWeaponSlot ?? offer.payload.targetWeaponSlot;

  if (offer.effectKind === 'restore_vitals') {
    const nextResources = deductVendorPrice(ctx.resources, offer.price, ctx.registries);
    const derived = calculateDerivedStats(ctx.hero, ctx.registries);
    const healRatio = offer.payload.healHpRatio ?? balance.vendors.defaultHealHpRatio;
    const manaRatio = offer.payload.restoreManaRatio ?? balance.vendors.defaultRestoreManaRatio;
    const healAmt = Math.round(derived.maxHp * healRatio);
    const manaAmt = Math.round(derived.maxMana * manaRatio);
    const nextHero: HeroState = {
      ...ctx.hero,
      currentHp: Math.min(derived.maxHp, ctx.hero.currentHp + healAmt),
      currentMana: Math.min(derived.maxMana, ctx.hero.currentMana + manaAmt),
    };
    return {
      hero: nextHero,
      resources: nextResources,
      domainEvents: [{ type: 'EntityHealed', entityId: ctx.hero.entityId, amount: healAmt }],
      logMessage: `${vendorName} odnowił siły bohatera (+${healAmt} PŻ, +${manaAmt} Many).`,
      telemetryDomainAffinity: offer.domainAffinity,
      telemetryScoreValue: offer.scoreValue,
    };
  }

  if (offer.effectKind === 'buy_item' && offer.payload.itemId) {
    const paid = deductVendorPrice(ctx.resources, offer.price, ctx.registries);
    const qty = Math.max(1, offer.payload.itemQuantity ?? 1);
    const nextResources: ResourceBag = {
      items: addResourceBagItem(paid.items, offer.payload.itemId, qty),
      dreamEssence: paid.dreamEssence,
    };
    const itemDef = ctx.registries.items.get(offer.payload.itemId);
    return {
      hero: ctx.hero,
      resources: nextResources,
      domainEvents: [{ type: 'LootDropped', itemId: offer.payload.itemId, quantity: qty }],
      logMessage: `Kupiono ${qty}× ${itemDef.name}.`,
      telemetryDomainAffinity: offer.domainAffinity,
      telemetryScoreValue: offer.scoreValue,
    };
  }

  if (offer.effectKind === 'sell_item_for_essence') {
    const targetItemId = findFirstSellableItem(ctx, offer.payload.itemId);
    if (targetItemId) {
      const itemDef = ctx.registries.items.get(targetItemId);
      const qty = Math.max(1, offer.payload.itemQuantity ?? 1);
      const paid = deductVendorPrice(
        ctx.resources,
        { items: [{ itemId: targetItemId, quantity: qty }] },
        ctx.registries,
      );
      const essenceGain =
        offer.payload.essenceGained ??
        computeSellItemEssenceGain(itemDef.tradeValue * qty, balance);
      const nextResources: ResourceBag = {
        items: paid.items,
        dreamEssence: paid.dreamEssence + essenceGain,
      };
      return {
        hero: ctx.hero,
        resources: nextResources,
        domainEvents: [{ type: 'LootDropped', dreamEssence: essenceGain }],
        logMessage: `Sprzedano ${qty}× ${itemDef.name} za ${essenceGain} Esencji Snu.`,
        telemetryDomainAffinity: offer.domainAffinity,
        telemetryScoreValue: offer.scoreValue,
      };
    }
  }

  const nextResources = deductVendorPrice(ctx.resources, offer.price, ctx.registries);
  let nextHero = ctx.hero;
  let logMessage = `${vendorName}: zrealizowano "${offer.title}".`;

  if (offer.effectKind === 'upgrade_weapon') {
    const slot = resolveUpgradeWeaponSlot(ctx, effectiveSlotPref);
    if (slot !== null) {
      const delta = offer.payload.enhancementDelta ?? 1;
      nextHero = enhanceWeapon(nextHero, slot, delta);
      logMessage = `${vendorName} zahartował broń w slocie ${slot + 1} (+${delta}).`;
    }
  } else if (offer.effectKind === 'upgrade_armor') {
    const delta = offer.payload.enhancementDelta ?? 1;
    nextHero = enhanceArmor(nextHero, delta);
    logMessage = `${vendorName} wzmocnił zbroję bohatera (+${delta}).`;
  } else if (offer.effectKind === 'craft_armor' && offer.payload.armorId) {
    nextHero = equipArmor(nextHero, {
      instanceId: ctx.nextUid(),
      armorId: offer.payload.armorId,
      enhancementLevel: 0,
    });
    logMessage = `${vendorName} wykuł zbroję ${ctx.registries.armors.get(offer.payload.armorId).name}.`;
  } else if (offer.effectKind === 'craft_weapon' && offer.payload.weaponId) {
    const slot = resolveCraftWeaponSlot(ctx, effectiveSlotPref);
    nextHero = equipWeapon(nextHero, slot, {
      instanceId: ctx.nextUid(),
      weaponId: offer.payload.weaponId,
      enhancementLevel: 0,
      ...(offer.payload.enchantDomainId !== undefined
        ? { bonusDomainId: offer.payload.enchantDomainId }
        : {}),
    });
    logMessage = `${vendorName} uformował broń ${ctx.registries.weapons.get(offer.payload.weaponId).name} do slotu ${slot + 1}.`;
  } else if (offer.effectKind === 'upgrade_shield') {
    const delta = offer.payload.enhancementDelta ?? 1;
    nextHero = enhanceShield(nextHero, delta);
    logMessage = `${vendorName} wzmocnił tarczę bohatera (+${delta}).`;
  } else if (offer.effectKind === 'craft_shield' && offer.payload.shieldId) {
    nextHero = equipShield(nextHero, {
      instanceId: ctx.nextUid(),
      shieldId: offer.payload.shieldId,
      enhancementLevel: 0,
    });
    logMessage = `${vendorName} przygotował tarczę ${ctx.registries.shields.get(offer.payload.shieldId).name}.`;
  } else if (offer.effectKind === 'enchant_weapon_domain') {
    const slot = resolveUpgradeWeaponSlot(ctx, effectiveSlotPref);
    const existing = slot !== null ? nextHero.loadout.weapons[slot] : null;
    if (slot !== null && existing) {
      nextHero = equipWeapon(nextHero, slot, {
        ...existing,
        enhancementLevel: existing.enhancementLevel + (offer.payload.enhancementDelta ?? 1),
        bonusDomainId: offer.payload.enchantDomainId ?? ctx.themeDomainId,
      });
      logMessage = `${vendorName} zaklął broń w slocie ${slot + 1}.`;
    }
  } else if (offer.effectKind === 'learn_ability' && offer.payload.abilityId) {
    nextHero = {
      ...nextHero,
      abilityIds: [...nextHero.abilityIds, offer.payload.abilityId],
    };
    logMessage = `Bohater opanował umiejętność: ${ctx.registries.abilities.get(offer.payload.abilityId).name}.`;
  } else if (offer.effectKind === 'learn_feat' && offer.payload.featId) {
    nextHero = {
      ...nextHero,
      featIds: [...nextHero.featIds, offer.payload.featId],
    };
    logMessage = `Bohater zyskał talent: ${ctx.registries.feats.get(offer.payload.featId).name}.`;
  }

  return {
    hero: nextHero,
    resources: nextResources,
    domainEvents: [],
    logMessage,
    telemetryDomainAffinity: offer.domainAffinity,
    telemetryScoreValue: offer.scoreValue,
  };
}

function getWorkingItemCounts(bag: ResourceBag): Record<DreamItemId, number> {
  const counts: Record<DreamItemId, number> = {};
  for (const [rawId, qty] of Object.entries(bag.items)) {
    if (qty !== undefined && qty > 0) {
      counts[rawId as DreamItemId] = qty;
    }
  }
  return counts;
}

/**
 * Sprawdza bez mutacji, czy plecak zawiera wymaganą esencję snu, konkretne przedmioty oraz kategorie surowców.
 */
export function hasEnoughResources(
  bag: ResourceBag,
  price: VendorPrice,
  registries: Pick<GameRegistries, 'items'>,
): ResourceCheckResult {
  const neededEssence = price.dreamEssence ?? 0;
  if (bag.dreamEssence < neededEssence) {
    return {
      ok: false,
      reason: `Brakuje Esencji Snu (wymagane ${neededEssence}, posiadane ${bag.dreamEssence}).`,
    };
  }

  const workingCounts = getWorkingItemCounts(bag);

  if (price.items) {
    for (const req of price.items) {
      if (req.quantity <= 0) continue;
      const avail = workingCounts[req.itemId] ?? 0;
      if (avail < req.quantity) {
        const itemName = registries.items.tryGet(req.itemId)?.name ?? req.itemId;
        return {
          ok: false,
          reason: `Brakuje przedmiotu "${itemName}" (wymagane ${req.quantity}, posiadane ${avail}).`,
        };
      }
      workingCounts[req.itemId] = avail - req.quantity;
    }
  }

  if (price.anyCategoryItems) {
    for (const catReq of price.anyCategoryItems) {
      if (catReq.quantity <= 0) continue;
      const matchingIds = (Object.keys(workingCounts) as DreamItemId[])
        .filter((id) => {
          const count = workingCounts[id] ?? 0;
          const def = registries.items.tryGet(id);
          return count > 0 && def?.category === catReq.category;
        })
        .sort((a, b) => {
          const tradeA = registries.items.tryGet(a)?.tradeValue ?? 0;
          const tradeB = registries.items.tryGet(b)?.tradeValue ?? 0;
          return tradeA - tradeB || a.localeCompare(b);
        });

      let left = catReq.quantity;
      for (const id of matchingIds) {
        const avail = workingCounts[id] ?? 0;
        const take = Math.min(avail, left);
        workingCounts[id] = avail - take;
        left -= take;
        if (left <= 0) break;
      }

      if (left > 0) {
        return {
          ok: false,
          reason: `Brakuje ${catReq.quantity} surowców kategorii "${catReq.category}".`,
        };
      }
    }
  }

  return { ok: true };
}

/**
 * Tworzy nowy ResourceBag po odjęciu kosztów zakupu (deterministycznie zużywa najtańsze przedmioty z anyCategoryItems).
 */
export function deductVendorPrice(
  bag: ResourceBag,
  price: VendorPrice,
  registries: Pick<GameRegistries, 'items'>,
): ResourceBag {
  const check = hasEnoughResources(bag, price, registries);
  if (!check.ok) {
    throw new InvalidActionError('INSUFFICIENT_RESOURCES', check.reason ?? 'Brak wystarczających zasobów.');
  }

  const workingCounts = getWorkingItemCounts(bag);

  if (price.items) {
    for (const req of price.items) {
      if (req.quantity <= 0) continue;
      workingCounts[req.itemId] = Math.max(0, (workingCounts[req.itemId] ?? 0) - req.quantity);
    }
  }

  if (price.anyCategoryItems) {
    for (const catReq of price.anyCategoryItems) {
      if (catReq.quantity <= 0) continue;
      const matchingIds = (Object.keys(workingCounts) as DreamItemId[])
        .filter((id) => {
          const count = workingCounts[id] ?? 0;
          const def = registries.items.tryGet(id);
          return count > 0 && def?.category === catReq.category;
        })
        .sort((a, b) => {
          const tradeA = registries.items.tryGet(a)?.tradeValue ?? 0;
          const tradeB = registries.items.tryGet(b)?.tradeValue ?? 0;
          return tradeA - tradeB || a.localeCompare(b);
        });

      let left = catReq.quantity;
      for (const id of matchingIds) {
        const avail = workingCounts[id] ?? 0;
        const take = Math.min(avail, left);
        workingCounts[id] = avail - take;
        left -= take;
        if (left <= 0) break;
      }
    }
  }

  const cleanedItems: Partial<Record<DreamItemId, number>> = {};
  for (const [rawId, qty] of Object.entries(workingCounts)) {
    if (qty !== undefined && qty > 0) {
      cleanedItems[rawId as DreamItemId] = qty;
    }
  }

  return {
    items: cleanedItems,
    dreamEssence: Math.max(0, bag.dreamEssence - (price.dreamEssence ?? 0)),
  };
}

/**
 * Otwiera obóz NPC i generuje oferty każdego obecnego sprzedawcy poprzez VendorDefinition.generateOffers() z parametrami balansu.
 */
export function openVendorCamp(
  input: OpenVendorCampInput,
  balanceArg?: GameBalanceConfig,
): OpenVendorCampResult {
  const balance = balanceArg ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const vCfg = balance.vendors;
  const vendorIds =
    input.vendorIds.length > 0 ? input.vendorIds : input.registries.vendors.ids();
  const firstVendorId = vendorIds[0];
  if (!firstVendorId) {
    throw new InvalidActionError('NO_VENDORS_AVAILABLE', 'Brak zdefiniowanych sprzedawców NPC.');
  }

  const offersByVendor: Partial<Record<VendorId, readonly VendorOffer[]>> = {};
  const ctx: VendorContext = {
    hero: input.hero,
    resources: input.resources,
    difficultyLevel: input.difficultyLevel,
    themeDomainId: input.themeDomainId,
    registries: input.registries,
    rng: input.rng,
    nextUid: input.nextUid,
  };

  for (const vId of vendorIds) {
    const def = input.registries.vendors.get(vId);
    const rawOffers = def.generateOffers(ctx);
    const limitedOffers =
      vCfg.defaultMaxOffersPerVendor > 0
        ? rawOffers.slice(0, vCfg.defaultMaxOffersPerVendor)
        : [...rawOffers];

    offersByVendor[vId] = limitedOffers.map((offer) => {
      let nextPrice = offer.price;
      if (
        vCfg.essencePriceScalePerDifficulty !== 0 &&
        input.difficultyLevel > 1 &&
        nextPrice.dreamEssence !== undefined &&
        nextPrice.dreamEssence > 0
      ) {
        nextPrice = {
          ...nextPrice,
          dreamEssence: scaleVendorEssencePrice(
            nextPrice.dreamEssence,
            input.difficultyLevel,
            balance,
          ),
        };
      }
      let nextPayload = offer.payload;
      if (
        offer.effectKind === 'restore_vitals' &&
        (nextPayload.healHpRatio === undefined || nextPayload.restoreManaRatio === undefined)
      ) {
        nextPayload = {
          ...nextPayload,
          healHpRatio: nextPayload.healHpRatio ?? vCfg.defaultHealHpRatio,
          restoreManaRatio: nextPayload.restoreManaRatio ?? vCfg.defaultRestoreManaRatio,
        };
      }
      return nextPrice === offer.price && nextPayload === offer.payload
        ? offer
        : { ...offer, price: nextPrice, payload: nextPayload };
    });
  }

  const vendorState: ActiveVendorState = {
    arenaNodeId: input.arenaNodeId,
    availableVendorIds: [...vendorIds],
    selectedVendorId: firstVendorId,
    offersByVendor,
    tradesExecuted: 0,
  };

  return {
    vendorState,
    events: [
      {
        type: 'VendorCampOpened',
        arenaNodeId: input.arenaNodeId,
        vendorIds: vendorState.availableVendorIds,
      },
    ],
  };
}

/**
 * Zmienia aktywnego sprzedawcę w obozie NPC.
 */
export function selectVendor(
  vendorState: ActiveVendorState,
  vendorId: VendorId,
): ActiveVendorState {
  if (!vendorState.availableVendorIds.includes(vendorId)) {
    throw new InvalidActionError('VENDOR_NOT_IN_CAMP', `Sprzedawca "${vendorId}" nie jest dostępny w tym obozie.`);
  }
  return {
    ...vendorState,
    selectedVendorId: vendorId,
  };
}

/**
 * Realizuje ofertę wybranego sprzedawcy NPC, oznacza ją jako wykupioną i rejestruje telemetrię.
 */
export function executeVendorOffer(
  input: ExecuteVendorOfferInput,
  balanceArg?: GameBalanceConfig,
): ExecuteVendorOfferResult {
  const balance = balanceArg ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const vendorId = input.vendorState.selectedVendorId;
  const vendorDef = input.registries.vendors.get(vendorId);
  const currentOffers = input.vendorState.offersByVendor[vendorId] ?? [];
  const rawOffer = currentOffers.find((o) => o.offerId === input.offerId);

  if (!rawOffer) {
    throw new InvalidActionError('OFFER_NOT_FOUND', `Nie znaleziono oferty "${input.offerId}" u sprzedawcy ${vendorId}.`);
  }
  if (rawOffer.purchased) {
    throw new InvalidActionError('OFFER_ALREADY_PURCHASED', 'Ta oferta została już zrealizowana.');
  }

  let offer = rawOffer;
  if (
    offer.effectKind === 'restore_vitals' &&
    (offer.payload.healHpRatio === undefined || offer.payload.restoreManaRatio === undefined)
  ) {
    offer = {
      ...offer,
      payload: {
        ...offer.payload,
        healHpRatio: offer.payload.healHpRatio ?? balance.vendors.defaultHealHpRatio,
        restoreManaRatio: offer.payload.restoreManaRatio ?? balance.vendors.defaultRestoreManaRatio,
      },
    };
  }
  if (
    offer.effectKind === 'sell_item_for_essence' &&
    offer.payload.essenceGained === undefined &&
    offer.payload.itemId
  ) {
    const itemDef = input.registries.items.tryGet(offer.payload.itemId);
    if (itemDef) {
      const qty = Math.max(1, offer.payload.itemQuantity ?? 1);
      offer = {
        ...offer,
        payload: {
          ...offer.payload,
          essenceGained: computeSellItemEssenceGain(itemDef.tradeValue * qty, balance),
        },
      };
    }
  }

  const vCtx: VendorContext = {
    hero: input.hero,
    resources: input.resources,
    difficultyLevel: input.difficultyLevel,
    themeDomainId: input.themeDomainId,
    registries: input.registries,
    rng: input.rng,
    nextUid: input.nextUid,
  };

  const check = vendorDef.canExecuteOffer(vCtx, offer, input.targetWeaponSlot);
  if (!check.ok) {
    throw new InvalidActionError('VENDOR_OFFER_REJECTED', check.reason ?? 'Nie można wykupić tej oferty.');
  }

  const execResult = vendorDef.executeOffer(vCtx, offer, input.targetWeaponSlot);
  const updatedOffers = currentOffers.map((o) =>
    o.offerId === offer.offerId ? { ...o, purchased: true } : o,
  );
  const nextTradesExecuted = input.vendorState.tradesExecuted + 1;

  const nextVendorState: ActiveVendorState = {
    ...input.vendorState,
    offersByVendor: {
      ...input.vendorState.offersByVendor,
      [vendorId]: updatedOffers,
    },
    tradesExecuted: nextTradesExecuted,
  };

  const events: DomainEvent[] = [
    {
      type: 'VendorOfferPurchased',
      vendorId,
      offerId: offer.offerId,
    },
    {
      type: 'ResourceBagChanged',
      resources: execResult.resources,
    },
    ...execResult.domainEvents,
    {
      type: 'ToastEmitted',
      kind: 'success',
      message: execResult.logMessage,
    },
  ];

  const telemetryEntries: DreamActionLogEntry[] = [
    {
      seq: input.nextTelemetrySeq(),
      arenaNodeId: input.vendorState.arenaNodeId,
      turn: nextTradesExecuted,
      category: 'vendor_trade',
      sourceDefId: `${vendorId}:${offer.offerId}`,
      domainAffinity: { ...execResult.telemetryDomainAffinity },
      scoreValue: execResult.telemetryScoreValue,
    },
  ];

  return {
    vendorState: nextVendorState,
    hero: execResult.hero,
    resources: execResult.resources,
    events,
    telemetryEntries,
  };
}
