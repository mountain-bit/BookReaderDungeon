import { describe, expect, it } from 'vitest';
import { createBookInstance } from '../books/bookFactory';
import { synthesizeBooksFromDream } from '../books/bookSynthesis';
import { initArenaCombat } from '../combat/combatEngine';
import { getNeighbors4, posKey } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type {
  AiBehaviorDefinition,
  BossDefinition,
  DomainDefinition,
  DreamItemDefinition,
  EnemyDefinition,
  HeroClassDefinition,
  InteractableDefinition,
  VendorDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import { SeededRng } from '../rng';
import type {
  EntityInstanceId,
  HeroState,
  ResourceBag,
} from '../shared/types';
import { computeWalkableBfs, generateArena } from './arenaGenerator';
import {
  collectReachableDreamNodeIds,
  completeDreamMapNode,
  enterDreamMapNode,
  generateDreamMap,
  getAvailableDreamNodes,
} from './dreamMapGenerator';
import {
  createEmptyResourceBag,
  createInitialDreamTelemetry,
  recordTelemetryEntries,
  syncTelemetrySnapshot,
} from './dreamTelemetry';
import {
  deductVendorPrice,
  executeVendorOffer,
  hasEnoughResources,
  openVendorCamp,
  selectVendor,
} from './vendorSystem';

function createMockDreamRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const bio: DomainDefinition = {
    id: 'domain:biology',
    name: 'Biologia',
    description: 'Flora',
    colorHex: '#3fa34d',
    iconKey: 'dom_bio',
    statWeights: { strength: 0.4, agility: 0.3, intelligence: 0.3 },
    preferredClassTags: ['nature'],
    preferredWeaponTags: ['melee'],
    preferredArmorTags: ['medium'],
    preferredShieldTags: ['light'],
    preferredFeatTags: ['herb'],
    actionCategoryWeights: { interactable_harvest: 1.5 },
    preferredSourceTags: ['herb'],
    biomeTerrainWeights: { floor: 52, brush: 20, low_cover: 10, wall: 10, water: 5, hazard: 3 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Biologii',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Mchu'],
      secondarySuffixes: ['i Natury'],
    },
  };

  const met: DomainDefinition = {
    id: 'domain:metallurgy',
    name: 'Metalurgia',
    description: 'Kowalstwo',
    colorHex: '#8d99ae',
    iconKey: 'dom_met',
    statWeights: { strength: 0.6, reflex: 0.4 },
    preferredClassTags: ['heavy'],
    preferredWeaponTags: ['forged'],
    preferredArmorTags: ['heavy'],
    preferredShieldTags: ['heavy'],
    preferredFeatTags: ['ore'],
    actionCategoryWeights: { vendor_trade: 1.5 },
    preferredSourceTags: ['ore'],
    biomeTerrainWeights: { floor: 56, low_cover: 15, wall: 12, hazard: 8, brush: 5, water: 4 },
    unlockTiers: [],
    titleTemplate: {
      domainGenitive: 'Metalurgii',
      motifsGenitive: ['Stali'],
      motifsLocative: ['Kuźni'],
      secondarySuffixes: ['i Żelaza'],
    },
  };
  regs.domains.registerMany([bio, met]);

  const cls: HeroClassDefinition = {
    id: 'class:mock_ranger',
    name: 'Tropiący',
    description: 'Mock',
    iconKey: 'cls_r',
    startingStats: { speed: 8, reflex: 8, strength: 8, agility: 8, intelligence: 6 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
    affinityDomains: ['domain:biology'],
    preferredWeaponTags: ['melee'],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Pas',
    passiveDescription: 'Opis',
  };
  regs.classes.register(cls);

  const wpn: WeaponDefinition = {
    id: 'weapon:mock_blade',
    name: 'Ostrze Testowe',
    description: 'Broń testowa',
    attackCategory: 'melee',
    damageType: 'physical',
    handedness: 'one_handed',
    apCost: 1,
    manaCost: 0,
    baseDamageMin: 6,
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
    iconKey: 'w_mb',
    tags: ['melee'],
  };
  regs.weapons.register(wpn);

  const items: readonly DreamItemDefinition[] = [
    {
      id: 'item:cheap_ore',
      name: 'Zwykła Ruda',
      description: 'Tania ruda',
      iconKey: 'i_co',
      category: 'ore',
      rarity: 'common',
      dreamScoreValue: 8,
      domainAffinity: { 'domain:metallurgy': 6 },
      tradeValue: 8,
    },
    {
      id: 'item:rich_ore',
      name: 'Czysty Mitril',
      description: 'Droga ruda',
      iconKey: 'i_ro',
      category: 'ore',
      rarity: 'rare',
      dreamScoreValue: 22,
      domainAffinity: { 'domain:metallurgy': 14 },
      tradeValue: 24,
    },
    {
      id: 'item:mock_herb',
      name: 'Ziele Testowe',
      description: 'Zioło',
      iconKey: 'i_mh',
      category: 'herb',
      rarity: 'common',
      dreamScoreValue: 8,
      domainAffinity: { 'domain:biology': 6 },
      tradeValue: 8,
    },
  ];
  regs.items.registerMany(items);

  const ai: AiBehaviorDefinition = {
    id: 'ai:mock_sentinel',
    name: 'Sentinel',
    description: 'Wait or attack',
    defaultParams: {},
    decideTurn: (ctx) => ({
      steps: [{ kind: 'wait' }],
      updatedMemory: ctx.self.aiMemory,
      nextIntent: null,
    }),
  };
  regs.aiBehaviors.register(ai);

  const en1: EnemyDefinition = {
    id: 'enemy:mock_slime',
    name: 'Śluz',
    description: 'Zwykły przeciwnik',
    textureKey: 'en_slime',
    weaponLabel: 'Żrące Macki',
    baseStats: { speed: 5, reflex: 5, strength: 6, agility: 4, intelligence: 4 },
    baseHp: 18,
    baseArmor: 1,
    baseEvasion: 0,
    attackCategory: 'melee',
    damageType: 'poison',
    attackRange: 1,
    requiresLos: false,
    damageMin: 4,
    damageMax: 6,
    aiBehaviorId: 'ai:mock_sentinel',
    abilityIds: [],
    xpReward: 20,
    scoreValue: 15,
    domainAffinities: ['domain:biology'],
    domainAffinity: { 'domain:biology': 6 },
    threatCost: 2,
    minDifficulty: 1,
    lootTable: [],
    essenceMin: 3,
    essenceMax: 5,
  };
  regs.enemies.register(en1);

  const boss: BossDefinition = {
    ...en1,
    id: 'boss:mock_overlord',
    name: 'Król Śluzów',
    baseHp: 90,
    domainAffinities: ['domain:biology', 'domain:metallurgy'],
    domainAffinity: { 'domain:biology': 16, 'domain:metallurgy': 12 },
    threatCost: 10,
    clearsMinionsOnDeath: true,
    guaranteedDomainPoints: { 'domain:biology': 15 },
    guaranteedLoot: [{ itemId: 'item:rich_ore', quantity: 1 }],
    bossScoreValue: 150,
    phases: [
      {
        phaseIndex: 0,
        title: 'Faza 0',
        trigger: () => true,
        aiBehaviorId: 'ai:mock_sentinel',
        onPhaseEnter: () => ({ narrativeLog: 'Boss gotowy.' }),
      },
    ],
  };
  regs.bosses.register(boss);

  const interBlocking: InteractableDefinition = {
    id: 'interactable:mock_boulder',
    name: 'Głaz Rudny',
    description: 'Blokuje ruch, półosłona',
    textureKey: 'int_b',
    apCost: 1,
    maxUses: 1,
    blocksMovement: true,
    coverLevel: 'half',
    removeOnDeplete: false,
    interactionRange: 1,
    spawnWeight: 10,
    domainAffinities: ['domain:metallurgy'],
    domainRewards: { 'domain:metallurgy': 10 },
    scoreValue: 12,
    canInteract: () => ({ allowed: true, effectiveApCost: 1 }),
    executeInteract: (ctx) => ({
      updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
      itemsGained: [{ itemId: 'item:cheap_ore', quantity: 1 }],
      domainRewards: { 'domain:metallurgy': 10 },
      scoreValue: 12,
      logMessage: 'Zebrano rudę.',
    }),
  };

  const interWalkable: InteractableDefinition = {
    id: 'interactable:mock_herb',
    name: 'Krzak Ziół',
    description: 'Przechodnie zioło',
    textureKey: 'int_h',
    apCost: 1,
    maxUses: 1,
    blocksMovement: false,
    coverLevel: 'none',
    removeOnDeplete: true,
    interactionRange: 1,
    spawnWeight: 12,
    domainAffinities: ['domain:biology'],
    domainRewards: { 'domain:biology': 12 },
    scoreValue: 12,
    canInteract: () => ({ allowed: true, effectiveApCost: 1 }),
    executeInteract: (ctx) => ({
      updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
      removeFromArena: true,
      itemsGained: [{ itemId: 'item:mock_herb', quantity: 1 }],
      domainRewards: { 'domain:biology': 12 },
      scoreValue: 12,
      logMessage: 'Zebrano ziele.',
    }),
  };
  regs.interactables.registerMany([interBlocking, interWalkable]);

  const mockVendor: VendorDefinition = {
    id: 'vendor:mock_smith',
    name: 'Mock Kowal',
    title: 'Kowal',
    description: 'Testowy kowal',
    portraitKey: 'v_s',
    greeting: 'Witaj!',
    primaryDomainId: 'domain:metallurgy',
    generateOffers: () => [
      {
        offerId: 'offer_1',
        vendorId: 'vendor:mock_smith',
        title: 'Kucie testowe',
        description: 'Ulepsza broń za 5 esencji i 1 rudę',
        effectKind: 'upgrade_weapon',
        price: {
          dreamEssence: 5,
          anyCategoryItems: [{ category: 'ore', quantity: 1 }],
        },
        purchased: false,
        domainAffinity: { 'domain:metallurgy': 8 },
        scoreValue: 15,
        payload: { enhancementDelta: 1 },
      },
    ],
    canExecuteOffer: (ctx, offer) => hasEnoughResources(ctx.resources, offer.price, ctx.registries),
    executeOffer: (ctx, offer) => {
      const nextRes = deductVendorPrice(ctx.resources, offer.price, ctx.registries);
      const activeSlot = ctx.hero.loadout.activeWeaponSlot;
      const wpnInst = ctx.hero.loadout.weapons[activeSlot];
      const nextWeapons: [typeof wpnInst, typeof wpnInst, typeof wpnInst] = [
        ctx.hero.loadout.weapons[0],
        ctx.hero.loadout.weapons[1],
        ctx.hero.loadout.weapons[2],
      ];
      if (wpnInst) {
        nextWeapons[activeSlot] = { ...wpnInst, enhancementLevel: wpnInst.enhancementLevel + 1 };
      }
      return {
        hero: {
          ...ctx.hero,
          loadout: { ...ctx.hero.loadout, weapons: nextWeapons },
        },
        resources: nextRes,
        domainEvents: [],
        logMessage: 'Ulepszono!',
        telemetryDomainAffinity: offer.domainAffinity,
        telemetryScoreValue: offer.scoreValue,
      };
    },
  };
  regs.vendors.register(mockVendor);

  return freezeGameRegistries(regs);
}

function createMockHero(): HeroState {
  return {
    entityId: 'inst:entity:hero' as EntityInstanceId,
    name: 'Tester Snu',
    classId: 'class:mock_ranger',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 8, reflex: 8, strength: 8, agility: 8, intelligence: 6 },
    domainLevels: {},
    currentHp: 50,
    currentMana: 20,
    loadout: {
      weapons: [
        { instanceId: 'inst:item:w1', weaponId: 'weapon:mock_blade', enhancementLevel: 0 },
        null,
        null,
      ],
      activeWeaponSlot: 0,
      armor: null,
      shield: null,
    },
    featIds: [],
    abilityIds: [],
    abilityCooldowns: {},
    statuses: [],
  };
}

describe('Mapa snu DAG (core/dream/dreamMapGenerator)', () => {
  it('generuje deterministyczny DAG 5–7 warstw bez ślepych zaułków i z gwarantowanym vendor_camp przed bossem', () => {
    const registries = createMockDreamRegistries();
    const mapA = generateDreamMap({
      mapSeed: 12345,
      dreamDifficultyLevel: 3,
      preferredDomainWeights: { 'domain:biology': 4, 'domain:metallurgy': 1 },
      registries,
    });
    const mapB = generateDreamMap({
      mapSeed: 12345,
      dreamDifficultyLevel: 3,
      preferredDomainWeights: { 'domain:biology': 4, 'domain:metallurgy': 1 },
      registries,
    });

    expect(mapA).toEqual(mapB);
    expect(mapA.totalLayers).toBeGreaterThanOrEqual(5);
    expect(mapA.totalLayers).toBeLessThanOrEqual(7);

    // Brak ślepych zaułków i pełna osiągalność od startu do bossa
    const reachable = collectReachableDreamNodeIds(mapA);
    expect(reachable.has(mapA.bossNodeId)).toBe(true);
    for (const node of Object.values(mapA.nodesById)) {
      expect(reachable.has(node.id)).toBe(true);
      if (node.layer < mapA.totalLayers - 1) {
        expect(node.nextNodeIds.length).toBeGreaterThanOrEqual(1);
      } else {
        expect(node.nextNodeIds).toHaveLength(0);
        expect(node.type).toBe('boss_arena');
      }
    }

    // Co najmniej jeden vendor_camp na warstwie przed-bossowej oraz co najmniej jeden resource_grove
    const preBossIds = mapA.layerNodeIds[mapA.totalLayers - 2] ?? [];
    expect(preBossIds.some((id) => mapA.nodesById[id]?.type === 'vendor_camp')).toBe(true);
    expect(Object.values(mapA.nodesById).some((n) => n.type === 'resource_grove')).toBe(true);
  });

  it('przeprowadza przejścia węzłów (enterDreamMapNode / completeDreamMapNode) i oznacza rodzeństwo jako skipped', () => {
    const registries = createMockDreamRegistries();
    const map = generateDreamMap({ mapSeed: 999, dreamDifficultyLevel: 1, registries });
    const startNodes = getAvailableDreamNodes(map);
    expect(startNodes.length).toBe(2);

    const chosen = startNodes[0]!;
    const sibling = startNodes[1]!;

    const activeMap = enterDreamMapNode(map, chosen.id);
    expect(activeMap.nodesById[chosen.id]?.status).toBe('active');
    expect(activeMap.nodesById[sibling.id]?.status).toBe('skipped');
    expect(activeMap.visitedNodeIds).toEqual([chosen.id]);

    const clearedMap = completeDreamMapNode(activeMap, chosen.id);
    expect(clearedMap.nodesById[chosen.id]?.status).toBe('cleared');
    const nextAvailable = getAvailableDreamNodes(clearedMap);
    expect(nextAvailable.length).toBeGreaterThanOrEqual(1);
    for (const childId of chosen.nextNodeIds) {
      expect(clearedMap.nodesById[childId]?.status).toBe('available');
    }
  });
});

describe('Generator aren BFS (core/dream/arenaGenerator)', () => {
  it('gwarantuje spójność BFS przez wszystkie typy aren, spawny i obiekty blokujące ruch', () => {
    const registries = createMockDreamRegistries();
    const map = generateDreamMap({ mapSeed: 7777, dreamDifficultyLevel: 2, totalLayers: 6, registries });

    let eSeq = 1;
    let iSeq = 1;
    for (const node of Object.values(map.nodesById)) {
      if (node.type === 'vendor_camp') continue;

      const spec = generateArena({
        node,
        registries,
        nextEntityId: () => `inst:entity:g_${eSeq++}` as EntityInstanceId,
        nextInteractableId: () => `int:g_${iSeq++}`,
      });

      const blockedInterKeys = new Set<string>();
      for (const inter of spec.interactables) {
        const def = registries.interactables.get(inter.interactableId);
        if (def.blocksMovement) {
          blockedInterKeys.add(posKey(inter.pos));
        }
      }

      const bfs = computeWalkableBfs(spec.grid, spec.heroStartPos, blockedInterKeys);
      expect(bfs.has(posKey(spec.exitPortalPos))).toBe(true);
      expect(spec.enemies.length).toBeGreaterThanOrEqual(1);

      for (const en of spec.enemies) {
        expect(bfs.has(posKey(en.pos))).toBe(true);
      }

      for (const inter of spec.interactables) {
        const def = registries.interactables.get(inter.interactableId);
        if (def.blocksMovement) {
          const hasAdj = getNeighbors4(spec.grid, inter.pos).some((n) => bfs.has(posKey(n)));
          expect(hasAdj).toBe(true);
        } else {
          expect(bfs.has(posKey(inter.pos))).toBe(true);
        }
      }

      // Bezpośrednia zgodność wygenerowanej specyfikacji z initArenaCombat()
      const arenaInit = initArenaCombat({
        arenaNodeId: spec.arenaNodeId,
        grid: spec.grid,
        hero: createMockHero(),
        heroStartPos: spec.heroStartPos,
        enemies: spec.enemies,
        interactables: spec.interactables,
        exitPortalPos: spec.exitPortalPos,
        registries,
        rng: new SeededRng(node.seed),
        difficultyLevel: spec.difficultyLevel,
      });
      expect(arenaInit.arena.enemies.length).toBe(spec.enemies.length);
    }
  });
});

describe('System NPC i Telemetrii (vendorSystem + dreamTelemetry)', () => {
  it('poprawnie wycenia i zużywa anyCategoryItems (najtańsze najpierw, bez podwójnego liczenia) oraz wykonuje oferty vendora', () => {
    const registries = createMockDreamRegistries();
    const bag: ResourceBag = {
      items: {
        'item:cheap_ore': 1,
        'item:rich_ore': 1,
      },
      dreamEssence: 10,
    };

    // Wymaga 1× konkretnego cheap_ore ORAZ 1× dowolnego ore -> powinno zużywać oba (rich_ore dla anyCategory)!
    const dualCheck = hasEnoughResources(
      bag,
      {
        dreamEssence: 5,
        items: [{ itemId: 'item:cheap_ore', quantity: 1 }],
        anyCategoryItems: [{ category: 'ore', quantity: 1 }],
      },
      registries,
    );
    expect(dualCheck.ok).toBe(true);

    // Gdy wymagamy tylko anyCategory ore:1, najpierw zużywa tańsze cheap_ore (tradeValue 8) zamiast rich_ore (24)
    const deducted = deductVendorPrice(
      bag,
      { dreamEssence: 4, anyCategoryItems: [{ category: 'ore', quantity: 1 }] },
      registries,
    );
    expect(deducted.dreamEssence).toBe(6);
    expect(deducted.items['item:cheap_ore']).toBeUndefined();
    expect(deducted.items['item:rich_ore']).toBe(1);

    // Pełny cykl obozu NPC
    const hero = createMockHero();
    let seq = 1;
    const camp = openVendorCamp({
      arenaNodeId: 'node_L4_0',
      vendorIds: ['vendor:mock_smith'],
      hero,
      resources: bag,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng: new SeededRng(505),
      nextUid: () => `uid_${seq++}`,
    });
    expect(camp.events.some((e) => e.type === 'VendorCampOpened')).toBe(true);
    const selected = selectVendor(camp.vendorState, 'vendor:mock_smith');

    const trade = executeVendorOffer({
      vendorState: selected,
      offerId: 'offer_1',
      targetWeaponSlot: 0,
      hero,
      resources: bag,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng: new SeededRng(506),
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    expect(trade.hero.loadout.weapons[0]?.enhancementLevel).toBe(1);
    expect(trade.resources.dreamEssence).toBe(5);
    expect(trade.vendorState.tradesExecuted).toBe(1);
    expect(trade.vendorState.offersByVendor['vendor:mock_smith']?.[0]?.purchased).toBe(true);
    expect(trade.telemetryEntries[0]?.category).toBe('vendor_trade');

    // Ponowna próba zakupu tej samej oferty musi zostać odrzucona
    expect(() =>
      executeVendorOffer({
        vendorState: trade.vendorState,
        offerId: 'offer_1',
        hero: trade.hero,
        resources: trade.resources,
        difficultyLevel: 2,
        themeDomainId: 'domain:metallurgy',
        registries,
        rng: new SeededRng(507),
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      }),
    ).toThrow();
  });

  it('agreguje telemetrię snu z wagami domen i zasila nią syntezę nowych książek', () => {
    const registries = createMockDreamRegistries();
    const rng = new SeededRng(888);
    const hero = createMockHero();
    const starter = createBookInstance(
      {
        id: 'inst:book:start',
        level: 3,
        traits: [{ domainId: 'domain:biology', level: 3 }],
        origin: { source: 'starter', dayCreated: 1 },
      },
      registries,
      rng,
    );

    let telemetry = createInitialDreamTelemetry({
      dreamSeed: 888,
      consumedBooks: [starter],
      hero,
      totalArenas: 4,
    });
    expect(telemetry.consumedDomainWeights['domain:biology']).toBe(1);

    telemetry = recordTelemetryEntries(
      telemetry,
      [
        {
          seq: 1,
          arenaNodeId: 'node_L0_0',
          turn: 1,
          category: 'interactable_harvest',
          sourceDefId: 'interactable:mock_herb',
          domainAffinity: { 'domain:biology': 12 },
          scoreValue: 12,
        },
        {
          seq: 2,
          arenaNodeId: 'node_L0_0',
          turn: 2,
          category: 'combat_kill',
          sourceDefId: 'enemy:mock_slime',
          domainAffinity: { 'domain:biology': 6 },
          scoreValue: 15,
        },
        {
          seq: 3,
          arenaNodeId: 'node_L5_0',
          turn: 5,
          category: 'boss_kill',
          sourceDefId: 'boss:mock_overlord',
          domainAffinity: { 'domain:biology': 16 },
          scoreValue: 90,
        },
        {
          seq: 4,
          arenaNodeId: 'node_L5_0',
          turn: 5,
          category: 'boss_kill',
          sourceDefId: 'boss:mock_overlord:milestone',
          domainAffinity: { 'domain:biology': 15 },
          scoreValue: 150,
        },
        {
          seq: 5,
          arenaNodeId: 'node_L4_0',
          turn: 1,
          category: 'vendor_trade',
          sourceDefId: 'vendor:mock_smith:offer_1',
          domainAffinity: { 'domain:metallurgy': 8 },
          scoreValue: 15,
        },
        {
          seq: 6,
          arenaNodeId: 'node_L0_0',
          turn: 2,
          category: 'arena_cleared',
          sourceDefId: 'node_L0_0',
          domainAffinity: {},
          scoreValue: 25,
        },
      ],
      registries,
    );

    const bag: ResourceBag = {
      items: { 'item:rich_ore': 1, 'item:mock_herb': 2 },
      dreamEssence: 10,
    };
    telemetry = syncTelemetrySnapshot(telemetry, { ...hero, level: 3 }, bag, 7);

    expect(telemetry.enemiesDefeated).toBe(2);
    expect(telemetry.bossesDefeated).toEqual(['boss:mock_overlord']);
    expect(telemetry.interactablesUsed).toBe(1);
    expect(telemetry.vendorTradesCount).toBe(1);
    expect(telemetry.arenasCleared).toBe(1);
    expect(telemetry.heroEndingLevel).toBe(3);
    expect(telemetry.turnsElapsed).toBe(7);
    // Biologia z harvest dostała wagę 1.5 -> 18 pkt, plus 6 + 16 + 15 = 55 pkt!
    expect(telemetry.domainPoints['domain:biology']).toBe(55);
    // Metalurgia z vendor_trade dostała wagę 1.5 -> 12 pkt!
    expect(telemetry.domainPoints['domain:metallurgy']).toBe(12);

    let outSeq = 1;
    const synth = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry,
        consumedBooks: [starter],
        dayCreated: 2,
        nextBookId: () => `inst:book:out_${outSeq++}`,
      },
      registries,
      rng,
    );
    expect(synth.books.length).toBeGreaterThanOrEqual(2);
    expect(createEmptyResourceBag().dreamEssence).toBe(0);
  });
});
