import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import { compileAiBehaviorBlueprint } from '../blueprints/aiCompiler';
import {
  createEmptyContentPack,
  type AiBehaviorBlueprint,
  type BossBlueprint,
  type ContentPack,
  type EnemyBlueprint,
  type EnemyWeaponProfileBlueprint,
} from '../blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS, type CustomHandlerCatalog } from '../blueprints/customHandlers';
import { compileBossBlueprint, compileEnemyBlueprint } from '../blueprints/enemyCompiler';
import type { ValidationIssue } from '../blueprints/validationTypes';
import { initArenaCombat, stepArenaCombat } from '../combat/combatEngine';
import { createGridMap } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type GameRegistries,
} from '../registry/GameRegistries';
import type {
  AbilityDefinition,
  HeroClassDefinition,
  StatusDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import { SeededRng } from '../rng';
import type { ArenaNodeId, BossId, EnemyId, EntityInstanceId } from '../shared/types';
import { simulateBossScalingCurve, simulateEncounter } from './combatSimulator';

function createSimulatorTestFixture(balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG): {
  readonly registries: GameRegistries;
  readonly issues: readonly ValidationIssue[];
} {
  const regs = createEmptyGameRegistries();
  const issues: ValidationIssue[] = [];

  const statuses: readonly StatusDefinition[] = [
    {
      id: 'status:bleeding',
      name: 'Krwawienie',
      description: 'Zadaje obrażenia na start tury.',
      iconKey: 'st_bleed',
      color: '#ef4444',
      polarity: 'debuff',
      stackPolicy: 'stack_intensity',
      maxStacks: 5,
      tickTiming: 'turn_start',
      decrementTiming: 'turn_end',
      onTick: (ctx) => [
        {
          type: 'deal_damage',
          targetEntityId: ctx.actor.entityId,
          amount: 2 * ctx.status.stacks,
          damageType: 'piercing',
          sourceId: 'status:bleeding',
        },
      ],
    },
    {
      id: 'status:burning',
      name: 'Podpalenie',
      description: 'Obrażenia od ognia na start tury.',
      iconKey: 'st_burn',
      color: '#f97316',
      polarity: 'debuff',
      stackPolicy: 'refresh',
      maxStacks: 3,
      tickTiming: 'turn_start',
      decrementTiming: 'turn_end',
      onTick: (ctx) => [
        {
          type: 'deal_damage',
          targetEntityId: ctx.actor.entityId,
          amount: 3,
          damageType: 'fire',
          sourceId: 'status:burning',
        },
      ],
    },
    {
      id: 'status:sundered',
      name: 'Rozbity Pancerz',
      description: 'Obniża pancerz celu.',
      iconKey: 'st_sunder',
      color: '#eab308',
      polarity: 'debuff',
      stackPolicy: 'refresh',
      maxStacks: 3,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      staticModifiers: [{ sourceId: 'status:sundered', target: 'armorRating', op: 'flat', value: -3 }],
    },
    {
      id: 'status:haste',
      name: 'Przyspieszenie',
      description: '+2 punkty ruchu na turę.',
      iconKey: 'st_haste',
      color: '#38bdf8',
      polarity: 'buff',
      stackPolicy: 'refresh',
      maxStacks: 1,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      staticModifiers: [{ sourceId: 'status:haste', target: 'movementPoints', op: 'flat', value: 2 }],
    },
  ];
  regs.statuses.registerMany(statuses);

  const abilities: readonly AbilityDefinition[] = [
    {
      id: 'ability:battle_focus',
      name: 'Skupienie Bitewne',
      description: '0 AP: +1 AP i Przyspieszenie.',
      iconKey: 'ab_focus',
      source: 'domain',
      apCost: 0,
      manaCost: 4,
      cooldownTurns: 3,
      targeting: { kind: 'self' },
      tags: ['domain', 'buff'],
      unavoidable: true,
      execute(ctx) {
        return {
          effects: [
            { type: 'grant_ap', targetEntityId: ctx.caster.entityId, amount: 1, sourceId: 'ability:battle_focus' },
            {
              type: 'apply_status',
              targetEntityId: ctx.caster.entityId,
              statusId: 'status:haste',
              durationTurns: 1,
              stacks: 1,
              sourceEntityId: ctx.caster.entityId,
            },
          ],
          telemetryScore: 8,
        };
      },
    },
    {
      id: 'ability:whirlwind',
      name: 'Młyniec Ostrza',
      description: 'Atak obszarowy wręcz wokół rzucającego.',
      iconKey: 'ab_whirlwind',
      source: 'class',
      apCost: 2,
      manaCost: 6,
      cooldownTurns: 2,
      targeting: { kind: 'aoe_radius', minRange: 0, maxRange: 0, radius: 1, requiresLos: false, includeSelf: false },
      tags: ['class', 'melee', 'aoe'],
      bypassCoverCheck: true,
      unavoidable: false,
      baseAccuracy: 0.94,
      execute(ctx) {
        return {
          effects: ctx.affectedTargets.map((target) => ({
            type: 'deal_damage' as const,
            targetEntityId: target.entityId,
            amount: 12 + ctx.caster.derived.meleeAttackBonus,
            damageType: 'physical' as const,
            sourceId: 'ability:whirlwind',
          })),
          telemetryScore: 10,
        };
      },
    },
  ];
  regs.abilities.registerMany(abilities);

  const vanguardClass: HeroClassDefinition = {
    id: 'class:sim_vanguard',
    name: 'Testowy Szermierz',
    description: 'Zbalansowana klasa walcząca wręcz i z dystansu.',
    iconKey: 'cls_vanguard',
    startingStats: { speed: 10, reflex: 10, strength: 12, agility: 9, intelligence: 6 },
    statGrowthWeights: { speed: 2, reflex: 2, strength: 4, agility: 2, intelligence: 1 },
    affinityDomains: [],
    preferredWeaponTags: ['melee'],
    preferredArmorWeights: ['medium'],
    prefersShield: false,
    startingAbilityIds: ['ability:battle_focus', 'ability:whirlwind'],
    abilityMilestones: [],
    classFeatPoolIds: [],
    passiveName: 'Dyscyplina',
    passiveDescription: 'Brak pasywu.',
  };
  regs.classes.register(vanguardClass);

  const weapons: readonly WeaponDefinition[] = [
    {
      id: 'weapon:sim_sword',
      name: 'Miecz Symulacji',
      description: 'Solidna broń 1 AP do walki wręcz.',
      attackCategory: 'melee',
      damageType: 'physical',
      handedness: 'one_handed',
      apCost: 1,
      manaCost: 0,
      baseDamageMin: 10,
      baseDamageMax: 14,
      scaling: { strength: 0.65 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      bypassCoverCheck: true,
      enhancementScaling: 2,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 'wp_sword',
      tags: ['melee'],
    },
    {
      id: 'weapon:sim_bow',
      name: 'Łuk Symulacji',
      description: 'Broń dystansowa 1 AP.',
      attackCategory: 'ranged',
      damageType: 'piercing',
      handedness: 'two_handed',
      apCost: 1,
      manaCost: 0,
      baseDamageMin: 7,
      baseDamageMax: 10,
      scaling: { agility: 0.5 },
      minRange: 1,
      maxRange: 5,
      requiresLineOfSight: true,
      baseAccuracy: 0.94,
      optimalRange: 4,
      rangeFalloffPerTile: 0.04,
      enhancementScaling: 1.5,
      tier: 1,
      minHeroLevel: 1,
      iconKey: 'wp_bow',
      tags: ['ranged'],
    },
  ];
  regs.weapons.registerMany(weapons);

  const weaponProfiles: readonly EnemyWeaponProfileBlueprint[] = [
    {
      id: 'eweapon:sim_fangs',
      name: 'Kły Rozdarcia',
      weaponLabel: 'Kły Rozdarcia',
      attackCategory: 'melee',
      damageType: 'piercing',
      attackRange: 1,
      requiresLos: false,
      bypassCoverCheck: true,
      damageMin: 5,
      damageMax: 7,
      hooks: {
        onAfterHit: [
          {
            effects: [
              {
                type: 'apply_status',
                target: 'target',
                statusId: 'status:bleeding',
                durationTurns: 2,
                stacks: 1,
                sourceTarget: 'attacker',
              },
            ],
          },
        ],
      },
    },
  ];

  const customHandlers: CustomHandlerCatalog = {
    aiBehaviors: {
      'handler:aggressive_rusher': {
        decideTurn(ctx) {
          const rushRange = ctx.effectiveAiParams?.aggroRange ?? 12;
          if (!ctx.canSeeHero(rushRange)) {
            return { steps: [{ kind: 'wait' }], updatedMemory: ctx.self.aiMemory, nextIntent: null };
          }
          const steps = [];
          let pos = ctx.self.pos;
          let ap = ctx.selfDerived.actionPointsPerTurn;
          if (Math.abs(pos.x - ctx.heroPos.x) + Math.abs(pos.y - ctx.heroPos.y) > ctx.selfDef.attackRange && ap >= 1) {
            const nextStep = ctx.findApproachStep(ctx.heroPos, ctx.selfDerived.movementPoints, pos);
            if (nextStep) {
              steps.push({ kind: 'move_to' as const, targetPos: nextStep });
              pos = nextStep;
              ap -= 1;
            }
          }
          if (Math.abs(pos.x - ctx.heroPos.x) + Math.abs(pos.y - ctx.heroPos.y) <= ctx.selfDef.attackRange && ap >= 1) {
            steps.push({ kind: 'basic_attack' as const, targetPos: ctx.heroPos });
          }
          if (steps.length === 0) steps.push({ kind: 'wait' as const });
          return {
            steps,
            updatedMemory: { ...ctx.self.aiMemory, mode: 'alert' as const },
            nextIntent: null,
          };
        },
      },
    },
  };

  const pack: ContentPack = {
    ...createEmptyContentPack({ id: 'pack:sim_test', name: 'Sim Test Pack' }),
    libraries: {
      ...createEmptyContentPack().libraries,
      enemyWeaponProfiles: weaponProfiles,
    },
  };

  // Poziom 1 (custom handler) + Poziom 2 (deklaratywne steps[])
  const aiBlueprints: readonly AiBehaviorBlueprint[] = [
    {
      id: 'ai:sim_custom_rusher',
      name: 'Customowy Napastnik (Poziom 1)',
      description: 'Handler Level-1 korzystający z effectiveAiParams.',
      defaultParams: { aggroRange: 12 },
      customHandlerId: 'handler:aggressive_rusher',
    },
    {
      id: 'ai:sim_declarative_raider',
      name: 'Deklaratywny Łupieżca (Poziom 2)',
      description: 'Czysto deklaratywne kroki DSL: telegraf raz, podejście, atak.',
      defaultParams: { aggroRange: 12, telegraphDelay: 1 },
      usesPatrolWaypoints: true,
      steps: [
        {
          when: { kind: 'flag', name: 'canSeeHero', expected: true },
          action: 'telegraph',
          telegraphLabel: 'Deklaratywne Uderzenie',
          telegraphPattern: { shape: 'circle_manhattan', radius: 1, includeOrigin: true },
          telegraphDelayTurns: 1,
          onlyOnce: true,
        },
        {
          action: 'move_approach',
        },
        {
          action: 'basic_attack',
        },
      ],
    },
  ];

  regs.aiBehaviors.registerMany(
    aiBlueprints.map((bp) => compileAiBehaviorBlueprint(bp, pack, balance, customHandlers, issues)),
  );

  const enemyBlueprints: readonly EnemyBlueprint[] = [
    {
      id: 'enemy:sim_fang_stalker',
      name: 'Kłowy Tropiciel',
      description: 'Wróg testowy korzystający z weaponProfileId + hooków profilu i własnych.',
      textureKey: 'sim_fang',
      weaponProfileId: 'eweapon:sim_fangs',
      weaponLabel: 'Fallback Label',
      visual: {
        shape: 'square',
        primaryColor: 1467700,
        accentColor: 10741301,
        character: {
          bodyStyle: 'agile',
          headgear: 'hood',
          weaponArchetype: 'twin_daggers',
          secondaryColor: 1332013,
          weaponColor: 14870768,
          eyeColor: 10741301,
        },
      },
      baseStats: { speed: 9, reflex: 9, strength: 8, agility: 9, intelligence: 4 },
      baseHp: 24,
      baseArmor: 2,
      baseEvasion: 0.05,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      damageMin: 1,
      damageMax: 2,
      aiBehaviorId: 'ai:sim_declarative_raider',
      abilityIds: [],
      xpReward: 20,
      scoreValue: 18,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 2,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 3,
      essenceMax: 6,
      hooks: {
        onTakeDamage: [
          {
            when: {
              kind: 'and',
              conditions: [
                { kind: 'compare', left: { kind: 'var', path: 'incomingDamage' }, op: 'gt', right: 0 },
                { kind: 'compare', left: { kind: 'var', path: 'distance' }, op: 'eq', right: 1 },
              ],
            },
            effects: [
              {
                type: 'deal_damage',
                target: 'attacker',
                amount: 2,
                damageType: 'physical',
                isCounter: true,
              },
            ],
          },
        ],
      },
    },
    {
      id: 'enemy:sim_minion',
      name: 'Sługa Bossa',
      description: 'Słaby przyzwaniec z offsetem poziomu.',
      textureKey: 'sim_minion',
      weaponLabel: 'Kamienne Szpony',
      visual: {
        shape: 'square',
        primaryColor: 4674921,
        accentColor: 16498468,
        character: {
          bodyStyle: 'hulking',
          headgear: 'none',
          weaponArchetype: 'claws_fangs',
          secondaryColor: 3359061,
          weaponColor: 14870768,
          eyeColor: 16498468,
        },
      },
      baseStats: { speed: 6, reflex: 6, strength: 7, agility: 5, intelligence: 4 },
      baseHp: 14,
      baseArmor: 1,
      baseEvasion: 0.02,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      bypassCoverCheck: true,
      damageMin: 4,
      damageMax: 6,
      aiBehaviorId: 'ai:sim_custom_rusher',
      abilityIds: [],
      xpReward: 10,
      scoreValue: 10,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 1,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 1,
      essenceMax: 3,
    },
  ];

  regs.enemies.registerMany(
    enemyBlueprints.map((bp) => compileEnemyBlueprint(bp, pack, balance, EMPTY_CUSTOM_HANDLERS, issues)),
  );

  const bossBlueprints: readonly BossBlueprint[] = [
    {
      id: 'boss:sim_warden',
      name: 'Nadzorca Testowej Areny',
      description: 'Wielofazowy boss testujący triggerMinionsAliveLte, levelOffset i delayTurns.',
      textureKey: 'sim_boss',
      weaponLabel: 'Młot Testowy',
      visual: {
        shape: 'boss',
        primaryColor: 2565930,
        accentColor: 16347926,
        character: {
          bodyStyle: 'boss_colossus',
          headgear: 'furnace_crown',
          weaponArchetype: 'colossus_hammer',
          secondaryColor: 1579035,
          weaponColor: 16486972,
          eyeColor: 16436245,
          isBoss: true,
        },
      },
      baseStats: { speed: 7, reflex: 9, strength: 13, agility: 6, intelligence: 8 },
      baseHp: 95,
      baseArmor: 4,
      baseEvasion: 0.04,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      bypassCoverCheck: true,
      damageMin: 7,
      damageMax: 11,
      aiBehaviorId: 'ai:sim_custom_rusher',
      abilityIds: [],
      xpReward: 100,
      scoreValue: 80,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 10,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 15,
      essenceMax: 25,
      clearsMinionsOnDeath: true,
      guaranteedDomainPoints: {},
      guaranteedLoot: [],
      bossScoreValue: 140,
      phases: [
        {
          phaseIndex: 0,
          title: 'Faza Początkowa',
          aiBehaviorId: 'ai:sim_custom_rusher',
          onPhaseEnter: {
            narrativeLog: 'Nadzorca rozpoczyna próbę.',
          },
        },
        {
          phaseIndex: 1,
          title: 'Wezwanie Posiłków',
          triggerHpRatioLte: 0.75,
          aiBehaviorId: 'ai:sim_custom_rusher',
          statBonuses: { armorRating: 2 },
          onPhaseEnter: {
            summonedEnemies: [
              { enemyId: 'enemy:sim_minion', pos: { x: -1, y: 0 }, levelOffset: 2 },
            ],
            addedTelegraphs: [
              {
                label: 'Opóźniony Wstrząs',
                tileOffsets: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
                damageMin: 8,
                damageMax: 12,
                damageType: 'fire',
                delayTurns: 2,
                statusId: 'status:burning',
                statusDuration: 2,
                statusStacks: 1,
              },
            ],
            narrativeLog: 'Nadzorca wzywa wzmocnionego Sługę i szykuje opóźniony wstrząs!',
          },
        },
        {
          phaseIndex: 2,
          title: 'Ostatnie Natarcie (bez sług)',
          triggerHpRatioLte: 0.4,
          triggerMinionsAliveLte: 0,
          aiBehaviorId: 'ai:sim_custom_rusher',
          damageMultiplier: 1.3,
          statBonuses: { movementPoints: 2 },
          onPhaseEnter: {
            cleanseNegativeStatuses: true,
            appliedSelfStatuses: [{ statusId: 'status:haste', remainingTurns: 2, stacks: 1, sourceEntityId: 'inst:entity:boss' as EntityInstanceId }],
            narrativeLog: 'Po upadku sług Nadzorca wpada w szał!',
          },
        },
      ],
    },
  ];

  regs.bosses.registerMany(
    bossBlueprints.map((bp) => compileBossBlueprint(bp, pack, balance, EMPTY_CUSTOM_HANDLERS, issues)),
  );

  return { registries: freezeGameRegistries(regs), issues };
}

describe('Combat Simulator, 2-Level AI & Enemy/Boss Compilers', () => {
  it('deterministycznie symuluje starcia i reaguje na zmiany balansu oraz modyfikatory elity', () => {
    const { registries, issues } = createSimulatorTestFixture();
    expect(issues.filter((i) => i.severity === 'error')).toHaveLength(0);

    // Weryfikacja scalenia weaponProfileId na skompilowanej definicji wroga
    const stalkerDef = registries.enemies.get('enemy:sim_fang_stalker' as EnemyId);
    expect(stalkerDef.weaponLabel).toBe('Kły Rozdarcia');
    expect(stalkerDef.damageMin).toBe(5);
    expect(stalkerDef.damageMax).toBe(7);
    expect(typeof stalkerDef.onAfterHit).toBe('function');
    expect(typeof stalkerDef.onTakeDamage).toBe('function');

    const simInput = {
      heroBuild: {
        classId: 'class:sim_vanguard',
        level: 3,
        weaponIds: ['weapon:sim_sword', 'weapon:sim_bow'],
      },
      enemies: [
        {
          definitionKind: 'enemy' as const,
          definitionId: 'enemy:sim_fang_stalker' as EnemyId,
        },
      ],
      difficultyLevel: 1,
      runs: 6,
      baseSeed: 2026,
    } as const;

    const runA = simulateEncounter(simInput, registries, DEFAULT_BALANCE_CONFIG);
    const runB = simulateEncounter(simInput, registries, DEFAULT_BALANCE_CONFIG);

    expect(runA).toEqual(runB);
    expect(runA.runs).toBe(6);
    expect(runA.wins).toBeGreaterThan(0);
    expect(runA.avgTurnsToWin).toBeGreaterThan(0);
    expect(runA.avgDamageDealt).toBeGreaterThan(0);

    // Nadpisanie balansu zwiększające wytrzymałość wrogów wydłuża TTK / zmniejsza HP bohatera
    const tougherBalance: GameBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG,
      enemies: {
        ...DEFAULT_BALANCE_CONFIG.enemies,
        hpCurve: { kind: 'linear', base: 2.2, perLevel: 0.4 },
        damageCurve: { kind: 'linear', base: 1.6, perLevel: 0.25 },
      },
    };
    const toughFixture = createSimulatorTestFixture(tougherBalance);
    const toughRun = simulateEncounter(
      {
        ...simInput,
        enemies: [
          {
            definitionKind: 'enemy',
            definitionId: 'enemy:sim_fang_stalker',
            isElite: true,
          },
        ],
      },
      toughFixture.registries,
      tougherBalance,
    );

    expect(toughRun.avgDamageTaken).toBeGreaterThan(runA.avgDamageTaken);
  });

  it('uruchamia deklaratywne AI Poziomu 2 (steps[]) wraz z telegrafem onlyOnce oraz warunkiem canSeeHero', () => {
    const { registries } = createSimulatorTestFixture();
    const rng = new SeededRng(4242);
    let seq = 1;

    const init = initArenaCombat({
      arenaNodeId: 'arena:decl_ai' as ArenaNodeId,
      grid: createGridMap(9, 7, 'floor'),
      hero: {
        entityId: 'inst:entity:hero_decl' as EntityInstanceId,
        name: 'Tester',
        classId: 'class:sim_vanguard',
        level: 2,
        xp: 0,
        xpToNextLevel: 100,
        baseStats: { speed: 10, reflex: 10, strength: 10, agility: 8, intelligence: 6 },
        domainLevels: {},
        currentHp: 60,
        currentMana: 30,
        loadout: { weapons: [null, null, null], activeWeaponSlot: 0, armor: null, shield: null },
        featIds: [],
        abilityIds: [],
        abilityCooldowns: {},
        statuses: [],
      },
      heroStartPos: { x: 2, y: 3 },
      enemies: [
        {
          entityId: 'inst:entity:decl_enemy' as EntityInstanceId,
          definitionKind: 'enemy',
          definitionId: 'enemy:sim_fang_stalker',
          pos: { x: 4, y: 3 },
          level: 1,
        },
      ],
      interactables: [],
      exitPortalPos: { x: 8, y: 3 },
      registries,
      rng,
      balance: DEFAULT_BALANCE_CONFIG,
    });

    const step1 = stepArenaCombat({
      arena: init.arena,
      hero: init.hero,
      resources: { items: {}, dreamEssence: 0 },
      command: { type: 'end_turn' },
      registries,
      rng,
      nextEntityId: () => `inst:entity:t_${seq++}` as EntityInstanceId,
      nextUid: () => `uid_t_${seq++}`,
      nextTelemetrySeq: () => seq++,
    });

    expect(
      step1.events.some(
        (e) => e.type === 'EnemyTelegraphed' && e.label === 'Deklaratywne Uderzenie',
      ),
    ).toBe(true);
    expect(step1.arena.activeTelegraphs.length).toBe(1);
  });

  it('wyznacza krzywą skalowania bossa oraz respektuje triggerMinionsAliveLte, summon.levelOffset i telegraph.delayTurns', () => {
    const { registries } = createSimulatorTestFixture();
    const curve = simulateBossScalingCurve(
      {
        bossId: 'boss:sim_warden' as BossId,
        difficultyLevels: [1, 3, 5],
        heroBuild: {
          classId: 'class:sim_vanguard',
          level: 3,
          weaponIds: ['weapon:sim_sword'],
        },
        heroLevelScalesWithDifficulty: true,
        runsPerLevel: 4,
        baseSeed: 9000,
      },
      registries,
      DEFAULT_BALANCE_CONFIG,
    );

    expect(curve.points).toHaveLength(3);
    expect(curve.points[1]!.bossHp).toBeGreaterThan(curve.points[0]!.bossHp);
    expect(curve.points[2]!.bossHp).toBeGreaterThan(curve.points[1]!.bossHp);
    expect(curve.points[2]!.bossDamageMax).toBeGreaterThan(curve.points[0]!.bossDamageMax);

    // Weryfikacja wielofazowego przejścia z triggerMinionsAliveLte, levelOffset oraz delayTurns
    const rng = new SeededRng(777);
    let seq = 1;
    const bossInit = initArenaCombat({
      arenaNodeId: 'arena:boss_phase_test' as ArenaNodeId,
      grid: createGridMap(9, 7, 'floor'),
      hero: {
        entityId: 'inst:entity:hero_boss_test' as EntityInstanceId,
        name: 'Łowca Bossów',
        classId: 'class:sim_vanguard',
        level: 5,
        xp: 0,
        xpToNextLevel: 200,
        baseStats: { speed: 12, reflex: 12, strength: 14, agility: 10, intelligence: 8 },
        domainLevels: {},
        currentHp: 120,
        currentMana: 40,
        loadout: {
          weapons: [
            { instanceId: 'inst:item:sw', weaponId: 'weapon:sim_sword', enhancementLevel: 0 },
            null,
            null,
          ],
          activeWeaponSlot: 0,
          armor: null,
          shield: null,
        },
        featIds: [],
        abilityIds: ['ability:whirlwind'],
        abilityCooldowns: {},
        statuses: [],
      },
      heroStartPos: { x: 3, y: 3 },
      enemies: [
        {
          entityId: 'inst:entity:boss_1' as EntityInstanceId,
          definitionKind: 'boss',
          definitionId: 'boss:sim_warden',
          pos: { x: 4, y: 3 },
          level: 2,
        },
      ],
      interactables: [],
      exitPortalPos: { x: 8, y: 3 },
      registries,
      rng,
      difficultyLevel: 2,
    });

    // Atak zbijający HP bossa poniżej 75% uruchamia Fazę 1 (przyzwanie sługi o poziomie 2 + 2 = 4 oraz telegraf turn + 2)
    let arena = bossInit.arena;
    let hero = bossInit.hero;
    let resources = { items: {}, dreamEssence: 0 };

    for (let strike = 0; strike < 4; strike += 1) {
      const boss = arena.enemies.find((e) => e.definitionKind === 'boss');
      if (!boss || (boss.currentBossPhaseIndex ?? 0) >= 1) break;
      const res = stepArenaCombat({
        arena,
        hero,
        resources,
        command: { type: 'attack_weapon', slot: 0, targetPos: boss.pos },
        registries,
        rng,
        nextEntityId: () => `inst:entity:b_${seq++}` as EntityInstanceId,
        nextUid: () => `uid_b_${seq++}`,
        nextTelemetrySeq: () => seq++,
        difficultyLevel: 2,
      });
      arena = res.arena;
      hero = res.hero;
      resources = res.resources;
      if (arena.heroRemainingAp <= 0) {
        const end = stepArenaCombat({
          arena,
          hero,
          resources,
          command: { type: 'end_turn' },
          registries,
          rng,
          nextEntityId: () => `inst:entity:b_${seq++}` as EntityInstanceId,
          nextUid: () => `uid_b_${seq++}`,
          nextTelemetrySeq: () => seq++,
          difficultyLevel: 2,
        });
        arena = end.arena;
        hero = end.hero;
        resources = end.resources;
      }
    }

    const phase1Boss = arena.enemies.find((e) => e.definitionKind === 'boss');
    expect(phase1Boss?.currentBossPhaseIndex).toBeGreaterThanOrEqual(1);
    const summonedMinion = arena.enemies.find((e) => e.definitionId === 'enemy:sim_minion');
    expect(summonedMinion).toBeDefined();
    expect(summonedMinion?.level).toBe(4);
    const delayedTelegraph = arena.activeTelegraphs.find((t) => t.label === 'Opóźniony Wstrząs');
    expect(delayedTelegraph).toBeDefined();
    expect(delayedTelegraph?.triggersOnTurn).toBe(arena.turn + 2);

    // Weryfikacja warunku fazy triggerMinionsAliveLte: 0: przy żywym słudze zejście <= 40% HP nie uruchamia Fazy 2
    arena = {
      ...arena,
      heroRemainingAp: 4,
      enemies: arena.enemies.map((e) =>
        e.definitionKind === 'boss' ? { ...e, currentHp: Math.floor(e.maxHp * 0.42) } : e,
      ),
    };
    const lowHpWhileMinionAlive = stepArenaCombat({
      arena,
      hero,
      resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: phase1Boss!.pos },
      registries,
      rng,
      nextEntityId: () => `inst:entity:b_${seq++}` as EntityInstanceId,
      nextUid: () => `uid_b_${seq++}`,
      nextTelemetrySeq: () => seq++,
      difficultyLevel: 2,
    });
    const bossBlockedByMinion = lowHpWhileMinionAlive.arena.enemies.find(
      (e) => e.definitionKind === 'boss',
    );
    expect(bossBlockedByMinion).toBeDefined();
    expect(bossBlockedByMinion?.currentBossPhaseIndex).toBe(1);

    // Po usunięciu / pokonaniu sługi uderzenie przy <= 40% HP uruchamia Fazę 2
    const arenaNoMinions = {
      ...lowHpWhileMinionAlive.arena,
      heroRemainingAp: 4,
      enemies: lowHpWhileMinionAlive.arena.enemies.map((e) =>
        e.definitionKind === 'boss'
          ? { ...e, currentHp: Math.floor(e.maxHp * 0.41) }
          : { ...e, currentHp: 0 },
      ),
    };
    const phase2Res = stepArenaCombat({
      arena: arenaNoMinions,
      hero: lowHpWhileMinionAlive.hero,
      resources: lowHpWhileMinionAlive.resources,
      command: { type: 'attack_weapon', slot: 0, targetPos: bossBlockedByMinion!.pos },
      registries,
      rng,
      nextEntityId: () => `inst:entity:b_${seq++}` as EntityInstanceId,
      nextUid: () => `uid_b_${seq++}`,
      nextTelemetrySeq: () => seq++,
      difficultyLevel: 2,
    });
    const bossInPhase2 = phase2Res.arena.enemies.find((e) => e.definitionKind === 'boss');
    expect(bossInPhase2?.currentBossPhaseIndex).toBe(2);
    expect(
      phase2Res.events.some((e) => e.type === 'BossPhaseChanged' && e.phaseIndex === 2),
    ).toBe(true);
  });

  it('raportuje błędy walidacji przy brakującym weaponProfileId lub customHandlerId w kompilatorach', () => {
    const emptyPack = createEmptyContentPack({ id: 'pack:err', name: 'Error Pack' });
    const aiIssues: ValidationIssue[] = [];
    compileAiBehaviorBlueprint(
      {
        id: 'ai:broken_custom',
        name: 'Uszkodzone AI',
        description: 'Brakujący handler',
        defaultParams: {},
        customHandlerId: 'handler:does_not_exist',
      },
      emptyPack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      aiIssues,
    );
    expect(aiIssues.some((i) => i.code === 'MISSING_CUSTOM_HANDLER')).toBe(true);

    const enemyIssues: ValidationIssue[] = [];
    compileEnemyBlueprint(
      {
        id: 'enemy:broken_profile',
        name: 'Uszkodzony Wróg',
        description: 'Brakujący profil broni',
        textureKey: 'broken',
        weaponProfileId: 'eweapon:missing_profile',
        weaponLabel: 'Fallback',
        baseStats: { speed: 6, reflex: 6, strength: 6, agility: 6, intelligence: 6 },
        baseHp: 20,
        baseArmor: 1,
        baseEvasion: 0,
        attackCategory: 'melee',
        damageType: 'physical',
        attackRange: 1,
        requiresLos: false,
        damageMin: 3,
        damageMax: 5,
        aiBehaviorId: 'ai:broken_custom',
        abilityIds: [],
        xpReward: 10,
        scoreValue: 10,
        domainAffinities: [],
        domainAffinity: {},
        threatCost: 1,
        minDifficulty: 1,
        lootTable: [],
        essenceMin: 1,
        essenceMax: 2,
      },
      emptyPack,
      DEFAULT_BALANCE_CONFIG,
      EMPTY_CUSTOM_HANDLERS,
      enemyIssues,
    );
    expect(enemyIssues.some((i) => i.code === 'MISSING_WEAPON_PROFILE')).toBe(true);
  });
});
