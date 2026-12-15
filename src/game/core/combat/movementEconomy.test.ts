import { describe, expect, it } from 'vitest';
import { createGridMap, posKey, setTile } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type { HeroClassDefinition, StatusDefinition } from '../registry/definitions';
import type { ArenaNodeId, ArenaRuntimeState, EntityInstanceId, HeroState } from '../shared/types';
import {
  computeHeroReachableMoveMap,
  evaluateMoveCost,
  getHeroMovementBudget,
  getMaxReachableMoveCost,
  type MovementBudget,
} from './movementEconomy';

function createMovementTestRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();
  const cls: HeroClassDefinition = {
    id: 'class:runner',
    name: 'Zwiadowca',
    description: 'Klasa testowa',
    iconKey: 'cls_r',
    startingStats: { speed: 6, reflex: 10, strength: 6, agility: 8, intelligence: 4 },
    statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
    affinityDomains: [],
    preferredWeaponTags: [],
    preferredArmorWeights: ['light'],
    prefersShield: false,
    startingAbilityIds: [],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Bieg',
    passiveDescription: 'Brak',
  };
  regs.classes.register(cls);

  const rooted: StatusDefinition = {
    id: 'status:rooted',
    name: 'Zakorzenienie',
    description: '0 ruchu',
    iconKey: 'st_root',
    color: '#15803d',
    polarity: 'debuff',
    stackPolicy: 'refresh',
    maxStacks: 1,
    tickTiming: 'none',
    decrementTiming: 'turn_end',
    flags: { preventsMovement: true },
    staticModifiers: [{ sourceId: 'status:rooted', target: 'movementPoints', op: 'max_cap', value: 0 }],
  };
  const stunned: StatusDefinition = {
    id: 'status:stunned',
    name: 'Ogłuszenie',
    description: 'Brak akcji',
    iconKey: 'st_stun',
    color: '#eab308',
    polarity: 'debuff',
    stackPolicy: 'refresh',
    maxStacks: 1,
    tickTiming: 'none',
    decrementTiming: 'turn_end',
    flags: { preventsAction: true },
    staticModifiers: [{ sourceId: 'status:stunned', target: 'actionPointsPerTurn', op: 'max_cap', value: 0 }],
  };
  regs.statuses.registerMany([rooted, stunned]);
  return freezeGameRegistries(regs);
}

function makeHero(overrides: Partial<HeroState> = {}): HeroState {
  return {
    entityId: 'inst:entity:hero' as EntityInstanceId,
    name: 'Biegacz',
    classId: 'class:runner',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 6, reflex: 10, strength: 6, agility: 8, intelligence: 4 },
    domainLevels: {},
    currentHp: 50,
    currentMana: 20,
    loadout: {
      weapons: [null, null, null],
      activeWeaponSlot: 0,
      armor: null,
      shield: null,
    },
    featIds: [],
    abilityIds: [],
    abilityCooldowns: {},
    statuses: [],
    ...overrides,
  };
}

function makeArena(overrides: Partial<ArenaRuntimeState> = {}): ArenaRuntimeState {
  return {
    arenaNodeId: 'arena_mv' as ArenaNodeId,
    turn: 1,
    activePhase: 'player_turn',
    activeEntityId: 'inst:entity:hero' as EntityInstanceId,
    grid: createGridMap(10, 5, 'floor'),
    heroPos: { x: 1, y: 2 },
    heroFacing: 'E',
    heroRemainingMp: 0,
    heroRemainingAp: 3,
    heroDefending: false,
    weaponSwitchedThisTurn: false,
    enemies: [],
    interactables: [],
    activeTelegraphs: [],
    exitPortalUnlocked: false,
    exitPortalPos: { x: 9, y: 2 },
    ...overrides,
  };
}

describe('Ekonomia ruchu za AP (core/combat/movementEconomy)', () => {
  it('poprawnie wycenia ruch 1 AP, sprint 2 AP oraz przekroczenie budżetu', () => {
    const budget: MovementBudget = {
      remainingAp: 3,
      remainingMpBank: 0,
      mpPerAp: 4,
      movementBlocked: false,
    };

    expect(getMaxReachableMoveCost(budget)).toBe(12);

    // 1..4 pola -> 1 AP, reszta wpada do banku MP
    expect(evaluateMoveCost(1, budget)).toEqual({
      reachable: true,
      pathCost: 1,
      apCost: 1,
      nextMpBank: 3,
      nextAp: 2,
    });
    expect(evaluateMoveCost(4, budget)).toEqual({
      reachable: true,
      pathCost: 4,
      apCost: 1,
      nextMpBank: 0,
      nextAp: 2,
    });

    // 5..8 pól -> sprint 2 AP
    expect(evaluateMoveCost(5, budget)).toEqual({
      reachable: true,
      pathCost: 5,
      apCost: 2,
      nextMpBank: 3,
      nextAp: 1,
    });
    expect(evaluateMoveCost(8, budget)).toEqual({
      reachable: true,
      pathCost: 8,
      apCost: 2,
      nextMpBank: 0,
      nextAp: 1,
    });

    // 13 pól > max (12) -> nieosiągalne
    expect(evaluateMoveCost(13, budget).reachable).toBe(false);
    expect(evaluateMoveCost(0, budget).reachable).toBe(false);
  });

  it('spełnia niezmiennik dzielenia trasy (2+4 == 6; 3+1+2 == 6) oraz konsumuje bank MP / grant_mp za 0 AP', () => {
    const startBudget: MovementBudget = {
      remainingAp: 3,
      remainingMpBank: 0,
      mpPerAp: 4,
      movementBlocked: false,
    };

    const singleClick6 = evaluateMoveCost(6, startBudget);
    expect(singleClick6).toEqual({
      reachable: true,
      pathCost: 6,
      apCost: 2,
      nextMpBank: 2,
      nextAp: 1,
    });

    // Podział 2 + 4
    const stepA = evaluateMoveCost(2, startBudget);
    expect(stepA).toEqual({ reachable: true, pathCost: 2, apCost: 1, nextMpBank: 2, nextAp: 2 });
    const stepB = evaluateMoveCost(4, {
      remainingAp: stepA.nextAp,
      remainingMpBank: stepA.nextMpBank,
      mpPerAp: 4,
      movementBlocked: false,
    });
    expect(stepB).toEqual({
      reachable: true,
      pathCost: 4,
      apCost: 1,
      nextMpBank: singleClick6.nextMpBank,
      nextAp: singleClick6.nextAp,
    });

    // Podział 3 + 1 (0 AP z banku) + 2
    const s1 = evaluateMoveCost(3, startBudget);
    expect(s1).toEqual({ reachable: true, pathCost: 3, apCost: 1, nextMpBank: 1, nextAp: 2 });
    const s2 = evaluateMoveCost(1, {
      remainingAp: s1.nextAp,
      remainingMpBank: s1.nextMpBank,
      mpPerAp: 4,
      movementBlocked: false,
    });
    expect(s2).toEqual({ reachable: true, pathCost: 1, apCost: 0, nextMpBank: 0, nextAp: 2 });
    const s3 = evaluateMoveCost(2, {
      remainingAp: s2.nextAp,
      remainingMpBank: s2.nextMpBank,
      mpPerAp: 4,
      movementBlocked: false,
    });
    expect(s3).toEqual({
      reachable: true,
      pathCost: 2,
      apCost: 1,
      nextMpBank: singleClick6.nextMpBank,
      nextAp: singleClick6.nextAp,
    });

    // Bank z grant_mp (+1) pozwala na 1 krok za 0 AP
    const bonusBudget: MovementBudget = {
      remainingAp: 2,
      remainingMpBank: 1,
      mpPerAp: 4,
      movementBlocked: false,
    };
    expect(evaluateMoveCost(1, bonusBudget)).toEqual({
      reachable: true,
      pathCost: 1,
      apCost: 0,
      nextMpBank: 0,
      nextAp: 2,
    });
  });

  it('bezpiecznie obsługuje movementBlocked i mpPerAp === 0 bez błędów dzielenia przez zero', () => {
    const blockedBudget: MovementBudget = {
      remainingAp: 3,
      remainingMpBank: 2,
      mpPerAp: 4,
      movementBlocked: true,
    };
    expect(getMaxReachableMoveCost(blockedBudget)).toBe(0);
    expect(evaluateMoveCost(1, blockedBudget).reachable).toBe(false);

    const zeroMpNoBank: MovementBudget = {
      remainingAp: 3,
      remainingMpBank: 0,
      mpPerAp: 0,
      movementBlocked: false,
    };
    expect(getMaxReachableMoveCost(zeroMpNoBank)).toBe(0);
    const evalZero = evaluateMoveCost(1, zeroMpNoBank);
    expect(evalZero.reachable).toBe(false);
    expect(Number.isFinite(evalZero.apCost)).toBe(true);

    const zeroMpWithBank: MovementBudget = {
      remainingAp: 3,
      remainingMpBank: 1,
      mpPerAp: 0,
      movementBlocked: false,
    };
    expect(getMaxReachableMoveCost(zeroMpWithBank)).toBe(1);
    expect(evaluateMoveCost(1, zeroMpWithBank)).toEqual({
      reachable: true,
      pathCost: 1,
      apCost: 0,
      nextMpBank: 0,
      nextAp: 3,
    });
    expect(evaluateMoveCost(2, zeroMpWithBank).reachable).toBe(false);
  });

  it('computeHeroReachableMoveMap zwraca poprawne koszty AP/MP dla player_turn, blokad oraz darmowej eksploracji arena_cleared', () => {
    const registries = createMovementTestRegistries();
    const hero = makeHero();
    const grid = createGridMap(8, 3, 'floor');
    setTile(grid, 2, 1, 'brush'); // moveCost = 2

    const arena = makeArena({
      grid,
      heroPos: { x: 1, y: 1 },
      heroRemainingAp: 2,
      heroRemainingMp: 1,
    });

    const budget = getHeroMovementBudget(arena, hero, registries);
    expect(budget).toEqual({
      remainingAp: 2,
      remainingMpBank: 1,
      mpPerAp: 4,
      movementBlocked: false,
    });

    const moveMap = computeHeroReachableMoveMap(arena, hero, registries);
    // (1,1) -> (0,1): cost 1 <= bank 1 => 0 AP, bank 0
    expect(moveMap.get(posKey({ x: 0, y: 1 }))?.apCost).toBe(0);
    expect(moveMap.get(posKey({ x: 0, y: 1 }))?.nextMpBank).toBe(0);
    // (1,1) -> (2,1) [brush, cost 2]: przekracza bank 1 -> 1 AP, bank 1 + 4 - 2 = 3
    expect(moveMap.get(posKey({ x: 2, y: 1 }))?.apCost).toBe(1);
    expect(moveMap.get(posKey({ x: 2, y: 1 }))?.nextMpBank).toBe(3);

    // Zakorzenienie zeruje mapę osiągalności
    const rootedHero = makeHero({
      statuses: [{ statusId: 'status:rooted', remainingTurns: 2, stacks: 1 }],
    });
    expect(computeHeroReachableMoveMap(arena, rootedHero, registries).size).toBe(0);

    // Ogłuszenie również zeruje mapę osiągalności
    const stunnedHero = makeHero({
      statuses: [{ statusId: 'status:stunned', remainingTurns: 1, stacks: 1 }],
    });
    expect(computeHeroReachableMoveMap(arena, stunnedHero, registries).size).toBe(0);

    // arena_cleared: darmowy ruch (0 AP) nawet przy heroRemainingAp: 0
    const clearedArena = makeArena({
      grid,
      heroPos: { x: 1, y: 1 },
      activePhase: 'arena_cleared',
      heroRemainingAp: 0,
      heroRemainingMp: 0,
    });
    const clearedMap = computeHeroReachableMoveMap(clearedArena, hero, registries);
    expect(clearedMap.get(posKey({ x: 7, y: 1 }))?.apCost).toBe(0);
  });
});
