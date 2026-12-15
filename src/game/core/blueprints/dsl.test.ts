import { describe, expect, it } from 'vitest';
import { createEmptyGameRegistries } from '../registry/GameRegistries';
import type { CombatActorSnapshot } from '../registry/definitions';
import type { BookInstance, HeroState } from '../shared/types';
import { evaluateCondition, type ConditionEvalScope } from './dsl/condition';
import {
  evaluateFormula,
  formatFormula,
  parseFormula,
  type FormulaEvalScope,
  type FormulaValue,
} from './dsl/formula';

function makeActor(overrides: Partial<CombatActorSnapshot> = {}): CombatActorSnapshot {
  return {
    entityId: 'inst:entity:1',
    isHero: true,
    pos: { x: 2, y: 3 },
    level: 5,
    maxHp: 60,
    currentHp: 24,
    maxMana: 40,
    currentMana: 25,
    baseStats: {
      speed: 7,
      reflex: 8,
      strength: 12,
      agility: 9,
      intelligence: 11,
    },
    derived: {
      maxHp: 60,
      maxMana: 40,
      movementPoints: 4,
      actionPointsPerTurn: 2,
      meleeAttackBonus: 6,
      rangedAttackBonus: 4,
      spellPower: 15,
      armorRating: 7,
      evasionChance: 0.12,
      critChance: 0.2,
      critMultiplier: 1.5,
      blockChance: 0.25,
      blockDamageReduction: 0.4,
      manaRegenPerTurn: 5,
    },
    statuses: [
      { statusId: 'status:bleeding', remainingTurns: 2, stacks: 3 },
    ],
    ...overrides,
  };
}

function makeHeroState(): HeroState {
  return {
    entityId: 'inst:entity:hero',
    name: 'Testowy Bohater',
    classId: 'class:vanguard',
    level: 4,
    xp: 0,
    xpToNextLevel: 145,
    baseStats: { speed: 6, reflex: 7, strength: 12, agility: 8, intelligence: 6 },
    domainLevels: { 'domain:warfare': 3, 'domain:arcana': 2 },
    currentHp: 50,
    currentMana: 20,
    loadout: {
      weapons: [
        { instanceId: 'w1', weaponId: 'weapon:test_2h', enhancementLevel: 1 },
        null,
        null,
      ],
      activeWeaponSlot: 0,
      armor: { instanceId: 'a1', armorId: 'armor:test_heavy', enhancementLevel: 0 },
      shield: { instanceId: 's1', shieldId: 'shield:test_kite', enhancementLevel: 0 },
    },
    featIds: ['feat:titan_grip'],
    abilityIds: [],
    abilityCooldowns: {},
    statuses: [],
  };
}

describe('DSL formula', () => {
  it('ewaluuje wyrażenia AST, ścieżki aktorów oraz funkcje matematyczne', () => {
    const attacker = makeActor();
    const target = makeActor({
      entityId: 'inst:entity:2',
      isHero: false,
      pos: { x: 5, y: 4 },
      currentHp: 20,
      maxHp: 50,
    });
    const scope: FormulaEvalScope = {
      attacker,
      target,
      stacks: 3,
      turn: 2,
    };

    expect(evaluateFormula(42, scope)).toBe(42);
    expect(evaluateFormula({ kind: 'const', value: 7 }, scope)).toBe(7);
    expect(evaluateFormula(parseFormula('floor(attacker.derived.spellPower * 0.3)'), scope)).toBe(4);
    expect(evaluateFormula(parseFormula('3 * stacks'), scope)).toBe(9);
    expect(evaluateFormula(parseFormula('distance'), scope)).toBe(4);
    expect(
      evaluateFormula(parseFormula('clamp(round(target.hpRatio * 100), 10, 80)'), scope),
    ).toBe(40);
    expect(evaluateFormula(parseFormula('min(attacker.level, 3) + max(1, ceil(2.1))'), scope)).toBe(6);
    expect(evaluateFormula(parseFormula('abs(-7) + (-3)'), scope)).toBe(4);
  });

  it('chroni przed dzieleniem przez zero i zwraca 0 zamiast NaN/Infinity', () => {
    expect(evaluateFormula(parseFormula('100 / 0'))).toBe(0);
    expect(evaluateFormula(parseFormula('attacker.level / (2 - 2)'), { attacker: makeActor() })).toBe(0);
    expect(evaluateFormula(Number.NaN)).toBe(0);
    expect(evaluateFormula(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('zachowuje semantykę w round-trip parseFormula <-> formatFormula', () => {
    const samples = [
      '10 + (attacker.level - 1) * 2',
      'floor(attacker.derived.spellPower * 0.3)',
      'clamp(round((a + b) / 2), 1, max(10, c - d))',
      '-(a + b) * 3',
      '-5 + x * 2',
      '100 / (2 * 5)',
    ];

    const scope: FormulaEvalScope = {
      attacker: makeActor(),
      vars: { a: 4, b: 8, c: 20, d: 5, x: 3 },
    };

    for (const raw of samples) {
      const ast1 = parseFormula(raw);
      const formatted = formatFormula(ast1);
      const ast2 = parseFormula(formatted);
      expect(ast2).toEqual(ast1);
      expect(evaluateFormula(ast2, scope)).toBe(evaluateFormula(ast1, scope));
    }

    const manualAst: FormulaValue = {
      kind: 'bin',
      op: '-',
      left: { kind: 'var', path: 'x' },
      right: { kind: 'bin', op: '+', left: 1, right: 2 },
    };
    const formattedManual = formatFormula(manualAst);
    expect(formattedManual).toBe('x - (1 + 2)');
    expect(parseFormula(formattedManual)).toEqual(manualAst);
  });

  it('rzuca czytelny błąd przy niepoprawnej składni formuły', () => {
    expect(() => parseFormula('')).toThrow();
    expect(() => parseFormula('floor(1, 2)')).toThrow();
    expect(() => parseFormula('unknownFn(1)')).toThrow();
    expect(() => parseFormula('(1 + 2')).toThrow();
  });
});

describe('DSL condition', () => {
  it('ewaluuje poprawnie wszystkie 19 wariantów ConditionExpr', () => {
    const registries = createEmptyGameRegistries();
    registries.weapons.register({
      id: 'weapon:test_2h',
      name: 'Dwuręczny Miecz',
      description: 'Test',
      attackCategory: 'melee',
      damageType: 'physical',
      handedness: 'two_handed',
      apCost: 2,
      manaCost: 0,
      baseDamageMin: 10,
      baseDamageMax: 14,
      scaling: { strength: 1 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      enhancementScaling: 2,
      tier: 1,
      minHeroLevel: 1,
      iconKey: 'w',
      tags: ['sword', 'heavy'],
    });
    registries.armors.register({
      id: 'armor:test_heavy',
      name: 'Ciężka Zbroja',
      description: 'Test',
      weightClass: 'heavy',
      armorRating: 8,
      armorPerEnhancement: 2,
      maxHpBonus: 10,
      maxManaBonus: 0,
      movementPenalty: -1,
      evasionModifier: -0.05,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 'a',
      tags: ['heavy'],
    });
    registries.shields.register({
      id: 'shield:test_kite',
      name: 'Pawęż',
      description: 'Test',
      armorRating: 4,
      armorPerEnhancement: 1,
      blockChance: 0.25,
      blockChancePerEnhancement: 0.02,
      blockDamageReduction: 0.5,
      raiseShieldBonusBlock: 0.2,
      raiseShieldBonusArmor: 4,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 's',
      tags: ['shield'],
    });

    const book: BookInstance = {
      id: 'book:1',
      title: 'Traktat Wojny IV',
      level: 4,
      primaryDomainId: 'domain:warfare',
      traits: [
        { domainId: 'domain:warfare', level: 4 },
        { domainId: 'domain:arcana', level: 2 },
      ],
      baseValue: 80,
      powerScore: 70,
      origin: { source: 'dream', dayCreated: 2 },
    };

    const scope: ConditionEvalScope = {
      attacker: makeActor(),
      target: makeActor({
        entityId: 'inst:entity:target',
        currentHp: 15,
        maxHp: 50,
        statuses: [{ statusId: 'status:bleeding', remainingTurns: 2, stacks: 1 }],
      }),
      heroState: makeHeroState(),
      registries,
      weaponDef: registries.weapons.get('weapon:test_2h'),
      interactableDef: {
        id: 'interactable:herb_patch',
        name: 'Kępa Ziół',
        description: 'Test',
        textureKey: 'herb',
        apCost: 1,
        maxUses: 1,
        blocksMovement: false,
        coverLevel: 'none',
        removeOnDeplete: true,
        interactionRange: 1,
        spawnWeight: 10,
        domainAffinities: ['domain:biology'],
        domainRewards: { 'domain:biology': 10 },
        scoreValue: 10,
        tags: ['herb', 'flora'],
        canInteract: () => ({ allowed: true, effectiveApCost: 1 }),
        executeInteract: (ctx) => ({
          updatedInteractable: ctx.interactable,
          domainRewards: {},
          scoreValue: 0,
          logMessage: '',
        }),
      },
      book,
      shieldActive: true,
      damageType: 'arcane',
      attackCategory: 'melee',
      turn: 1,
      flags: { wasCrit: true, isFirstSwitchThisTurn: false },
    };

    // always / and / or / not
    expect(evaluateCondition({ kind: 'always', value: true }, scope)).toBe(true);
    expect(evaluateCondition({ kind: 'always', value: false }, scope)).toBe(false);
    expect(
      evaluateCondition(
        {
          kind: 'and',
          conditions: [
            { kind: 'always', value: true },
            { kind: 'not', condition: { kind: 'always', value: false } },
          ],
        },
        scope,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        {
          kind: 'or',
          conditions: [
            { kind: 'always', value: false },
            { kind: 'flag', name: 'wasCrit' },
          ],
        },
        scope,
      ),
    ).toBe(true);

    // compare / flag / eq_enum
    expect(
      evaluateCondition(
        { kind: 'compare', left: { kind: 'var', path: 'target.hpRatio' }, op: 'lte', right: 0.4 },
        scope,
      ),
    ).toBe(true);
    expect(evaluateCondition({ kind: 'flag', name: 'wasCrit' }, scope)).toBe(true);
    expect(
      evaluateCondition({ kind: 'flag', name: 'isFirstSwitchThisTurn', expected: false }, scope),
    ).toBe(true);
    expect(
      evaluateCondition({ kind: 'eq_enum', field: 'damageType', value: ['arcane', 'fire'] }, scope),
    ).toBe(true);

    // has_tag / has_status
    expect(
      evaluateCondition(
        { kind: 'has_tag', target: 'interactable', tag: ['herb', 'ore'], match: 'any' },
        scope,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'has_tag', target: 'interactable', tag: ['herb', 'flora'], match: 'all' },
        scope,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'has_status', target: 'target', statusId: ['status:bleeding', 'status:poisoned'] },
        scope,
      ),
    ).toBe(true);

    // hero_level_cmp / hero_has_feat / hero_domain_level_cmp
    expect(evaluateCondition({ kind: 'hero_level_cmp', op: 'gte', value: 4 }, scope)).toBe(true);
    expect(evaluateCondition({ kind: 'hero_has_feat', featId: 'feat:titan_grip' }, scope)).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'hero_domain_level_cmp', domainId: 'domain:warfare', op: 'gte', value: 3 },
        scope,
      ),
    ).toBe(true);

    // book_has_domain
    expect(
      evaluateCondition(
        { kind: 'book_has_domain', domainId: 'domain:arcana', minLevel: 2 },
        scope,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'book_has_domain', domainId: 'domain:arcana', primaryOnly: true },
        scope,
      ),
    ).toBe(false);

    // armor / weapon / shield / interactable
    expect(
      evaluateCondition({ kind: 'armor_weight_in', weights: ['medium', 'heavy'] }, scope),
    ).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'weapon_handedness_eq', handedness: 'two_handed' },
        scope,
      ),
    ).toBe(true);
    expect(evaluateCondition({ kind: 'weapon_ap_cost_eq', apCost: 2 }, scope)).toBe(true);
    expect(evaluateCondition({ kind: 'has_shield_equipped' }, scope)).toBe(true);
    expect(evaluateCondition({ kind: 'shield_is_active' }, scope)).toBe(true);
    expect(
      evaluateCondition(
        { kind: 'interactable_id_in', ids: ['interactable:herb_patch'] },
        scope,
      ),
    ).toBe(true);
  });
});
