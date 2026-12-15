import { describe, expect, it } from 'vitest';
import {
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type {
  DreamMapBalanceConfig,
  TerrainBalanceConfig,
} from '../balance/balanceCombatWorldTypes';
import {
  createEmptyContentPack,
  type ArenaPresetBlueprint,
  type InteractableBlueprint,
} from '../blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS, type CustomHandlerCatalog } from '../blueprints/customHandlers';
import { compileInteractableBlueprint } from '../blueprints/interactableCompiler';
import type { ValidationIssue } from '../blueprints/validationTypes';
import {
  computeHitChance,
  createGridCoverView,
  evaluateVisibilityAndCover,
} from '../coverLos';
import {
  blocksLosTile,
  createGridMap,
  getTileDefenseBonus,
  getTileMoveCost,
  posKey,
  setTile,
  TILE_PROPERTIES,
} from '../grid';
import {
  computeReachableTiles,
  findPathAStar,
  hasLineOfSight,
} from '../pathfinding';
import {
  createEmptyGameRegistries,
  type AiBehaviorDefinition,
  type BossDefinition,
  type DomainDefinition,
  type DreamItemDefinition,
  type EnemyDefinition,
  type GameRegistries,
  type InteractableContext,
  type InteractableDefinition,
  type StatusDefinition,
  type VendorDefinition,
} from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import type {
  AiBehaviorId,
  ArenaInteractableState,
  ArenaNodeId,
  BossId,
  DomainId,
  DreamItemId,
  DreamMapNode,
  EnemyId,
  EntityInstanceId,
  HeroClassId,
  HeroState,
  InteractableId,
  ResourceBag,
  StatusId,
  VendorId,
} from '../shared/types';
import { generateArena } from './arenaGenerator';
import { instantiateArenaFromPreset } from './arenaPresets';
import { collectReachableDreamNodeIds, generateDreamMap } from './dreamMapGenerator';

const TEST_DOMAIN_A = 'domain:botany' as DomainId;
const TEST_DOMAIN_B = 'domain:arcane' as DomainId;
const TEST_ITEM_HERB = 'item:moon_herb' as DreamItemId;
const TEST_ITEM_CATALYST = 'item:catalyst' as DreamItemId;
const TEST_STATUS_BLESSING = 'status:blessing' as StatusId;
const TEST_AI_ROAMER = 'ai:custom_roamer' as AiBehaviorId;
const TEST_AI_STATIC = 'ai:static_guard' as AiBehaviorId;
const TEST_ENEMY_ROAMER = 'enemy:roamer_hound' as EnemyId;
const TEST_ENEMY_STATIC = 'enemy:stone_sentry' as EnemyId;
const TEST_BOSS_ID = 'boss:curator' as BossId;
const TEST_INTER_ALTAR = 'interactable:test_altar' as InteractableId;
const TEST_VENDOR_ID = 'vendor:sage' as VendorId;

function buildTestHero(overrides: Partial<HeroState> = {}): HeroState {
  return {
    entityId: 'hero:1' as EntityInstanceId,
    name: 'Tester',
    classId: 'class:archivist' as HeroClassId,
    level: 1,
    xp: 0,
    xpToNextLevel: 100,
    baseStats: {
      speed: 10,
      reflex: 10,
      strength: 10,
      agility: 10,
      intelligence: 10,
    },
    domainLevels: {},
    currentHp: 30,
    currentMana: 10,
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

function makeDomainDef(id: DomainId, name: string): DomainDefinition {
  return {
    id,
    name,
    description: name,
    colorHex: '#34d399',
    iconKey: 'icon',
    statWeights: {},
    preferredClassTags: [],
    preferredWeaponTags: [],
    preferredArmorTags: [],
    preferredShieldTags: [],
    preferredFeatTags: [],
    unlockTiers: [],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    biomeTerrainWeights: { floor: 70, brush: 20, low_cover: 10 },
    titleTemplate: {
      domainGenitive: 'Botaniki',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Ogrodach'],
      secondarySuffixes: ['Cienia'],
    },
  };
}

function makeItemDef(id: DreamItemId, name: string): DreamItemDefinition {
  return {
    id,
    name,
    description: name,
    iconKey: 'item_icon',
    category: 'herb',
    rarity: 'common',
    dreamScoreValue: 10,
    domainAffinity: { [TEST_DOMAIN_A]: 1 },
    tradeValue: 5,
  };
}

function makeStatusDef(id: StatusId, name: string): StatusDefinition {
  return {
    id,
    name,
    description: name,
    iconKey: 'status_icon',
    color: '#38bdf8',
    polarity: 'buff',
    stackPolicy: 'refresh',
    maxStacks: 3,
    tickTiming: 'turn_start',
    decrementTiming: 'turn_end',
  };
}

function makeAiDef(id: AiBehaviorId, usesPatrolWaypoints: boolean): AiBehaviorDefinition {
  return {
    id,
    name: id,
    description: id,
    defaultParams: {},
    usesPatrolWaypoints,
    decideTurn: () => ({
      steps: [],
      updatedMemory: {
        mode: 'patrol',
        patrolIndex: 0,
        patrolDirection: 1,
        turnsSinceLastAbility: 0,
        customFlags: {},
      },
      nextIntent: null,
    }),
  };
}

function makeEnemyDef(
  id: EnemyId,
  aiBehaviorId: AiBehaviorId,
  threatCost = 2,
): EnemyDefinition {
  return {
    id,
    name: id,
    description: id,
    textureKey: id,
    weaponLabel: 'Claw',
    baseStats: {
      speed: 8,
      reflex: 8,
      strength: 8,
      agility: 8,
      intelligence: 5,
    },
    baseHp: 20,
    baseArmor: 0,
    baseEvasion: 0.05,
    attackCategory: 'melee',
    damageType: 'physical',
    attackRange: 1,
    requiresLos: true,
    damageMin: 4,
    damageMax: 6,
    aiBehaviorId,
    abilityIds: [],
    xpReward: 15,
    scoreValue: 20,
    domainAffinities: [TEST_DOMAIN_A],
    domainAffinity: { [TEST_DOMAIN_A]: 1 },
    threatCost,
    minDifficulty: 1,
    lootTable: [],
    essenceMin: 2,
    essenceMax: 4,
  };
}

function makeBossDef(id: BossId, aiBehaviorId: AiBehaviorId): BossDefinition {
  return {
    id,
    name: 'Kurator',
    description: 'Boss testowy',
    textureKey: id,
    weaponLabel: 'Tome',
    baseStats: {
      speed: 10,
      reflex: 10,
      strength: 12,
      agility: 10,
      intelligence: 14,
    },
    baseHp: 80,
    baseArmor: 2,
    baseEvasion: 0.05,
    attackCategory: 'ranged',
    damageType: 'arcane',
    attackRange: 5,
    requiresLos: true,
    damageMin: 8,
    damageMax: 12,
    aiBehaviorId,
    abilityIds: [],
    xpReward: 100,
    scoreValue: 200,
    domainAffinities: [TEST_DOMAIN_A],
    domainAffinity: { [TEST_DOMAIN_A]: 1 },
    threatCost: 10,
    minDifficulty: 1,
    lootTable: [],
    essenceMin: 15,
    essenceMax: 25,
    phases: [],
    clearsMinionsOnDeath: true,
    guaranteedDomainPoints: { [TEST_DOMAIN_A]: 5 },
    guaranteedLoot: [],
    bossScoreValue: 200,
  };
}

function makeVendorDef(id: VendorId): VendorDefinition {
  return {
    id,
    name: 'Kupiec',
    title: 'Kupiec',
    description: 'Kupiec',
    portraitKey: 'vendor',
    greeting: 'Witaj',
    primaryDomainId: TEST_DOMAIN_A,
    generateOffers: () => [],
    canExecuteOffer: () => ({ ok: false }),
    executeOffer: () => ({
      hero: buildTestHero(),
      resources: { items: {}, dreamEssence: 0 },
      domainEvents: [],
      logMessage: '',
      telemetryDomainAffinity: {},
      telemetryScoreValue: 0,
    }),
  };
}

function makeSimpleInteractableDef(id: InteractableId): InteractableDefinition {
  return {
    id,
    name: 'Test Altar',
    description: 'Altar',
    textureKey: id,
    apCost: 1,
    maxUses: 1,
    blocksMovement: true,
    coverLevel: 'half',
    removeOnDeplete: false,
    interactionRange: 1,
    spawnWeight: 10,
    domainAffinities: [TEST_DOMAIN_A],
    domainRewards: { [TEST_DOMAIN_A]: 1 },
    scoreValue: 10,
    tags: ['botany'],
    canInteract: () => ({ allowed: true, effectiveApCost: 1 }),
    executeInteract: (ctx) => ({
      updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
      removeFromArena: false,
      domainRewards: { [TEST_DOMAIN_A]: 1 },
      scoreValue: 10,
      logMessage: 'OK',
    }),
  };
}

function buildTestRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();
  regs.domains.register(makeDomainDef(TEST_DOMAIN_A, 'Botanika'));
  regs.domains.register(makeDomainDef(TEST_DOMAIN_B, 'Arkana'));
  regs.items.register(makeItemDef(TEST_ITEM_HERB, 'Ziele'));
  regs.items.register(makeItemDef(TEST_ITEM_CATALYST, 'Katalizator'));
  regs.statuses.register(makeStatusDef(TEST_STATUS_BLESSING, 'Błogosławieństwo'));
  regs.aiBehaviors.register(makeAiDef(TEST_AI_ROAMER, true));
  regs.aiBehaviors.register(makeAiDef(TEST_AI_STATIC, false));
  regs.enemies.register(makeEnemyDef(TEST_ENEMY_ROAMER, TEST_AI_ROAMER, 2));
  regs.enemies.register(makeEnemyDef(TEST_ENEMY_STATIC, TEST_AI_STATIC, 2));
  regs.bosses.register(makeBossDef(TEST_BOSS_ID, TEST_AI_STATIC));
  regs.vendors.register(makeVendorDef(TEST_VENDOR_ID));
  regs.interactables.register(makeSimpleInteractableDef(TEST_INTER_ALTAR));
  return regs;
}

describe('mapTools: TerrainBalanceConfig, CoverLos, Pathfinding & Interactable/Map Tools', () => {
  it('propagates custom TerrainBalanceConfig via compileTerrainTable into grid, pathfinding, and coverLos', () => {
    expect(compileTerrainTable(DEFAULT_BALANCE_CONFIG.terrain)).toEqual(TILE_PROPERTIES);

    const customTerrain: TerrainBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG.terrain,
      tiles: {
        ...DEFAULT_BALANCE_CONFIG.terrain.tiles,
        brush: {
          ...DEFAULT_BALANCE_CONFIG.terrain.tiles.brush,
          moveCost: 4,
          defenseBonus: 0.25,
          coverLevel: 'full',
        },
        low_cover: {
          ...DEFAULT_BALANCE_CONFIG.terrain.tiles.low_cover,
          blocksLos: true,
        },
      },
    };
    const customTable = compileTerrainTable(customTerrain);

    const grid = createGridMap(6, 3, 'floor');
    setTile(grid, 2, 1, 'brush');
    setTile(grid, 3, 1, 'low_cover');

    expect(getTileMoveCost(grid, 2, 1)).toBe(2);
    expect(getTileMoveCost(grid, 2, 1, customTable)).toBe(4);
    expect(getTileDefenseBonus(grid, 2, 1, customTable)).toBe(0.25);
    expect(blocksLosTile(grid, 3, 1)).toBe(false);
    expect(blocksLosTile(grid, 3, 1, customTable)).toBe(true);

    // Z domyślnym TILE_PROPERTIES LOS przechodzi nad low_cover; z customTable low_cover blokuje wzrok.
    expect(hasLineOfSight(grid, { x: 1, y: 1 }, { x: 4, y: 1 })).toBe(true);
    expect(hasLineOfSight(grid, { x: 1, y: 1 }, { x: 4, y: 1 }, undefined, customTable)).toBe(false);

    // Z kosztem brush = 4 na polu (2,1) bohater o MP=3 nie osiągnie (2,1), ale przy MP=4 koszt wynosi 4.
    const reachableDefault = computeReachableTiles(grid, { x: 1, y: 1 }, 3, {
      blockedKeys: new Set(),
    });
    const reachableCustom = computeReachableTiles(grid, { x: 1, y: 1 }, 3, {
      blockedKeys: new Set(),
      tileTable: customTable,
    });
    expect(reachableDefault.has(posKey({ x: 2, y: 1 }))).toBe(true);
    expect(reachableCustom.has(posKey({ x: 2, y: 1 }))).toBe(false);

    const reachableBudget4 = computeReachableTiles(grid, { x: 1, y: 1 }, 4, {
      blockedKeys: new Set(),
      tileTable: customTable,
    });
    expect(reachableBudget4.get(posKey({ x: 2, y: 1 }))?.cost).toBe(4);

    const path = findPathAStar(grid, { x: 1, y: 1 }, { x: 2, y: 1 }, {
      blockedKeys: new Set(),
      tileTable: customTable,
    });
    expect(path).not.toBeNull();
    expect(path?.[0]).toEqual({ x: 2, y: 1 });

    // Custom TerrainBalanceConfig: low_cover z blocksLos=true blokuje widoczność w createGridCoverView.
    const coverGrid = createGridMap(6, 3, 'floor');
    setTile(coverGrid, 3, 1, 'low_cover');
    const customCoverView = createGridCoverView(coverGrid, { tileTable: customTable });
    const blockedByCustomTerrain = evaluateVisibilityAndCover(
      customCoverView,
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      { tileTable: customTable },
    );
    expect(blockedByCustomTerrain.isVisible).toBe(false);

    // Custom CoverLosBalanceConfig: silniejsza kara półosłony na standardowej niskiej osłonie.
    const halfCoverView = createGridCoverView(coverGrid);
    const defaultReport = evaluateVisibilityAndCover(
      halfCoverView,
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      {
        minRange: 1,
        maxRange: 6,
        requiresLineOfSight: false,
        baseAccuracy: 0.9,
        defenderEvasion: 0,
      },
    );
    const customCombat = {
      ...DEFAULT_BALANCE_CONFIG.combat,
      coverLos: {
        ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
        halfCoverBaseWeight: 0.5,
      },
    };
    const customReport = evaluateVisibilityAndCover(
      halfCoverView,
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      {
        minRange: 1,
        maxRange: 6,
        requiresLineOfSight: false,
        baseAccuracy: 0.9,
        defenderEvasion: 0,
      },
      customCombat,
    );
    expect(customReport.breakdown.coverFactorAvg).toBeCloseTo(0.5, 5);
    expect(customReport.computedHitChance).toBeLessThan(defaultReport.computedHitChance);

    const clearGrid = createGridMap(6, 3, 'floor');
    const clearReport = evaluateVisibilityAndCover(
      createGridCoverView(clearGrid, { tileTable: customTable }),
      { x: 1, y: 1 },
      { x: 3, y: 1 },
      { minRange: 1, maxRange: 6 },
    );
    const hitOverride = computeHitChance(
      clearReport.rays,
      clearReport.isVisible,
      {
        baseAccuracy: 0.95,
        defenderEvasion: 0.2,
        maxRange: 6,
        optimalRange: 4,
      },
      {
        ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
        minBaseCombatAccuracy: 0.95,
      },
    );
    expect(hitOverride.finalHitChance).toBeCloseTo(0.95, 5);
  });

  it('compiles InteractableBlueprint with depletedVisual, keepCoverWhenDepleted, costs, requirements, and custom handler', () => {
    const regs = buildTestRegistries();
    const pack = createEmptyContentPack();
    const issues: ValidationIssue[] = [];

    const bp: InteractableBlueprint = {
      id: 'interactable:arcane_well' as InteractableId,
      name: 'Studnia Arkanów',
      description: 'Wymaga katalizatora i many po oczyszczeniu.',
      textureKey: 'arcane_well',
      depletedVisual: {
        shape: 'shrine',
        primaryColor: 0x334155,
        accentColor: 0x64748b,
      },
      keepCoverWhenDepleted: true,
      apCost: 1,
      maxUses: 1,
      blocksMovement: true,
      coverLevel: 'half',
      removeOnDeplete: false,
      interactionRange: 2,
      spawnWeight: 10,
      domainAffinities: [TEST_DOMAIN_A],
      domainRewards: { [TEST_DOMAIN_A]: 3 },
      scoreValue: 25,
      requireCombatCleared: true,
      itemsConsumed: [{ itemId: TEST_ITEM_CATALYST, quantity: 1 }],
      guaranteedItems: [{ itemId: TEST_ITEM_HERB, quantity: 2 }],
      spendMana: 4,
      healHp: 6,
      restoreMana: 2,
      dreamEssenceGained: 12,
      statusesAppliedToHero: [
        { statusId: TEST_STATUS_BLESSING, remainingTurns: 2, stacks: 1 },
      ],
      floatingText: { text: '+12 Esencji', color: '#38bdf8' },
      changeSelfTileTo: 'brush',
    };

    const compiled = compileInteractableBlueprint(
      bp,
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      issues,
    );

    expect(issues).toHaveLength(0);
    expect(compiled.depletedVisual?.shape).toBe('shrine');
    expect(compiled.keepCoverWhenDepleted).toBe(true);
    expect(compiled.validateReferences?.(regs)).toEqual([]);

    const baseInter: ArenaInteractableState = {
      instanceId: 'inter_1',
      interactableId: bp.id,
      pos: { x: 2, y: 2 },
      usesRemaining: 1,
      stateFlags: {},
    };
    const makeCtx = (
      heroMana: number,
      resources: ResourceBag,
      isArenaCleared: boolean,
    ): InteractableContext => ({
      grid: createGridMap(5, 5, 'floor'),
      heroPos: { x: 1, y: 2 },
      interactable: baseInter,
      hero: buildTestHero({ currentMana: heroMana }),
      resources,
      registries: regs,
      rng: new SeededRng(42),
      difficultyLevel: 1,
      isArenaCleared,
    });

    // Blokada przed wyczyszczeniem walki
    expect(compiled.canInteract(makeCtx(10, { items: { [TEST_ITEM_CATALYST]: 1 }, dreamEssence: 0 }, false)).allowed).toBe(false);
    // Blokada przy braku many
    expect(compiled.canInteract(makeCtx(2, { items: { [TEST_ITEM_CATALYST]: 1 }, dreamEssence: 0 }, true)).allowed).toBe(false);
    // Blokada przy braku wymaganego przedmiotu
    expect(compiled.canInteract(makeCtx(10, { items: {}, dreamEssence: 0 }, true)).allowed).toBe(false);

    // Poprawne warunki
    const okCheck = compiled.canInteract(
      makeCtx(10, { items: { [TEST_ITEM_CATALYST]: 1 }, dreamEssence: 0 }, true),
    );
    expect(okCheck.allowed).toBe(true);
    expect(okCheck.effectiveApCost).toBe(0);

    const exec = compiled.executeInteract(
      makeCtx(10, { items: { [TEST_ITEM_CATALYST]: 1 }, dreamEssence: 0 }, true),
    );
    expect(exec.updatedInteractable.usesRemaining).toBe(0);
    expect(exec.itemsConsumed).toEqual([{ itemId: TEST_ITEM_CATALYST, quantity: 1 }]);
    expect(exec.itemsGained).toEqual([{ itemId: TEST_ITEM_HERB, quantity: 2 }]);
    expect(exec.spendMana).toBe(4);
    expect(exec.healHp).toBe(6);
    expect(exec.restoreMana).toBe(2);
    expect(exec.dreamEssenceGained).toBe(12);
    expect(exec.statusesAppliedToHero?.[0]?.statusId).toBe(TEST_STATUS_BLESSING);
    expect(exec.floatingText).toEqual({ text: '+12 Esencji', color: '#38bdf8' });
    expect(exec.tileChanges).toEqual([{ pos: { x: 2, y: 2 }, newTile: 'brush' }]);

    // Custom handler escape hatch
    const customHandlers: CustomHandlerCatalog = {
      ...EMPTY_CUSTOM_HANDLERS,
      interactables: {
        'handler:custom_shrine': {
          canInteract: () => ({ allowed: false, reason: 'Zablokowane testowo', effectiveApCost: 2 }),
          executeInteract: (ctx) => ({
            updatedInteractable: { ...ctx.interactable, usesRemaining: 0 },
            removeFromArena: true,
            domainRewards: { [TEST_DOMAIN_B]: 4 },
            scoreValue: 50,
            logMessage: 'Custom',
          }),
        },
      },
    };
    const customIssues: ValidationIssue[] = [];
    const customDef = compileInteractableBlueprint(
      {
        ...bp,
        id: 'interactable:custom_hooked' as InteractableId,
        customHandlerId: 'handler:custom_shrine',
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      customHandlers,
      customIssues,
    );
    expect(customIssues).toHaveLength(0);
    expect(customDef.canInteract(makeCtx(10, { items: {}, dreamEssence: 0 }, true))).toEqual({
      allowed: false,
      reason: 'Zablokowane testowo',
      effectiveApCost: 2,
    });
    expect(customDef.executeInteract(makeCtx(10, { items: {}, dreamEssence: 0 }, true)).logMessage).toBe('Custom');

    // Walidacja brakujących referencji i brakującego customHandlerId
    const badBp: InteractableBlueprint = {
      ...bp,
      id: 'interactable:broken' as InteractableId,
      domainAffinities: ['domain:missing' as DomainId],
      domainRewards: { ['domain:missing_reward' as DomainId]: 1 },
      guaranteedItems: [{ itemId: 'item:missing_a' as DreamItemId, quantity: 1 }],
      bonusItems: [{ itemId: 'item:missing_b' as DreamItemId, minQty: 1, maxQty: 1, chance: 1 }],
      itemsConsumed: [{ itemId: 'item:missing_c' as DreamItemId, quantity: 1 }],
      statusesAppliedToHero: [{ statusId: 'status:missing' as StatusId, remainingTurns: 1, stacks: 1 }],
      customHandlerId: 'handler:unknown',
    };
    const badIssues: ValidationIssue[] = [];
    const badDef = compileInteractableBlueprint(
      badBp,
      pack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      badIssues,
    );
    expect(badIssues.some((i) => i.code === 'MISSING_CUSTOM_HANDLER')).toBe(true);
    expect(badDef.validateReferences?.(regs).length).toBe(6);
  });

  it('uses AiBehaviorDefinition.usesPatrolWaypoints instead of hardcoded id, honors ArenaGenBalanceConfig, and instantiates ArenaPresetBlueprint', () => {
    const regs = buildTestRegistries();

    const customBalance: GameBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG,
      arenaGen: {
        ...DEFAULT_BALANCE_CONFIG.arenaGen,
        dimensionsByNodeType: {
          ...DEFAULT_BALANCE_CONFIG.arenaGen.dimensionsByNodeType,
          combat_arena: { width: 15, height: 11 },
        },
        encounterBudgets: {
          ...DEFAULT_BALANCE_CONFIG.arenaGen.encounterBudgets,
          combat_arena: {
            baseBudget: 4,
            perDifficulty: 0,
            minBudget: 4,
            maxEnemies: 2,
          },
        },
      },
    };

    const node: DreamMapNode = {
      id: 'node_patrol' as ArenaNodeId,
      layer: 1,
      slotIndex: 0,
      type: 'combat_arena',
      seed: 98765,
      difficultyLevel: 1,
      themeDomainId: TEST_DOMAIN_A,
      nextNodeIds: [],
      status: 'available',
    };

    let entitySeq = 0;
    let interSeq = 0;
    const generated = generateArena(
      {
        node,
        registries: regs,
        nextEntityId: () => `e_${++entitySeq}` as EntityInstanceId,
        nextInteractableId: () => `i_${++interSeq}`,
      },
      customBalance,
    );

    expect(generated.grid.width).toBe(15);
    expect(generated.grid.height).toBe(11);
    const roamers = generated.enemies.filter((e) => e.definitionId === TEST_ENEMY_ROAMER);
    const statics = generated.enemies.filter((e) => e.definitionId === TEST_ENEMY_STATIC);
    expect(roamers.length + statics.length).toBeGreaterThan(0);
    for (const r of roamers) {
      expect(r.patrolWaypoints?.length).toBeGreaterThanOrEqual(1);
    }
    for (const s of statics) {
      expect(s.patrolWaypoints).toBeUndefined();
    }

    // Sprawdzenie instantiateArenaFromPreset bezpośrednio oraz poprzez node.presetId i presetSelectionChanceByNodeType
    const preset: ArenaPresetBlueprint = {
      id: 'arena_preset:test_sanctum',
      name: 'Testowy Preset',
      nodeType: 'boss_arena',
      width: 10,
      height: 7,
      tiles: Array.from({ length: 70 }, (_, idx) => {
        const x = idx % 10;
        const y = Math.floor(idx / 10);
        if (x === 0 || y === 0 || x === 9 || y === 6) return 'wall';
        if (x === 8 && y === 3) return 'exit_portal';
        return 'floor';
      }),
      heroStartPos: { x: 1, y: 3 },
      exitPortalPos: { x: 8, y: 3 },
      enemies: [
        { definitionKind: 'boss', definitionId: TEST_BOSS_ID, pos: { x: 7, y: 3 } },
        { definitionKind: 'enemy', definitionId: TEST_ENEMY_ROAMER, pos: { x: 5, y: 2 } },
      ],
      interactables: [
        { interactableId: TEST_INTER_ALTAR, pos: { x: 3, y: 1 } },
        { interactableId: 'interactable:nonexistent' as InteractableId, pos: { x: 4, y: 1 } },
      ],
    };

    let uid = 0;
    const fromPreset = instantiateArenaFromPreset(preset, regs, new SeededRng(55), {
      difficultyLevel: 3,
      nextUid: () => `u_${++uid}`,
      balance: customBalance,
    });
    expect(fromPreset.grid.width).toBe(10);
    expect(fromPreset.grid.height).toBe(7);
    expect(fromPreset.enemies).toHaveLength(2);
    expect(fromPreset.enemies.find((e) => e.definitionId === TEST_ENEMY_ROAMER)?.patrolWaypoints?.length).toBeGreaterThanOrEqual(1);
    expect(fromPreset.interactables).toHaveLength(1);
    expect(fromPreset.interactables[0]?.interactableId).toBe(TEST_INTER_ALTAR);

    const presetNode: DreamMapNode = {
      ...node,
      id: 'node_preset' as ArenaNodeId,
      type: 'boss_arena',
      presetId: preset.id,
    };
    const viaGenerateArena = generateArena(
      {
        node: presetNode,
        registries: regs,
        nextEntityId: () => `pe_${++entitySeq}` as EntityInstanceId,
        nextInteractableId: () => `pi_${++interSeq}`,
        presets: [preset],
      },
      customBalance,
    );
    expect(viaGenerateArena.grid.width).toBe(10);
    expect(viaGenerateArena.enemies).toHaveLength(2);
  });

  it('honors DreamMapBalanceConfig overrides in generateDreamMap', () => {
    const regs = buildTestRegistries();
    const customDreamMap: DreamMapBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG.dreamMap,
      minLayers: 7,
      maxLayers: 7,
      baseLayers: 7,
      midLayerWidthMin: 4,
      midLayerWidthMax: 4,
      difficultyCurve: {
        layerStepSize: 1,
        layerGainPerStep: 2,
        nodeTypeOffset: {
          combat_arena: 0,
          resource_grove: 0,
          elite_arena: 3,
          vendor_camp: 0,
          boss_arena: 5,
        },
      },
      previewEnemyCountRanges: {
        combat_arena: { min: 5, max: 5 },
        resource_grove: { min: 2, max: 2 },
        elite_arena: { min: 4, max: 4 },
        vendor_camp: { min: 0, max: 0 },
        boss_arena: { min: 1, max: 1 },
      },
    };

    const map = generateDreamMap(
      {
        mapSeed: 2026,
        dreamDifficultyLevel: 2,
        registries: regs,
      },
      customDreamMap,
    );

    expect(map.totalLayers).toBe(7);
    expect(map.layerNodeIds[2]).toHaveLength(4);
    for (const n of Object.values(map.nodesById)) {
      if (n.type === 'combat_arena') {
        expect(n.previewEnemyCount).toBe(5);
        expect(n.difficultyLevel).toBe(2 + n.layer * 2);
      } else if (n.type === 'boss_arena') {
        expect(n.difficultyLevel).toBe(2 + n.layer * 2 + 5);
      }
    }

    const reachable = collectReachableDreamNodeIds(map);
    const bossNode = Object.values(map.nodesById).find((n) => n.type === 'boss_arena');
    expect(bossNode).toBeDefined();
    if (bossNode) {
      expect(reachable.has(bossNode.id)).toBe(true);
    }
  });
});
