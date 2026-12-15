import { describe, expect, it } from 'vitest';
import { createGameRegistries } from '../../content';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../content/customHandlers/bookshopVendorHandlers';
import customersJson from '../../content/data/customers.json';
import decorationsJson from '../../content/data/decorations.json';
import bookPresetsJson from '../../content/data/libraries/bookPresets.json';
import shelvesJson from '../../content/data/shelves.json';
import shopEventsJson from '../../content/data/shopEvents.json';
import upgradesJson from '../../content/data/upgrades.json';
import vendorsJson from '../../content/data/vendors.json';
import {
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import {
  compileCustomerArchetypeBlueprint,
  compileDecorationBlueprint,
  compileMetaUpgradeBlueprint,
  compileShelfBlueprint,
  compileShopEventBlueprint,
} from '../blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type ArenaPresetBlueprint,
  type BookPresetBlueprint,
  type CustomerArchetypeBlueprint,
  type DecorationBlueprint,
  type HeroBuildPresetBlueprint,
  type MetaUpgradeBlueprint,
  type ShelfBlueprint,
  type ShopEventBlueprint,
  type VendorBlueprint,
} from '../blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../blueprints/customHandlers';
import { parseFormula } from '../blueprints/dsl/formula';
import type { ValidationIssue } from '../blueprints/validationTypes';
import { compileVendorBlueprint } from '../blueprints/vendorCompiler';
import { createBookInstance } from '../books/bookFactory';
import {
  computeShopTier,
  evaluateShelfBookPrice,
  quickSellBook,
} from '../bookshop/bookshopEngine';
import { simulateBookshopDays } from '../bookshop/bookshopSimulator';
import { openVendorCamp, executeVendorOffer } from '../dream/vendorSystem';
import { createInitialBookshopAndMeta } from '../bookshop/bookshopEngine';
import {
  deserializeSaveState,
  sanitizeSaveState,
  serializeSaveState,
} from '../persistence/saveSerializer';
import { SeededRng } from '../rng';
import { GameSession } from '../session/GameSession';
import type {
  AbilityId,
  ActiveVendorState,
  ArmorId,
  BookInstance,
  CustomerArchetypeId,
  DomainId,
  DreamItemId,
  FeatId,
  HeroState,
  SaveGameState,
  ShieldId,
  WeaponId,
} from '../shared/types';
import { DevSandboxController } from './DevSandboxController';

const BOOK_PRESETS = bookPresetsJson as unknown as readonly BookPresetBlueprint[];

describe('Kompilatory księgarni i handlarzy (bookshopCompiler + vendorCompiler)', () => {
  it('kompiluje wszystkie 6 rejestrów z plików JSON i przechodzi validateReferences', () => {
    const regs = createGameRegistries();
    const pack = {
      ...createEmptyContentPack(),
      vendors: vendorsJson as unknown as readonly VendorBlueprint[],
      shelves: shelvesJson as unknown as readonly ShelfBlueprint[],
      decorations: decorationsJson as unknown as readonly DecorationBlueprint[],
      upgrades: upgradesJson as unknown as readonly MetaUpgradeBlueprint[],
      customers: customersJson as unknown as readonly CustomerArchetypeBlueprint[],
      shopEvents: shopEventsJson as unknown as readonly ShopEventBlueprint[],
    };
    const issues: ValidationIssue[] = [];

    for (const bp of pack.shelves) {
      const def = compileShelfBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }
    for (const bp of pack.decorations) {
      const def = compileDecorationBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }
    for (const bp of pack.upgrades) {
      const def = compileMetaUpgradeBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }
    for (const bp of pack.customers) {
      const def = compileCustomerArchetypeBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }
    for (const bp of pack.shopEvents) {
      const def = compileShopEventBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }
    for (const bp of pack.vendors) {
      const def = compileVendorBlueprint(
        bp,
        pack,
        DEFAULT_BALANCE_CONFIG,
        BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
        issues,
      );
      expect(def.validateReferences?.(regs)).toEqual([]);
    }

    expect(issues).toEqual([]);
  });

  it('eliminuje hardcode noble_collector i 6 domen w compileCustomerArchetypeBlueprint oraz respektuje CustomerOfferEvaluationBalanceConfig', () => {
    const regs = createGameRegistries();
    const pack = createEmptyContentPack();
    const customDomain = 'domain:chronomancy' as DomainId;
    const packWithCustomDomain = {
      ...pack,
      domains: [
        {
          id: customDomain,
          name: 'Chronomancja',
          description: 'Czas',
          colorHex: '#ffffff',
          iconKey: 'chrono',
          statWeights: { intelligence: 1 },
          preferredClassTags: [],
          preferredWeaponTags: [],
          preferredArmorTags: [],
          preferredShieldTags: [],
          preferredFeatTags: [],
          unlockTiers: [],
          actionCategoryWeights: {},
          preferredSourceTags: [],
          titleTemplate: {
            domainGenitive: 'Chronomancji',
            motifsGenitive: ['Czasu'],
            motifsLocative: ['Czasie'],
            secondarySuffixes: ['i Wieczności'],
          },
        },
      ],
    };

    const issues: ValidationIssue[] = [];
    const customBalance: GameBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      bookshopEconomy: {
        ...DEFAULT_BALANCE_CONFIG.bookshopEconomy,
        customerOfferEvaluation: {
          ...DEFAULT_BALANCE_CONFIG.bookshopEconomy.customerOfferEvaluation,
          specialWillingnessMultiplier: 1.5,
          specialBoostBonusReputation: 7,
        },
      },
    });

    const vipDef = compileCustomerArchetypeBlueprint(
      {
        id: 'customer:chronomancer_vip',
        name: 'Kolekcjoner Czasu',
        description: 'Nie jest noble_collector, ale ma specialWillingnessBoost',
        preferredDomains: [],
        spawnWeight: 10,
        requiredReputation: 0,
        requiredShopTier: 1,
        preferredLevelRange: { min: 1, max: 10 },
        budgetMultiplier: 1.5,
        basePatienceTurns: 3,
        commissionChance: 1,
        reputationOnSale: 5,
        prefersSpecialBooks: true,
        specialWillingnessBoost: true,
      },
      packWithCustomDomain,
      customBalance,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );

    const rng = new SeededRng(42);
    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng,
      nextUid: () => 'u_1',
      nextBookId: () => 'b_1',
    });

    const specialBook: BookInstance = {
      id: 'inst:book:sp',
      title: 'Chronika',
      level: 4,
      primaryDomainId: customDomain,
      traits: [{ domainId: customDomain, level: 4 }],
      baseValue: 80,
      powerScore: 60,
      origin: { source: 'dream', dayCreated: 1 },
    };
    const shelfDef = regs.shelves.get('shelf:oak_general');
    const shelfInst = init.bookshop.shelves[0]!;
    const decision = vipDef.evaluateBookOffer({
      visit: {
        visitId: 'v1',
        archetypeId: vipDef.id,
        preferredDomainIds: [],
        minBookLevel: 1,
        budgetGold: 100,
        patienceTurns: 3,
        targetBookId: null,
      },
      book: specialBook,
      shelf: shelfInst,
      shelfDef,
      priceBreakdown: {
        baseValue: 80,
        shelfMultiplier: 1,
        auraMultiplier: 1,
        beautyMultiplier: 1,
        reputationMultiplier: 1,
        policyMultiplier: 1,
        eventMultiplier: 1,
        finalAskingPrice: 140,
        totalDemandDelta: 0,
        appliedSynergies: [],
      },
      bookshop: init.bookshop,
    });

    expect(decision.interested).toBe(true);
    expect(decision.maxWillingToPay).toBe(150);
    expect(decision.bonusReputation).toBe(7);

    // generateCommission wybiera spośród domen z meta.unlockedDomainIds (lub pack.domains) bez hardcode'u 6 domen
    const comm = vipDef.generateCommission?.({
      rng,
      bookshop: init.bookshop,
      meta: { ...init.meta, unlockedDomainIds: [customDomain] },
    });
    expect(comm?.requiredDomainId).toBe(customDomain);
  });

  it('kompiluje deklaratywne MetaUpgradeBlueprint (costFormula, multiplier, effectSummaryTemplate, metaBonuses, bookshopBonuses) i ShopEvent/Decoration/Vendor', () => {
    const regs = createGameRegistries();
    const pack = createEmptyContentPack();
    const issues: ValidationIssue[] = [];

    const formulaUpgrade = compileMetaUpgradeBlueprint(
      {
        id: 'upgrade:formula_test',
        name: 'Test Formuły',
        description: 'Ulepszenie z costFormula',
        maxLevel: 3,
        prerequisiteUpgrade: { upgradeId: 'upgrade:missing_prereq', minLevel: 1 },
        costFormula: parseFormula('100 + nextLevel * 25'),
        effectSummaryTemplate: 'Sloty: {maxDreamBookSlots}, Sala: {shopGridWidth}x{shopGridHeight}',
        metaBonuses: { maxDreamBookSlotsBase: 2, maxDreamBookSlotsPerLevel: 2 },
        bookshopBonuses: { shopGridWidthDeltaPerLevel: 1, shopGridHeightDeltaPerLevel: 1 },
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );
    expect(formulaUpgrade.getCost(2)).toBe(150);
    expect(formulaUpgrade.getEffectSummary(2)).toBe('Sloty: 6, Sala: 10x8');
    expect(formulaUpgrade.validateReferences?.(regs)).toEqual([
      'Brak wymaganego ulepszenia upgrade:missing_prereq',
    ]);

    const multUpgrade = compileMetaUpgradeBlueprint(
      {
        id: 'upgrade:mult_test',
        name: 'Test Mnożnika',
        description: 'Ulepszenie z costMultiplier',
        maxLevel: 3,
        baseCost: 100,
        costStep: 0,
        costMultiplier: 2,
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );
    expect(multUpgrade.getCost(1)).toBe(100);
    expect(multUpgrade.getCost(2)).toBe(200);
    expect(multUpgrade.getCost(3)).toBe(400);

    const decorDef = compileDecorationBlueprint(
      {
        id: 'decor:formula_lamp',
        name: 'Lampa Złota',
        description: 'Daje złoto za każdą półkę',
        beautyContribution: 5,
        auraRadius: 1,
        purchaseCost: 50,
        requiredShopTier: 1,
        preferredDomains: ['domain:missing_dom' as DomainId],
        favoredCustomerIds: ['customer:missing_cust' as CustomerArchetypeId],
        auraDomainMatchOnly: true,
        auraPriceMultiplierDelta: 0.2,
        onDayEndBonusGoldPerShelfFormula: 4,
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );
    const init = createInitialBookshopAndMeta({
      registries: regs,
      rng: new SeededRng(1),
      nextUid: () => 'u1',
      nextBookId: () => 'b1',
    });
    const endDay = decorDef.onDayEnd?.({
      bookshop: init.bookshop,
      decoration: { instanceId: 'd1', decorationId: decorDef.id, gridPos: { x: 0, y: 0 } },
      booksById: init.booksById,
    });
    expect(endDay?.bonusGold).toBe(4 * init.bookshop.shelves.length);
    expect(decorDef.validateReferences?.(regs).length).toBe(2);

    const eventDef = compileShopEventBlueprint(
      {
        id: 'shop_event:storage_check',
        name: 'Kiermasz Magazynowy',
        description: 'Wymaga min 2 książek w magazynie',
        weight: 10,
        minDay: 1,
        requiresStorageBooksMin: 2,
        affectedDomains: ['domain:biology'],
        pricingDomainMatchMultiplier: 1.5,
        pricingDemandBonus: 0.2,
        onDayEndBonusGold: 15,
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );
    expect(eventDef.canOccur?.({ bookshop: init.bookshop, meta: init.meta })).toBe(true);
    expect(eventDef.onDayEnd?.({ bookshop: init.bookshop })?.bonusGold).toBe(15);

    const vendorBalance = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      vendors: {
        ...DEFAULT_BALANCE_CONFIG.vendors,
        essencePriceScalePerDifficulty: 0.5,
        defaultMaxOffersPerVendor: 2,
        buyItemTradeValueMultiplier: 1.0,
        sellItemEssenceMultiplier: 2.0,
      },
    });
    const vendorDef = compileVendorBlueprint(
      {
        id: 'vendor:decl_test',
        name: 'Deklaratywny Kupiec',
        title: 'Kupiec',
        description: 'Testowy',
        portraitKey: 'p',
        greeting: 'Hej',
        primaryDomainId: 'domain:alchemy',
        offers: [
          {
            id: 'offer_buy',
            title: 'Kup żelazo',
            description: 'Ruda',
            effectKind: 'buy_item',
            price: {},
            payload: { itemId: 'item:iron_ore', itemQuantity: 1 },
          },
          {
            id: 'offer_heal',
            title: 'Leczenie',
            description: 'Leczy',
            effectKind: 'restore_vitals',
            price: { dreamEssence: 10 },
            payload: {},
          },
          {
            id: 'offer_bad_ref',
            title: 'Uszkodzona',
            description: 'Brakująca broń',
            effectKind: 'craft_weapon',
            price: { dreamEssence: 10 },
            payload: { weaponId: 'weapon:nonexistent' as WeaponId },
          },
        ],
      },
      pack,
      vendorBalance,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );

    const sampleHero: HeroState = {
      entityId: 'inst:entity:h',
      name: 'H',
      classId: regs.classes.ids()[0]!,
      level: 1,
      xp: 0,
      xpToNextLevel: 40,
      baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
      domainLevels: {},
      currentHp: 10,
      currentMana: 5,
      loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
      featIds: [],
      abilityIds: [],
      abilityCooldowns: {},
      statuses: [],
    };
    const generatedOffers = vendorDef.generateOffers({
      hero: sampleHero,
      resources: { items: {}, dreamEssence: 100 },
      difficultyLevel: 3,
      themeDomainId: 'domain:alchemy',
      registries: regs,
      rng: new SeededRng(5),
      nextUid: () => 'u_v',
    });
    // defaultMaxOffersPerVendor = 2 -> przycięte do 2 ofert; difficulty 3 z scale 0.5 -> x2.0
    expect(generatedOffers).toHaveLength(2);
    expect(generatedOffers[1]?.price.dreamEssence).toBe(20);
    expect(generatedOffers[1]?.payload.healHpRatio).toBe(0.5);
    expect(
      vendorDef.validateReferences?.(regs).some((e) => e.includes('weapon:nonexistent')),
    ).toBe(true);
  });

  it('parametryzuje bookshopPricing, bookshopEngine i vendorSystem opcjonalnym balance zachowując parytet domyślny', () => {
    const regs = createGameRegistries();
    const rng = new SeededRng(77);
    const initDefault = createInitialBookshopAndMeta({
      registries: regs,
      rng: new SeededRng(77),
      nextUid: () => 'u1',
      nextBookId: () => 'b1',
    });
    const customBalance = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      bookshopPricing: {
        ...DEFAULT_BALANCE_CONFIG.bookshopPricing,
        quickSellBaseValueRatio: 0.5,
        shopTierReputationThresholds: [0, 20, 40, 80, 120],
      },
      bookshopEconomy: {
        ...DEFAULT_BALANCE_CONFIG.bookshopEconomy,
        initialBookshop: {
          ...DEFAULT_BALANCE_CONFIG.bookshopEconomy.initialBookshop,
          startingGold: 300,
          starterBookCount: 3,
        },
      },
      vendors: {
        ...DEFAULT_BALANCE_CONFIG.vendors,
        essencePriceScalePerDifficulty: 0.5,
        defaultMaxOffersPerVendor: 2,
      },
    });

    const initCustom = createInitialBookshopAndMeta(
      {
        registries: regs,
        rng,
        nextUid: () => 'u1',
        nextBookId: () => `b_${Math.random()}`,
      },
      customBalance,
    );
    expect(initCustom.bookshop.gold).toBe(300);
    expect(Object.keys(initCustom.booksById)).toHaveLength(3);
    expect(computeShopTier(45, DEFAULT_BALANCE_CONFIG)).toBe(1);
    expect(computeShopTier(45, customBalance)).toBe(3);

    const firstBookId = Object.keys(initDefault.booksById)[0]!;
    const firstBook = initDefault.booksById[firstBookId]!;
    const qsDefault = quickSellBook(initDefault.bookshop, initDefault.booksById, firstBookId);
    const qsCustom = quickSellBook(
      initDefault.bookshop,
      initDefault.booksById,
      firstBookId,
      customBalance,
    );
    expect(qsDefault.bookshop.gold - initDefault.bookshop.gold).toBe(
      Math.max(1, Math.round(firstBook.baseValue * 0.65)),
    );
    expect(qsCustom.bookshop.gold - initDefault.bookshop.gold).toBe(
      Math.max(1, Math.round(firstBook.baseValue * 0.5)),
    );

    const shelf = initDefault.bookshop.shelves[0]!;
    const priceA = evaluateShelfBookPrice(firstBook, shelf, initDefault.bookshop, regs);
    const priceB = evaluateShelfBookPrice(
      firstBook,
      shelf,
      initDefault.bookshop,
      regs,
      DEFAULT_BALANCE_CONFIG,
    );
    expect(priceA).toEqual(priceB);

    const camp = openVendorCamp(
      {
        arenaNodeId: 'node_L3_0',
        vendorIds: ['vendor:blacksmith'],
        hero: {
          entityId: 'inst:entity:h',
          name: 'H',
          classId: regs.classes.ids()[0]!,
          level: 1,
          xp: 0,
          xpToNextLevel: 40,
          baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
          domainLevels: {},
          currentHp: 30,
          currentMana: 10,
          loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
          featIds: [],
          abilityIds: [],
          abilityCooldowns: {},
          statuses: [],
        },
        resources: { items: { 'item:iron_ore': 5 }, dreamEssence: 100 },
        difficultyLevel: 3,
        themeDomainId: 'domain:metallurgy',
        registries: regs,
        rng: new SeededRng(10),
        nextUid: () => 'v_1',
      },
      customBalance,
    );
    const smithOffers = camp.vendorState.offersByVendor['vendor:blacksmith'] ?? [];
    expect(smithOffers).toHaveLength(2);
    // Bazowe 10 esencji * (1 + (3 - 1) * 0.5) = 20
    expect(smithOffers[0]?.price.dreamEssence).toBe(20);

    const shopkeeperCamp = openVendorCamp(
      {
        arenaNodeId: 'node_L3_1',
        vendorIds: ['vendor:shopkeeper'],
        hero: {
          entityId: 'inst:entity:h',
          name: 'H',
          classId: regs.classes.ids()[0]!,
          level: 1,
          xp: 0,
          xpToNextLevel: 40,
          baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
          domainLevels: {},
          currentHp: 5,
          currentMana: 1,
          loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
          featIds: [],
          abilityIds: [],
          abilityCooldowns: {},
          statuses: [],
        },
        resources: { items: {}, dreamEssence: 50 },
        difficultyLevel: 1,
        themeDomainId: 'domain:alchemy',
        registries: regs,
        rng: new SeededRng(11),
        nextUid: () => 'v_2',
      },
      DEFAULT_BALANCE_CONFIG,
    );
    const healTrade = executeVendorOffer({
      vendorState: shopkeeperCamp.vendorState,
      offerId: 'shopkeeper_restore_vitals',
      hero: {
        entityId: 'inst:entity:h',
        name: 'H',
        classId: regs.classes.ids()[0]!,
        level: 1,
        xp: 0,
        xpToNextLevel: 40,
        baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
        domainLevels: {},
        currentHp: 5,
        currentMana: 1,
        loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
        featIds: [],
        abilityIds: [],
        abilityCooldowns: {},
        statuses: [],
      },
      resources: { items: {}, dreamEssence: 50 },
      difficultyLevel: 1,
      themeDomainId: 'domain:alchemy',
      registries: regs,
      rng: new SeededRng(12),
      nextUid: () => 'v_3',
      nextTelemetrySeq: () => 1,
    });
    expect(healTrade.hero.currentHp).toBeGreaterThan(5);
    expect(healTrade.hero.currentMana).toBeGreaterThan(1);
  });
});

describe('Utwardzenie saveSerializer (upgradeLevels, activeCustomers, offersByVendor)', () => {
  it('przycina upgradeLevels, czyści activeCustomers i usuwa oferty vendorów z martwymi referencjami', () => {
    const regs = createGameRegistries();
    const session = new GameSession({ registries: regs, masterSeed: 9001 });
    const baseState = session.getState();
    const existingBookId = Object.keys(baseState.booksById)[0]!;

    const dirtyVendorState: ActiveVendorState = {
      arenaNodeId: 'node_L3_0',
      availableVendorIds: ['vendor:blacksmith', 'vendor:mage', 'vendor:ghost' as never],
      selectedVendorId: 'vendor:ghost' as never,
      tradesExecuted: 0,
      offersByVendor: {
        'vendor:blacksmith': [
          {
            offerId: 'valid_craft',
            vendorId: 'vendor:blacksmith',
            title: 'Poprawny miecz',
            description: 'OK',
            effectKind: 'craft_weapon',
            price: { dreamEssence: 10, items: [{ itemId: 'item:iron_ore', quantity: 1 }] },
            purchased: false,
            domainAffinity: { 'domain:metallurgy': 5 },
            scoreValue: 10,
            payload: { weaponId: regs.weapons.ids()[0]! },
          },
          {
            offerId: 'bad_weapon',
            vendorId: 'vendor:blacksmith',
            title: 'Martwa broń',
            description: 'Bad',
            effectKind: 'craft_weapon',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { weaponId: 'weapon:removed' as WeaponId },
          },
          {
            offerId: 'bad_armor',
            vendorId: 'vendor:blacksmith',
            title: 'Martwa zbroja',
            description: 'Bad',
            effectKind: 'craft_armor',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { armorId: 'armor:removed' as ArmorId },
          },
          {
            offerId: 'bad_shield',
            vendorId: 'vendor:blacksmith',
            title: 'Martwa tarcza',
            description: 'Bad',
            effectKind: 'craft_shield',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { shieldId: 'shield:removed' as ShieldId },
          },
        ],
        'vendor:mage': [
          {
            offerId: 'bad_domain',
            vendorId: 'vendor:mage',
            title: 'Martwa domena',
            description: 'Bad',
            effectKind: 'enchant_weapon_domain',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { enchantDomainId: 'domain:removed' as DomainId },
          },
          {
            offerId: 'bad_ability',
            vendorId: 'vendor:mage',
            title: 'Martwa zdolność',
            description: 'Bad',
            effectKind: 'learn_ability',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { abilityId: 'ability:removed' as AbilityId },
          },
          {
            offerId: 'bad_feat',
            vendorId: 'vendor:mage',
            title: 'Martwy feat',
            description: 'Bad',
            effectKind: 'learn_feat',
            price: { dreamEssence: 10 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { featId: 'feat:removed' as FeatId },
          },
          {
            offerId: 'bad_price_item',
            vendorId: 'vendor:mage',
            title: 'Martwy item ceny',
            description: 'Bad',
            effectKind: 'buy_item',
            price: { items: [{ itemId: 'item:removed' as DreamItemId, quantity: 1 }] },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { itemId: 'item:iron_ore' },
          },
          {
            offerId: 'bad_payload_item',
            vendorId: 'vendor:mage',
            title: 'Martwy item payload',
            description: 'Bad',
            effectKind: 'buy_item',
            price: { dreamEssence: 5 },
            purchased: false,
            domainAffinity: {},
            scoreValue: 10,
            payload: { itemId: 'item:removed' as DreamItemId },
          },
        ],
      },
    };

    const dirtyState: SaveGameState = {
      ...baseState,
      phase: 'dream_vendor',
      meta: {
        ...baseState.meta,
        upgradeLevels: {
          'upgrade:dream_pillow': 99,
          'upgrade:dream_mirror': -4,
        },
      },
      bookshop: {
        ...baseState.bookshop,
        activeCustomers: [
          {
            visitId: 'v_ok',
            archetypeId: 'customer:curious_reader',
            preferredDomainIds: ['domain:biology', 'domain:removed' as DomainId],
            minBookLevel: 1,
            budgetGold: 50,
            patienceTurns: 2,
            targetBookId: 'inst:book:nonexistent',
          },
          {
            visitId: 'v_valid_target',
            archetypeId: 'customer:herbalist_student',
            preferredDomainIds: ['domain:biology'],
            minBookLevel: 1,
            budgetGold: 80,
            patienceTurns: 3,
            targetBookId: existingBookId,
          },
          {
            visitId: 'v_ghost',
            archetypeId: 'customer:nonexistent' as CustomerArchetypeId,
            preferredDomainIds: [],
            minBookLevel: 1,
            budgetGold: 50,
            patienceTurns: 2,
            targetBookId: null,
          },
        ],
      },
      activeDream: {
        dreamSeed: 1,
        rngState: 1,
        ritualCommitted: true,
        consumedBooks: [],
        ritualCandidates: [],
        rerollsRemaining: 1,
        hero: null,
        resources: { items: {}, dreamEssence: 10 },
        currentNodeId: 'node_L3_0',
        mapState: null,
        activeArenaState: null,
        activeVendorState: dirtyVendorState,
        telemetry: {
          dreamSeed: 1,
          consumedBookIds: [],
          consumedBookPowerTotal: 0,
          consumedDomainWeights: {},
          heroClassId: regs.classes.ids()[0]!,
          heroStartingLevel: 1,
          heroEndingLevel: 1,
          arenasCleared: 0,
          totalArenas: 5,
          enemiesDefeated: 0,
          bossesDefeated: [],
          turnsElapsed: 0,
          interactablesUsed: 0,
          vendorTradesCount: 0,
          domainPoints: {},
          actionScoreTotal: 0,
          remainingResources: { items: {}, dreamEssence: 0 },
          actionLog: [],
        },
      },
    };

    const raw = serializeSaveState(dirtyState);
    const loaded = deserializeSaveState(raw, regs);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    expect(loaded.state.meta.upgradeLevels['upgrade:dream_pillow']).toBe(3);
    expect(loaded.state.meta.upgradeLevels['upgrade:dream_mirror']).toBe(0);
    expect(loaded.warnings.some((w) => w.includes('Przycięto poziom ulepszenia'))).toBe(true);

    expect(loaded.state.bookshop.activeCustomers).toHaveLength(2);
    expect(loaded.state.bookshop.activeCustomers[0]?.targetBookId).toBeNull();
    expect(loaded.state.bookshop.activeCustomers[0]?.preferredDomainIds).toEqual(['domain:biology']);
    expect(loaded.state.bookshop.activeCustomers[1]?.targetBookId).toBe(existingBookId);

    const cleanVendor = loaded.state.activeDream?.activeVendorState;
    expect(cleanVendor?.availableVendorIds).toEqual(['vendor:blacksmith', 'vendor:mage']);
    expect(cleanVendor?.selectedVendorId).toBe('vendor:blacksmith');
    expect(cleanVendor?.offersByVendor['vendor:blacksmith']?.map((o) => o.offerId)).toEqual([
      'valid_craft',
    ]);
    expect(cleanVendor?.offersByVendor['vendor:mage']).toEqual([]);

    // Parametr balance w sanitizeSaveState
    const customBalance = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      bookshopPricing: {
        ...DEFAULT_BALANCE_CONFIG.bookshopPricing,
        shopTierReputationThresholds: [0, 10, 20, 30, 40],
      },
    });
    const customSanitized = sanitizeSaveState(
      { ...baseState, bookshop: { ...baseState.bookshop, reputation: 25, shopTier: 1 } },
      regs,
      customBalance,
    );
    expect(customSanitized.state.bookshop.shopTier).toBe(3);
  });
});

describe('Symulator ekonomii księgarni (simulateBookshopDays)', () => {
  it('przeprowadza wielodniową symulację deterministycznie i zwraca komplet metryk ekonomicznych', () => {
    const regs = createGameRegistries();
    const input = {
      days: 7,
      seed: 202607,
      pricePolicy: 'fair' as const,
      shelves: [
        { shelfId: 'shelf:oak_general' as const, gridPos: { x: 1, y: 1 } },
        { shelfId: 'shelf:botanical_rack' as const, gridPos: { x: 3, y: 1 } },
      ],
      decorations: [
        { decorationId: 'decor:warm_lantern' as const, gridPos: { x: 2, y: 1 } },
        { decorationId: 'decor:potted_fern' as const, gridPos: { x: 3, y: 2 } },
      ],
      stockBooks: [
        { level: 3 as const, traits: [{ domainId: 'domain:biology' as const, level: 3 as const }], count: 4 },
        { level: 2 as const, traits: [], count: 4 },
      ],
      replenishSoldBooks: true,
    };

    const resA = simulateBookshopDays(input, regs, DEFAULT_BALANCE_CONFIG);
    const resB = simulateBookshopDays(input, regs, DEFAULT_BALANCE_CONFIG);

    expect(resA).toEqual(resB);
    expect(resA.daysSimulated).toBe(7);
    expect(resA.goldByDay).toHaveLength(7);
    expect(resA.dailySummaries).toHaveLength(7);
    expect(resA.totalBooksSold).toBeGreaterThan(0);
    expect(resA.totalGoldEarned).toBe(resA.goldByDay.reduce((a, b) => a + b, 0));
    expect(resA.endReputation).toBeGreaterThan(0);
    expect(resA.endShopTier).toBeGreaterThanOrEqual(1);
    expect(resA.avgBooksSoldPerDay).toBeGreaterThan(0);
    expect(resA.unsatisfiedRate).toBeGreaterThanOrEqual(0);
    expect(resA.unsatisfiedRate).toBeLessThanOrEqual(1);
    expect(Object.keys(resA.salesByDomain).length).toBeGreaterThanOrEqual(1);
  });
});

describe('DevSandboxController (core/devtools)', () => {
  it('mutuje księgarnię, presety książek, domeny i meta-ulepszenia (w tym w dół) na żywej sesji', () => {
    const regs = createGameRegistries();
    const session = new GameSession({ registries: regs, masterSeed: 5150 });
    const sandbox = new DevSandboxController(session, { bookPresets: BOOK_PRESETS });

    const s1 = sandbox.giveGold(250);
    expect(s1.bookshop.gold).toBe(session.getBalance().bookshopEconomy.initialBookshop.startingGold + 250);

    const s2 = sandbox.setReputation(320);
    expect(s2.bookshop.reputation).toBe(320);
    expect(s2.bookshop.shopTier).toBe(4);
    const s2Down = sandbox.setReputation(10);
    expect(s2Down.bookshop.shopTier).toBe(1);

    const beforeBooks = Object.keys(session.getState().booksById).length;
    const s3 = sandbox.spawnBookFromPreset('book_preset:biology_herbal_iv', 'auto_shelf');
    expect(Object.keys(s3.booksById)).toHaveLength(beforeBooks + 1);
    expect(
      s3.bookshop.shelves.some((sh) => sh.slotBookIds.some((id) => id !== null)),
    ).toBe(true);

    const s4 = sandbox.spawnCustomBook(
      6,
      [{ domainId: 'domain:arcana', level: 5 }],
      'Testowy Grymuar Sandboxa',
      'storage',
    );
    expect(Object.values(s4.booksById).some((b) => b.title === 'Testowy Grymuar Sandboxa')).toBe(
      true,
    );

    const s5 = sandbox.unlockAllDomains();
    expect(s5.meta.unlockedDomainIds).toEqual(regs.domains.ids());

    const up = sandbox.setUpgradeLevel('upgrade:dream_pillow', 3);
    expect(up.meta.maxDreamBookSlots).toBe(5);
    const down = sandbox.setUpgradeLevel('upgrade:dream_pillow', 1);
    expect(down.meta.maxDreamBookSlots).toBe(3);
  });

  it('uruchamia natychmiastową arenę (startInstantArena z presetami i bez), obsługuje komendy GameSession, god helpers i jumpToPhase', () => {
    const regs = createGameRegistries();
    const session = new GameSession({ registries: regs, masterSeed: 8888 });
    const sandbox = new DevSandboxController(session, { bookPresets: BOOK_PRESETS });

    const heroPreset: HeroBuildPresetBlueprint = {
      id: 'hero_preset:test_vanguard',
      name: 'Sandbox Strażnik',
      classId: 'class:vanguard',
      level: 4,
      domainLevels: { 'domain:warfare': 4 },
      weaponIds: [regs.weapons.ids()[0]!],
      armorId: regs.armors.ids()[0],
      shieldId: regs.shields.ids()[0],
    };

    const arenaPreset: ArenaPresetBlueprint = {
      id: 'arena_preset:sandbox_box',
      name: 'Testowa Arena',
      nodeType: 'combat_arena',
      width: 9,
      height: 7,
      tiles: Array.from({ length: 63 }, () => 'floor'),
      heroStartPos: { x: 1, y: 3 },
      exitPortalPos: { x: 7, y: 3 },
      enemies: [
        {
          definitionKind: 'enemy',
          definitionId: regs.enemies.ids()[0]!,
          pos: { x: 5, y: 3 },
        },
      ],
    };

    const started = sandbox.startInstantArena({
      heroPreset,
      difficultyLevel: 2,
      arenaPreset,
      seed: 1234,
    });
    expect(started.phase).toBe('dream_arena');
    expect(started.activeDream?.hero?.name).toBe('Sandbox Strażnik');
    expect(started.activeDream?.activeArenaState?.enemies).toHaveLength(1);
    expect(started.activeDream?.activeArenaState?.heroPos).toEqual({ x: 1, y: 3 });

    // Żywe akcje na arenie przez GameSession (ruch + AP/MP + vitals + statusy + spawn/kill + portal)
    const afterApMp = sandbox.grantCombatApMp(3, 5);
    expect(afterApMp.activeDream?.activeArenaState?.heroRemainingAp).toBeGreaterThanOrEqual(3);
    expect(afterApMp.activeDream?.activeArenaState?.heroRemainingMp).toBeGreaterThanOrEqual(5);

    const moveRes = session.dispatch({ type: 'arena/move', target: { x: 2, y: 3 } });
    expect(moveRes.ok).toBe(true);
    expect(moveRes.state.activeDream?.activeArenaState?.heroPos).toEqual({ x: 2, y: 3 });

    const wounded = sandbox.setHeroVitals(5, 2);
    expect(wounded.activeDream?.hero?.currentHp).toBe(5);
    expect(wounded.activeDream?.hero?.currentMana).toBe(2);

    const healed = sandbox.healHeroFull();
    expect(healed.activeDream?.hero?.currentHp).toBeGreaterThan(5);

    const statusId = regs.statuses.ids()[0]!;
    const withStatus = sandbox.addHeroStatus(statusId, 3, 2);
    expect(withStatus.activeDream?.hero?.statuses.some((s) => s.statusId === statusId)).toBe(true);
    const withoutStatus = sandbox.removeHeroStatus(statusId);
    expect(withoutStatus.activeDream?.hero?.statuses.some((s) => s.statusId === statusId)).toBe(
      false,
    );

    const spawnedExtra = sandbox.spawnEnemyInArena(
      regs.enemies.ids()[0]!,
      'enemy',
      { x: 6, y: 3 },
      2,
    );
    expect(spawnedExtra.activeDream?.activeArenaState?.enemies).toHaveLength(2);

    const secondId = spawnedExtra.activeDream!.activeArenaState!.enemies[1]!.entityId;
    const afterKillOne = sandbox.killEnemyInArena(secondId);
    expect(afterKillOne.activeDream?.activeArenaState?.enemies).toHaveLength(1);
    expect(afterKillOne.activeDream?.activeArenaState?.exitPortalUnlocked).toBe(false);

    const cleared = sandbox.clearCurrentArena();
    expect(cleared.activeDream?.activeArenaState?.enemies).toHaveLength(0);
    expect(cleared.activeDream?.activeArenaState?.exitPortalUnlocked).toBe(true);
    expect(cleared.activeDream?.activeArenaState?.activePhase).toBe('arena_cleared');

    // Wyjście z portalu przechodzi normalnie przez GameSession do mapy snu!
    const exitRes = session.dispatch({ type: 'arena/exit_portal' });
    expect(exitRes.ok).toBe(true);
    expect(exitRes.state.phase).toBe('dream_map');

    // Bezpośredni skok przez wszystkie 6 faz gry
    expect(sandbox.jumpToPhase('dream_vendor').phase).toBe('dream_vendor');
    expect(sandbox.jumpToPhase('dream_ritual').phase).toBe('dream_ritual');
    expect(sandbox.jumpToPhase('dream_map').phase).toBe('dream_map');
    expect(sandbox.jumpToPhase('dream_arena').phase).toBe('dream_arena');
    expect(sandbox.jumpToPhase('dream_summary').phase).toBe('dream_summary');
    expect(sandbox.jumpToPhase('bookshop').phase).toBe('bookshop');
  });

  it('uruchamia natychmiastową walkę z bossem po bossId', () => {
    const regs = createGameRegistries();
    const session = new GameSession({ registries: regs, masterSeed: 4040 });
    const sandbox = new DevSandboxController(session);
    const bossId = regs.bosses.ids()[0]!;

    const bossState = sandbox.startInstantArena({
      classId: regs.classes.ids()[0]!,
      level: 5,
      difficultyLevel: 3,
      bossId,
      seed: 999,
    });
    expect(bossState.phase).toBe('dream_arena');
    expect(
      bossState.activeDream?.activeArenaState?.enemies.some(
        (e) => e.definitionKind === 'boss' && e.definitionId === bossId,
      ),
    ).toBe(true);

    // Po wybiciu bossa wyjście z portalu kończy sen zwycięstwem
    sandbox.clearCurrentArena();
    const exitBoss = session.dispatch({ type: 'arena/exit_portal' });
    expect(exitBoss.ok).toBe(true);
    expect(exitBoss.state.phase).toBe('dream_summary');
    expect(exitBoss.state.lastDreamSummary?.outcome).toBe('victory');
  });
});

describe('Zgodność JSON i round-trip BookInstance po wczytaniu z pliku', () => {
  it('tworzy książkę z każdego presetu w bookPresets.json bez błędów', () => {
    const regs = createGameRegistries();
    const rng = new SeededRng(321);
    for (const preset of BOOK_PRESETS) {
      const book = createBookInstance(
        {
          id: `book_${preset.id}`,
          level: preset.level,
          traits: preset.traits,
          origin: { source: 'reward', dayCreated: 1 },
          title: preset.titleOverride,
          overrideBaseValue: preset.baseValueOverride,
        },
        regs,
        rng,
      );
      expect(book.level).toBe(preset.level);
      expect(book.baseValue).toBeGreaterThan(0);
    }
  });
});
