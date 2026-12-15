import { describe, expect, it } from 'vitest';
import { createGridMap, setTile, type GridPos } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import type {
  AbilityDefinition,
  AiBehaviorDefinition,
  ArmorDefinition,
  BossDefinition,
  EnemyDefinition,
  FeatDefinition,
  HeroClassDefinition,
  InteractableDefinition,
  ShieldDefinition,
  StatusDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import { InvalidActionError } from '../shared/errors';
import type { ArenaNodeId, EntityInstanceId, HeroState } from '../shared/types';
import { initArenaCombat, stepArenaCombat } from './combatEngine';

function createMockCombatRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const warClass: HeroClassDefinition = {
    id: 'class:mock_warrior',
    name: 'Testowy Wojownik',
    description: 'Klasa testowa',
    iconKey: 'cls_w',
    startingStats: { speed: 9, reflex: 11, strength: 10, agility: 8, intelligence: 6 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
    affinityDomains: [],
    preferredWeaponTags: ['melee'],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Hart Ducha',
    passiveDescription: 'Brak dodatkowego efektu.',
  };
  regs.classes.register(warClass);

  const sword1Ap: WeaponDefinition = {
    id: 'weapon:sword_1ap',
    name: 'Krótki Miecz',
    description: 'Broń 1 AP',
    attackCategory: 'melee',
    damageType: 'physical',
    handedness: 'one_handed',
    apCost: 1,
    manaCost: 0,
    baseDamageMin: 8,
    baseDamageMax: 8,
    scaling: { strength: 0.5 },
    minRange: 1,
    maxRange: 1,
    requiresLineOfSight: false,
    bypassCoverCheck: true,
    rangeFalloffPerTile: 0,
    enhancementScaling: 2,
    tier: 1,
    minHeroLevel: 1,
    iconKey: 'w_sw',
    tags: ['melee'],
  };

  const axe2Ap: WeaponDefinition = {
    id: 'weapon:axe_2ap',
    name: 'Ciężki Topór',
    description: 'Broń 2 AP',
    attackCategory: 'melee',
    damageType: 'physical',
    handedness: 'two_handed',
    apCost: 2,
    manaCost: 0,
    baseDamageMin: 18,
    baseDamageMax: 18,
    scaling: { strength: 1.0 },
    minRange: 1,
    maxRange: 1,
    requiresLineOfSight: false,
    bypassCoverCheck: true,
    rangeFalloffPerTile: 0,
    enhancementScaling: 3,
    tier: 1,
    minHeroLevel: 1,
    iconKey: 'w_ax',
    tags: ['melee'],
  };

  const bow1Ap: WeaponDefinition = {
    id: 'weapon:bow_1ap',
    name: 'Łuk Testowy',
    description: 'Broń dystansowa 1 AP',
    attackCategory: 'ranged',
    damageType: 'piercing',
    handedness: 'two_handed',
    apCost: 1,
    manaCost: 0,
    baseDamageMin: 7,
    baseDamageMax: 7,
    scaling: { agility: 0.5 },
    minRange: 2,
    maxRange: 5,
    requiresLineOfSight: true,
    baseAccuracy: 0.95,
    optimalRange: 3,
    rangeFalloffPerTile: 0.05,
    enhancementScaling: 2,
    tier: 1,
    minHeroLevel: 1,
    iconKey: 'w_bw',
    tags: ['ranged'],
  };
  regs.weapons.registerMany([sword1Ap, axe2Ap, bow1Ap]);

  const poisonStatus: StatusDefinition = {
    id: 'status:poisoned',
    name: 'Zatrucie',
    description: 'DoT',
    iconKey: 'st_psn',
    color: '#22c55e',
    polarity: 'debuff',
    stackPolicy: 'stack_intensity',
    maxStacks: 3,
    tickTiming: 'turn_start',
    decrementTiming: 'turn_end',
    persistsBetweenArenas: false,
    onTick: (ctx) => [
      {
        type: 'deal_damage',
        targetEntityId: ctx.actor.entityId,
        amount: 2,
        damageType: 'true',
        sourceId: 'status:poisoned',
        ignoreArmor: true,
      },
    ],
  };

  const persistentBless: StatusDefinition = {
    id: 'status:persistent_blessing',
    name: 'Trwałe Błogosławieństwo',
    description: 'Przechodzi między arenami',
    iconKey: 'st_prs',
    color: '#facc15',
    polarity: 'buff',
    stackPolicy: 'refresh',
    maxStacks: 1,
    tickTiming: 'none',
    decrementTiming: 'turn_end',
    persistsBetweenArenas: true,
    staticModifiers: [{ sourceId: 'status:persistent_blessing', target: 'armorRating', op: 'flat', value: 2 }],
  };
  regs.statuses.registerMany([poisonStatus, persistentBless]);

  const chargerAi: AiBehaviorDefinition = {
    id: 'ai:mock_charger',
    name: 'Mock Charger',
    description: 'Podchodzi i atakuje',
    defaultParams: {},
    decideTurn(ctx) {
      const dist = Math.abs(ctx.self.pos.x - ctx.heroPos.x) + Math.abs(ctx.self.pos.y - ctx.heroPos.y);
      if (dist <= 1) {
        return {
          steps: [{ kind: 'basic_attack', targetPos: ctx.heroPos }],
          updatedMemory: ctx.self.aiMemory,
          nextIntent: null,
        };
      }
      const step = ctx.findApproachStep(ctx.heroPos, 3);
      return {
        steps: step ? [{ kind: 'move_to', targetPos: step }] : [{ kind: 'wait' }],
        updatedMemory: ctx.self.aiMemory,
        nextIntent: null,
      };
    },
  };

  const telegraphAi: AiBehaviorDefinition = {
    id: 'ai:mock_telegrapher',
    name: 'Mock Telegrapher',
    description: 'Tworzy strefę telegrafu na graczu',
    defaultParams: {},
    decideTurn(ctx) {
      const tiles: GridPos[] = [
        ctx.heroPos,
        { x: Math.max(0, ctx.heroPos.x - 1), y: ctx.heroPos.y },
      ];
      return {
        steps: [
          {
            kind: 'create_telegraph',
            delayTurns: 1,
            spec: {
              label: 'Testowy Telegraf',
              tiles,
              damageMin: 12,
              damageMax: 12,
              damageType: 'fire',
            },
          },
        ],
        updatedMemory: ctx.self.aiMemory,
        nextIntent: null,
      };
    },
  };
  regs.aiBehaviors.registerMany([chargerAi, telegraphAi]);

  const gruntDef: EnemyDefinition = {
    id: 'enemy:mock_grunt',
    name: 'Mock Grunt',
    description: 'Zwykły testowy wróg',
    textureKey: 'en_grunt',
    weaponLabel: 'Pałka Testowa',
    baseStats: { speed: 6, reflex: 6, strength: 6, agility: 4, intelligence: 4 },
    baseHp: 12,
    baseArmor: 0,
    baseEvasion: 0,
    attackCategory: 'melee',
    damageType: 'physical',
    attackRange: 1,
    requiresLos: false,
    bypassCoverCheck: true,
    damageMin: 4,
    damageMax: 4,
    aiBehaviorId: 'ai:mock_charger',
    abilityIds: [],
    xpReward: 45,
    scoreValue: 20,
    domainAffinities: [],
    domainAffinity: {},
    threatCost: 1,
    minDifficulty: 1,
    lootTable: [],
    essenceMin: 5,
    essenceMax: 5,
  };

  const teleEnemyDef: EnemyDefinition = {
    ...gruntDef,
    id: 'enemy:mock_caster',
    name: 'Mock Caster',
    baseHp: 25,
    aiBehaviorId: 'ai:mock_telegrapher',
  };
  regs.enemies.registerMany([gruntDef, teleEnemyDef]);

  const mockBoss: BossDefinition = {
    ...gruntDef,
    id: 'boss:mock_guardian',
    name: 'Mock Boss',
    baseHp: 40,
    xpReward: 100,
    scoreValue: 80,
    clearsMinionsOnDeath: true,
    guaranteedDomainPoints: {},
    guaranteedLoot: [],
    bossScoreValue: 150,
    phases: [
      {
        phaseIndex: 0,
        title: 'Faza 0',
        trigger: () => true,
        aiBehaviorId: 'ai:mock_charger',
        onPhaseEnter: () => ({ narrativeLog: 'Boss pojawia się.' }),
      },
      {
        phaseIndex: 1,
        title: 'Faza 1',
        trigger: (c) => c.hpRatio <= 0.7,
        aiBehaviorId: 'ai:mock_telegrapher',
        onPhaseEnter: (c) => ({
          summonedEnemies: [{ enemyId: 'enemy:mock_grunt', pos: { x: c.boss.pos.x, y: c.boss.pos.y + 1 } }],
          mutatedTiles: [{ pos: { x: 1, y: 1 }, newTile: 'hazard' }],
          narrativeLog: 'Boss przechodzi w Fazę 1 i wzywa posiłki!',
        }),
      },
    ],
  };
  regs.bosses.register(mockBoss);

  const treeDef: InteractableDefinition = {
    id: 'interactable:mock_tree',
    name: 'Testowe Drzewo',
    description: 'Blokuje LOS i daje drewno po ścięciu',
    textureKey: 'int_tree',
    apCost: 1,
    maxUses: 1,
    blocksMovement: true,
    coverLevel: 'full',
    removeOnDeplete: true,
    interactionRange: 1,
    spawnWeight: 1,
    domainAffinities: [],
    domainRewards: {},
    scoreValue: 10,
    canInteract: (ctx) => ({
      allowed: ctx.interactable.usesRemaining > 0,
      effectiveApCost: ctx.isArenaCleared ? 0 : 1,
    }),
    executeInteract: (ctx) => ({
      updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
      removeFromArena: true,
      itemsGained: [{ itemId: 'item:wood' as HeroState['loadout'] extends never ? never : 'item:wood', quantity: 2 }],
      dreamEssenceGained: 3,
      domainRewards: {},
      scoreValue: 10,
      logMessage: 'Ścięto drzewo.',
    }),
  };
  regs.interactables.register(treeDef);

  return freezeGameRegistries(regs);
}

function createTestHero(): HeroState {
  return {
    entityId: 'inst:entity:hero' as EntityInstanceId,
    name: 'Bohater Testowy',
    classId: 'class:mock_warrior',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 9, reflex: 11, strength: 10, agility: 8, intelligence: 6 },
    domainLevels: {},
    currentHp: 80,
    currentMana: 28,
    loadout: {
      weapons: [
        { instanceId: 'inst:item:1', weaponId: 'weapon:sword_1ap', enhancementLevel: 0 },
        { instanceId: 'inst:item:2', weaponId: 'weapon:axe_2ap', enhancementLevel: 0 },
        { instanceId: 'inst:item:3', weaponId: 'weapon:bow_1ap', enhancementLevel: 0 },
      ],
      activeWeaponSlot: 0,
      armor: null,
      shield: null,
    },
    featIds: [],
    abilityIds: [],
    abilityCooldowns: { 'ability:whirlwind': 2 },
    statuses: [
      { statusId: 'status:poisoned', remainingTurns: 2, stacks: 1 },
      { statusId: 'status:persistent_blessing', remainingTurns: 99, stacks: 1 },
    ],
  };
}

describe('Silnik walki (core/combat)', () => {
  it('przełączanie między 3 broniami kosztuje 0 AP za pierwszym razem i 1 AP za drugim', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(7, 7, 'floor');
    const hero = { ...createTestHero(), statuses: [] };
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_1' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 1, y: 3 },
      enemies: [
        {
          entityId: 'inst:entity:e1' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:mock_grunt',
          pos: { x: 2, y: 3 },
        },
      ],
      interactables: [],
      exitPortalPos: { x: 6, y: 3 },
      registries,
      rng: new SeededRng(100),
    });

    // Reflex 11 daje 3 AP bazowe
    expect(init.arena.heroRemainingAp).toBe(3);

    const step1 = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'switch_weapon', slot: 1 },
      registries,
      rng: new SeededRng(101),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(step1.arena.heroRemainingAp).toBe(3); // 0 AP za pierwsze przełączenie
    expect(step1.hero.loadout.activeWeaponSlot).toBe(1);
    expect(step1.arena.weaponSwitchedThisTurn).toBe(true);

    // Drugie przełączenie w tej samej turze kosztuje 1 AP
    const step2 = stepArenaCombat({
      arena: step1.arena,
      hero: step1.hero,
      resources: step1.resources,
      command: { type: 'switch_weapon', slot: 0 },
      registries,
      rng: new SeededRng(102),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(step2.arena.heroRemainingAp).toBe(2);

    // Atak aktywnym krótkim mieczem (1 AP) zadaje obrażenia i zostawia 1 AP
    const step3 = stepArenaCombat({
      arena: step2.arena,
      hero: step2.hero,
      resources: step2.resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: { x: 2, y: 3 } },
      registries,
      rng: new SeededRng(103),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(step3.arena.heroRemainingAp).toBe(1);
    expect(step3.arena.enemies).toHaveLength(0);
    expect(step3.arena.activePhase).toBe('arena_cleared');
  });

  it('odrzuca kombinację switch (1 AP) + atak 2 AP gdy brakuje AP i pozwala na atak 1 AP', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(7, 7, 'floor');
    const hero = { ...createTestHero(), statuses: [] };
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_ap' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 1, y: 3 },
      enemies: [
        {
          entityId: 'inst:entity:e1' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:mock_grunt',
          pos: { x: 2, y: 3 },
        },
      ],
      interactables: [],
      exitPortalPos: { x: 6, y: 3 },
      registries,
      rng: new SeededRng(200),
    });

    const s1 = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'switch_weapon', slot: 2 },
      registries,
      rng: new SeededRng(200),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    const s2 = stepArenaCombat({
      arena: s1.arena,
      hero: s1.hero,
      resources: s1.resources,
      command: { type: 'switch_weapon', slot: 0 },
      registries,
      rng: new SeededRng(200),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    expect(s2.arena.heroRemainingAp).toBe(2);
    expect(() =>
      stepArenaCombat({
        arena: s2.arena,
        hero: s2.hero,
        resources: s2.resources,
        command: { type: 'attack_weapon', slot: 1, targetPos: { x: 2, y: 3 } },
        registries,
        rng: new SeededRng(200),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      }),
    ).toThrow();

    const s3 = stepArenaCombat({
      arena: s2.arena,
      hero: s2.hero,
      resources: s2.resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: { x: 2, y: 3 } },
      registries,
      rng: new SeededRng(200),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(s3.arena.enemies).toHaveLength(0);
    expect(s3.arena.activePhase).toBe('arena_cleared');
    expect(s3.xpGained).toBe(45);
    expect(s3.hero.level).toBe(2); // 45 XP >= 40 XP do awansu
  });

  it('4-ray Cover/LOS blokuje strzał przez ścianę/drzewo i odblokowuje go po ścięciu drzewa; na czystej arenie interact kosztuje 0 AP', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(8, 5, 'floor');
    setTile(grid, 3, 1, 'wall');
    setTile(grid, 3, 3, 'wall');
    // Jedyna droga między (1,2) a (5,2) to (3,2), na którym stoi drzewo (pełna osłona)!

    const hero = {
      ...createTestHero(),
      statuses: [],
      loadout: { ...createTestHero().loadout, activeWeaponSlot: 2 as const },
    };
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_cover' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 2, y: 2 },
      enemies: [
        {
          entityId: 'inst:entity:e1' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:mock_grunt',
          pos: { x: 5, y: 2 },
        },
      ],
      interactables: [
        {
          instanceId: 'int:tree:1',
          interactableId: 'interactable:mock_tree',
          pos: { x: 3, y: 2 },
          usesRemaining: 1,
          stateFlags: {},
        },
      ],
      exitPortalPos: { x: 7, y: 2 },
      registries,
      rng: new SeededRng(300),
    });

    // Strzał łukiem przez drzewo na (3,2) musi zostać zablokowany przez 4-ray LOS
    expect(() =>
      stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 2, targetPos: { x: 5, y: 2 } },
        registries,
        rng: new SeededRng(300),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      }),
    ).toThrow();

    // Ścięcie drzewa obok bohatera kosztuje 1 AP i odsłania linię strzału
    const afterChop = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'interact', interactableInstanceId: 'int:tree:1' },
      registries,
      rng: new SeededRng(300),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterChop.arena.heroRemainingAp).toBe(2);
    expect(afterChop.arena.interactables).toHaveLength(0);
    expect(afterChop.resources.dreamEssence).toBe(3);

    // Teraz strzał na (5,2) przechodzi czysto!
    const afterShot = stepArenaCombat({
      arena: afterChop.arena,
      hero: afterChop.hero,
      resources: afterChop.resources,
      command: { type: 'attack_weapon', slot: 2, targetPos: { x: 5, y: 2 } },
      registries,
      rng: new SeededRng(300),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    const atkEvent = afterShot.events.find((e) => e.type === 'AttackResolved');
    expect(atkEvent?.type === 'AttackResolved' && atkEvent.hit).toBe(true);
    expect(atkEvent?.type === 'AttackResolved' && atkEvent.effectiveCover).toBe('none');
  });

  it('detonuje strefę telegrafowaną gdy gracz nie ucieknie oraz omija obrażenia po uniku', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(7, 7, 'floor');
    const hero = { ...createTestHero(), statuses: [], currentHp: 80 };
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_tele' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 2, y: 2 },
      enemies: [
        {
          entityId: 'inst:entity:c1' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:mock_caster',
          pos: { x: 5, y: 2 },
        },
      ],
      interactables: [],
      exitPortalPos: { x: 6, y: 6 },
      registries,
      rng: new SeededRng(400),
    });

    // Tura 1: koniec tury gracza -> przeciwnik tworzy telegraf na (2,2) na turę 2
    const t1End = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'end_turn' },
      registries,
      rng: new SeededRng(400),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(t1End.arena.turn).toBe(2);
    expect(t1End.arena.activeTelegraphs).toHaveLength(1);
    expect(t1End.arena.activeTelegraphs[0]?.triggersOnTurn).toBe(2);
    expect(t1End.hero.currentHp).toBe(80); // Jeszcze nie zdetonował

    // Tura 2: gracz zostaje w strefie i kończy turę -> telegraf detonuje przed akcją wroga!
    const t2Stay = stepArenaCombat({
      arena: t1End.arena,
      hero: t1End.hero,
      resources: t1End.resources,
      command: { type: 'end_turn' },
      registries,
      rng: new SeededRng(400),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(t2Stay.events.some((e) => e.type === 'TelegraphTriggered')).toBe(true);
    expect(t2Stay.hero.currentHp).toBe(68); // 80 - 12 obrażeń

    // Gdy gracz ucieka poza strefę w Turze 2 -> unika telegrafu!
    const t2MoveOut = stepArenaCombat({
      arena: t1End.arena,
      hero: t1End.hero,
      resources: t1End.resources,
      command: { type: 'move', targetPos: { x: 2, y: 5 } },
      registries,
      rng: new SeededRng(400),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    const t2AfterMoveEnd = stepArenaCombat({
      arena: t2MoveOut.arena,
      hero: t2MoveOut.hero,
      resources: t2MoveOut.resources,
      command: { type: 'end_turn' },
      registries,
      rng: new SeededRng(400),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(t2AfterMoveEnd.hero.currentHp).toBe(80);
  });

  it('przeprowadza zmianę fazy bossa z przywołaniem i clearsMinionsOnDeath, a exit_arena czyści nietrwałe statusy i CD', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(7, 7, 'floor');
    const hero = createTestHero();
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_boss' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 2, y: 2 },
      enemies: [
        {
          entityId: 'inst:entity:boss1' as EntityInstanceId,
          definitionKind: 'boss',
          definitionId: 'boss:mock_guardian',
          pos: { x: 3, y: 2 },
        },
      ],
      interactables: [],
      exitPortalPos: { x: 6, y: 6 },
      registries,
      rng: new SeededRng(500),
    });

    // Atak Toporem 2 AP (18 + 10 = 28 dmg na 40 HP -> zostaje 12 HP <= 70%!) -> wywołuje Fazę 1 i summon
    const afterHit1 = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'attack_weapon', slot: 1, targetPos: { x: 3, y: 2 } },
      registries,
      rng: new SeededRng(500),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterHit1.events.some((e) => e.type === 'BossPhaseChanged')).toBe(true);
    expect(afterHit1.events.some((e) => e.type === 'EntitySummoned')).toBe(true);
    expect(afterHit1.arena.enemies).toHaveLength(2); // Boss + przyzwany minion
    expect(afterHit1.arena.grid.tiles[1 * grid.width + 1]).toBe('hazard');

    // Dobijamy bossa krótkim mieczem (pozostało 1 AP! 0 AP switch w następnej turze lub nowy atak)
    const sSwitch = stepArenaCombat({
      arena: afterHit1.arena,
      hero: afterHit1.hero,
      resources: afterHit1.resources,
      command: { type: 'switch_weapon', slot: 0 },
      registries,
      rng: new SeededRng(500),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    // switch slot 1 -> 0 to 2. switch w turze (1 AP), więc nie wystarczy na miecz w tej samej turze; zakończ turę i zabij w turze 2
    expect(sSwitch.arena.heroRemainingAp).toBe(0);
    const t2Start = stepArenaCombat({
      arena: sSwitch.arena,
      hero: sSwitch.hero,
      resources: sSwitch.resources,
      command: { type: 'end_turn' },
      registries,
      rng: new SeededRng(500),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    const killBoss = stepArenaCombat({
      arena: t2Start.arena,
      hero: t2Start.hero,
      resources: t2Start.resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: { x: 3, y: 2 } },
      registries,
      rng: new SeededRng(500),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    // clearsMinionsOnDeath natychmiast czyści przyzwanego sługę i otwiera portal!
    expect(killBoss.arena.enemies).toHaveLength(0);
    expect(killBoss.arena.activePhase).toBe('arena_cleared');
    expect(killBoss.arena.exitPortalUnlocked).toBe(true);

    // Wyjście z areny czyści abilityCooldowns oraz status:poisoned, ale zachowuje status:persistent_blessing i bieżące HP
    const hpBeforeExit = killBoss.hero.currentHp;
    const afterExit = stepArenaCombat({
      arena: killBoss.arena,
      hero: killBoss.hero,
      resources: killBoss.resources,
      command: { type: 'exit_arena' },
      registries,
      rng: new SeededRng(500),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterExit.exitedArena).toBe(true);
    expect(afterExit.hero.currentHp).toBe(hpBeforeExit);
    expect(afterExit.hero.abilityCooldowns).toEqual({});
    expect(afterExit.hero.statuses.map((s) => s.statusId)).toEqual(['status:persistent_blessing']);
    // 100% JSON serializability
    const roundTrip = JSON.parse(JSON.stringify(afterExit.arena));
    expect(roundTrip.arenaNodeId).toBe('arena_boss');
  });

  it('jest w 100% deterministyczny dla tego samego seeda RNG', () => {
    const runScenario = () => {
      const registries = createMockCombatRegistries();
      const grid = createGridMap(7, 7, 'floor');
      const hero = createTestHero();
      let seq = 1;
      const rng = new SeededRng(777);
      const init = initArenaCombat({
        arenaNodeId: 'arena_det' as ArenaNodeId,
        grid,
        hero,
        heroStartPos: { x: 1, y: 3 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:mock_grunt',
            pos: { x: 2, y: 3 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 3 },
        registries,
        rng,
      });
      return stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 0, targetPos: { x: 2, y: 3 } },
        registries,
        rng,
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
    };

    const a = runScenario();
    const b = runScenario();
    expect(a.arena).toEqual(b.arena);
    expect(a.hero).toEqual(b.hero);
    expect(a.events).toEqual(b.events);
  });

  it('utrzymuje enemy.intent === null po inicjalizacji, akcjach gracza oraz zakończeniu tury wrogów', () => {
    const registries = createMockCombatRegistries();
    const grid = createGridMap(7, 7, 'floor');
    const hero = { ...createTestHero(), statuses: [] };
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena_hidden_intent' as ArenaNodeId,
      grid,
      hero,
      heroStartPos: { x: 1, y: 3 },
      enemies: [
        {
          entityId: 'inst:entity:c1' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:mock_caster',
          pos: { x: 2, y: 3 },
        },
      ],
      interactables: [],
      exitPortalPos: { x: 6, y: 3 },
      registries,
      rng: new SeededRng(888),
    });

    expect(init.arena.enemies).toHaveLength(1);
    expect(init.arena.enemies[0]?.intent).toBeNull();

    const afterSwitch = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'switch_weapon', slot: 1 },
      registries,
      rng: new SeededRng(889),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterSwitch.arena.enemies[0]?.intent).toBeNull();

    const afterSwitchBack = stepArenaCombat({
      arena: afterSwitch.arena,
      hero: afterSwitch.hero,
      resources: afterSwitch.resources,
      command: { type: 'switch_weapon', slot: 0 },
      registries,
      rng: new SeededRng(890),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterSwitchBack.arena.enemies[0]?.intent).toBeNull();

    const afterAttack = stepArenaCombat({
      arena: afterSwitchBack.arena,
      hero: afterSwitchBack.hero,
      resources: afterSwitchBack.resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: { x: 2, y: 3 } },
      registries,
      rng: new SeededRng(891),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterAttack.arena.enemies).toHaveLength(1);
    expect(afterAttack.arena.enemies[0]?.intent).toBeNull();

    const afterEndTurn = stepArenaCombat({
      arena: afterAttack.arena,
      hero: afterAttack.hero,
      resources: afterAttack.resources,
      command: { type: 'end_turn' },
      registries,
      rng: new SeededRng(892),
      nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
      nextUid: () => `uid_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });
    expect(afterEndTurn.arena.turn).toBe(2);
    expect(afterEndTurn.arena.enemies).toHaveLength(1);
    expect(afterEndTurn.arena.enemies[0]?.intent).toBeNull();
  });

  describe('Ekonomia Ruchu za AP (nowy model AP/MP, statusy, hooki, AI)', () => {
    function createMovementScenarioRegistries(): GameRegistries {
      const base = createEmptyGameRegistries();

      const warClass: HeroClassDefinition = {
        id: 'class:mock_warrior',
        name: 'Testowy Wojownik',
        description: 'Klasa testowa',
        iconKey: 'cls_w',
        startingStats: { speed: 6, reflex: 11, strength: 10, agility: 8, intelligence: 6 },
        statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
        affinityDomains: [],
        preferredWeaponTags: ['melee'],
        preferredArmorWeights: ['medium'],
        prefersShield: false,
        startingAbilityIds: [],
        abilityMilestones: [],
        classFeatPoolIds: [],
        passiveName: 'Brak',
        passiveDescription: 'Brak.',
      };

      const bladeDancer: HeroClassDefinition = {
        ...warClass,
        id: 'class:blade_dancer',
        name: 'Tancerz Ostrzy',
        passiveName: 'Taniec Trzech Kling',
        passiveDescription: 'Pierwsza zmiana broni w turze daje +1 darmowego ruchu.',
        onWeaponSwitch: (ctx) =>
          ctx.isFirstSwitchThisTurn
            ? [{ type: 'grant_mp', targetEntityId: ctx.hero.entityId, amount: 1, sourceId: 'class:blade_dancer' }]
            : [],
      };
      base.classes.registerMany([warClass, bladeDancer]);

      const sword1Ap: WeaponDefinition = {
        id: 'weapon:sword_1ap',
        name: 'Krótki Miecz',
        description: 'Broń 1 AP',
        attackCategory: 'melee',
        damageType: 'physical',
        handedness: 'one_handed',
        apCost: 1,
        manaCost: 0,
        baseDamageMin: 6,
        baseDamageMax: 6,
        scaling: { strength: 0.5 },
        minRange: 1,
        maxRange: 1,
        requiresLineOfSight: false,
        bypassCoverCheck: true,
        rangeFalloffPerTile: 0,
        enhancementScaling: 2,
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'w_sw',
        tags: ['melee'],
      };
      const bow1Ap: WeaponDefinition = {
        id: 'weapon:bow_1ap',
        name: 'Łuk Testowy',
        description: 'Broń dystansowa 1 AP',
        attackCategory: 'ranged',
        damageType: 'piercing',
        handedness: 'two_handed',
        apCost: 1,
        manaCost: 0,
        baseDamageMin: 7,
        baseDamageMax: 7,
        scaling: { agility: 0.5 },
        minRange: 2,
        maxRange: 6,
        requiresLineOfSight: true,
        baseAccuracy: 1.0,
        optimalRange: 4,
        rangeFalloffPerTile: 0,
        enhancementScaling: 2,
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'w_bw',
        tags: ['ranged'],
      };
      base.weapons.registerMany([sword1Ap, bow1Ap]);

      const forestLeather: ArmorDefinition = {
        id: 'armor:forest_leather',
        name: 'Leśna Skórzana Zbroja',
        description: '+1 darmowego ruchu w 1. turze',
        weightClass: 'light',
        armorRating: 3,
        armorPerEnhancement: 1,
        maxHpBonus: 6,
        maxManaBonus: 0,
        movementPenalty: 0,
        evasionModifier: 0,
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'arm_fl',
        onTurnStart: (ctx) =>
          ctx.board.turn === 1
            ? [{ type: 'grant_mp', targetEntityId: ctx.actor.entityId, amount: 1, sourceId: 'armor:forest_leather' }]
            : [],
      };
      base.armors.register(forestLeather);

      const oakBuckler: ShieldDefinition = {
        id: 'shield:oak_buckler',
        name: 'Dębowy Puklerz',
        description: 'Udany blok daje +1 darmowego ruchu',
        armorRating: 2,
        armorPerEnhancement: 1,
        blockChance: 0.75,
        blockChancePerEnhancement: 0,
        blockDamageReduction: 0.4,
        raiseShieldBonusBlock: 0.2,
        raiseShieldBonusArmor: 3,
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'sh_ob',
        onTakeDamage: (ctx, draft) =>
          draft.wasBlocked
            ? [{ type: 'grant_mp', targetEntityId: ctx.defender.entityId, amount: 1, sourceId: 'shield:oak_buckler' }]
            : [],
      };
      base.shields.register(oakBuckler);

      const weaponFlowFeat: FeatDefinition = {
        id: 'feat:weapon_mastery_flow',
        name: 'Płynność Arsenału',
        description: '0 AP przełączenie broni',
        iconKey: 'ft_flow',
        source: 'domain',
        flags: { freeWeaponSwitch: true },
      };
      base.feats.register(weaponFlowFeat);

      const hasteStatus: StatusDefinition = {
        id: 'status:haste',
        name: 'Przyspieszenie',
        description: '+2 ruchu na 1 AP, +1 AP',
        iconKey: 'st_haste',
        color: '#38bdf8',
        polarity: 'buff',
        stackPolicy: 'refresh',
        maxStacks: 1,
        tickTiming: 'none',
        decrementTiming: 'turn_end',
        staticModifiers: [
          { sourceId: 'status:haste', target: 'movementPoints', op: 'flat', value: 2 },
          { sourceId: 'status:haste', target: 'actionPointsPerTurn', op: 'flat', value: 1 },
        ],
      };
      const rootedStatus: StatusDefinition = {
        id: 'status:rooted',
        name: 'Zakorzenienie',
        description: 'Unieruchamia cel',
        iconKey: 'st_rooted',
        color: '#15803d',
        polarity: 'debuff',
        stackPolicy: 'refresh',
        maxStacks: 1,
        tickTiming: 'none',
        decrementTiming: 'turn_end',
        flags: { preventsMovement: true },
        staticModifiers: [
          { sourceId: 'status:rooted', target: 'movementPoints', op: 'max_cap', value: 0 },
        ],
      };
      base.statuses.registerMany([hasteStatus, rootedStatus]);

      const battleFocus: AbilityDefinition = {
        id: 'ability:battle_focus',
        name: 'Skupienie Bitewne',
        description: '0 AP: +1 AP, zdjęcie 1 debuffa i Przyspieszenie',
        iconKey: 'ab_bf',
        source: 'domain',
        apCost: 0,
        manaCost: 6,
        cooldownTurns: 4,
        targeting: { kind: 'self' },
        execute: (ctx) => ({
          effects: [
            { type: 'grant_ap', targetEntityId: ctx.caster.entityId, amount: 1, sourceId: 'ability:battle_focus' },
            { type: 'dispel_statuses', targetEntityId: ctx.caster.entityId, polarity: 'debuff', maxCount: 1 },
            { type: 'apply_status', targetEntityId: ctx.caster.entityId, statusId: 'status:haste', durationTurns: 1, sourceEntityId: ctx.caster.entityId },
          ],
        }),
      };
      base.abilities.register(battleFocus);

      const smartAi: AiBehaviorDefinition = {
        id: 'ai:smart_ap_charger',
        name: 'Smart AP Charger',
        description: 'Wykorzystuje pełny budżet AP na sprint lub wielokrotny atak',
        defaultParams: {},
        decideTurn(ctx) {
          const steps: Array<
            | { readonly kind: 'move_to'; readonly targetPos: GridPos }
            | { readonly kind: 'basic_attack'; readonly targetPos: GridPos }
            | { readonly kind: 'wait' }
          > = [];
          let apLeft = ctx.selfDerived.actionPointsPerTurn;
          let pos = ctx.self.pos;
          const dist = Math.abs(pos.x - ctx.heroPos.x) + Math.abs(pos.y - ctx.heroPos.y);
          if (dist > 1 && apLeft >= 1 && !ctx.preventsMovement) {
            const sprint = ctx.findApproachStep(ctx.heroPos, ctx.selfDerived.movementPoints * (apLeft >= 2 ? 2 : 1), pos);
            if (sprint) {
              const ev = ctx.evaluateMoveFrom(pos, sprint, apLeft, 0);
              if (ev.reachable) {
                steps.push({ kind: 'move_to', targetPos: sprint });
                apLeft = ev.nextAp;
                pos = sprint;
              }
            }
          }
          while (apLeft >= 1 && Math.abs(pos.x - ctx.heroPos.x) + Math.abs(pos.y - ctx.heroPos.y) <= 1) {
            steps.push({ kind: 'basic_attack', targetPos: ctx.heroPos });
            apLeft -= 1;
          }
          if (steps.length === 0) steps.push({ kind: 'wait' });
          return { steps, updatedMemory: ctx.self.aiMemory, nextIntent: null };
        },
      };

      const greedySpamAi: AiBehaviorDefinition = {
        id: 'ai:greedy_spammer',
        name: 'Greedy Spammer',
        description: 'Zwraca ponadmiarową liczbę 12 ataków do sprawdzenia limitów aiRunner',
        defaultParams: {},
        decideTurn(ctx) {
          return {
            steps: Array.from({ length: 12 }, () => ({
              kind: 'basic_attack' as const,
              targetPos: ctx.heroPos,
            })),
            updatedMemory: ctx.self.aiMemory,
            nextIntent: null,
          };
        },
      };
      base.aiBehaviors.registerMany([smartAi, greedySpamAi]);

      const smartEnemy: EnemyDefinition = {
        id: 'enemy:smart_2ap_grunt',
        name: 'Taktyczny 2AP Wojownik',
        description: 'Wróg 2 AP',
        textureKey: 'en_sm',
        weaponLabel: 'Toporek',
        baseStats: { speed: 6, reflex: 9, strength: 6, agility: 4, intelligence: 4 },
        baseHp: 80,
        baseArmor: 0,
        baseEvasion: 0,
        attackCategory: 'melee',
        damageType: 'physical',
        attackRange: 1,
        requiresLos: false,
        baseAccuracy: 1.0,
        bypassCoverCheck: true,
        damageMin: 3,
        damageMax: 3,
        aiBehaviorId: 'ai:smart_ap_charger',
        abilityIds: [],
        xpReward: 20,
        scoreValue: 20,
        domainAffinities: [],
        domainAffinity: {},
        threatCost: 1,
        minDifficulty: 1,
        lootTable: [],
        essenceMin: 2,
        essenceMax: 2,
      };
      const spamEnemy: EnemyDefinition = {
        ...smartEnemy,
        id: 'enemy:spam_2ap_grunt',
        name: 'Spammer 2AP',
        aiBehaviorId: 'ai:greedy_spammer',
      };
      base.enemies.registerMany([smartEnemy, spamEnemy]);

      return freezeGameRegistries(base);
    }

    function createScenarioHero(overrides: Partial<HeroState> = {}): HeroState {
      return {
        entityId: 'inst:entity:hero' as EntityInstanceId,
        name: 'Bohater Scenariusza',
        classId: 'class:mock_warrior',
        level: 1,
        xp: 0,
        xpToNextLevel: 40,
        baseStats: { speed: 6, reflex: 11, strength: 10, agility: 8, intelligence: 6 },
        domainLevels: {},
        currentHp: 100,
        currentMana: 30,
        loadout: {
          weapons: [
            { instanceId: 'w0', weaponId: 'weapon:sword_1ap', enhancementLevel: 0 },
            { instanceId: 'w1', weaponId: 'weapon:bow_1ap', enhancementLevel: 0 },
            null,
          ],
          activeWeaponSlot: 0,
          armor: null,
          shield: null,
        },
        featIds: [],
        abilityIds: ['ability:battle_focus'],
        abilityCooldowns: {},
        statuses: [],
        ...overrides,
      };
    }

    it('bohater stojący w miejscu wyprowadza 3× atak za 1 AP przy 3 AP (bank MP zaczyna od 0)', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(7, 5, 'floor');
      let seq = 1;

      const init = initArenaCombat({
        arenaNodeId: 'arena_stand' as ArenaNodeId,
        grid,
        hero: createScenarioHero(),
        heroStartPos: { x: 2, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 3, y: 2 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 2 },
        registries,
        rng: new SeededRng(10),
      });

      expect(init.arena.heroRemainingAp).toBe(3);
      expect(init.arena.heroRemainingMp).toBe(0);

      let arena = init.arena;
      let hero = init.hero;
      let resources = { items: {}, dreamEssence: 0 };
      for (let i = 0; i < 3; i += 1) {
        const res = stepArenaCombat({
          arena,
          hero,
          resources,
          command: { type: 'attack_weapon', slot: 0, targetPos: { x: 3, y: 2 } },
          registries,
          rng: new SeededRng(10 + i),
          nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
          nextUid: () => `uid_${seq++}`,
          nextTelemetrySeq: () => seq++,
        });
        arena = res.arena;
        hero = res.hero;
        resources = res.resources;
      }
      expect(arena.heroRemainingAp).toBe(0);
      expect(arena.heroRemainingMp).toBe(0);
    });

    it('sprint 2 AP jednym kliknięciem zostawia resztę w banku MP, a kolejny ruch zużywa bank za 0 AP', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(10, 5, 'floor');
      let seq = 1;

      const init = initArenaCombat({
        arenaNodeId: 'arena_sprint' as ArenaNodeId,
        grid,
        hero: createScenarioHero(), // speed 6 => mpPerAp = 4, reflex 11 => 3 AP
        heroStartPos: { x: 0, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 9, y: 4 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 9, y: 2 },
        registries,
        rng: new SeededRng(20),
      });

      // Ruch o 6 pól (ceil(6/4) = 2 AP, bank = 2)
      const s1 = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'move', targetPos: { x: 6, y: 2 } },
        registries,
        rng: new SeededRng(21),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(s1.arena.heroRemainingAp).toBe(1);
      expect(s1.arena.heroRemainingMp).toBe(2);

      // Ruch o kolejne 2 pola za 0 AP z banku!
      const s2 = stepArenaCombat({
        arena: s1.arena,
        hero: s1.hero,
        resources: s1.resources,
        command: { type: 'move', targetPos: { x: 8, y: 2 } },
        registries,
        rng: new SeededRng(22),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(s2.arena.heroRemainingAp).toBe(1);
      expect(s2.arena.heroRemainingMp).toBe(0);
    });

    it('obsługuje taktykę Hit & Run (ruch 2 za 1 AP -> strzał 1 AP -> powrót 2 za 0 AP) i resetuje bank na end_turn', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(9, 5, 'floor');
      let seq = 1;
      const heroInit = createScenarioHero({
        loadout: {
          weapons: [
            { instanceId: 'w0', weaponId: 'weapon:sword_1ap', enhancementLevel: 0 },
            { instanceId: 'w1', weaponId: 'weapon:bow_1ap', enhancementLevel: 0 },
            null,
          ],
          activeWeaponSlot: 1,
          armor: null,
          shield: null,
        },
      });

      const init = initArenaCombat({
        arenaNodeId: 'arena_hitrun' as ArenaNodeId,
        grid,
        hero: heroInit,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 7, y: 2 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 8, y: 2 },
        registries,
        rng: new SeededRng(30),
      });

      // 1. Wyjście o 2 pola (1 AP, zostaje 2 AP i 2 MP banku)
      const sMoveOut = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'move', targetPos: { x: 3, y: 2 } },
        registries,
        rng: new SeededRng(31),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sMoveOut.arena.heroRemainingAp).toBe(2);
      expect(sMoveOut.arena.heroRemainingMp).toBe(2);

      // 2. Strzał łukiem (1 AP, zostaje 1 AP i 2 MP banku)
      const sShoot = stepArenaCombat({
        arena: sMoveOut.arena,
        hero: sMoveOut.hero,
        resources: sMoveOut.resources,
        command: { type: 'attack_weapon', slot: 1, targetPos: { x: 7, y: 2 } },
        registries,
        rng: new SeededRng(32),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sShoot.arena.heroRemainingAp).toBe(1);
      expect(sShoot.arena.heroRemainingMp).toBe(2);

      // 3. Odwrót o 2 pola za 0 AP z banku (zostaje 1 AP i 0 MP banku)
      const sRetreat = stepArenaCombat({
        arena: sShoot.arena,
        hero: sShoot.hero,
        resources: sShoot.resources,
        command: { type: 'move', targetPos: { x: 1, y: 2 } },
        registries,
        rng: new SeededRng(33),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sRetreat.arena.heroRemainingAp).toBe(1);
      expect(sRetreat.arena.heroRemainingMp).toBe(0);

      // 4. Częściowy ruch i koniec tury zeruje niewykorzystany bank MP na kolejną turę
      const sPartial = stepArenaCombat({
        arena: sRetreat.arena,
        hero: sRetreat.hero,
        resources: sRetreat.resources,
        command: { type: 'move', targetPos: { x: 2, y: 2 } },
        registries,
        rng: new SeededRng(34),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sPartial.arena.heroRemainingMp).toBe(3);

      const sEndTurn = stepArenaCombat({
        arena: sPartial.arena,
        hero: sPartial.hero,
        resources: sPartial.resources,
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(35),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sEndTurn.arena.turn).toBe(2);
      expect(sEndTurn.arena.heroRemainingMp).toBe(0);
    });

    it('prawidłowo liczy koszt AP przez kafelki brush (moveCost = 2)', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(7, 5, 'floor');
      setTile(grid, 2, 2, 'brush');
      setTile(grid, 3, 2, 'brush');
      setTile(grid, 4, 2, 'brush');
      let seq = 1;

      const slowHero = createScenarioHero({
        baseStats: { speed: 3, reflex: 11, strength: 10, agility: 8, intelligence: 6 }, // mpPerAp = 3
      });

      const init = initArenaCombat({
        arenaNodeId: 'arena_brush' as ArenaNodeId,
        grid,
        hero: slowHero,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 6, y: 4 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 2 },
        registries,
        rng: new SeededRng(40),
      });

      // Przejście 2 pól brush (koszt 2 + 2 = 4) przy mpPerAp = 3: 2 AP, zostaje 1 AP i 2 MP w banku
      const s1 = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'move', targetPos: { x: 3, y: 2 } },
        registries,
        rng: new SeededRng(41),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(s1.arena.heroRemainingAp).toBe(1);
      expect(s1.arena.heroRemainingMp).toBe(2);

      // Trzeci kafelek brush (koszt 2) wchodzi dokładnie z banku za 0 AP!
      const s2 = stepArenaCombat({
        arena: s1.arena,
        hero: s1.hero,
        resources: s1.resources,
        command: { type: 'move', targetPos: { x: 4, y: 2 } },
        registries,
        rng: new SeededRng(42),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(s2.arena.heroRemainingAp).toBe(1);
      expect(s2.arena.heroRemainingMp).toBe(0);
    });

    it('status:rooted blokuje ruch (HERO_ROOTED) z zachowaniem AP na atak; zdjęcie przez battle_focus + status:haste pozwala ruszyć się w tej samej turze', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(10, 5, 'floor');
      let seq = 1;

      const rootedHero = createScenarioHero({
        statuses: [{ statusId: 'status:rooted', remainingTurns: 2, stacks: 1 }],
      });

      const init = initArenaCombat({
        arenaNodeId: 'arena_rooted' as ArenaNodeId,
        grid,
        hero: rootedHero,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 1, y: 1 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 9, y: 2 },
        registries,
        rng: new SeededRng(50),
      });

      expect(init.arena.heroRemainingAp).toBe(3);
      expect(init.arena.heroRemainingMp).toBe(0);

      let caughtCode = '';
      try {
        stepArenaCombat({
          arena: init.arena,
          hero: init.hero,
          resources: { items: {}, dreamEssence: 0 },
          command: { type: 'move', targetPos: { x: 2, y: 2 } },
          registries,
          rng: new SeededRng(51),
          nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
          nextUid: () => `uid_${seq++}`,
          nextTelemetrySeq: () => seq++,
        });
      } catch (err) {
        if (err instanceof InvalidActionError) caughtCode = err.code;
      }
      expect(caughtCode).toBe('HERO_ROOTED');

      // Atak wręcz w stanie rooted nadal działa (3 -> 2 AP)
      const afterAttack = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 0, targetPos: { x: 1, y: 1 } },
        registries,
        rng: new SeededRng(52),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(afterAttack.arena.heroRemainingAp).toBe(2);

      // Skupienie Bitewne (0 AP): +1 AP (-> 3 AP), zdejmuje rooted, nakłada haste (+2 mpPerAp -> 4+2=6)
      const afterFocus = stepArenaCombat({
        arena: afterAttack.arena,
        hero: afterAttack.hero,
        resources: afterAttack.resources,
        command: { type: 'use_ability', abilityId: 'ability:battle_focus', targetPos: { x: 1, y: 2 } },
        registries,
        rng: new SeededRng(53),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(afterFocus.arena.heroRemainingAp).toBe(3);
      expect(afterFocus.hero.statuses.map((s) => s.statusId)).toEqual(['status:haste']);

      // W tej samej turze bohater może przejść 6 pól za dokładnie 1 AP (dzięki status:haste)!
      const afterMove = stepArenaCombat({
        arena: afterFocus.arena,
        hero: afterFocus.hero,
        resources: afterFocus.resources,
        command: { type: 'move', targetPos: { x: 7, y: 2 } },
        registries,
        rng: new SeededRng(54),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(afterMove.arena.heroRemainingAp).toBe(2);
      expect(afterMove.arena.heroRemainingMp).toBe(0);
    });

    it('obsługuje bonusy banku MP: armor:forest_leather w 1. turze, shield:oak_buckler po bloku w turze wroga oraz class:blade_dancer tylko przy 1. zmianie broni', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(7, 5, 'floor');
      let seq = 1;

      const heroWithGear = createScenarioHero({
        classId: 'class:blade_dancer',
        featIds: ['feat:weapon_mastery_flow'],
        loadout: {
          weapons: [
            { instanceId: 'w0', weaponId: 'weapon:sword_1ap', enhancementLevel: 0 },
            { instanceId: 'w1', weaponId: 'weapon:bow_1ap', enhancementLevel: 0 },
            null,
          ],
          activeWeaponSlot: 0,
          armor: { instanceId: 'a0', armorId: 'armor:forest_leather', enhancementLevel: 0 },
          shield: { instanceId: 's0', shieldId: 'shield:oak_buckler', enhancementLevel: 0 },
        },
      });

      const init = initArenaCombat({
        arenaNodeId: 'arena_gear' as ArenaNodeId,
        grid,
        hero: heroWithGear,
        heroStartPos: { x: 2, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 3, y: 2 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 2 },
        registries,
        rng: new SeededRng(60),
      });

      // Turn 1: armor:forest_leather daje +1 darmowego ruchu w banku
      expect(init.arena.heroRemainingMp).toBe(1);

      // 1. zmiana broni -> +1 MP z class:blade_dancer (bank = 2)
      const sSwitch1 = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'switch_weapon', slot: 1 },
        registries,
        rng: new SeededRng(61),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sSwitch1.arena.heroRemainingMp).toBe(2);

      // 2. zmiana broni z feat:weapon_mastery_flow (0 AP) NIE daje kolejnego +1 MP!
      const sSwitch2 = stepArenaCombat({
        arena: sSwitch1.arena,
        hero: sSwitch1.hero,
        resources: sSwitch1.resources,
        command: { type: 'switch_weapon', slot: 0 },
        registries,
        rng: new SeededRng(62),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(sSwitch2.arena.heroRemainingAp).toBe(3);
      expect(sSwitch2.arena.heroRemainingMp).toBe(2);

      // Obrona (1 AP) zwiększa szansę bloku Dębowego Puklerza (75% + 20% = 90%) -> w turze wroga blok daje +1 MP przeniesione do Tury 2!
      const sDefend = stepArenaCombat({
        arena: sSwitch2.arena,
        hero: sSwitch2.hero,
        resources: sSwitch2.resources,
        command: { type: 'defend' },
        registries,
        rng: new SeededRng(63),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const sEndTurn = stepArenaCombat({
        arena: sDefend.arena,
        hero: sDefend.hero,
        resources: sDefend.resources,
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(64),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const blockedEvts = sEndTurn.events.filter(
        (e) => e.type === 'AttackResolved' && e.blocked,
      );
      expect(blockedEvts.length).toBeGreaterThanOrEqual(1);
      expect(sEndTurn.arena.turn).toBe(2);
      expect(sEndTurn.arena.heroRemainingMp).toBe(blockedEvts.length);
    });

    it('pozwala na darmowy ruch (0 AP) na arena_cleared oraz wymusza budżet AP i limit kroków AI', () => {
      const registries = createMovementScenarioRegistries();
      const grid = createGridMap(10, 5, 'floor');
      let seq = 1;

      // 1. Przeciwnik 2 AP z daleka (dystans 7) sprintuje 2 AP bez ataku, a gdy stoi obok (spammer 12 kroków) wykonuje max 2 ataki
      const initAi = initArenaCombat({
        arenaNodeId: 'arena_ai_ap' as ArenaNodeId,
        grid,
        hero: createScenarioHero(),
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:far' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:smart_2ap_grunt',
            pos: { x: 8, y: 2 }, // dist 7 (mpPerAp = 4 => sprint 2 AP)
          },
          {
            entityId: 'inst:entity:spam' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:spam_2ap_grunt',
            pos: { x: 1, y: 3 }, // przyległy
          },
        ],
        interactables: [],
        exitPortalPos: { x: 9, y: 2 },
        registries,
        rng: new SeededRng(70),
      });

      const afterEnd = stepArenaCombat({
        arena: initAi.arena,
        hero: initAi.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(71),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });

      const farAttacks = afterEnd.events.filter(
        (e) => e.type === 'AttackResolved' && e.attackerId === 'inst:entity:far',
      );
      const spamAttacks = afterEnd.events.filter(
        (e) => e.type === 'AttackResolved' && e.attackerId === 'inst:entity:spam',
      );
      expect(farAttacks).toHaveLength(0); // Sprint pochłonął 2 AP
      expect(spamAttacks).toHaveLength(2); // Limit 2 AP mimo 12 kroków w planie AI

      // 2. arena_cleared: darmowy ruch przy heroRemainingAp: 0
      const clearedInit = initArenaCombat({
        arenaNodeId: 'arena_free_move' as ArenaNodeId,
        grid,
        hero: createScenarioHero(),
        heroStartPos: { x: 1, y: 2 },
        enemies: [],
        interactables: [],
        exitPortalPos: { x: 9, y: 2 },
        registries,
        rng: new SeededRng(72),
      });
      expect(clearedInit.arena.activePhase).toBe('arena_cleared');
      expect(clearedInit.arena.heroRemainingAp).toBe(0);

      const movedFree = stepArenaCombat({
        arena: clearedInit.arena,
        hero: clearedInit.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'move', targetPos: { x: 8, y: 2 } },
        registries,
        rng: new SeededRng(73),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      expect(movedFree.arena.heroPos).toEqual({ x: 8, y: 2 });
      expect(movedFree.arena.heroRemainingAp).toBe(0);
    });
  });

  describe('Zdarzenia faz, pudła ataków dystansowych oraz zdolności (Faza D)', () => {
    it('emituje zdarzenia końca tury w dokładnej kolejności: TurnEnded(hero) -> EnemyTurnPhaseStarted -> TurnStarted(enemy) -> TurnEnded(enemy) -> TurnStarted(hero)', () => {
      const registries = createMockCombatRegistries();
      const grid = createGridMap(8, 5, 'floor');
      const hero = { ...createTestHero(), statuses: [] };
      let seq = 1;

      const init = initArenaCombat({
        arenaNodeId: 'arena_phase_order' as ArenaNodeId,
        grid,
        hero,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:mock_grunt',
            pos: { x: 6, y: 1 },
          },
          {
            entityId: 'inst:entity:e2' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:mock_grunt',
            pos: { x: 6, y: 3 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 7, y: 2 },
        registries,
        rng: new SeededRng(901),
      });

      const endRes = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'end_turn' },
        registries,
        rng: new SeededRng(902),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });

      const idxHeroEnd = endRes.events.findIndex(
        (e) => e.type === 'TurnEnded' && e.activeEntityId === hero.entityId,
      );
      const idxEnemyPhase = endRes.events.findIndex((e) => e.type === 'EnemyTurnPhaseStarted');
      const idxE1Start = endRes.events.findIndex(
        (e) => e.type === 'TurnStarted' && e.activeEntityId === 'inst:entity:e1',
      );
      const idxE1End = endRes.events.findIndex(
        (e) => e.type === 'TurnEnded' && e.activeEntityId === 'inst:entity:e1',
      );
      const idxE2Start = endRes.events.findIndex(
        (e) => e.type === 'TurnStarted' && e.activeEntityId === 'inst:entity:e2',
      );
      const idxE2End = endRes.events.findIndex(
        (e) => e.type === 'TurnEnded' && e.activeEntityId === 'inst:entity:e2',
      );
      const idxHeroNextStart = endRes.events.findIndex(
        (e) => e.type === 'TurnStarted' && e.activeEntityId === hero.entityId && e.turn === 2,
      );

      expect(idxHeroEnd).toBeGreaterThanOrEqual(0);
      expect(idxEnemyPhase).toBeGreaterThan(idxHeroEnd);
      expect(idxE1Start).toBeGreaterThan(idxEnemyPhase);
      expect(idxE1End).toBeGreaterThan(idxE1Start);
      expect(idxE2Start).toBeGreaterThan(idxE1End);
      expect(idxE2End).toBeGreaterThan(idxE2Start);
      expect(idxHeroNextStart).toBeGreaterThan(idxE2End);

      const phaseEvt = endRes.events[idxEnemyPhase];
      expect(phaseEvt?.type === 'EnemyTurnPhaseStarted' && phaseEvt.enemyCount).toBe(2);

      const e1StartEvt = endRes.events[idxE1Start];
      expect(e1StartEvt?.type === 'TurnStarted' && e1StartEvt.isHero).toBe(false);
      expect(e1StartEvt?.type === 'TurnStarted' && e1StartEvt.actorName).toBe('Mock Grunt');

      const heroNextEvt = endRes.events[idxHeroNextStart];
      expect(heroNextEvt?.type === 'TurnStarted' && heroNextEvt.isHero).toBe(true);
      expect(heroNextEvt?.type === 'TurnStarted' && heroNextEvt.actorPos).toEqual({ x: 1, y: 2 });
    });

    it('pudło dystansowe zza low_cover emituje AttackResolved z missReason: cover i coverObstacleTile bez DamageDealt', () => {
      const registries = createMockCombatRegistries();
      const grid = createGridMap(7, 5, 'floor');
      setTile(grid, 3, 2, 'low_cover');

      const hero = {
        ...createTestHero(),
        statuses: [],
        loadout: { ...createTestHero().loadout, activeWeaponSlot: 2 as const },
      };

      const init = initArenaCombat({
        arenaNodeId: 'arena_ranged_miss' as ArenaNodeId,
        grid,
        hero,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:mock_grunt',
            pos: { x: 5, y: 2 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 2 },
        registries,
        rng: new SeededRng(10),
      });

      // Szukamy deterministycznego seeda, który przy tym układzie daje pudło z powodu osłony (roll w [0.60, 0.85))
      let missSeed = 0;
      for (let s = 1; s <= 2000; s += 1) {
        const r = new SeededRng(s).next();
        if (r >= 0.62 && r < 0.82) {
          missSeed = s;
          break;
        }
      }
      expect(missSeed).toBeGreaterThan(0);

      let seq = 1;
      const res = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'attack_weapon', slot: 2, targetPos: { x: 5, y: 2 } },
        registries,
        rng: new SeededRng(missSeed),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });

      const atk = res.events.find((e) => e.type === 'AttackResolved');
      expect(atk).toBeDefined();
      if (atk?.type === 'AttackResolved') {
        expect(atk.hit).toBe(false);
        expect(atk.evaded).toBe(false);
        expect(atk.missReason).toBe('cover');
        expect(atk.coverObstacleTile).toEqual({ x: 3, y: 2 });
        expect(atk.coverObstaclePoint).toEqual({ x: 3.5, y: 2.5 });
        expect([1, -1]).toContain(atk.missSide);
        expect(atk.remainingHpAfter).toBe(12);
        expect(atk.weaponId).toBe('weapon:bow_1ap');
      }
      expect(res.events.some((e) => e.type === 'DamageDealt')).toBe(false);
      expect(res.arena.enemies[0]?.currentHp).toBe(12);
      expect(res.arena.heroRemainingAp).toBe(2);
    });

    it('pudło umiejętności emituje AbilityCast i AbilityMissed, zużywa AP/Manę/CD i zadaje 0 obrażeń; move/defend emitują moveKind i EntityDefended', () => {
      const base = createEmptyGameRegistries();
      const baseRead = createMockCombatRegistries();
      base.classes.registerMany(baseRead.classes.getAll());
      base.weapons.registerMany(baseRead.weapons.getAll());
      base.statuses.registerMany(baseRead.statuses.getAll());
      base.aiBehaviors.registerMany(baseRead.aiBehaviors.getAll());
      base.enemies.registerMany(baseRead.enemies.getAll());

      const snareAbility: AbilityDefinition = {
        id: 'ability:entangling_roots',
        name: 'Pętające Pnącza',
        description: 'Testowa umiejętność z rzutem na trafienie',
        iconKey: 'roots',
        source: 'domain',
        apCost: 1,
        manaCost: 7,
        cooldownTurns: 3,
        targeting: { kind: 'single_enemy', minRange: 1, maxRange: 4, requiresLos: true },
        baseAccuracy: 0.92,
        unavoidable: false,
        vfx: { kind: 'ground_snare', color: 0x2d6a4f, secondaryColor: 0x86efac },
        execute: (ctx) => ({
          effects: ctx.affectedTargets.flatMap((t) => [
            {
              type: 'deal_damage' as const,
              targetEntityId: t.entityId,
              amount: 9,
              damageType: 'nature' as const,
              sourceId: 'ability:entangling_roots',
            },
            {
              type: 'apply_status' as const,
              targetEntityId: t.entityId,
              statusId: 'status:poisoned' as const,
              durationTurns: 2,
              stacks: 1,
              sourceEntityId: ctx.caster.entityId,
            },
          ]),
        }),
      };
      base.abilities.register(snareAbility);
      const registries = freezeGameRegistries(base);

      const grid = createGridMap(7, 5, 'floor');
      setTile(grid, 3, 2, 'low_cover');

      const hero: HeroState = {
        ...createTestHero(),
        statuses: [],
        abilityIds: ['ability:entangling_roots'],
        abilityCooldowns: {},
      };

      const init = initArenaCombat({
        arenaNodeId: 'arena_ability_miss' as ArenaNodeId,
        grid,
        hero,
        heroStartPos: { x: 1, y: 2 },
        enemies: [
          {
            entityId: 'inst:entity:e1' as EntityInstanceId,
            definitionKind: 'enemy',
            definitionId: 'enemy:mock_grunt',
            pos: { x: 4, y: 2 },
          },
        ],
        interactables: [],
        exitPortalPos: { x: 6, y: 2 },
        registries,
        rng: new SeededRng(1),
      });

      let missSeed = 0;
      for (let s = 1; s <= 2000; s += 1) {
        const r = new SeededRng(s).next();
        if (r >= 0.62 && r < 0.82) {
          missSeed = s;
          break;
        }
      }
      expect(missSeed).toBeGreaterThan(0);

      let seq = 1;
      const castRes = stepArenaCombat({
        arena: init.arena,
        hero: init.hero,
        resources: { items: {}, dreamEssence: 0 },
        command: { type: 'use_ability', abilityId: 'ability:entangling_roots', targetPos: { x: 4, y: 2 } },
        registries,
        rng: new SeededRng(missSeed),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });

      const castEvt = castRes.events.find((e) => e.type === 'AbilityCast');
      const missEvt = castRes.events.find((e) => e.type === 'AbilityMissed');
      expect(castEvt).toBeDefined();
      expect(missEvt).toBeDefined();

      if (castEvt?.type === 'AbilityCast') {
        expect(castEvt.vfxKind).toBe('ground_snare');
        expect(castEvt.vfxColor).toBe(0x2d6a4f);
        expect(castEvt.vfxSecondaryColor).toBe(0x86efac);
        expect(castEvt.targetOutcomes).toHaveLength(1);
        expect(castEvt.targetOutcomes[0]?.hit).toBe(false);
        expect(castEvt.targetOutcomes[0]?.missReason).toBe('cover');
        expect(castEvt.targetOutcomes[0]?.coverObstacleTile).toEqual({ x: 3, y: 2 });
      }
      if (missEvt?.type === 'AbilityMissed') {
        expect(missEvt.targetId).toBe('inst:entity:e1');
        expect(missEvt.targetName).toBe('Mock Grunt');
        expect(missEvt.missReason).toBe('cover');
        expect(missEvt.coverObstacleTile).toEqual({ x: 3, y: 2 });
      }

      // Brak obrażeń i brak statusu, ale AP/Mana/CD zostały zużyte
      expect(castRes.events.some((e) => e.type === 'DamageDealt')).toBe(false);
      expect(castRes.events.some((e) => e.type === 'StatusApplied')).toBe(false);
      expect(castRes.arena.enemies[0]?.currentHp).toBe(12);
      expect(castRes.arena.enemies[0]?.statuses).toEqual([]);
      expect(castRes.arena.heroRemainingAp).toBe(2);
      expect(castRes.hero.currentMana).toBe(21);
      expect(castRes.hero.abilityCooldowns['ability:entangling_roots']).toBe(3);

      // Sprawdź moveKind: 'walk' oraz EntityDefended
      const moveRes = stepArenaCombat({
        arena: castRes.arena,
        hero: castRes.hero,
        resources: castRes.resources,
        command: { type: 'move', targetPos: { x: 1, y: 3 } },
        registries,
        rng: new SeededRng(5),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const movedEvt = moveRes.events.find((e) => e.type === 'EntityMoved');
      expect(movedEvt?.type === 'EntityMoved' && movedEvt.moveKind).toBe('walk');

      const defRes = stepArenaCombat({
        arena: moveRes.arena,
        hero: moveRes.hero,
        resources: moveRes.resources,
        command: { type: 'defend' },
        registries,
        rng: new SeededRng(6),
        nextEntityId: () => `inst:entity:${seq++}` as EntityInstanceId,
        nextUid: () => `uid_${seq++}`,
        nextTelemetrySeq: () => seq++,
      });
      const defEvt = defRes.events.find((e) => e.type === 'EntityDefended');
      expect(defEvt).toEqual({
        type: 'EntityDefended',
        entityId: hero.entityId,
        pos: { x: 1, y: 3 },
        hasShield: false,
      });
    });
  });
});
