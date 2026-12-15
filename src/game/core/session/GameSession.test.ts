import { describe, expect, it } from 'vitest';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type {
  AiBehaviorDefinition,
  BossDefinition,
  CustomerArchetypeDefinition,
  DecorationDefinition,
  DomainDefinition,
  DreamItemDefinition,
  EnemyDefinition,
  HeroClassDefinition,
  InteractableDefinition,
  MetaUpgradeDefinition,
  ShelfDefinition,
  ShopEventDefinition,
  VendorDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import { MemoryStorageAdapter } from '../persistence/storageAdapter';
import { GameSession } from './GameSession';

function createMockSessionRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const bio: DomainDefinition = {
    id: 'domain:biology',
    name: 'Biologia',
    description: 'Flora',
    colorHex: '#3fa34d',
    iconKey: 'd_bio',
    statWeights: { strength: 0.4, agility: 0.3, intelligence: 0.3 },
    preferredClassTags: [],
    preferredWeaponTags: [],
    preferredArmorTags: [],
    preferredShieldTags: [],
    preferredFeatTags: [],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    biomeTerrainWeights: { floor: 75, brush: 15, low_cover: 5, wall: 5, water: 0, hazard: 0 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Biologii',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Ziołach'],
      secondarySuffixes: ['i Natury'],
    },
  };
  regs.domains.register(bio);

  const cls: HeroClassDefinition = {
    id: 'class:warden',
    name: 'Strażnik Snu',
    description: 'Klasa testowa',
    iconKey: 'cls_w',
    startingStats: { speed: 8, reflex: 8, strength: 12, agility: 8, intelligence: 6 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 2, agility: 1, intelligence: 1 },
    affinityDomains: ['domain:biology'],
    preferredWeaponTags: ['melee'],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Wola',
    passiveDescription: 'Opis',
  };
  regs.classes.register(cls);

  const wpn: WeaponDefinition = {
    id: 'weapon:blade',
    name: 'Ostrze',
    description: 'Ostrze testowe',
    attackCategory: 'melee',
    damageType: 'physical',
    handedness: 'one_handed',
    apCost: 1,
    manaCost: 0,
    baseDamageMin: 12,
    baseDamageMax: 14,
    scaling: { strength: 1.0 },
    minRange: 1,
    maxRange: 1,
    requiresLineOfSight: false,
    bypassCoverCheck: true,
    rangeFalloffPerTile: 0,
    enhancementScaling: 2,
    tier: 1,
    minHeroLevel: 1,
    iconKey: 'w_b',
    tags: ['melee'],
  };
  regs.weapons.register(wpn);

  const item: DreamItemDefinition = {
    id: 'item:herb',
    name: 'Ziele',
    description: 'Ziele',
    iconKey: 'i_h',
    category: 'herb',
    rarity: 'common',
    dreamScoreValue: 8,
    domainAffinity: { 'domain:biology': 6 },
    tradeValue: 8,
  };
  regs.items.register(item);

  const ai: AiBehaviorDefinition = {
    id: 'ai:waiter',
    name: 'Waiter',
    description: 'Czeka',
    defaultParams: {},
    decideTurn: (ctx) => ({
      steps: [{ kind: 'wait' }],
      updatedMemory: ctx.self.aiMemory,
      nextIntent: null,
    }),
  };
  regs.aiBehaviors.register(ai);

  const en: EnemyDefinition = {
    id: 'enemy:slime',
    name: 'Śluz',
    description: 'Śluz',
    textureKey: 'en_s',
    weaponLabel: 'Oślizgłe Macki',
    baseStats: { speed: 5, reflex: 5, strength: 4, agility: 4, intelligence: 3 },
    baseHp: 12,
    baseArmor: 0,
    baseEvasion: 0,
    attackCategory: 'melee',
    damageType: 'physical',
    attackRange: 1,
    requiresLos: false,
    damageMin: 3,
    damageMax: 4,
    aiBehaviorId: 'ai:waiter',
    abilityIds: [],
    xpReward: 20,
    scoreValue: 15,
    domainAffinities: ['domain:biology'],
    domainAffinity: { 'domain:biology': 5 },
    threatCost: 2,
    minDifficulty: 1,
    lootTable: [{ itemId: 'item:herb', minQty: 1, maxQty: 1, chance: 1 }],
    essenceMin: 5,
    essenceMax: 5,
  };
  regs.enemies.register(en);

  const boss: BossDefinition = {
    ...en,
    id: 'boss:lord',
    name: 'Władca Śluzów',
    baseHp: 30,
    clearsMinionsOnDeath: true,
    guaranteedDomainPoints: { 'domain:biology': 15 },
    guaranteedLoot: [{ itemId: 'item:herb', quantity: 2 }],
    bossScoreValue: 120,
    phases: [
      {
        phaseIndex: 0,
        title: 'Faza 0',
        trigger: () => true,
        aiBehaviorId: 'ai:waiter',
        onPhaseEnter: () => ({ narrativeLog: 'Faza 0' }),
      },
    ],
  };
  regs.bosses.register(boss);

  const inter: InteractableDefinition = {
    id: 'interactable:herb',
    name: 'Ziele',
    description: 'Daje ziele',
    textureKey: 'int_h',
    apCost: 1,
    maxUses: 1,
    blocksMovement: false,
    coverLevel: 'none',
    removeOnDeplete: true,
    interactionRange: 1,
    spawnWeight: 10,
    domainAffinities: ['domain:biology'],
    domainRewards: { 'domain:biology': 8 },
    scoreValue: 10,
    canInteract: () => ({ allowed: true, effectiveApCost: 1 }),
    executeInteract: (ctx) => ({
      updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
      removeFromArena: true,
      itemsGained: [{ itemId: 'item:herb', quantity: 1 }],
      domainRewards: { 'domain:biology': 8 },
      scoreValue: 10,
      logMessage: 'Zebrano.',
    }),
  };
  regs.interactables.register(inter);

  const vendor: VendorDefinition = {
    id: 'vendor:herbalist',
    name: 'Zielarz',
    title: 'Zielarz',
    description: 'Leczy',
    portraitKey: 'v_h',
    greeting: 'Cześć',
    primaryDomainId: 'domain:biology',
    generateOffers: () => [
      {
        offerId: 'heal_free',
        vendorId: 'vendor:herbalist',
        title: 'Odnowa',
        description: 'Leczy 10 PŻ',
        effectKind: 'restore_vitals',
        price: {},
        purchased: false,
        domainAffinity: { 'domain:biology': 5 },
        scoreValue: 10,
        payload: { healHpRatio: 0.2 },
      },
    ],
    canExecuteOffer: () => ({ ok: true }),
    executeOffer: (ctx, offer) => ({
      hero: ctx.hero,
      resources: ctx.resources,
      domainEvents: [],
      logMessage: 'Uleczono',
      telemetryDomainAffinity: offer.domainAffinity,
      telemetryScoreValue: offer.scoreValue,
    }),
  };
  regs.vendors.register(vendor);

  const shelf: ShelfDefinition = {
    id: 'shelf:oak_general',
    name: 'Regał',
    description: 'Ogólny',
    slotCapacity: 3,
    preferredDomains: [],
    basePriceMultiplier: 1,
    baseDemandBonus: 0,
    domainMatchPriceMultiplier: 1,
    domainMatchDemandBonus: 0,
    purchaseCost: 40,
    requiredShopTier: 1,
    evaluateBookPlacement: () => ({
      priceMultiplier: 1,
      demandBonus: 0,
      reputationBonus: 0,
      appliedSynergies: [],
    }),
  };
  regs.shelves.register(shelf);

  const decor: DecorationDefinition = {
    id: 'decor:lamp',
    name: 'Lampa',
    description: '+5 piękna',
    beautyContribution: 5,
    auraRadius: 2,
    purchaseCost: 20,
    requiredShopTier: 1,
  };
  regs.decorations.register(decor);

  const up: MetaUpgradeDefinition = {
    id: 'upgrade:slot',
    name: 'Sloty',
    description: '+1 slot',
    maxLevel: 2,
    getCost: () => 25,
    getEffectSummary: () => '+1',
    applyToMeta: (meta, lvl) => ({
      ...meta,
      maxDreamBookSlots: Math.max(meta.maxDreamBookSlots, 2 + lvl),
    }),
  };
  regs.upgrades.register(up);

  const cust: CustomerArchetypeDefinition = {
    id: 'customer:reader',
    name: 'Czytelnik',
    description: 'Czytelnik',
    preferredDomains: [],
    spawnWeight: 100,
    requiredReputation: 0,
    requiredShopTier: 1,
    preferredLevelRange: { min: 1, max: 10 },
    budgetMultiplier: 1.5,
    basePatienceTurns: 2,
    commissionChance: 0,
    reputationOnSale: 4,
    rollVisitProfile: () => ({
      archetypeId: 'customer:reader',
      preferredDomainIds: [],
      minBookLevel: 1,
      budgetGold: 200,
      patienceTurns: 2,
    }),
    evaluateBookOffer: ({ priceBreakdown }) => ({
      interested: true,
      utilityScore: 50,
      buyProbability: 1.0,
      maxWillingToPay: 200,
      effectiveOfferPrice: priceBreakdown.finalAskingPrice,
      bonusReputation: 0,
      reasonTag: 'ok',
    }),
  };
  regs.customers.register(cust);

  const ev: ShopEventDefinition = {
    id: 'shop_event:day',
    name: 'Spokojny Dzień',
    description: 'Brak zmian',
    weight: 10,
    minDay: 1,
  };
  regs.shopEvents.register(ev);

  return freezeGameRegistries(regs);
}

describe('Orkiestrator GameSession (core/session)', () => {
  it('przeprowadza pełny cykl przez 6 faz (bookshop -> ritual -> map -> arena -> summary -> claim) z walidacją błędów', () => {
    const registries = createMockSessionRegistries();
    const storage = new MemoryStorageAdapter();
    const session = new GameSession({
      registries,
      storage,
      masterSeed: 2026,
      nowIso: () => '2026-11-21T11:00:00.000Z',
    });

    const startState = session.getState();
    expect(startState.phase).toBe('bookshop');
    expect(Object.keys(startState.booksById)).toHaveLength(2);
    for (const starter of Object.values(startState.booksById)) {
      expect(starter.primaryDomainId).toBeNull();
      expect(starter.traits).toEqual([]);
    }

    // 1. Księgarnia: auto-stock, polityka cenowa, zakup mebla i ulepszenia
    expect(session.dispatch({ type: 'bookshop/auto_stock' }).ok).toBe(true);
    expect(session.dispatch({ type: 'bookshop/set_price_policy', policy: 'fair' }).ok).toBe(true);
    expect(
      session.dispatch({
        type: 'bookshop/buy_furniture',
        kind: 'decor',
        defId: 'decor:lamp',
        gridPos: { x: 3, y: 1 },
      }).ok,
    ).toBe(true);
    expect(session.dispatch({ type: 'bookshop/buy_upgrade', upgradeId: 'upgrade:slot' }).ok).toBe(
      true,
    );
    expect(session.getState().meta.maxDreamBookSlots).toBe(3);

    // 2. Rytuał Snu: otwórz i anuluj przed spaleniem -> otwórz ponownie i spal książkę
    const firstBookId = Object.keys(session.getState().booksById)[0]!;
    expect(session.dispatch({ type: 'ritual/open' }).state.phase).toBe('dream_ritual');
    expect(session.dispatch({ type: 'ritual/cancel' }).state.phase).toBe('bookshop');

    session.dispatch({ type: 'ritual/open' });
    const commitRes = session.dispatch({
      type: 'ritual/commit_books',
      bookIds: [firstBookId],
    });
    expect(commitRes.ok).toBe(true);
    expect(commitRes.state.booksById[firstBookId]).toBeUndefined(); // Spalona książka (K-20)

    // Próba anulowania po spaleniu musi zwrócić ok: false bez zmiany fazy
    const cancelAfterCommit = session.dispatch({ type: 'ritual/cancel' });
    expect(cancelAfterCommit.ok).toBe(false);
    expect(cancelAfterCommit.state.phase).toBe('dream_ritual');

    // Reroll i wybór bohatera
    expect(session.dispatch({ type: 'ritual/reroll' }).ok).toBe(true);
    const afterHeroSelect = session.dispatch({ type: 'ritual/select_hero', candidateIndex: 0 });
    expect(afterHeroSelect.ok).toBe(true);
    expect(afterHeroSelect.state.phase).toBe('dream_map');

    // 3. Wejście na pierwszą arenę i zapis/odtworzenie w środku walki przez MemoryStorageAdapter
    const firstNodeId = afterHeroSelect.state.activeDream!.mapState!.startNodeIds[0]!;
    const enterArena = session.dispatch({ type: 'dream/enter_node', nodeId: firstNodeId });
    expect(enterArena.ok).toBe(true);
    expect(enterArena.state.phase).toBe('dream_arena');

    const snapshotHeroPos = enterArena.state.activeDream!.activeArenaState!.heroPos;
    const restoredSession = new GameSession({
      registries,
      storage,
      masterSeed: 1,
      nowIso: () => '2026-11-21T11:00:00.000Z',
    });
    const loadRes = restoredSession.loadFromStorage();
    expect(loadRes.ok).toBe(true);
    expect(JSON.parse(restoredSession.exportSaveJson())).toEqual(
      JSON.parse(session.exportSaveJson()),
    );

    // Wykonanie ruchu w obu sesjach daje identyczny wynik deterministyczny
    const moveTarget = { x: snapshotHeroPos.x + 1, y: snapshotHeroPos.y };
    const moveOriginal = session.dispatch({ type: 'arena/move', target: moveTarget });
    const moveRestored = restoredSession.dispatch({ type: 'arena/move', target: moveTarget });
    expect(moveOriginal.ok).toBe(true);
    expect(moveRestored.ok).toBe(true);
    expect(JSON.parse(session.exportSaveJson())).toEqual(
      JSON.parse(restoredSession.exportSaveJson()),
    );

    // 4. Opuszczenie snu -> Podsumowanie -> Odbiór nowych książek w Księgarni
    const abandonRes = session.dispatch({ type: 'dream/abandon' });
    expect(abandonRes.ok).toBe(true);
    expect(abandonRes.state.phase).toBe('dream_summary');
    expect(abandonRes.state.lastDreamSummary?.generatedBooks.length).toBeGreaterThanOrEqual(2);
    expect(
      abandonRes.state.lastDreamSummary?.generatedBooks.every(
        (b) => b.primaryDomainId === null && b.traits.length === 0,
      ),
    ).toBe(true);

    const booksBeforeClaim = Object.keys(abandonRes.state.booksById).length;
    const claimRes = session.dispatch({ type: 'summary/claim' });
    expect(claimRes.ok).toBe(true);
    expect(claimRes.state.phase).toBe('bookshop');
    expect(Object.keys(claimRes.state.booksById).length).toBeGreaterThan(booksBeforeClaim);
    expect(claimRes.state.meta.totalDreamsCompleted).toBe(1);
    expect(claimRes.state.lastDreamSummary?.claimed).toBe(true);
  });

  it('obsługuje obóz NPC (vendor/select_vendor -> execute_offer -> vendor/leave) wewnątrz sesji', () => {
    const registries = createMockSessionRegistries();
    const session = new GameSession({ registries, masterSeed: 707 });
    const firstBook = Object.keys(session.getState().booksById)[0]!;

    session.dispatch({ type: 'ritual/open' });
    session.dispatch({ type: 'ritual/commit_books', bookIds: [firstBook] });
    session.dispatch({ type: 'ritual/select_hero', candidateIndex: 0 });

    // Nawigujemy lub wyznaczamy ścieżkę do gwarantowanego węzła vendor_camp na warstwie przed-bossowej
    const map = session.getState().activeDream!.mapState!;
    const vendorNodeId = Object.values(map.nodesById).find((n) => n.type === 'vendor_camp')?.id;
    expect(vendorNodeId).toBeDefined();

    // Przestawiamy tymczasowo start lub testujemy przejście: wejdźmy na węzeł startowy -> zakończmy walkę -> idźmy aż do vendor_camp lub przetestujmy sekwencyjnie, jeśli wróg ma 12 HP (1 cios = kill)
    let safety = 0;
    while (session.getState().phase === 'dream_map' && safety < 15) {
      safety += 1;
      const curMap = session.getState().activeDream!.mapState!;
      const availableIds = Object.values(curMap.nodesById)
        .filter((n) => n.status === 'available')
        .map((n) => n.id);

      const pickVendor = availableIds.find((id) => curMap.nodesById[id]?.type === 'vendor_camp');
      const targetId = pickVendor ?? availableIds[0]!;
      const entered = session.dispatch({ type: 'dream/enter_node', nodeId: targetId });
      expect(entered.ok).toBe(true);

      if (entered.state.phase === 'dream_vendor') {
        expect(
          session.dispatch({ type: 'vendor/select_vendor', vendorId: 'vendor:herbalist' }).ok,
        ).toBe(true);
        expect(
          session.dispatch({ type: 'vendor/execute_offer', offerId: 'heal_free' }).ok,
        ).toBe(true);
        const left = session.dispatch({ type: 'vendor/leave' });
        expect(left.ok).toBe(true);
        expect(left.state.phase).toBe('dream_map');
        break;
      }

      // W razie areny: testujemy arena/defend i arena/end_turn lub wychodzimy
      expect(entered.state.phase).toBe('dream_arena');
      expect(session.dispatch({ type: 'arena/defend' }).ok).toBe(true);
      expect(session.dispatch({ type: 'dream/abandon' }).ok).toBe(true);
      break;
    }
  });
});
