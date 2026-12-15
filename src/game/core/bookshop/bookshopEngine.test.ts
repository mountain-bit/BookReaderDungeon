import { describe, expect, it } from 'vitest';
import { createBookInstance } from '../books/bookFactory';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type {
  CustomerArchetypeDefinition,
  DecorationDefinition,
  DomainDefinition,
  HeroClassDefinition,
  MetaUpgradeDefinition,
  ShelfDefinition,
  ShopEventDefinition,
} from '../registry/definitions';
import { SeededRng } from '../rng';
import type { BookInstance, BookInstanceId, BookshopState } from '../shared/types';
import {
  autoStockShelves,
  buyFurniture,
  claimEmergencyBook,
  createInitialBookshopAndMeta,
  evaluateShelfBookPrice,
  fulfillCommission,
  moveFurniture,
  placeBookOnShelf,
  purchaseMetaUpgrade,
  quickSellBook,
  removeBookFromShelf,
  setPricePolicy,
  simulateShopDay,
} from './bookshopEngine';

function createMockBookshopRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const bio: DomainDefinition = {
    id: 'domain:biology',
    name: 'Biologia',
    description: 'Flora',
    colorHex: '#3fa34d',
    iconKey: 'dom_bio',
    statWeights: { strength: 0.4, agility: 0.3, intelligence: 0.3 },
    preferredClassTags: [],
    preferredWeaponTags: [],
    preferredArmorTags: [],
    preferredShieldTags: [],
    preferredFeatTags: [],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    biomeTerrainWeights: { floor: 70, brush: 10, low_cover: 10, wall: 5, water: 5, hazard: 0 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Biologii',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Ziołach'],
      secondarySuffixes: ['i Natury'],
    },
  };
  const met: DomainDefinition = {
    id: 'domain:metallurgy',
    name: 'Metalurgia',
    description: 'Stal',
    colorHex: '#8d99ae',
    iconKey: 'dom_met',
    statWeights: { strength: 0.6, reflex: 0.4 },
    preferredClassTags: [],
    preferredWeaponTags: [],
    preferredArmorTags: [],
    preferredShieldTags: [],
    preferredFeatTags: [],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    biomeTerrainWeights: { floor: 70, brush: 5, low_cover: 15, wall: 5, water: 5, hazard: 0 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Metalurgii',
      motifsGenitive: ['Stali'],
      motifsLocative: ['Stali'],
      secondarySuffixes: ['i Kuźni'],
    },
  };
  regs.domains.registerMany([bio, met]);

  const cls: HeroClassDefinition = {
    id: 'class:mock',
    name: 'Mock',
    description: 'Mock',
    iconKey: 'cls_m',
    startingStats: { speed: 6, reflex: 6, strength: 6, agility: 6, intelligence: 6 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
    affinityDomains: ['domain:biology'],
    preferredWeaponTags: [],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Brak',
    passiveDescription: 'Brak',
  };
  regs.classes.register(cls);

  const generalShelf: ShelfDefinition = {
    id: 'shelf:oak_general',
    name: 'Ogólna Półka',
    description: 'Bez premii',
    slotCapacity: 3,
    preferredDomains: [],
    basePriceMultiplier: 1.0,
    baseDemandBonus: 0,
    domainMatchPriceMultiplier: 1.0,
    domainMatchDemandBonus: 0,
    purchaseCost: 40,
    requiredShopTier: 1,
    evaluateBookPlacement: () => ({
      priceMultiplier: 1.0,
      demandBonus: 0,
      reputationBonus: 0,
      appliedSynergies: [],
    }),
  };

  const bioShelf: ShelfDefinition = {
    id: 'shelf:bio_rack',
    name: 'Półka Botaniczna',
    description: '+30% ceny Biologii',
    slotCapacity: 2,
    preferredDomains: ['domain:biology'],
    basePriceMultiplier: 1.0,
    baseDemandBonus: 0,
    domainMatchPriceMultiplier: 1.3,
    domainMatchDemandBonus: 0.2,
    purchaseCost: 50,
    requiredShopTier: 1,
    evaluateBookPlacement: ({ book }) =>
      book.primaryDomainId === 'domain:biology'
        ? {
            priceMultiplier: 1.3,
            demandBonus: 0.2,
            reputationBonus: 2,
            appliedSynergies: ['Synergia Botaniczna'],
          }
        : { priceMultiplier: 1.0, demandBonus: 0, reputationBonus: 0, appliedSynergies: [] },
  };

  const tier2Shelf: ShelfDefinition = {
    ...generalShelf,
    id: 'shelf:tier2_locked',
    name: 'Półka Prestiżowa',
    requiredShopTier: 2,
    purchaseCost: 50,
  };
  regs.shelves.registerMany([generalShelf, bioShelf, tier2Shelf]);

  const lanternDecor: DecorationDefinition = {
    id: 'decor:lantern',
    name: 'Latarnia',
    description: '+20% ceny w zasięgu 2',
    beautyContribution: 10,
    auraRadius: 2,
    purchaseCost: 30,
    requiredShopTier: 1,
    maxCount: 1,
    computeShelfAura: () => ({
      priceMultiplierDelta: 0.2,
      demandBonusDelta: 0.1,
      reputationPerSaleDelta: 2,
      sourceLabel: 'Latarnia',
    }),
  };
  regs.decorations.register(lanternDecor);

  const eventNeutral: ShopEventDefinition = {
    id: 'shop_event:normal',
    name: 'Zwykły Dzień',
    description: 'Brak modyfikatorów',
    weight: 10,
    minDay: 1,
    requiredShopTier: 1,
    modifyPricing: () => ({ priceMultiplier: 1.0, demandBonus: 0 }),
  };
  const eventBoom: ShopEventDefinition = {
    id: 'shop_event:boom',
    name: 'Festiwal',
    description: '+20% ceny',
    weight: 10,
    minDay: 2,
    requiredShopTier: 1,
    modifyPricing: () => ({ priceMultiplier: 1.2, demandBonus: 0.15 }),
  };
  regs.shopEvents.registerMany([eventNeutral, eventBoom]);

  const customer: CustomerArchetypeDefinition = {
    id: 'customer:buyer',
    name: 'Klient Testowy',
    description: 'Kupuje książki',
    preferredDomains: ['domain:biology'],
    spawnWeight: 100,
    requiredReputation: 0,
    requiredShopTier: 1,
    preferredLevelRange: { min: 1, max: 10 },
    budgetMultiplier: 2.0,
    basePatienceTurns: 2,
    commissionChance: 1.0,
    reputationOnSale: 10,
    rollVisitProfile: () => ({
      archetypeId: 'customer:buyer',
      preferredDomainIds: ['domain:biology'],
      minBookLevel: 1,
      budgetGold: 500,
      patienceTurns: 2,
    }),
    evaluateBookOffer: ({ priceBreakdown }) => ({
      interested: true,
      utilityScore: 100,
      buyProbability: 1.0,
      maxWillingToPay: 500,
      effectiveOfferPrice: priceBreakdown.finalAskingPrice,
      bonusReputation: 0,
      reasonTag: 'always_buy',
    }),
    generateCommission: () => ({
      requiredDomainId: 'domain:metallurgy',
      minBookLevel: 2,
      minTraitLevel: 2,
      durationDays: 3,
      rewardGold: 120,
      rewardReputation: 35,
    }),
  };
  regs.customers.register(customer);

  const baseUp: MetaUpgradeDefinition = {
    id: 'upgrade:slots',
    name: 'Więcej Slotów',
    description: '+1 slot',
    maxLevel: 2,
    requiredShopTier: 1,
    getCost: (lvl) => 20 * lvl,
    getEffectSummary: (lvl) => `Sloty: ${2 + lvl}`,
    applyToMeta: (meta, lvl) => ({
      ...meta,
      maxDreamBookSlots: Math.max(meta.maxDreamBookSlots, 2 + lvl),
    }),
    applyToBookshop: (shop, lvl) => ({
      ...shop,
      shopGridWidth: Math.max(shop.shopGridWidth, 8 + lvl * 2),
    }),
  };
  const advUp: MetaUpgradeDefinition = {
    id: 'upgrade:advanced',
    name: 'Zaawansowane',
    description: 'Wymaga slots >= 1',
    maxLevel: 1,
    requiredShopTier: 1,
    prerequisiteUpgrade: { upgradeId: 'upgrade:slots', minLevel: 1 },
    getCost: () => 25,
    getEffectSummary: () => 'Reroll +1',
    applyToMeta: (meta, lvl) => ({
      ...meta,
      rerollsPerDream: Math.max(meta.rerollsPerDream, 1 + lvl),
    }),
  };
  regs.upgrades.registerMany([baseUp, advUp]);

  return freezeGameRegistries(regs);
}

function assertBooksPartitionInvariant(
  shop: BookshopState,
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
): void {
  const allOwned = new Set(Object.keys(booksById));
  const seen = new Set<string>();

  for (const bId of shop.storageBookIds) {
    expect(allOwned.has(bId)).toBe(true);
    expect(seen.has(bId)).toBe(false);
    seen.add(bId);
  }
  for (const shelf of shop.shelves) {
    for (const bId of shelf.slotBookIds) {
      if (bId === null) continue;
      expect(allOwned.has(bId)).toBe(true);
      expect(seen.has(bId)).toBe(false);
      seen.add(bId);
    }
  }
  expect(seen.size).toBe(allOwned.size);
}

describe('Silnik księgarni (core/bookshop)', () => {
  it('zachowuje niezmiennik rozłącznego podziału booksById przy place/remove/podmianie i autoStockShelves', () => {
    const regs = createMockBookshopRegistries();
    const rng = new SeededRng(101);
    let uidSeq = 1;
    let bookSeq = 1;

    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng,
      nextUid: () => `inst:u:${uidSeq++}`,
      nextBookId: () => `inst:book:${bookSeq++}`,
    });

    const bioBook = createBookInstance(
      {
        id: 'inst:book:bio',
        level: 4,
        traits: [{ domainId: 'domain:biology', level: 4 }],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      rng,
    );
    const metBook = createBookInstance(
      {
        id: 'inst:book:met',
        level: 4,
        traits: [{ domainId: 'domain:metallurgy', level: 4 }],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      rng,
    );

    const booksById = {
      ...init.booksById,
      [bioBook.id]: bioBook,
      [metBook.id]: metBook,
    };
    let shop: BookshopState = {
      ...init.bookshop,
      gold: 200,
      storageBookIds: [...init.bookshop.storageBookIds, bioBook.id, metBook.id],
    };

    // Kupujemy Półkę Botaniczną
    shop = buyFurniture(shop, 'shelf', 'shelf:bio_rack', { x: 4, y: 1 }, regs, () => `inst:u:${uidSeq++}`);
    const bioShelfId = shop.shelves[1]!.instanceId;
    const generalShelfId = shop.shelves[0]!.instanceId;

    // Auto-stock kładzie bioBook na Półce Botanicznej dla wyższej ceny
    shop = autoStockShelves(shop, booksById, regs);
    assertBooksPartitionInvariant(shop, booksById);
    expect(shop.shelves[1]!.slotBookIds.includes(bioBook.id)).toBe(true);

    // Podmiana na zajętym slocie zwraca poprzednią książkę do magazynu
    shop = placeBookOnShelf(shop, booksById, metBook.id, bioShelfId, 0);
    assertBooksPartitionInvariant(shop, booksById);
    shop = removeBookFromShelf(shop, generalShelfId, 0);
    assertBooksPartitionInvariant(shop, booksById);
  });

  it('wylicza wycenę z uwzględnieniem półki, zasięgu aury dekoracji, piękna, polityk cenowych i wydarzenia', () => {
    const regs = createMockBookshopRegistries();
    const rng = new SeededRng(202);
    let seq = 1;
    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng,
      nextUid: () => `u_${seq++}`,
      nextBookId: () => `b_${seq++}`,
    });

    const bioBook = createBookInstance(
      {
        id: 'inst:b:test',
        level: 5,
        traits: [{ domainId: 'domain:biology', level: 5 }],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      rng,
    );

    let shop: BookshopState = { ...init.bookshop, gold: 300 };
    shop = buyFurniture(shop, 'shelf', 'shelf:bio_rack', { x: 5, y: 2 }, regs, () => `u_${seq++}`);
    // Latarnia na (5,3) ma odległość 1 <= auraRadius(2)
    shop = buyFurniture(shop, 'decor', 'decor:lantern', { x: 5, y: 3 }, regs, () => `u_${seq++}`);
    expect(shop.beautyScore).toBe(10);

    const bioShelf = shop.shelves[1]!;
    const fairBreak = evaluateShelfBookPrice(bioBook, bioShelf, shop, regs);
    expect(fairBreak.shelfMultiplier).toBe(1.3);
    expect(fairBreak.auraMultiplier).toBe(1.2);
    expect(fairBreak.beautyMultiplier).toBeGreaterThan(1);

    const premiumBreak = evaluateShelfBookPrice(bioBook, bioShelf, setPricePolicy(shop, 'premium'), regs);
    const discountBreak = evaluateShelfBookPrice(bioBook, bioShelf, setPricePolicy(shop, 'discount'), regs);
    expect(premiumBreak.finalAskingPrice).toBeGreaterThan(fairBreak.finalAskingPrice);
    expect(fairBreak.finalAskingPrice).toBeGreaterThan(discountBreak.finalAskingPrice);
    expect(discountBreak.totalDemandDelta).toBeGreaterThan(premiumBreak.totalDemandDelta);

    // Przesunięcie latarni poza zasięg auraRadius=2 znosi jej premię cenową
    shop = moveFurniture(shop, 'decor', shop.decorations[0]!.instanceId, { x: 0, y: 0 });
    const outOfRange = evaluateShelfBookPrice(bioBook, shop.shelves[1]!, shop, regs);
    expect(outOfRange.auraMultiplier).toBe(1);
    expect(outOfRange.finalAskingPrice).toBeLessThan(fairBreak.finalAskingPrice);

    // Próba ponownego zakupu powyżej maxCount=1 lub zablokowanego tieru musi rzucić błąd
    expect(() =>
      buyFurniture(shop, 'decor', 'decor:lantern', { x: 1, y: 0 }, regs, () => `u_${seq++}`),
    ).toThrow();
    expect(() =>
      buyFurniture(shop, 'shelf', 'shelf:tier2_locked', { x: 1, y: 1 }, regs, () => `u_${seq++}`),
    ).toThrow();
  });

  it('symuluje dzień otwarcia księgarni deterministycznie, awansuje shopTier i obsługuje zlecenia specjalne', () => {
    const regs = createMockBookshopRegistries();
    let seq = 1;
    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng: new SeededRng(303),
      nextUid: () => `u_${seq++}`,
      nextBookId: () => `b_${seq++}`,
    });

    const stocked = autoStockShelves(init.bookshop, init.booksById, regs);
    const simA = simulateShopDay({
      bookshop: stocked,
      booksById: init.booksById,
      meta: init.meta,
      registries: regs,
      rng: new SeededRng(404),
      nextUid: () => `sim_a_${seq++}`,
    });

    let seqB = 1;
    const initB = createInitialBookshopAndMeta({
      registries: regs,
      rng: new SeededRng(303),
      nextUid: () => `u_${seqB++}`,
      nextBookId: () => `b_${seqB++}`,
    });
    const simB = simulateShopDay({
      bookshop: autoStockShelves(initB.bookshop, initB.booksById, regs),
      booksById: initB.booksById,
      meta: initB.meta,
      registries: regs,
      rng: new SeededRng(404),
      nextUid: () => `sim_a_${seqB++}`,
    });

    expect(simA.bookshop).toEqual(simB.bookshop);
    expect(simA.bookshop.dailyBooksSold).toBe(2);
    expect(simA.bookshop.dailySalesLog).toHaveLength(2);
    expect(simA.bookshop.dailySalesLog.every((rec) => rec.primaryDomainId === null)).toBe(true);
    expect(Object.keys(simA.booksById)).toHaveLength(0);
    assertBooksPartitionInvariant(simA.bookshop, simA.booksById);
    expect(simA.bookshop.day).toBe(2);
    expect(simA.bookshop.activeCommissions.length).toBeGreaterThanOrEqual(1);

    // Realizacja wygenerowanego zlecenia książką metalurgii Poziomu II
    const commBook = createBookInstance(
      {
        id: 'inst:book:comm',
        level: 2,
        traits: [{ domainId: 'domain:metallurgy', level: 2 }],
        origin: { source: 'dream', dayCreated: 2 },
      },
      regs,
      new SeededRng(9),
    );
    const withCommBookShop: BookshopState = {
      ...simA.bookshop,
      storageBookIds: [commBook.id],
    };
    const commRes = fulfillCommission({
      bookshop: withCommBookShop,
      booksById: { [commBook.id]: commBook },
      commissionId: withCommBookShop.activeCommissions[0]!.commissionId,
      bookId: commBook.id,
    });
    expect(commRes.bookshop.gold).toBeGreaterThan(withCommBookShop.gold);
    expect(commRes.bookshop.shopTier).toBe(2); // Reputacja przekroczyła próg 50!
    assertBooksPartitionInvariant(commRes.bookshop, commRes.booksById);
  });

  it('wspiera idempotentne meta-ulepszenia, wymóg prerequisite, quickSellBook oraz awaryjną broszurę anty-softlock', () => {
    const regs = createMockBookshopRegistries();
    let seq = 1;
    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng: new SeededRng(505),
      nextUid: () => `u_${seq++}`,
      nextBookId: () => `b_${seq++}`,
    });

    // Wymaganie prerequisite blokuje upgrade:advanced przed upgrade:slots
    expect(() =>
      purchaseMetaUpgrade(init.bookshop, init.meta, 'upgrade:advanced', regs),
    ).toThrow();

    const up1 = purchaseMetaUpgrade(init.bookshop, init.meta, 'upgrade:slots', regs);
    expect(up1.meta.maxDreamBookSlots).toBe(3);
    expect(up1.bookshop.shopGridWidth).toBe(10);

    // Idempotentność applyToMeta przy ponownym wywołaniu z tym samym poziomem
    const idempotentMeta = regs.upgrades.get('upgrade:slots').applyToMeta(up1.meta, 1);
    expect(idempotentMeta.maxDreamBookSlots).toBe(3);

    const upAdv = purchaseMetaUpgrade(up1.bookshop, up1.meta, 'upgrade:advanced', regs);
    expect(upAdv.meta.rerollsPerDream).toBe(2);

    // Szybka sprzedaż wszystkich książek do 0 i pobranie broszury awaryjnej (raz dziennie)
    let curShop = upAdv.bookshop;
    let curBooks = { ...init.booksById };
    for (const bId of Object.keys(curBooks)) {
      const sold = quickSellBook(curShop, curBooks, bId);
      curShop = sold.bookshop;
      curBooks = sold.booksById;
    }
    expect(Object.keys(curBooks)).toHaveLength(0);

    const claimed = claimEmergencyBook(
      curShop,
      curBooks,
      upAdv.meta,
      regs,
      new SeededRng(707),
      () => `b_emg_${seq++}`,
    );
    expect(Object.keys(claimed.booksById)).toHaveLength(1);
    const emgBook = Object.values(claimed.booksById)[0]!;
    expect(emgBook.baseValue).toBe(8);
    expect(claimed.bookshop.emergencyBookGrantedToday).toBe(true);
    assertBooksPartitionInvariant(claimed.bookshop, claimed.booksById);

    // Ponowne żądanie tego samego dnia lub gdy mamy książkę musi zostać zablokowane
    expect(() =>
      claimEmergencyBook(
        claimed.bookshop,
        claimed.booksById,
        upAdv.meta,
        regs,
        new SeededRng(708),
        () => `b_emg_${seq++}`,
      ),
    ).toThrow();
  });

  it('traktuje książki startowe i awaryjną jako zwykłe, priorytetyzuje rzadkie w autoStockShelves i obsługuje zlecenia ogólne vs domenowe', () => {
    const regs = createMockBookshopRegistries();
    const rng = new SeededRng(808);
    let uid = 1;
    let bid = 1;

    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng,
      nextUid: () => `u_${uid++}`,
      nextBookId: () => `b_${bid++}`,
    });

    const starters = Object.values(init.booksById);
    expect(starters).toHaveLength(2);
    for (const starter of starters) {
      expect(starter.primaryDomainId).toBeNull();
      expect(starter.traits).toEqual([]);
    }

    // autoStockShelves: rzadka książka (nawet tańsza) ma pierwszeństwo przed drogą zwykłą w wyborze półki tematycznej
    const plainExpensive = createBookInstance(
      {
        id: 'inst:book:plain_high',
        level: 8,
        traits: [],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      rng,
    );
    const bioCheap = createBookInstance(
      {
        id: 'inst:book:bio_low',
        level: 2,
        traits: [{ domainId: 'domain:biology', level: 2 }],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      rng,
    );
    expect(plainExpensive.baseValue).toBeGreaterThan(bioCheap.baseValue);

    const booksById: Record<BookInstanceId, BookInstance> = {
      [plainExpensive.id]: plainExpensive,
      [bioCheap.id]: bioCheap,
    };

    const shopWithTightBioShelf: BookshopState = {
      ...init.bookshop,
      storageBookIds: [plainExpensive.id, bioCheap.id],
      shelves: [
        {
          instanceId: 'a_bio_shelf',
          shelfId: 'shelf:bio_rack',
          gridPos: { x: 4, y: 1 },
          slotBookIds: [null], // tylko 1 wolny slot i id przed 'z_general_shelf'
        },
        {
          instanceId: 'z_general_shelf',
          shelfId: 'shelf:oak_general',
          gridPos: { x: 2, y: 1 },
          slotBookIds: [null, null],
        },
      ],
    };

    const stocked = autoStockShelves(shopWithTightBioShelf, booksById, regs);
    assertBooksPartitionInvariant(stocked, booksById);
    expect(stocked.shelves[0]?.slotBookIds).toEqual([bioCheap.id]);
    expect(stocked.shelves[1]?.slotBookIds).toContain(plainExpensive.id);

    // fulfillCommission: zlecenie ogólne (requiredDomainId: null) akceptuje zwykłą książkę >= minBookLevel,
    // a zlecenie domenowe odrzuca zwykłą i wymaga rzadkiej z odpowiednią cechą
    const plainLvl1 = createBookInstance(
      { id: 'inst:book:p1', level: 1, traits: [], origin: { source: 'starter', dayCreated: 1 } },
      regs,
      rng,
    );
    const plainLvl3 = createBookInstance(
      { id: 'inst:book:p3', level: 3, traits: [], origin: { source: 'dream', dayCreated: 2 } },
      regs,
      rng,
    );
    const metLvl3 = createBookInstance(
      {
        id: 'inst:book:m3',
        level: 3,
        traits: [{ domainId: 'domain:metallurgy', level: 3 }],
        origin: { source: 'dream', dayCreated: 2 },
      },
      regs,
      rng,
    );

    const commShop: BookshopState = {
      ...init.bookshop,
      storageBookIds: [plainLvl1.id, plainLvl3.id, metLvl3.id],
      activeCommissions: [
        {
          commissionId: 'comm:general',
          customerArchetypeId: 'customer:buyer',
          requiredDomainId: null,
          minBookLevel: 2,
          minTraitLevel: 0,
          createdOnDay: 1,
          expiresOnDay: 4,
          rewardGold: 75,
          rewardReputation: 12,
        },
        {
          commissionId: 'comm:metal',
          customerArchetypeId: 'customer:buyer',
          requiredDomainId: 'domain:metallurgy',
          minBookLevel: 2,
          minTraitLevel: 2,
          createdOnDay: 1,
          expiresOnDay: 5,
          rewardGold: 150,
          rewardReputation: 25,
        },
      ],
    };
    const commBooks: Record<BookInstanceId, BookInstance> = {
      [plainLvl1.id]: plainLvl1,
      [plainLvl3.id]: plainLvl3,
      [metLvl3.id]: metLvl3,
    };

    expect(() =>
      fulfillCommission({
        bookshop: commShop,
        booksById: commBooks,
        commissionId: 'comm:general',
        bookId: plainLvl1.id,
      }),
    ).toThrow();

    expect(() =>
      fulfillCommission({
        bookshop: commShop,
        booksById: commBooks,
        commissionId: 'comm:metal',
        bookId: plainLvl3.id,
      }),
    ).toThrow();

    const generalDone = fulfillCommission({
      bookshop: commShop,
      booksById: commBooks,
      commissionId: 'comm:general',
      bookId: plainLvl3.id,
    });
    expect(generalDone.bookshop.gold).toBe(commShop.gold + 75);
    expect(generalDone.bookshop.activeCommissions).toHaveLength(1);

    const metalDone = fulfillCommission({
      bookshop: generalDone.bookshop,
      booksById: generalDone.booksById,
      commissionId: 'comm:metal',
      bookId: metLvl3.id,
    });
    expect(metalDone.bookshop.gold).toBe(generalDone.bookshop.gold + 150);
    expect(metalDone.bookshop.activeCommissions).toHaveLength(0);
  });
});
