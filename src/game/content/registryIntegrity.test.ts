import { describe, expect, it } from 'vitest';
import { createBookInstance } from '../core/books/bookFactory';
import { DREAM_ESSENCE_SCORE_RATE } from '../core/books/dreamScoring';
import { synthesizeBooksFromDream } from '../core/books/bookSynthesis';
import {
  autoStockShelves,
  buyFurniture,
  claimEmergencyBook,
  createInitialBookshopAndMeta,
  evaluateShelfBookPrice,
  purchaseMetaUpgrade,
  quickSellBook,
  simulateShopDay,
} from '../core/bookshop/bookshopEngine';
import { initArenaCombat, stepArenaCombat } from '../core/combat/combatEngine';
import { calculateEnemyCombatStats, createEnemyInstance } from '../core/combat/enemyFactory';
import { generateArena } from '../core/dream/arenaGenerator';
import { generateDreamMap } from '../core/dream/dreamMapGenerator';
import { createInitialDreamTelemetry, recordTelemetryEntries, syncTelemetrySnapshot } from '../core/dream/dreamTelemetry';
import { executeVendorOffer, openVendorCamp, selectVendor } from '../core/dream/vendorSystem';
import { createGridMap } from '../core/grid';
import { generateHeroCandidates } from '../core/hero/heroGenerator';
import { validateGameRegistries } from '../core/registry/validation';
import { SeededRng } from '../core/rng';
import type { ArenaNodeId, EntityInstanceId, MetaProgressionState } from '../core/shared/types';
import { createGameRegistries } from './index';

describe('Integralność rejestrów treści (Etapy 1–4 — komplet 19/19)', () => {
  it('rejestruje komplet 19 rejestrów MVP, zamraża je wszystkie i przechodzi validateGameRegistries()', () => {
    const registries = createGameRegistries();

    expect(registries.domains.isFrozen()).toBe(true);
    expect(registries.classes.isFrozen()).toBe(true);
    expect(registries.weapons.isFrozen()).toBe(true);
    expect(registries.armors.isFrozen()).toBe(true);
    expect(registries.shields.isFrozen()).toBe(true);
    expect(registries.items.isFrozen()).toBe(true);
    expect(registries.feats.isFrozen()).toBe(true);
    expect(registries.abilities.isFrozen()).toBe(true);
    expect(registries.statuses.isFrozen()).toBe(true);
    expect(registries.aiBehaviors.isFrozen()).toBe(true);
    expect(registries.enemies.isFrozen()).toBe(true);
    expect(registries.bosses.isFrozen()).toBe(true);
    expect(registries.interactables.isFrozen()).toBe(true);
    expect(registries.vendors.isFrozen()).toBe(true);
    expect(registries.shelves.isFrozen()).toBe(true);
    expect(registries.decorations.isFrozen()).toBe(true);
    expect(registries.upgrades.isFrozen()).toBe(true);
    expect(registries.customers.isFrozen()).toBe(true);
    expect(registries.shopEvents.isFrozen()).toBe(true);

    expect(registries.domains.size).toBe(6);
    expect(registries.classes.size).toBe(4);
    expect(registries.weapons.size).toBe(8);
    expect(registries.armors.size).toBe(4);
    expect(registries.shields.size).toBe(3);
    expect(registries.items.size).toBe(10);
    expect(registries.feats.size).toBe(11);
    expect(registries.abilities.size).toBe(11);
    expect(registries.statuses.size).toBe(8);
    expect(registries.aiBehaviors.size).toBe(6);
    expect(registries.enemies.size).toBe(8);
    expect(registries.bosses.size).toBe(3);
    expect(registries.interactables.size).toBe(6);
    expect(registries.vendors.size).toBe(3);
    expect(registries.shelves.size).toBe(6);
    expect(registries.decorations.size).toBe(6);
    expect(registries.upgrades.size).toBe(6);
    expect(registries.customers.size).toBe(5);
    expect(registries.shopEvents.size).toBe(5);

    expect(validateGameRegistries(registries)).toEqual([]);

    // K-14: Niezmiennik anty-arbitrażu dla każdego przedmiotu (tradeValue * 0.75 <= dreamScoreValue)
    for (const item of registries.items.getAll()) {
      expect(item.tradeValue * DREAM_ESSENCE_SCORE_RATE).toBeLessThanOrEqual(item.dreamScoreValue);
    }
  });

  it('łączy pełne rejestry treści z heroGenerator i bookSynthesis bez błędów', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(4242);

    const starterBook = createBookInstance(
      {
        id: 'inst:book:1',
        level: 4,
        traits: [
          { domainId: 'domain:arcana', level: 4 },
          { domainId: 'domain:alchemy', level: 2 },
        ],
        origin: { source: 'starter', dayCreated: 1 },
      },
      registries,
      rng,
    );

    const meta: MetaProgressionState = {
      maxDreamBookSlots: 3,
      heroCandidateCount: 4,
      rerollsPerDream: 2,
      startingHeroBonusLevels: 1,
      maxStorageBooks: 12,
      unlockedDomainIds: registries.domains.ids(),
      unlockedClassIds: registries.classes.ids(),
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 4,
    };

    let seq = 1;
    const candidates = generateHeroCandidates({
      consumedBooks: [starterBook],
      meta,
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}`,
      nextItemInstanceId: () => `inst:item:${seq++}`,
    });

    expect(candidates).toHaveLength(4);
    const chosenHero = candidates[0];
    expect(chosenHero).toBeDefined();
    expect(chosenHero?.abilityIds).toContain('ability:runic_ward');

    const synthesis = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry: {
          dreamSeed: 4242,
          consumedBookIds: [starterBook.id],
          consumedBookPowerTotal: starterBook.powerScore,
          consumedDomainWeights: { 'domain:arcana': 0.67, 'domain:alchemy': 0.33 },
          heroClassId: chosenHero?.classId ?? 'class:dream_arcanist',
          heroStartingLevel: chosenHero?.level ?? 1,
          heroEndingLevel: (chosenHero?.level ?? 1) + 2,
          arenasCleared: 5,
          totalArenas: 5,
          enemiesDefeated: 12,
          bossesDefeated: ['boss:archivist_wyrm'],
          turnsElapsed: 24,
          interactablesUsed: 4,
          vendorTradesCount: 2,
          domainPoints: { 'domain:arcana': 110, 'domain:alchemy': 65 },
          actionScoreTotal: 520,
          remainingResources: { items: {}, dreamEssence: 30 },
          actionLog: [],
        },
        consumedBooks: [starterBook],
        dayCreated: 2,
        nextBookId: () => `inst:book:out:${seq++}`,
      },
      registries,
      rng,
    );

    expect(synthesis.books.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...synthesis.books.map((b) => b.level))).toBeGreaterThanOrEqual(4);
  });

  it('uruchamia walkę integracyjną dla wszystkich 6 zachowań AI, kontry Runicznego Strażnika i 3 wielofazowych bossów', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(9090);

    const starterBook = createBookInstance(
      {
        id: 'inst:book:combat',
        level: 6,
        traits: [
          { domainId: 'domain:warfare', level: 5 },
          { domainId: 'domain:metallurgy', level: 4 },
        ],
        origin: { source: 'starter', dayCreated: 1 },
      },
      registries,
      rng,
    );
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 3,
      heroCandidateCount: 4,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 3,
      maxStorageBooks: 12,
      unlockedDomainIds: registries.domains.ids(),
      unlockedClassIds: registries.classes.ids(),
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 6,
    };

    let seq = 1;
    const hero = generateHeroCandidates({
      consumedBooks: [starterBook],
      meta,
      registries,
      rng,
      nextEntityId: () => `inst:entity:h:${seq++}` as EntityInstanceId,
      nextItemInstanceId: () => `inst:item:h:${seq++}`,
    })[0];
    expect(hero).toBeDefined();
    if (!hero) return;

    // 1. Test wszystkich 6 AI oraz kontrataku enemy:runic_sentinel
    const grid = createGridMap(10, 9, 'floor');
    const arenaInit = initArenaCombat({
      arenaNodeId: 'arena_all_ai' as ArenaNodeId,
      grid,
      hero: { ...hero, currentHp: 220, currentMana: 80 },
      heroStartPos: { x: 2, y: 4 },
      enemies: [
        { entityId: 'inst:entity:e1' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:spore_shambler', pos: { x: 4, y: 4 }, level: 1 },
        { entityId: 'inst:entity:e2' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:ash_archer', pos: { x: 7, y: 2 }, level: 1 },
        { entityId: 'inst:entity:e3' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:thorn_stalker', pos: { x: 6, y: 6 }, level: 1 },
        { entityId: 'inst:entity:e4' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:bog_herbalist', pos: { x: 8, y: 4 }, level: 1 },
        { entityId: 'inst:entity:e5' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:forge_pyromancer', pos: { x: 7, y: 7 }, level: 1 },
        {
          entityId: 'inst:entity:e6' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:runic_sentinel',
          pos: { x: 3, y: 4 },
          patrolWaypoints: [{ x: 3, y: 4 }, { x: 3, y: 6 }],
          level: 1,
        },
      ],
      interactables: [],
      exitPortalPos: { x: 9, y: 4 },
      registries,
      rng,
    });

    // Atak na przyległego Runicznego Strażnika uruchamia jego polimorficzny kontratak
    const hitSentinel = stepArenaCombat({
      arena: arenaInit.arena,
      hero: arenaInit.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'attack_weapon', slot: 0, targetPos: { x: 3, y: 4 } },
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    const sentinelAttackEvt = hitSentinel.events.find((e) => e.type === 'AttackResolved');
    if (sentinelAttackEvt?.type === 'AttackResolved' && sentinelAttackEvt.hit) {
      expect(
        hitSentinel.events.some(
          (e) => e.type === 'DamageDealt' && e.sourceId === 'enemy:runic_sentinel:counter',
        ),
      ).toBe(true);
    }

    // Koniec tury wykonuje plan AI dla każdego z 6 typów zachowań bez wyjątków
    const afterAiTurn = stepArenaCombat({
      arena: hitSentinel.arena,
      hero: hitSentinel.hero,
      resources: hitSentinel.resources,
      command: { type: 'end_turn' },
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterAiTurn.arena.turn).toBe(2);

    // 2. Test inicjalizacji i zmian fazy dla wszystkich 3 bossów MVP
    for (const bossId of registries.bosses.ids()) {
      const bossInit = initArenaCombat({
        arenaNodeId: `arena_${bossId}` as ArenaNodeId,
        grid: createGridMap(9, 9, 'floor'),
        hero: { ...hero, currentHp: 250, currentMana: 100 },
        heroStartPos: { x: 3, y: 4 },
        enemies: [
          {
            entityId: 'inst:entity:boss' as EntityInstanceId,
            definitionKind: 'boss',
            definitionId: bossId,
            pos: { x: 4, y: 4 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 8, y: 4 },
        registries,
        rng: new SeededRng(333),
      });

      const strongHit = stepArenaCombat({
        arena: bossInit.arena,
        hero: {
          ...bossInit.hero,
          baseStats: { ...bossInit.hero.baseStats, strength: 45 },
        },
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 0, targetPos: { x: 4, y: 4 } },
        registries,
        rng: new SeededRng(333),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const bossTurn = stepArenaCombat({
        arena: strongHit.arena,
        hero: strongHit.hero,
        resources: strongHit.resources,
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(333),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(bossTurn.arena.turn).toBe(2);
    }
  });

  it('przeprowadza pełny przepływ Etapu 3: mapa DAG -> arena BFS -> zbiór z featem -> obóz 3 vendorów NPC -> telemetria -> synteza książek', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(31415);

    const starterBook = createBookInstance(
      {
        id: 'inst:book:s3',
        level: 5,
        traits: [
          { domainId: 'domain:biology', level: 4 },
          { domainId: 'domain:metallurgy', level: 3 },
        ],
        origin: { source: 'starter', dayCreated: 1 },
      },
      registries,
      rng,
    );
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 3,
      heroCandidateCount: 4,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 2,
      maxStorageBooks: 12,
      unlockedDomainIds: registries.domains.ids(),
      unlockedClassIds: registries.classes.ids(),
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 5,
    };

    let seq = 1;
    const baseHero = generateHeroCandidates({
      consumedBooks: [starterBook],
      meta,
      registries,
      rng,
      nextEntityId: () => `inst:entity:h:${seq++}` as EntityInstanceId,
      nextItemInstanceId: () => `inst:item:h:${seq++}`,
    })[0]!;
    const herbalistHero = {
      ...baseHero,
      featIds: [...new Set([...baseHero.featIds, 'feat:herbalist_eye' as const])],
    };

    // 1. Generowanie mapy DAG i pierwszej areny
    const map = generateDreamMap({
      mapSeed: 31415,
      dreamDifficultyLevel: 2,
      preferredDomainWeights: { 'domain:biology': 3, 'domain:metallurgy': 2 },
      registries,
    });
    const firstArenaNode =
      Object.values(map.nodesById).find((n) => n.layer === 0 && n.type === 'resource_grove') ??
      map.nodesById[map.startNodeIds[0]!]!;

    const arenaSpec = generateArena({
      node: firstArenaNode,
      registries,
      nextEntityId: () => `inst:entity:m:${seq++}` as EntityInstanceId,
      nextInteractableId: () => `int:m:${seq++}`,
    });

    // 2. Zbiór obiektu (Kępa Ziół obok bohatera) z bonusem featu Oko Zielarza
    const combatInit = initArenaCombat({
      arenaNodeId: arenaSpec.arenaNodeId,
      grid: arenaSpec.grid,
      hero: herbalistHero,
      heroStartPos: arenaSpec.heroStartPos,
      enemies: arenaSpec.enemies,
      interactables: [
        ...arenaSpec.interactables,
        {
          instanceId: 'int:herb:adj',
          interactableId: 'interactable:herb_patch',
          pos: { x: arenaSpec.heroStartPos.x + 1, y: arenaSpec.heroStartPos.y },
          usesRemaining: 1,
          stateFlags: {},
        },
      ],
      exitPortalPos: arenaSpec.exitPortalPos,
      registries,
      rng,
      difficultyLevel: arenaSpec.difficultyLevel,
    });

    const harvestStep = stepArenaCombat({
      arena: combatInit.arena,
      hero: combatInit.hero,
      resources: {
        items: { 'item:iron_ore': 2, 'item:arcane_dust': 2, 'item:moon_herb': 2 },
        dreamEssence: 60,
      },
      command: { type: 'interact', interactableInstanceId: 'int:herb:adj' },
      registries,
      rng,
      nextEntityId: () => `inst:entity:c:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_c_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    // Oko Zielarza daje +1 zysk do Księżycowego Ziela i +3 pkt Biologii
    expect(harvestStep.resources.items['item:moon_herb']).toBeGreaterThanOrEqual(4);
    expect(harvestStep.telemetryEntries[0]?.domainAffinity['domain:biology']).toBe(15);

    // 3. Obóz 3 vendorów NPC: Kowal -> Mag -> Sklepikarz
    let telemetry = createInitialDreamTelemetry({
      dreamSeed: 31415,
      consumedBooks: [starterBook],
      hero: harvestStep.hero,
      totalArenas: Object.values(map.nodesById).filter((n) => n.type !== 'vendor_camp').length,
    });
    telemetry = recordTelemetryEntries(telemetry, harvestStep.telemetryEntries, registries);

    const camp = openVendorCamp({
      arenaNodeId: 'node_L3_0' as ArenaNodeId,
      vendorIds: ['vendor:blacksmith', 'vendor:mage', 'vendor:shopkeeper'],
      hero: harvestStep.hero,
      resources: harvestStep.resources,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng,
      nextUid: () => `uid_v_${seq++}`,
    });

    const trade1 = executeVendorOffer({
      vendorState: selectVendor(camp.vendorState, 'vendor:blacksmith'),
      offerId: 'blacksmith_upgrade_weapon',
      targetWeaponSlot: 0,
      hero: harvestStep.hero,
      resources: harvestStep.resources,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng,
      nextUid: () => `uid_v_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(trade1.hero.loadout.weapons[0]?.enhancementLevel).toBeGreaterThanOrEqual(1);

    const trade2 = executeVendorOffer({
      vendorState: selectVendor(trade1.vendorState, 'vendor:mage'),
      offerId: 'mage_enchant_weapon',
      targetWeaponSlot: 0,
      hero: trade1.hero,
      resources: trade1.resources,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng,
      nextUid: () => `uid_v_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(trade2.hero.loadout.weapons[0]?.bonusDomainId).toBe('domain:metallurgy');

    const trade3 = executeVendorOffer({
      vendorState: selectVendor(trade2.vendorState, 'vendor:shopkeeper'),
      offerId: 'shopkeeper_sell_item',
      hero: trade2.hero,
      resources: trade2.resources,
      difficultyLevel: 2,
      themeDomainId: 'domain:metallurgy',
      registries,
      rng,
      nextUid: () => `uid_v_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(trade3.vendorState.tradesExecuted).toBe(3);

    telemetry = recordTelemetryEntries(
      telemetry,
      [...trade1.telemetryEntries, ...trade2.telemetryEntries, ...trade3.telemetryEntries],
      registries,
    );
    telemetry = syncTelemetrySnapshot(telemetry, trade3.hero, trade3.resources, 4);

    const finalBooks = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry,
        consumedBooks: [starterBook],
        dayCreated: 2,
        nextBookId: () => `inst:book:out:${seq++}`,
      },
      registries,
      rng,
    );
    expect(finalBooks.books.length).toBeGreaterThanOrEqual(1);
    expect(telemetry.vendorTradesCount).toBe(3);
  });

  it('przeprowadza pełny przepływ Etapu 4 na prawdziwych rejestrach księgarni (autoStock, meble, dzień, upgrade, anty-softlock)', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(4444);
    let seq = 1;

    const init = createInitialBookshopAndMeta({
      registries,
      rng,
      nextUid: () => `inst:u:${seq++}`,
      nextBookId: () => `inst:book:${seq++}`,
    });

    // Wykładamy książki na startową półkę i kupujemy dekorację + ulepszenie Rytuału
    let shop = { ...init.bookshop, gold: 250 };
    shop = buyFurniture(shop, 'shelf', 'shelf:botanical_rack', { x: 4, y: 2 }, registries, () => `inst:u:${seq++}`);
    shop = buyFurniture(shop, 'decor', 'decor:warm_lantern', { x: 4, y: 3 }, registries, () => `inst:u:${seq++}`);
    shop = autoStockShelves(shop, init.booksById, registries);

    const dayRes = simulateShopDay({
      bookshop: shop,
      booksById: init.booksById,
      meta: init.meta,
      registries,
      rng,
      nextUid: () => `inst:day:${seq++}`,
    });
    expect(dayRes.bookshop.day).toBe(2);

    const upRes = purchaseMetaUpgrade(
      { ...dayRes.bookshop, gold: 200 },
      init.meta,
      'upgrade:dream_pillow',
      registries,
    );
    expect(upRes.meta.maxDreamBookSlots).toBe(3);

    // Wyprzedaż wszystkich pozostałych książek i odebranie broszury zapasowej
    let curShop = upRes.bookshop;
    let curBooks = { ...dayRes.booksById };
    for (const bookId of Object.keys(curBooks)) {
      const sold = quickSellBook(curShop, curBooks, bookId);
      curShop = sold.bookshop;
      curBooks = sold.booksById;
    }
    const emergency = claimEmergencyBook(
      curShop,
      curBooks,
      upRes.meta,
      registries,
      rng,
      () => `inst:book:emg_${seq++}`,
    );
    expect(Object.keys(emergency.booksById)).toHaveLength(1);
    expect(emergency.bookshop.storageBookIds).toHaveLength(1);
  });

  it('wycenia zwykłą książkę (primaryDomainId: null) na wszystkich prawdziwych półkach, dekoracjach, wydarzeniach i u wszystkich klientów bez błędów', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(6565);
    let seq = 1;

    const init = createInitialBookshopAndMeta({
      registries,
      rng,
      nextUid: () => `inst:u:${seq++}`,
      nextBookId: () => `inst:book:${seq++}`,
    });

    const plainLow = createBookInstance(
      {
        id: 'inst:book:plain_low',
        level: 3,
        traits: [],
        origin: { source: 'dream', dayCreated: 2 },
      },
      registries,
      rng,
    );
    const plainHigh = createBookInstance(
      {
        id: 'inst:book:plain_high',
        level: 7,
        traits: [],
        origin: { source: 'dream', dayCreated: 3 },
      },
      registries,
      rng,
    );
    const specialHigh = createBookInstance(
      {
        id: 'inst:book:special_high',
        level: 7,
        traits: [{ domainId: 'domain:arcana', level: 6 }],
        origin: { source: 'dream', dayCreated: 3 },
      },
      registries,
      rng,
    );

    expect(plainLow.primaryDomainId).toBeNull();
    expect(plainLow.traits).toEqual([]);

    // Wszystkie półki (w tym oak_general i royal_showcase)
    for (const shelfDef of registries.shelves.getAll()) {
      const shelfInst = {
        instanceId: `s:${shelfDef.id}`,
        shelfId: shelfDef.id,
        gridPos: { x: 2, y: 2 },
        slotBookIds: new Array<string | null>(shelfDef.slotCapacity).fill(null),
      };
      const shopForShelf = {
        ...init.bookshop,
        shelves: [shelfInst],
      };

      const bLow = evaluateShelfBookPrice(plainLow, shelfInst, shopForShelf, registries);
      const bHigh = evaluateShelfBookPrice(plainHigh, shelfInst, shopForShelf, registries);
      expect(bLow.finalAskingPrice).toBeGreaterThan(0);
      expect(bHigh.finalAskingPrice).toBeGreaterThan(0);

      shelfDef.onBookSold?.({ book: plainLow, shelf: shelfInst, goldEarned: bLow.finalAskingPrice });
      shelfDef.onBookSold?.({ book: plainHigh, shelf: shelfInst, goldEarned: bHigh.finalAskingPrice });
    }

    const oakDef = registries.shelves.get('shelf:oak_general');
    const oakDummy = {
      instanceId: 's:oak',
      shelfId: oakDef.id,
      gridPos: { x: 2, y: 1 },
      slotBookIds: [null, null, null, null],
    };
    const oakPlain = oakDef.evaluateBookPlacement({
      book: plainLow,
      shelf: oakDummy,
      bookshop: init.bookshop,
      registries,
    });
    expect(oakPlain.demandBonus).toBe(0.06);
    expect(oakPlain.appliedSynergies.length).toBe(1);

    const royalDef = registries.shelves.get('shelf:royal_showcase');
    const royalDummy = {
      instanceId: 's:royal',
      shelfId: royalDef.id,
      gridPos: { x: 3, y: 1 },
      slotBookIds: [null, null],
    };
    const royalPlainHigh = royalDef.evaluateBookPlacement({
      book: plainHigh,
      shelf: royalDummy,
      bookshop: init.bookshop,
      registries,
    });
    const royalSpecialHigh = royalDef.evaluateBookPlacement({
      book: specialHigh,
      shelf: royalDummy,
      bookshop: init.bookshop,
      registries,
    });
    expect(royalPlainHigh.priceMultiplier).toBe(1.35);
    expect(royalSpecialHigh.priceMultiplier).toBe(1.45);
    expect(royalDef.onBookSold?.({ book: plainHigh, shelf: royalDummy, goldEarned: 100 })?.bonusReputation).toBe(3);
    expect(royalDef.onBookSold?.({ book: specialHigh, shelf: royalDummy, goldEarned: 100 })?.bonusReputation).toBe(5);

    // Wszystkie dekoracje oraz wydarzenia dnia
    for (const decorDef of registries.decorations.getAll()) {
      const decorInst = {
        instanceId: `d:${decorDef.id}`,
        decorationId: decorDef.id,
        gridPos: { x: 2, y: 3 },
      };
      decorDef.computeShelfAura?.({
        decoration: decorInst,
        shelf: oakDummy,
        book: plainLow,
        distance: 1,
      });
    }
    for (const evDef of registries.shopEvents.getAll()) {
      const mod = evDef.modifyPricing?.({ book: plainLow, bookshop: init.bookshop });
      if (mod) {
        expect(mod.priceMultiplier).toBeGreaterThan(0);
      }
    }

    // Wszyscy klienci: oferty zwykłej książki oraz generacja zleceń (ogólnych vs domenowych)
    for (const custDef of registries.customers.getAll()) {
      const profile = custDef.rollVisitProfile({
        rng,
        bookshop: init.bookshop,
        meta: init.meta,
        budgetMultiplierBonus: 0,
        patienceBonus: 0,
      });
      const visit = { visitId: `v:${custDef.id}`, ...profile, targetBookId: null };
      const breakdown = evaluateShelfBookPrice(plainLow, oakDummy, init.bookshop, registries);
      const offer = custDef.evaluateBookOffer({
        visit,
        book: plainLow,
        shelf: oakDummy,
        shelfDef: oakDef,
        priceBreakdown: breakdown,
        bookshop: init.bookshop,
      });
      expect(offer.bonusReputation).toBe(0);

      const comm = custDef.generateCommission?.({
        rng,
        bookshop: init.bookshop,
        meta: init.meta,
      });
      if (custDef.id === 'customer:curious_reader') {
        expect(comm?.requiredDomainId).toBeNull();
        expect(comm?.minTraitLevel).toBe(0);
        expect(comm?.durationDays).toBe(3);
      } else if (comm) {
        expect(comm.requiredDomainId).not.toBeNull();
        expect(comm.durationDays).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('wszyscy 8 wrogowie i 3 bossowie mają niepusty weaponLabel, visual.character oraz 11/11 unikalnych archetypów broni i sygnatur wizualnych', () => {
    const registries = createGameRegistries();
    const enemies = registries.enemies.getAll();
    const bosses = registries.bosses.getAll();
    expect(enemies).toHaveLength(8);
    expect(bosses).toHaveLength(3);

    const allCombatants = [...enemies, ...bosses];
    const weaponArchetypes = new Set<string>();
    const visualSignatures = new Set<string>();

    for (const def of allCombatants) {
      expect(def.weaponLabel.trim().length).toBeGreaterThan(0);
      expect(def.visual?.character).toBeDefined();
      const charSpec = def.visual!.character!;
      weaponArchetypes.add(charSpec.weaponArchetype);
      visualSignatures.add(
        `${charSpec.bodyStyle}|${charSpec.headgear}|${charSpec.weaponArchetype}|${def.visual!.primaryColor}`,
      );
    }

    expect(weaponArchetypes.size).toBe(11);
    expect(visualSignatures.size).toBe(11);

    const sampleEnemy = enemies[0]!;
    const sampleBoss = bosses[0]!;
    expect(() => ({ ...sampleEnemy, weaponLabel: '   ' }).validateReferences?.(registries)).toThrow();
    expect(() =>
      ({ ...sampleEnemy, visual: { shape: 'square', primaryColor: 0x000000 } }).validateReferences?.(registries),
    ).toThrow();
    expect(() => ({ ...sampleBoss, weaponLabel: '' }).validateReferences?.(registries)).toThrow();
    expect(() =>
      ({ ...sampleBoss, visual: { shape: 'boss', primaryColor: 0x000000 } }).validateReferences?.(registries),
    ).toThrow();
  });

  it('weryfikuje ekonomię AP/MP nowej treści: 6 zachowań AI, fazy 1 i 2 wszystkich 3 bossów, 2 AP wrogów bazowych i ograniczenie Tancerza Ostrzy', () => {
    const registries = createGameRegistries();
    const rng = new SeededRng(20260);
    let seq = 1;

    // 1. Bazowi szybcy wrogowie mają 2 AP na 1. poziomie, a bossowie Thorn Matriarch / Archivist Wyrm mają 3 AP
    expect(registries.enemies.get('enemy:thorn_stalker').baseStats.reflex).toBe(9);
    expect(registries.enemies.get('enemy:rust_hound').baseStats.reflex).toBe(9);
    expect(registries.enemies.get('enemy:ash_archer').baseStats.reflex).toBe(9);

    for (const eId of ['enemy:thorn_stalker', 'enemy:rust_hound', 'enemy:ash_archer'] as const) {
      const inst = createEnemyInstance(
        { entityId: `inst:entity:chk_${eId}` as EntityInstanceId, definitionKind: 'enemy', definitionId: eId, pos: { x: 1, y: 1 }, level: 1 },
        registries,
        1,
      );
      expect(calculateEnemyCombatStats(inst, registries).derived.actionPointsPerTurn).toBe(2);
    }

    for (const bId of ['boss:thorn_matriarch', 'boss:archivist_wyrm'] as const) {
      const inst = createEnemyInstance(
        { entityId: `inst:entity:chk_${bId}` as EntityInstanceId, definitionKind: 'boss', definitionId: bId, pos: { x: 1, y: 1 }, level: 1 },
        registries,
        1,
      );
      expect(calculateEnemyCombatStats(inst, registries).derived.actionPointsPerTurn).toBe(3);
    }

    // 2. Klasa blade_dancer + feat weapon_mastery_flow + armor forest_leather w prawdziwych rejestrach
    const starterBook = createBookInstance(
      {
        id: 'inst:book:bd',
        level: 4,
        traits: [{ domainId: 'domain:warfare', level: 4 }],
        origin: { source: 'starter', dayCreated: 1 },
      },
      registries,
      rng,
    );
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 2,
      heroCandidateCount: 4,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 1,
      maxStorageBooks: 12,
      unlockedDomainIds: registries.domains.ids(),
      unlockedClassIds: ['class:blade_dancer'],
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 4,
    };
    const bdHero = generateHeroCandidates({
      consumedBooks: [starterBook],
      meta,
      registries,
      rng,
      nextEntityId: () => `inst:entity:bd:${seq++}` as EntityInstanceId,
      nextItemInstanceId: () => `inst:item:bd:${seq++}`,
    })[0]!;

    const bdPrepared = {
      ...bdHero,
      currentHp: 300,
      currentMana: 100,
      featIds: [...new Set([...bdHero.featIds, 'feat:weapon_mastery_flow' as const])],
      loadout: {
        ...bdHero.loadout,
        weapons: [
          { instanceId: 'w_0', weaponId: 'weapon:iron_sword' as const, enhancementLevel: 0 },
          { instanceId: 'w_1', weaponId: 'weapon:yew_longbow' as const, enhancementLevel: 0 },
          { instanceId: 'w_2', weaponId: 'weapon:shadow_dagger' as const, enhancementLevel: 0 },
        ] as const,
        activeWeaponSlot: 0 as const,
        armor: { instanceId: 'a_fl', armorId: 'armor:forest_leather' as const, enhancementLevel: 0 },
      },
    };

    const bdInit = initArenaCombat({
      arenaNodeId: 'arena_bd' as ArenaNodeId,
      grid: createGridMap(10, 9, 'floor'),
      hero: bdPrepared,
      heroStartPos: { x: 2, y: 4 },
      enemies: [
        { entityId: 'inst:entity:ai1' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:thorn_stalker', pos: { x: 6, y: 4 }, level: 1 },
        { entityId: 'inst:entity:ai2' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:ash_archer', pos: { x: 8, y: 2 }, level: 1 },
        { entityId: 'inst:entity:ai3' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:spore_shambler', pos: { x: 5, y: 4 }, level: 1 },
        { entityId: 'inst:entity:ai4' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:bog_herbalist', pos: { x: 7, y: 5 }, level: 1 },
        { entityId: 'inst:entity:ai5' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:forge_pyromancer', pos: { x: 7, y: 7 }, level: 1 },
        { entityId: 'inst:entity:ai6' as EntityInstanceId, definitionKind: 'enemy', definitionId: 'enemy:runic_sentinel', pos: { x: 4, y: 6 }, level: 1, patrolWaypoints: [{ x: 4, y: 6 }, { x: 4, y: 7 }] },
      ],
      interactables: [],
      exitPortalPos: { x: 9, y: 4 },
      registries,
      rng,
    });

    // Tura 1: forest_leather daje +1 banku MP
    expect(bdInit.arena.heroRemainingMp).toBe(1);
    const sw1 = stepArenaCombat({
      arena: bdInit.arena,
      hero: bdInit.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'switch_weapon', slot: 1 },
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(sw1.arena.heroRemainingMp).toBe(2); // Pierwsza zmiana daje +1

    const sw2 = stepArenaCombat({
      arena: sw1.arena,
      hero: sw1.hero,
      resources: sw1.resources,
      command: { type: 'switch_weapon', slot: 2 },
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(sw2.arena.heroRemainingMp).toBe(2); // Druga zmiana nie daje ponownego +1 MP!

    const afterAllAi = stepArenaCombat({
      arena: sw2.arena,
      hero: sw2.hero,
      resources: sw2.resources,
      command: { type: 'end_turn' },
      registries,
      rng,
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterAllAi.arena.turn).toBe(2);
    expect(afterAllAi.arena.enemies.every((e) => e.intent === null)).toBe(true);

    // 3. Wszyscy 3 bossowie przechodzą przez Fazę 1 oraz Fazę 2 i wykonują legalne tury AI
    for (const bossId of registries.bosses.ids()) {
      const bossInit = initArenaCombat({
        arenaNodeId: `arena_p2_${bossId}` as ArenaNodeId,
        grid: createGridMap(9, 9, 'floor'),
        hero: { ...bdPrepared, currentHp: 400, currentMana: 100 },
        heroStartPos: { x: 2, y: 4 },
        enemies: [
          {
            entityId: 'inst:entity:boss_p' as EntityInstanceId,
            definitionKind: 'boss',
            definitionId: bossId,
            pos: { x: 4, y: 4 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 8, y: 4 },
        registries,
        rng: new SeededRng(777),
      });

      // Zbijamy HP bossa <= 60% (Faza 1), wykonujemy turę bossa, następnie <= 25% (Faza 2) i wykonujemy turę bossa
      const bossMaxHp = bossInit.arena.enemies[0]!.maxHp;
      const arenaPhase1Ready = {
        ...bossInit.arena,
        enemies: bossInit.arena.enemies.map((e) => ({
          ...e,
          currentHp: Math.max(1, Math.floor(bossMaxHp * 0.6)),
        })),
      };
      // Wywołaj zmianę fazy przez lekki atak (lub ustaw hp i zadaj 1 cios w Fazę 1)
      const hitP1 = stepArenaCombat({
        arena: arenaPhase1Ready,
        hero: {
          ...bossInit.hero,
          loadout: { ...bossInit.hero.loadout, activeWeaponSlot: 1 },
        },
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 1, targetPos: { x: 4, y: 4 } },
        registries,
        rng: new SeededRng(778),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const bossAfterP1Turn = stepArenaCombat({
        arena: hitP1.arena,
        hero: hitP1.hero,
        resources: hitP1.resources,
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(779),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const bossEntityP1 = bossAfterP1Turn.arena.enemies.find((e) => e.definitionKind === 'boss');
      expect(bossEntityP1?.currentBossPhaseIndex).toBeGreaterThanOrEqual(1);
      expect(bossAfterP1Turn.arena.enemies.every((e) => e.intent === null)).toBe(true);

      // Teraz Faza 2 (<= 30% HP): ustawiamy ~33% HP przed ciosem, żeby atak przełączył bossa w Fazę 2 bez zabicia go
      const bossCurrentPos = bossEntityP1!.pos;
      const distToBoss =
        Math.abs(bossAfterP1Turn.arena.heroPos.x - bossCurrentPos.x) +
        Math.abs(bossAfterP1Turn.arena.heroPos.y - bossCurrentPos.y);
      const attackSlotP2 = distToBoss <= 1 ? (0 as const) : (1 as const);

      const arenaPhase2Ready = {
        ...bossAfterP1Turn.arena,
        enemies: bossAfterP1Turn.arena.enemies.map((e) =>
          e.definitionKind === 'boss'
            ? { ...e, currentHp: Math.max(25, Math.floor(bossMaxHp * 0.31)) }
            : e,
        ),
      };
      const hitP2 = stepArenaCombat({
        arena: arenaPhase2Ready,
        hero: bossAfterP1Turn.hero,
        resources: bossAfterP1Turn.resources,
        command: { type: 'attack_weapon', slot: attackSlotP2, targetPos: bossCurrentPos },
        registries,
        rng: new SeededRng(780),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(hitP2.arena.activePhase).toBe('player_turn');
      const bossAfterP2Turn = stepArenaCombat({
        arena: hitP2.arena,
        hero: hitP2.hero,
        resources: hitP2.resources,
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(781),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const bossEntityP2 = bossAfterP2Turn.arena.enemies.find((e) => e.definitionKind === 'boss');
      expect(bossEntityP2).toBeDefined();
      expect(bossEntityP2?.currentBossPhaseIndex).toBe(2);
      expect(bossAfterP2Turn.arena.enemies.every((e) => e.intent === null)).toBe(true);
    }
  });
});
