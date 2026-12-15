import { describe, expect, it } from 'vitest';
import { createGameRegistries } from '../../content';
import { MemoryStorageAdapter } from '../../core/persistence/storageAdapter';
import type { DomainEvent } from '../../core/shared/domainEvents';
import type {
  AbilityId,
  BossId,
  EnemyId,
  EntityInstanceId,
  StatusId,
} from '../../core/shared/ids';
import { TypedEventBus } from '../../events';
import { createGameRuntime } from '../../runtime';
import {
  buildCombatPlaybackPlan,
  computeMissTrajectoryGeometry,
} from './combatPlaybackPlan';
import {
  applyEventToVisualSnapshot,
  cloneVisualBoardSnapshot,
  createVisualBoardSnapshot,
  toVisualVitalsPayload,
} from './visualBoardState';

const HERO_ID = 'inst:entity:hero_1' as EntityInstanceId;
const ENEMY_1 = 'inst:entity:enemy_1' as EntityInstanceId;
const ENEMY_2 = 'inst:entity:enemy_2' as EntityInstanceId;
const BOSS_1 = 'inst:entity:boss_1' as EntityInstanceId;
const SUMMON_1 = 'inst:entity:summon_1' as EntityInstanceId;

describe('buildCombatPlaybackPlan', () => {
  it('wchłania DamageDealt(fromAttackResolved: true), ale zachowuje :counter jako counter_attack', () => {
    const events: DomainEvent[] = [
      {
        type: 'AttackResolved',
        attackerId: HERO_ID,
        attackerName: 'Bohater',
        targetId: ENEMY_1,
        targetName: 'Strażnik',
        attackerPos: { x: 2, y: 2 },
        targetPos: { x: 3, y: 2 },
        attackCategory: 'melee',
        damageType: 'physical',
        hit: true,
        evaded: false,
        blocked: false,
        crit: false,
        damage: 12,
        hitChance: 0.95,
        effectiveCover: 'none',
        remainingHpAfter: 18,
      },
      {
        type: 'DamageDealt',
        sourceId: 'weapon:iron_sword',
        sourceEntityId: HERO_ID,
        targetId: ENEMY_1,
        targetPos: { x: 3, y: 2 },
        amount: 12,
        damageType: 'physical',
        remainingHpAfter: 18,
        fromAttackResolved: true,
      },
      {
        type: 'StatusApplied',
        entityId: ENEMY_1,
        statusId: 'status:bleeding' as StatusId,
        stacks: 1,
        durationTurns: 2,
      },
      {
        type: 'DamageDealt',
        sourceId: 'enemy:runic_sentinel:counter',
        sourceEntityId: ENEMY_1,
        targetId: HERO_ID,
        targetPos: { x: 2, y: 2 },
        amount: 4,
        damageType: 'arcane',
        remainingHpAfter: 36,
      },
    ];

    const plan = buildCombatPlaybackPlan(events);
    expect(plan).toHaveLength(2);
    expect(plan[0]?.kind).toBe('attack');
    if (plan[0]?.kind === 'attack') {
      expect(plan[0].pairedEvents.map((e) => e.type)).toEqual(['StatusApplied']);
      expect(plan[0].emittedEvents.some((e) => e.type === 'DamageDealt')).toBe(false);
    }
    expect(plan[1]?.kind).toBe('counter_attack');
    if (plan[1]?.kind === 'counter_attack') {
      expect(plan[1].event.amount).toBe(4);
      expect(plan[1].event.sourceId).toBe('enemy:runic_sentinel:counter');
    }
  });

  it('pomija bezczynne tury AI (TurnStarted -> TurnEnded) i dodaje turn_end_pause między aktywnymi wrogami', () => {
    const events: DomainEvent[] = [
      { type: 'EnemyTurnPhaseStarted', turn: 1, enemyCount: 3 },
      {
        type: 'TurnStarted',
        turn: 1,
        activeEntityId: ENEMY_1,
        isHero: false,
        actorName: 'Bezczynny Zwiadowca',
        actorPos: { x: 8, y: 8 },
      },
      { type: 'TurnEnded', turn: 1, activeEntityId: ENEMY_1 },
      {
        type: 'TurnStarted',
        turn: 1,
        activeEntityId: ENEMY_2,
        isHero: false,
        actorName: 'Aktywny Wilk',
        actorPos: { x: 5, y: 2 },
      },
      {
        type: 'EntityMoved',
        entityId: ENEMY_2,
        from: { x: 5, y: 2 },
        to: { x: 4, y: 2 },
        path: [{ x: 4, y: 2 }],
        moveKind: 'walk',
      },
      { type: 'TurnEnded', turn: 1, activeEntityId: ENEMY_2 },
      {
        type: 'TurnStarted',
        turn: 1,
        activeEntityId: BOSS_1,
        isHero: false,
        actorName: 'Strażnik Lasu',
        actorPos: { x: 6, y: 4 },
      },
      {
        type: 'EnemyTelegraphed',
        sourceEntityId: BOSS_1,
        telegraphId: 'tele_1',
        tiles: [{ x: 2, y: 2 }],
        triggersOnTurn: 2,
        damageType: 'nature',
        label: 'Ciernie',
      },
      { type: 'TurnEnded', turn: 1, activeEntityId: BOSS_1 },
      {
        type: 'TurnStarted',
        turn: 2,
        activeEntityId: HERO_ID,
        isHero: true,
        actorName: 'Bohater',
        actorPos: { x: 2, y: 2 },
      },
    ];

    const plan = buildCombatPlaybackPlan(events);
    expect(plan.map((s) => s.kind)).toEqual([
      'enemy_turn_banner',
      'turn_banner', // ENEMY_2 (aktywny)
      'move',
      'turn_end_pause', // pomiędzy ENEMY_2 a BOSS_1
      'turn_banner', // BOSS_1 (aktywny)
      'telegraph_mark',
      'turn_banner', // HERO (brak turn_end_pause po ostatnim wrogu)
    ]);
  });

  it('grupuje AbilityCast wraz z DamageDealt, AbilityMissed, StatusApplied, push i odracza EntityDefeated po zaklęciu', () => {
    const events: DomainEvent[] = [
      {
        type: 'AbilityCast',
        casterId: HERO_ID,
        casterName: 'Arkanista',
        casterPos: { x: 1, y: 1 },
        abilityId: 'ability:arcane_lance' as AbilityId,
        abilityName: 'Lanca Arkanów',
        targetPos: { x: 4, y: 1 },
        affectedTiles: [
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 4, y: 1 },
        ],
        vfxKind: 'beam',
        vfxColor: 0x7c3aed,
        vfxSecondaryColor: 0xe9d5ff,
        targetOutcomes: [
          {
            targetId: ENEMY_1,
            targetPos: { x: 2, y: 1 },
            targetName: 'Grzyb',
            hit: true,
            hitChance: 0.9,
            effectiveCover: 'none',
          },
          {
            targetId: ENEMY_2,
            targetPos: { x: 4, y: 1 },
            targetName: 'Zwiadowca',
            hit: false,
            hitChance: 0.55,
            effectiveCover: 'half',
            missReason: 'cover',
            coverObstacleTile: { x: 3, y: 1 },
            coverObstaclePoint: { x: 3.5, y: 1.5 },
            missSide: -1,
          },
        ],
      },
      {
        type: 'AbilityMissed',
        casterId: HERO_ID,
        casterName: 'Arkanista',
        abilityId: 'ability:arcane_lance' as AbilityId,
        abilityName: 'Lanca Arkanów',
        targetId: ENEMY_2,
        targetName: 'Zwiadowca',
        targetPos: { x: 4, y: 1 },
        hitChance: 0.55,
        effectiveCover: 'half',
        missReason: 'cover',
        coverObstacleTile: { x: 3, y: 1 },
        coverObstaclePoint: { x: 3.5, y: 1.5 },
        missSide: -1,
      },
      {
        type: 'DamageDealt',
        sourceId: 'ability:arcane_lance',
        sourceEntityId: HERO_ID,
        targetId: ENEMY_1,
        targetPos: { x: 2, y: 1 },
        amount: 20,
        damageType: 'arcane',
        remainingHpAfter: 0,
      },
      {
        type: 'EntityDefeated',
        entityId: ENEMY_1,
        pos: { x: 2, y: 1 },
        isHero: false,
      },
      {
        type: 'StatusApplied',
        entityId: ENEMY_2,
        statusId: 'status:weakened' as StatusId,
        stacks: 1,
        durationTurns: 2,
      },
      {
        type: 'EntityMoved',
        entityId: ENEMY_2,
        from: { x: 4, y: 1 },
        to: { x: 5, y: 1 },
        path: [{ x: 5, y: 1 }],
        moveKind: 'push',
      },
    ];

    const plan = buildCombatPlaybackPlan(events);
    expect(plan.map((s) => s.kind)).toEqual(['ability', 'defeat']);

    const abStep = plan[0];
    expect(abStep?.kind).toBe('ability');
    if (abStep?.kind === 'ability') {
      expect(abStep.missedEvents).toHaveLength(1);
      expect(abStep.consequences.map((c) => c.type)).toEqual([
        'DamageDealt',
        'StatusApplied',
        'EntityMoved',
      ]);
      expect(abStep.emittedEvents.map((e) => e.type)).toEqual([
        'AbilityCast',
        'AbilityMissed',
        'DamageDealt',
        'StatusApplied',
        'EntityMoved',
      ]);
    }
  });

  it('grupuje BossPhaseChanged z sąsiednimi TileChanged oraz StatusTicked z StatusExpired i DamageDealt', () => {
    const events: DomainEvent[] = [
      {
        type: 'StatusTicked',
        entityId: ENEMY_1,
        statusId: 'status:bleeding' as StatusId,
        damageOrHeal: -3,
      },
      {
        type: 'StatusExpired',
        entityId: ENEMY_1,
        statusId: 'status:bleeding' as StatusId,
      },
      {
        type: 'DamageDealt',
        sourceId: 'status:bleeding',
        sourceEntityId: ENEMY_1,
        targetId: ENEMY_1,
        amount: 3,
        damageType: 'true',
        remainingHpAfter: 12,
      },
      {
        type: 'TileChanged',
        pos: { x: 3, y: 3 },
        previousTile: 'floor',
        newTile: 'hazard',
      },
      {
        type: 'BossPhaseChanged',
        bossEntityId: BOSS_1,
        bossId: 'boss:thorn_warden' as BossId,
        phaseIndex: 1,
        title: 'Gniew Cierni',
      },
      {
        type: 'CombatLogAdded',
        turn: 2,
        text: 'Arena pokrywa się cierniami!',
        category: 'combat',
      },
    ];

    const plan = buildCombatPlaybackPlan(events);
    expect(plan.map((s) => s.kind)).toEqual(['status_tick', 'boss_phase']);
    if (plan[0]?.kind === 'status_tick') {
      expect(plan[0].expiredEvent?.statusId).toBe('status:bleeding');
      expect(plan[0].consequenceEvent?.type).toBe('DamageDealt');
    }
    if (plan[1]?.kind === 'boss_phase') {
      expect(plan[1].tileChanges).toHaveLength(1);
      expect(plan[1].event.phaseIndex).toBe(1);
      expect(plan[1].emittedEvents.map((e) => e.type)).toEqual([
        'TileChanged',
        'BossPhaseChanged',
        'CombatLogAdded',
      ]);
    }
  });
});

describe('computeMissTrajectoryGeometry', () => {
  it('zwraca cover_ricochet w punkcie przeszkody dla missReason="cover"', () => {
    const geom = computeMissTrajectoryGeometry({
      attackerPx: { x: 48, y: 48 },
      targetPx: { x: 240, y: 48 },
      tileSize: 48,
      missReason: 'cover',
      isMagic: false,
      obstaclePx: { x: 144, y: 48 },
      missSide: 1,
    });

    expect(geom).toEqual({
      endPx: { x: 144, y: 48 },
      impactKind: 'cover_ricochet',
      dodgeVectorPx: null,
    });
  });

  it('oblicza prostopadły dodgeVectorPx (13px * missSide) oraz przelot +0.65 tileSize dla missReason="evaded"', () => {
    const geom = computeMissTrajectoryGeometry({
      attackerPx: { x: 0, y: 0 },
      targetPx: { x: 100, y: 0 },
      tileSize: 48,
      missReason: 'evaded',
      isMagic: false,
      missSide: -1,
    });

    expect(geom.impactKind).toBe('floor_stick');
    expect(geom.dodgeVectorPx?.x).toBeCloseTo(0, 5);
    expect(geom.dodgeVectorPx?.y).toBeCloseTo(-13, 5);
    expect(geom.endPx.x).toBeCloseTo(100 + 0.65 * 48, 5);
    expect(geom.endPx.y).toBeCloseTo(0, 5);
  });

  it('odchyla trajektorię o ±17 stopni i przedłuża o +0.75 tileSize dla missReason="inaccurate" oraz używa spell_fizzle dla magii', () => {
    const geom = computeMissTrajectoryGeometry({
      attackerPx: { x: 0, y: 0 },
      targetPx: { x: 100, y: 0 },
      tileSize: 48,
      missReason: 'inaccurate',
      isMagic: true,
      missSide: 1,
    });

    const rad = (17 * Math.PI) / 180;
    const expectedDist = 100 + 0.75 * 48;
    expect(geom.impactKind).toBe('spell_fizzle');
    expect(geom.dodgeVectorPx).toBeNull();
    expect(geom.endPx.x).toBeCloseTo(Math.cos(rad) * expectedDist, 4);
    expect(geom.endPx.y).toBeCloseTo(Math.sin(rad) * expectedDist, 4);
  });
});

describe('visualBoardState (createVisualBoardSnapshot & applyEventToVisualSnapshot)', () => {
  it('tworzy snapshot bez pola intent, klonuje siatkę i aktualizuje wszystkie stany krok po kroku', () => {
    const runtime = createGameRuntime({
      storage: new MemoryStorageAdapter(),
      bus: new TypedEventBus(),
      masterSeed: 777,
    });

    const firstBook = Object.keys(runtime.getState().booksById)[0]!;
    runtime.dispatch({ type: 'ritual/open' });
    runtime.dispatch({ type: 'ritual/commit_books', bookIds: [firstBook] });
    runtime.dispatch({ type: 'ritual/select_hero', candidateIndex: 0 });
    const startNodeId = runtime.getState().activeDream!.mapState!.startNodeIds[0]!;
    runtime.dispatch({ type: 'dream/enter_node', nodeId: startNodeId });

    const registries = createGameRegistries();
    const state = runtime.getState();
    const snap = createVisualBoardSnapshot(state, registries);
    expect(snap).not.toBeNull();
    if (!snap) return;

    const working = cloneVisualBoardSnapshot(snap);
    const heroSnap = working.entities.get(working.heroEntityId)!;
    const firstEnemy = [...working.entities.values()].find((e) => !e.isHero)!;
    expect(firstEnemy).toBeDefined();
    expect('intent' in heroSnap).toBe(false);
    expect('intent' in firstEnemy!).toBe(false);

    // Ruch bohatera w prawo -> facing = 'E', potem w lewo -> facing = 'W'
    applyEventToVisualSnapshot(working, {
      type: 'EntityMoved',
      entityId: working.heroEntityId,
      from: { x: 2, y: 2 },
      to: { x: 4, y: 2 },
      path: [
        { x: 3, y: 2 },
        { x: 4, y: 2 },
      ],
      moveKind: 'walk',
    });
    expect(heroSnap.pos).toEqual({ x: 4, y: 2 });
    expect(heroSnap.facing).toBe('E');

    applyEventToVisualSnapshot(working, {
      type: 'EntityMoved',
      entityId: working.heroEntityId,
      from: { x: 4, y: 2 },
      to: { x: 3, y: 2 },
      path: [{ x: 3, y: 2 }],
      moveKind: 'walk',
    });
    expect(heroSnap.facing).toBe('W');

    // Obrażenia, leczenie, statusy
    applyEventToVisualSnapshot(working, {
      type: 'AttackResolved',
      attackerId: firstEnemy!.entityId,
      attackerName: firstEnemy!.name,
      targetId: working.heroEntityId,
      targetName: heroSnap.name,
      attackerPos: firstEnemy!.pos,
      targetPos: heroSnap.pos,
      attackCategory: 'melee',
      damageType: 'physical',
      hit: true,
      evaded: false,
      blocked: false,
      crit: false,
      damage: 7,
      hitChance: 0.9,
      effectiveCover: 'none',
      remainingHpAfter: 15,
    });
    expect(heroSnap.currentHp).toBe(15);

    applyEventToVisualSnapshot(working, {
      type: 'EntityHealed',
      entityId: working.heroEntityId,
      amount: 5,
      currentHpAfter: 20,
    });
    expect(heroSnap.currentHp).toBe(20);

    applyEventToVisualSnapshot(working, {
      type: 'StatusApplied',
      entityId: firstEnemy!.entityId,
      statusId: 'status:poisoned' as StatusId,
      stacks: 2,
      durationTurns: 3,
    });
    expect(firstEnemy!.statuses).toHaveLength(1);
    applyEventToVisualSnapshot(working, {
      type: 'StatusExpired',
      entityId: firstEnemy!.entityId,
      statusId: 'status:poisoned' as StatusId,
    });
    expect(firstEnemy!.statuses).toHaveLength(0);

    // Telegrafy i zmiana kafelka (nie mutuje oryginalnego snapshota!)
    applyEventToVisualSnapshot(working, {
      type: 'EnemyTelegraphed',
      sourceEntityId: firstEnemy!.entityId,
      telegraphId: 'tele_test',
      tiles: [{ x: 3, y: 2 }],
      triggersOnTurn: 2,
      damageType: 'fire',
      label: 'Ogień',
    });
    expect(working.activeTelegraphs).toHaveLength(1);
    applyEventToVisualSnapshot(working, {
      type: 'TelegraphTriggered',
      telegraphId: 'tele_test',
      tiles: [{ x: 3, y: 2 }],
      damageType: 'fire',
    });
    expect(working.activeTelegraphs).toHaveLength(0);

    const origTile = snap.grid.tiles[1 * snap.grid.width + 1];
    applyEventToVisualSnapshot(working, {
      type: 'TileChanged',
      pos: { x: 1, y: 1 },
      previousTile: origTile ?? 'floor',
      newTile: 'hazard',
    });
    expect(working.grid.tiles[1 * working.grid.width + 1]).toBe('hazard');
    expect(snap.grid.tiles[1 * snap.grid.width + 1]).toBe(origTile);

    // Przyzwanie nowej jednostki oraz zmiana fazy bossa
    const summonDefId = registries.enemies.ids()[0] as EnemyId;
    applyEventToVisualSnapshot(working, {
      type: 'EntitySummoned',
      entityId: SUMMON_1,
      pos: { x: 5, y: 5 },
      definitionKind: 'enemy',
      definitionId: summonDefId,
      name: 'Cień',
      maxHp: 14,
      facing: 'W',
    });
    const summoned = working.entities.get(SUMMON_1);
    expect(summoned?.alive).toBe(true);
    expect(summoned?.currentHp).toBe(14);

    applyEventToVisualSnapshot(working, {
      type: 'BossPhaseChanged',
      bossEntityId: firstEnemy!.entityId,
      bossId: 'boss:thorn_warden' as BossId,
      phaseIndex: 2,
      title: 'Furia',
    });
    expect(firstEnemy!.bossPhaseIndex).toBe(2);

    // Witalsy i porażka
    applyEventToVisualSnapshot(working, {
      type: 'EntityDefeated',
      entityId: SUMMON_1,
      pos: { x: 5, y: 5 },
      isHero: false,
    });
    expect(summoned?.alive).toBe(false);
    expect(summoned?.currentHp).toBe(0);

    const vitals = toVisualVitalsPayload(working);
    expect(vitals.heroCurrentHp).toBe(20);
    expect(vitals.enemyHpById[SUMMON_1]).toBe(0);
    expect(vitals.enemyHpById[firstEnemy!.entityId]).toBe(firstEnemy!.currentHp);

    applyEventToVisualSnapshot(working, {
      type: 'HeroDefeated',
      entityId: working.heroEntityId,
    });
    expect(working.activePhase).toBe('hero_defeated');
    expect(heroSnap.alive).toBe(false);
    expect(heroSnap.currentHp).toBe(0);

    runtime.dispose();
  });
});
