import { describe, expect, it } from 'vitest';
import { createGridMap } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type {
  AiBehaviorDefinition,
  CustomerArchetypeDefinition,
  DecorationDefinition,
  DomainDefinition,
  EnemyDefinition,
  FeatDefinition,
  HeroClassDefinition,
  MetaUpgradeDefinition,
  ShelfDefinition,
  ShopEventDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import {
  SAVE_SCHEMA_VERSION,
  type BossId,
  type DomainId,
  type EntityInstanceId,
  type SaveGameState,
} from '../shared/types';
import { migrateSaveData } from './migrations';
import { deserializeSaveState, serializeSaveState } from './saveSerializer';
import { MemoryStorageAdapter } from './storageAdapter';

function buildRegistries(opts: { includeOptional: boolean }): GameRegistries {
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
    biomeTerrainWeights: { floor: 70, brush: 15, low_cover: 10, wall: 5, water: 0, hazard: 0 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Biologii',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Ziołach'],
      secondarySuffixes: ['i Natury'],
    },
  };
  regs.domains.register(bio);

  if (opts.includeOptional) {
    regs.domains.register({
      ...bio,
      id: 'domain:removed_mod',
      name: 'Usunięta Domena',
    });
  }

  const cls: HeroClassDefinition = {
    id: 'class:base',
    name: 'Wędrowiec',
    description: 'Klasa podstawowa',
    iconKey: 'cls_b',
    startingStats: { speed: 6, reflex: 6, strength: 6, agility: 6, intelligence: 6 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
    affinityDomains: ['domain:biology'],
    preferredWeaponTags: [],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Hart',
    passiveDescription: 'Opis',
  };
  regs.classes.register(cls);

  const wpn: WeaponDefinition = {
    id: 'weapon:base_sword',
    name: 'Miecz',
    description: 'Miecz',
    attackCategory: 'melee',
    damageType: 'physical',
    handedness: 'one_handed',
    apCost: 1,
    manaCost: 0,
    baseDamageMin: 5,
    baseDamageMax: 8,
    scaling: { strength: 0.7 },
    minRange: 1,
    maxRange: 1,
    requiresLineOfSight: false,
    bypassCoverCheck: true,
    rangeFalloffPerTile: 0,
    enhancementScaling: 2,
    tier: 1,
    minHeroLevel: 1,
    iconKey: 'w_s',
    tags: [],
  };
  regs.weapons.register(wpn);
  if (opts.includeOptional) {
    regs.weapons.register({ ...wpn, id: 'weapon:removed_mod', name: 'Usunięty Oręż' });
  }

  if (opts.includeOptional) {
    const feat: FeatDefinition = {
      id: 'feat:removed_mod',
      name: 'Usunięty Talent',
      description: 'Do usunięcia',
      iconKey: 'f_rm',
      source: 'general',
    };
    regs.feats.register(feat);
  }

  const shelfBase: ShelfDefinition = {
    id: 'shelf:oak_general',
    name: 'Regał',
    description: 'Podstawowy',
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
  regs.shelves.register(shelfBase);
  if (opts.includeOptional) {
    regs.shelves.register({ ...shelfBase, id: 'shelf:removed_mod', name: 'Usunięta Półka' });
  }

  const decorKeep: DecorationDefinition = {
    id: 'decor:keep',
    name: 'Świeca',
    description: 'Piękno +5',
    beautyContribution: 5,
    auraRadius: 1,
    purchaseCost: 20,
    requiredShopTier: 1,
  };
  regs.decorations.register(decorKeep);
  if (opts.includeOptional) {
    regs.decorations.register({ ...decorKeep, id: 'decor:removed_mod', beautyContribution: 12 });
  }

  const evBase: ShopEventDefinition = {
    id: 'shop_event:base',
    name: 'Poranek',
    description: 'Normalny dzień',
    weight: 10,
    minDay: 1,
  };
  regs.shopEvents.register(evBase);

  const cust: CustomerArchetypeDefinition = {
    id: 'customer:base',
    name: 'Czytelnik',
    description: 'Klient',
    preferredDomains: [],
    spawnWeight: 10,
    requiredReputation: 0,
    requiredShopTier: 1,
    preferredLevelRange: { min: 1, max: 10 },
    budgetMultiplier: 1,
    basePatienceTurns: 2,
    commissionChance: 0,
    reputationOnSale: 2,
    rollVisitProfile: () => ({
      archetypeId: 'customer:base',
      preferredDomainIds: [],
      minBookLevel: 1,
      budgetGold: 100,
      patienceTurns: 2,
    }),
    evaluateBookOffer: ({ priceBreakdown }) => ({
      interested: true,
      utilityScore: 10,
      buyProbability: 0.8,
      maxWillingToPay: 100,
      effectiveOfferPrice: priceBreakdown.finalAskingPrice,
      bonusReputation: 0,
      reasonTag: 'ok',
    }),
  };
  regs.customers.register(cust);

  const ai: AiBehaviorDefinition = {
    id: 'ai:base',
    name: 'AI',
    description: 'AI',
    defaultParams: {},
    decideTurn: (ctx) => ({
      steps: [{ kind: 'wait' }],
      updatedMemory: ctx.self.aiMemory,
      nextIntent: null,
    }),
  };
  regs.aiBehaviors.register(ai);

  if (opts.includeOptional) {
    const enemy: EnemyDefinition = {
      id: 'enemy:removed_mod',
      name: 'Znikający Wróg',
      description: 'Do usunięcia',
      textureKey: 'en',
      weaponLabel: 'Testowe Ostrze',
      baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
      baseHp: 20,
      baseArmor: 0,
      baseEvasion: 0,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      damageMin: 3,
      damageMax: 5,
      aiBehaviorId: 'ai:base',
      abilityIds: [],
      xpReward: 10,
      scoreValue: 10,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 1,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 1,
      essenceMax: 1,
    };
    regs.enemies.register(enemy);

    const upRemoved: MetaUpgradeDefinition = {
      id: 'upgrade:removed_mod',
      name: 'Usunięte Ulepszenie',
      description: 'Do usunięcia',
      maxLevel: 3,
      getCost: () => 50,
      getEffectSummary: () => 'Brak',
      applyToMeta: (m) => m,
    };
    regs.upgrades.register(upRemoved);
  }

  return freezeGameRegistries(regs);
}

function createRichSaveState(): SaveGameState {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    savedAtIso: '2026-11-21T10:00:00.000Z',
    masterSeed: 1234,
    rngState: 987654,
    nextUid: 42,
    phase: 'dream_arena',
    booksById: {
      'inst:book:1': {
        id: 'inst:book:1',
        title: 'Zielnik I',
        level: 3,
        primaryDomainId: 'domain:removed_mod' as DomainId,
        traits: [
          { domainId: 'domain:removed_mod' as DomainId, level: 3 },
          { domainId: 'domain:biology', level: 2 },
        ],
        baseValue: 40,
        powerScore: 25,
        origin: { source: 'starter', dayCreated: 1 },
      },
      'inst:book:2': {
        id: 'inst:book:2',
        title: 'Katalog Ziół II',
        level: 2,
        primaryDomainId: 'domain:biology',
        traits: [{ domainId: 'domain:biology', level: 2 }],
        baseValue: 30,
        powerScore: 18,
        origin: { source: 'dream', dayCreated: 1 },
      },
    },
    bookshop: {
      day: 2,
      dayPhase: 'prep',
      gold: 120,
      reputation: 15,
      shopTier: 1,
      shopGridWidth: 8,
      shopGridHeight: 6,
      beautyScore: 17,
      pricePolicy: 'fair',
      dailyEventId: 'shop_event:base',
      storageBookIds: [],
      shelves: [
        {
          instanceId: 'inst:s:1',
          shelfId: 'shelf:oak_general',
          gridPos: { x: 1, y: 1 },
          slotBookIds: ['inst:book:1', null, null],
        },
        {
          instanceId: 'inst:s:2',
          shelfId: 'shelf:removed_mod',
          gridPos: { x: 3, y: 1 },
          slotBookIds: ['inst:book:2', null, null],
        },
      ],
      decorations: [
        { instanceId: 'inst:d:1', decorationId: 'decor:keep', gridPos: { x: 2, y: 2 } },
        { instanceId: 'inst:d:2', decorationId: 'decor:removed_mod', gridPos: { x: 4, y: 2 } },
      ],
      activeCustomers: [],
      activeCommissions: [],
      dailySalesLog: [],
      dailySalesGold: 0,
      dailyBooksSold: 0,
      dailyReputationEarned: 0,
      emergencyBookGrantedToday: false,
    },
    meta: {
      maxDreamBookSlots: 2,
      heroCandidateCount: 3,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 0,
      maxStorageBooks: 12,
      unlockedDomainIds: ['domain:biology', 'domain:removed_mod' as DomainId],
      unlockedClassIds: ['class:base'],
      upgradeLevels: { 'upgrade:removed_mod': 2 },
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 3,
    },
    activeDream: {
      dreamSeed: 555,
      rngState: 555,
      ritualCommitted: true,
      consumedBooks: [],
      ritualCandidates: [],
      rerollsRemaining: 1,
      hero: {
        entityId: 'inst:entity:hero' as EntityInstanceId,
        name: 'Bohater',
        classId: 'class:base',
        level: 2,
        xp: 0,
        xpToNextLevel: 75,
        baseStats: { speed: 7, reflex: 7, strength: 7, agility: 7, intelligence: 7 },
        domainLevels: { 'domain:removed_mod': 2, 'domain:biology': 2 },
        currentHp: 50,
        currentMana: 20,
        loadout: {
          weapons: [
            { instanceId: 'inst:w1', weaponId: 'weapon:base_sword', enhancementLevel: 0 },
            { instanceId: 'inst:w2', weaponId: 'weapon:removed_mod', enhancementLevel: 1 },
            null,
          ],
          activeWeaponSlot: 0,
          armor: null,
          shield: null,
        },
        featIds: ['feat:removed_mod'],
        abilityIds: [],
        abilityCooldowns: {},
        statuses: [],
      },
      resources: { items: {}, dreamEssence: 15 },
      currentNodeId: 'node_L0_0',
      mapState: {
        mapSeed: 555,
        dreamDifficultyLevel: 1,
        primaryBiomeDomainId: 'domain:biology',
        targetBossId: 'boss:none' as BossId,
        totalLayers: 5,
        nodesById: {},
        layerNodeIds: [],
        startNodeIds: [],
        bossNodeId: 'node_L4_0',
        visitedNodeIds: ['node_L0_0'],
      },
      activeArenaState: {
        arenaNodeId: 'node_L0_0',
        turn: 1,
        activePhase: 'player_turn',
        activeEntityId: 'inst:entity:hero',
        grid: createGridMap(7, 7, 'floor'),
        heroPos: { x: 1, y: 3 },
        heroFacing: 'E',
        heroRemainingMp: 4,
        heroRemainingAp: 2,
        heroDefending: false,
        weaponSwitchedThisTurn: false,
        enemies: [
          {
            entityId: 'inst:entity:e1',
            definitionKind: 'enemy',
            definitionId: 'enemy:removed_mod',
            name: 'Znikający Wróg',
            pos: { x: 4, y: 3 },
            facing: 'W',
            level: 1,
            maxHp: 20,
            currentHp: 20,
            baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
            armorRating: 0,
            evasionChance: 0,
            statuses: [],
            abilityCooldowns: {},
            aiBehaviorId: 'ai:base',
            aiMemory: {
              mode: 'alert',
              patrolIndex: 0,
              patrolDirection: 1,
              turnsSinceLastAbility: 0,
              customFlags: {},
            },
            intent: null,
          },
        ],
        interactables: [],
        activeTelegraphs: [],
        exitPortalUnlocked: false,
        exitPortalPos: { x: 5, y: 3 },
      },
      activeVendorState: null,
      telemetry: {
        dreamSeed: 555,
        consumedBookIds: [],
        consumedBookPowerTotal: 0,
        consumedDomainWeights: {},
        heroClassId: 'class:base',
        heroStartingLevel: 2,
        heroEndingLevel: 2,
        arenasCleared: 0,
        totalArenas: 4,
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
    lastDreamSummary: null,
  };
}

describe('Serializacja, migracje i sanitizacja tryGet (core/persistence)', () => {
  it('wykonuje bezbłędny round-trip JSON i obsługuje MemoryStorageAdapter', () => {
    const fullRegs = buildRegistries({ includeOptional: true });
    const state = createRichSaveState();
    const raw = serializeSaveState(state);

    const adapter = new MemoryStorageAdapter();
    expect(adapter.loadRaw()).toBeNull();
    adapter.saveRaw(raw);
    expect(adapter.loadRaw()).toBe(raw);

    const loaded = deserializeSaveState(adapter.loadRaw()!, fullRegs);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.warnings).toEqual([]);
    expect(loaded.state).toEqual(state);

    adapter.clear();
    expect(adapter.loadRaw()).toBeNull();
  });

  it('bezpiecznie degraduje usuniętą treść przez tryGet i ratuje spójność booksById', () => {
    const fullState = createRichSaveState();
    const raw = serializeSaveState(fullState);
    const slimRegs = buildRegistries({ includeOptional: false });

    const loaded = deserializeSaveState(raw, slimRegs);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    expect(loaded.warnings.length).toBeGreaterThanOrEqual(5);
    // Książka z usuniętej półki wróciła do magazynu!
    expect(loaded.state.bookshop.shelves).toHaveLength(1);
    expect(loaded.state.bookshop.storageBookIds).toEqual(['inst:book:2']);
    // Książka 1 zachowała domenę biology jako primaryDomainId po usunięciu domain:removed_mod
    expect(loaded.state.booksById['inst:book:1']?.primaryDomainId).toBe('domain:biology');
    // Piękno przeliczone tylko dla pozostałej dekoracji (decor:keep -> 5)
    expect(loaded.state.bookshop.beautyScore).toBe(5);
    // Usunięta broń i feat oczyszczone bez crasha
    expect(loaded.state.activeDream?.hero?.loadout.weapons[1]).toBeNull();
    expect(loaded.state.activeDream?.hero?.featIds).toEqual([]);
    // Usunięty wróg usunięty z areny -> arena bezpiecznie oznaczona jako cleared
    expect(loaded.state.activeDream?.activeArenaState?.enemies).toHaveLength(0);
    expect(loaded.state.activeDream?.activeArenaState?.exitPortalUnlocked).toBe(true);
  });

  it('migruje zapis v0 -> v1 -> v2 oraz bezpiecznie odrzuca przyszłą wersję lub błędny JSON', () => {
    const slimRegs = buildRegistries({ includeOptional: false });
    const baseState = createRichSaveState();
    const v0Payload = {
      ...baseState,
      schemaVersion: 0,
    };
    const migrated = migrateSaveData(v0Payload);
    expect(migrated.migratedFromVersion).toBe(0);
    expect(migrated.data.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated.warnings.length).toBeGreaterThanOrEqual(1);

    const loadedV0 = deserializeSaveState(JSON.stringify(v0Payload), slimRegs);
    expect(loadedV0.ok).toBe(true);

    const futureLoaded = deserializeSaveState(
      JSON.stringify({ ...baseState, schemaVersion: 99 }),
      slimRegs,
    );
    expect(futureLoaded.ok).toBe(false);

    const brokenJson = deserializeSaveState('{ invalid json', slimRegs);
    expect(brokenJson.ok).toBe(false);
  });

  it('migruje zapis areny v1 -> v2 (zeruje heroRemainingMp w player_turn, czyści intent wrogów) i zachowuje bank MP w v2', () => {
    const fullRegs = buildRegistries({ includeOptional: true });
    const base = createRichSaveState();

    const v1ArenaSave = {
      ...base,
      schemaVersion: 1,
      activeDream: {
        ...base.activeDream!,
        activeArenaState: {
          ...base.activeDream!.activeArenaState!,
          activePhase: 'player_turn',
          heroRemainingMp: 4,
          enemies: base.activeDream!.activeArenaState!.enemies.map((e) => ({
            ...e,
            intent: {
              kind: 'attack',
              label: 'Szarża wręcz',
              targetPos: { x: 1, y: 3 },
            },
          })),
        },
      },
    };

    const migratedV1 = migrateSaveData(v1ArenaSave);
    expect(migratedV1.migratedFromVersion).toBe(1);
    expect(migratedV1.data.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(migratedV1.warnings).toContain(
      'Zmigrowano zapis areny v1 -> v2 (nowa ekonomia Ruchu za AP).',
    );

    const loadedV1 = deserializeSaveState(JSON.stringify(v1ArenaSave), fullRegs);
    expect(loadedV1.ok).toBe(true);
    if (!loadedV1.ok) return;
    expect(loadedV1.state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(loadedV1.state.activeDream?.activeArenaState?.heroRemainingMp).toBe(0);
    expect(loadedV1.state.activeDream?.activeArenaState?.enemies[0]?.intent).toBeNull();
    expect(loadedV1.warnings).toContain(
      'Zmigrowano zapis areny v1 -> v2 (nowa ekonomia Ruchu za AP).',
    );

    // W zapisie v2 niewykorzystany bank MP w środku tury gracza przechodzi round-trip bez straty!
    const v2WithBank: SaveGameState = {
      ...base,
      schemaVersion: SAVE_SCHEMA_VERSION,
      activeDream: {
        ...base.activeDream!,
        activeArenaState: {
          ...base.activeDream!.activeArenaState!,
          activePhase: 'player_turn',
          heroRemainingAp: 1,
          heroRemainingMp: 3,
        },
      },
    };
    const rawV2 = serializeSaveState(v2WithBank);
    const loadedV2 = deserializeSaveState(rawV2, fullRegs);
    expect(loadedV2.ok).toBe(true);
    if (!loadedV2.ok) return;
    expect(loadedV2.warnings).toEqual([]);
    expect(loadedV2.state.activeDream?.activeArenaState?.heroRemainingAp).toBe(1);
    expect(loadedV2.state.activeDream?.activeArenaState?.heroRemainingMp).toBe(3);
  });

  it('obsługuje round-trip zwykłych książek (primaryDomainId: null), ogólnych zleceń i BookSaleRecord oraz degraduje usuniętą domenę do zwykłej książki', () => {
    const fullRegs = buildRegistries({ includeOptional: true });
    const slimRegs = buildRegistries({ includeOptional: false });
    const base = createRichSaveState();

    const saveWithPlainAndLogs: SaveGameState = {
      ...base,
      booksById: {
        ...base.booksById,
        'inst:book:plain': {
          id: 'inst:book:plain',
          title: 'Zwykły Pamiętnik III',
          level: 3,
          primaryDomainId: null,
          traits: [],
          baseValue: 54,
          powerScore: 48,
          origin: { source: 'dream', dayCreated: 2 },
        },
        'inst:book:only_removed': {
          id: 'inst:book:only_removed',
          title: 'Grymuar Usuniętej Domeny III',
          level: 3,
          primaryDomainId: 'domain:removed_mod' as DomainId,
          traits: [{ domainId: 'domain:removed_mod' as DomainId, level: 3 }],
          baseValue: 90,
          powerScore: 75,
          origin: { source: 'dream', dayCreated: 2 },
        },
      },
      bookshop: {
        ...base.bookshop,
        storageBookIds: ['inst:book:plain', 'inst:book:only_removed'],
        activeCommissions: [
          {
            commissionId: 'comm:general',
            customerArchetypeId: 'customer:base',
            requiredDomainId: null,
            minBookLevel: 2,
            minTraitLevel: 0,
            createdOnDay: 2,
            expiresOnDay: 5,
            rewardGold: 72,
            rewardReputation: 12,
          },
          {
            commissionId: 'comm:removed_dom',
            customerArchetypeId: 'customer:base',
            requiredDomainId: 'domain:removed_mod' as DomainId,
            minBookLevel: 3,
            minTraitLevel: 2,
            createdOnDay: 2,
            expiresOnDay: 6,
            rewardGold: 130,
            rewardReputation: 22,
          },
        ],
        dailySalesLog: [
          {
            bookId: 'inst:book:sold_plain',
            bookTitle: 'Zapiski ze Snu I',
            bookLevel: 1,
            primaryDomainId: null,
            shelfInstanceId: 'inst:s:1',
            customerVisitId: 'v_1',
            customerArchetypeId: 'customer:base',
            goldEarned: 20,
            reputationEarned: 2,
          },
          {
            bookId: 'inst:book:sold_removed',
            bookTitle: 'Zaginiony Traktat II',
            bookLevel: 2,
            primaryDomainId: 'domain:removed_mod' as DomainId,
            shelfInstanceId: 'inst:s:1',
            customerVisitId: 'v_2',
            customerArchetypeId: 'customer:base',
            goldEarned: 45,
            reputationEarned: 5,
          },
          {
            bookId: 'inst:book:sold_bio',
            bookTitle: 'Zielnik II',
            bookLevel: 2,
            primaryDomainId: 'domain:biology',
            shelfInstanceId: 'inst:s:1',
            customerVisitId: 'v_3',
            customerArchetypeId: 'customer:base',
            goldEarned: 50,
            reputationEarned: 6,
          },
        ],
      },
    };

    // 1. Round-trip z pełnymi rejestrami: zero ostrzeżeń, brak wstrzykiwania fallbackDomainId
    const rawFull = serializeSaveState(saveWithPlainAndLogs);
    const loadedFull = deserializeSaveState(rawFull, fullRegs);
    expect(loadedFull.ok).toBe(true);
    if (!loadedFull.ok) return;
    expect(loadedFull.warnings).toEqual([]);
    expect(loadedFull.state).toEqual(saveWithPlainAndLogs);
    expect(loadedFull.state.booksById['inst:book:plain']?.primaryDomainId).toBeNull();
    expect(loadedFull.state.booksById['inst:book:plain']?.traits).toEqual([]);
    expect(loadedFull.state.bookshop.activeCommissions).toHaveLength(2);
    expect(loadedFull.state.bookshop.dailySalesLog[0]?.primaryDomainId).toBeNull();

    // 2. Sanitizacja po usunięciu domain:removed_mod:
    const loadedSlim = deserializeSaveState(rawFull, slimRegs);
    expect(loadedSlim.ok).toBe(true);
    if (!loadedSlim.ok) return;

    // Zwykła książka zachowuje null i [] bez żadnego fallbacku
    expect(loadedSlim.state.booksById['inst:book:plain']?.primaryDomainId).toBeNull();
    expect(loadedSlim.state.booksById['inst:book:plain']?.traits).toEqual([]);
    expect(
      loadedSlim.warnings.some((w) => w.includes('inst:book:plain')),
    ).toBe(false);

    // Książka z wyłącznie usuniętą domeną degraduje się czysto do zwykłej książki z ostrzeżeniem
    expect(loadedSlim.state.booksById['inst:book:only_removed']?.primaryDomainId).toBeNull();
    expect(loadedSlim.state.booksById['inst:book:only_removed']?.traits).toEqual([]);
    expect(
      loadedSlim.warnings.some((w) => w.includes('inst:book:only_removed')),
    ).toBe(true);

    // Zlecenie ogólne (null) zostaje zachowane, a zlecenie na usuniętą domenę odfiltrowane
    expect(loadedSlim.state.bookshop.activeCommissions.map((c) => c.commissionId)).toEqual([
      'comm:general',
    ]);

    // Logi sprzedaży nie są gubione: nieznana domena mapuje się bezpiecznie na null
    expect(loadedSlim.state.bookshop.dailySalesLog).toHaveLength(3);
    expect(loadedSlim.state.bookshop.dailySalesLog[0]?.primaryDomainId).toBeNull();
    expect(loadedSlim.state.bookshop.dailySalesLog[1]?.primaryDomainId).toBeNull();
    expect(loadedSlim.state.bookshop.dailySalesLog[2]?.primaryDomainId).toBe('domain:biology');
  });

  it('czyści niepuste enemy.intent ze starszych zapisów do wartości null podczas sanitizacji', () => {
    const fullRegs = buildRegistries({ includeOptional: true });
    const base = createRichSaveState();
    const legacySave: SaveGameState = {
      ...base,
      activeDream: {
        ...base.activeDream!,
        activeArenaState: {
          ...base.activeDream!.activeArenaState!,
          enemies: base.activeDream!.activeArenaState!.enemies.map((e) => ({
            ...e,
            intent: {
              kind: 'attack',
              label: 'Szarża wręcz',
              targetPos: { x: 1, y: 3 },
              estimatedDamageMin: 4,
              estimatedDamageMax: 7,
            },
          })),
        },
      },
    };

    const raw = serializeSaveState(legacySave);
    const loaded = deserializeSaveState(raw, fullRegs);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const enemies = loaded.state.activeDream?.activeArenaState?.enemies ?? [];
    expect(enemies).toHaveLength(1);
    expect(enemies[0]?.intent).toBeNull();
  });
});
