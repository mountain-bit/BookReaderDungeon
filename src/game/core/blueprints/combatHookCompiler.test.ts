import { describe, expect, it } from 'vitest';
import { createGridMap } from '../grid';
import {
  createDefaultAttackDraft,
  createDefaultDamageDraft,
  createDefaultIncomingDamageDraft,
} from '../hero/modifiers';
import { createEmptyGameRegistries } from '../registry/GameRegistries';
import type { CombatActorSnapshot, CombatBoardView, StatModifier } from '../registry/definitions';
import { SeededRng } from '../rng';
import type { HeroState } from '../shared/types';
import { createEmptyContentPack, type ContentPack } from './contentPackTypes';
import {
  compileCombatHookProvider,
  composeCombatHookProviders,
  type CombatHookBlueprint,
} from './dsl/combatHooks';
import { buildReferenceGraph, renameIdInContentPack } from './referenceExtractor';

function makeActor(id: string, isHero: boolean, x = 2, y = 2): CombatActorSnapshot {
  return {
    entityId: id,
    isHero,
    pos: { x, y },
    level: 3,
    maxHp: 50,
    currentHp: 50,
    maxMana: 30,
    currentMana: 20,
    baseStats: { speed: 6, reflex: 6, strength: 10, agility: 8, intelligence: 9 },
    derived: {
      maxHp: 50,
      maxMana: 30,
      movementPoints: 4,
      actionPointsPerTurn: 2,
      meleeAttackBonus: 5,
      rangedAttackBonus: 4,
      spellPower: 10,
      armorRating: 6,
      evasionChance: 0.1,
      critChance: 0.15,
      critMultiplier: 1.5,
      blockChance: 0.2,
      blockDamageReduction: 0.5,
      manaRegenPerTurn: 4,
    },
    statuses: [],
  };
}

function makeBoard(hero: CombatActorSnapshot, enemies: CombatActorSnapshot[]): CombatBoardView {
  return {
    grid: createGridMap(8, 6, 'floor'),
    turn: 1,
    hero,
    enemies,
    isWalkableAndEmpty: () => true,
    hasLineOfSight: () => true,
  };
}

describe('compileCombatHookProvider', () => {
  it('zwraca pusty obiekt bez pustych metod dla brakującego lub częściowego blueprintu', () => {
    expect(compileCombatHookProvider('weapon:none', undefined)).toEqual({});

    const bp: CombatHookBlueprint = {
      onAfterHit: [
        {
          effects: [
            {
              type: 'restore_mana',
              target: 'attacker',
              amount: 3,
            },
          ],
        },
      ],
    };

    const provider = compileCombatHookProvider('weapon:spellblade', bp);
    expect(provider.onAfterHit).toBeTypeOf('function');
    expect(provider.onTurnStart).toBeUndefined();
    expect(provider.onTurnEnd).toBeUndefined();
    expect(provider.onBeforeAttack).toBeUndefined();
    expect(provider.onCalculateDamage).toBeUndefined();
    expect(provider.onTakeDamage).toBeUndefined();
    expect(provider.onKill).toBeUndefined();
    expect(provider.onWeaponSwitch).toBeUndefined();
    expect(provider.onInteract).toBeUndefined();
    expect(provider.modifyBaseStats).toBeUndefined();
    expect(provider.modifyDerivedStats).toBeUndefined();
    expect(provider.modifyWeaponApCost).toBeUndefined();
  });

  it('kompiluje mutacje draftów oraz generuje sourceId z :counter dla isCounter: true', () => {
    const hero = makeActor('inst:entity:hero', true, 1, 1);
    const enemy = makeActor('inst:entity:sentinel', false, 2, 1);
    const board = makeBoard(hero, [enemy]);
    const rng = new SeededRng(42);

    const sentinelHooks = compileCombatHookProvider('enemy:runic_sentinel', {
      onBeforeAttack: [
        {
          mutateDraft: [
            { field: 'bonusAccuracy', op: 'add', value: 0.1 },
            { field: 'ignoresHalfCover', op: 'set', value: true },
          ],
        },
      ],
      onCalculateDamage: [
        {
          when: { kind: 'compare', left: { kind: 'var', path: 'distance' }, op: 'lte', right: 1 },
          mutateDraft: [
            { field: 'flatBonus', op: 'add', value: { kind: 'var', path: 'attacker.derived.armorRating' } },
            { field: 'multiplier', op: 'mul', value: 1.25 },
          ],
        },
      ],
      onTakeDamage: [
        {
          when: {
            kind: 'and',
            conditions: [
              { kind: 'compare', left: { kind: 'var', path: 'incomingDamage' }, op: 'gt', right: 0 },
              { kind: 'compare', left: { kind: 'var', path: 'distance' }, op: 'lte', right: 1 },
            ],
          },
          mutateDraft: [{ field: 'multiplier', op: 'mul', value: 0.8 }],
          effects: [
            {
              type: 'deal_damage',
              target: 'attacker',
              amount: 4,
              damageType: 'physical',
              isCounter: true,
            },
            {
              type: 'log_message',
              text: 'Kontratak runiczny!',
              category: 'combat',
            },
          ],
        },
      ],
    });

    const atkDraft = createDefaultAttackDraft();
    sentinelHooks.onBeforeAttack?.({ attacker: enemy, target: hero, board, rng }, atkDraft);
    expect(atkDraft.bonusAccuracy).toBeCloseTo(0.1, 6);
    expect(atkDraft.ignoresHalfCover).toBe(true);

    const dmgDraft = createDefaultDamageDraft('physical');
    sentinelHooks.onCalculateDamage?.(
      { attacker: enemy, target: hero, board, rng, baseDamage: 10 },
      dmgDraft,
    );
    expect(dmgDraft.flatBonus).toBe(6);
    expect(dmgDraft.multiplier).toBeCloseTo(1.25, 6);

    const incDraft = createDefaultIncomingDamageDraft();
    const takeEffects = sentinelHooks.onTakeDamage?.(
      {
        defender: enemy,
        attacker: hero,
        incomingDamage: 12,
        damageType: 'physical',
        attackCategory: 'melee',
        board,
        rng,
      },
      incDraft,
    );
    expect(incDraft.multiplier).toBeCloseTo(0.8, 6);
    expect(takeEffects).toEqual([
      {
        type: 'deal_damage',
        targetEntityId: 'inst:entity:hero',
        amount: 4,
        damageType: 'physical',
        sourceId: 'enemy:runic_sentinel:counter',
      },
      {
        type: 'log_message',
        text: 'Kontratak runiczny!',
        category: 'combat',
      },
    ]);
  });

  it('kompiluje modifyDerivedStats, modifyWeaponApCost i składa providery przez composeCombatHookProviders', () => {
    const registries = createEmptyGameRegistries();
    const heroState: HeroState = {
      entityId: 'inst:entity:hero',
      name: 'Hero',
      classId: 'class:vanguard',
      level: 3,
      xp: 0,
      xpToNextLevel: 110,
      baseStats: { speed: 6, reflex: 6, strength: 10, agility: 6, intelligence: 6 },
      domainLevels: {},
      currentHp: 40,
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
    };

    const statusProvider = compileCombatHookProvider('status:poisoned', {
      modifyDerivedStats: [
        {
          target: 'evasionChance',
          op: 'flat',
          value: -0.03,
          scaleByStacks: true,
        },
      ],
    });

    const weaponHook = compileCombatHookProvider('profile:poison_fang', {
      flags: { freeWeaponSwitch: true },
      staticModifiers: [
        { sourceId: 'profile:poison_fang', target: 'critChance', op: 'flat', value: 0.05 },
      ],
      onAfterHit: [
        {
          effects: [
            {
              type: 'apply_status',
              target: 'target',
              statusId: 'status:poisoned',
              durationTurns: 2,
              stacks: 1,
            },
          ],
        },
      ],
    });

    const enemyHook = compileCombatHookProvider('enemy:spider', {
      flags: { canBlockMagic: true },
      modifyWeaponApCost: [
        { when: { kind: 'weapon_ap_cost_eq', apCost: 2 }, newApCost: 1 },
      ],
      onAfterHit: [
        {
          effects: [{ type: 'log_message', text: 'Ukąszenie!', category: 'combat' }],
        },
      ],
    });

    const mods: StatModifier[] = [];
    statusProvider.modifyDerivedStats?.(
      { hero: heroState, registries, sourceMeta: { stacks: 3 } },
      heroState.baseStats,
      (m) => mods.push(m),
    );
    expect(mods).toEqual([
      {
        sourceId: 'status:poisoned',
        target: 'evasionChance',
        op: 'flat',
        value: -0.09,
      },
    ]);

    const composed = composeCombatHookProviders([weaponHook, enemyHook]);
    expect(composed.flags).toEqual({ freeWeaponSwitch: true, canBlockMagic: true });
    expect(composed.staticModifiers).toHaveLength(1);
    expect(composed.onTurnStart).toBeUndefined();

    const attacker = makeActor('inst:entity:spider', false, 1, 1);
    const target = makeActor('inst:entity:hero', true, 2, 1);
    const afterEffects = composed.onAfterHit?.({
      attacker,
      target,
      board: makeBoard(target, [attacker]),
      rng: new SeededRng(1),
      damageDealt: 7,
      wasCrit: false,
      wasBlocked: false,
    });
    expect(afterEffects).toHaveLength(2);
    expect(afterEffects?.[0]?.type).toBe('apply_status');
    expect(afterEffects?.[1]?.type).toBe('log_message');

    const apCost = composed.modifyWeaponApCost?.(
      {
        hero: heroState,
        registries,
        weapon: { instanceId: 'w1', weaponId: 'weapon:greataxe', enhancementLevel: 0 },
        weaponDef: {
          id: 'weapon:greataxe',
          name: 'Topór',
          description: 'Test',
          attackCategory: 'melee',
          damageType: 'physical',
          handedness: 'two_handed',
          apCost: 2,
          manaCost: 0,
          baseDamageMin: 10,
          baseDamageMax: 12,
          scaling: {},
          minRange: 1,
          maxRange: 1,
          requiresLineOfSight: false,
          enhancementScaling: 2,
          tier: 1,
          minHeroLevel: 1,
          iconKey: 'ax',
        },
      },
      2,
    );
    expect(apCost).toBe(1);
  });
});

describe('ContentPack referenceExtractor i renameIdInContentPack', () => {
  it('wykrywa referencje krzyżowe i bezpiecznie przepisuje zmienione ID w całym packu', () => {
    const base = createEmptyContentPack();
    const pack: ContentPack = {
      ...base,
      domains: [
        {
          id: 'domain:biology',
          name: 'Biologia',
          description: 'Test',
          colorHex: '#3fa34d',
          iconKey: 'bio',
          statWeights: { intelligence: 1 },
          preferredClassTags: [],
          preferredWeaponTags: [],
          preferredArmorTags: [],
          preferredShieldTags: [],
          preferredFeatTags: [],
          unlockTiers: [{ minLevel: 3, title: 'T3', description: 'Test', abilityIds: ['ability:spore'] }],
          actionCategoryWeights: {},
          preferredSourceTags: [],
          titleTemplate: {
            domainGenitive: 'Biologii',
            motifsGenitive: ['Ziół'],
            motifsLocative: ['Ziołach'],
            secondarySuffixes: ['i Mchu'],
          },
        },
      ],
      abilities: [
        {
          id: 'ability:spore',
          name: 'Zarodniki',
          description: 'Test',
          iconKey: 'sp',
          source: 'domain',
          domainId: 'domain:biology',
          apCost: 1,
          manaCost: 5,
          cooldownTurns: 2,
          targeting: { kind: 'self' },
          effects: [
            {
              type: 'apply_status',
              target: 'self',
              statusId: 'status:poisoned',
              durationTurns: 2,
            },
          ],
        },
      ],
      statuses: [
        {
          id: 'status:poisoned',
          name: 'Zatrucie',
          description: 'Test',
          iconKey: 'p',
          color: '#22c55e',
          polarity: 'debuff',
          stackPolicy: 'stack_intensity',
          maxStacks: 5,
          tickTiming: 'turn_end',
          decrementTiming: 'turn_end',
        },
      ],
      enemies: [
        {
          id: 'enemy:shambler',
          name: 'Trup',
          description: 'Test',
          textureKey: 'sh',
          weaponLabel: 'Maczuga',
          baseStats: { speed: 5, reflex: 5, strength: 8, agility: 5, intelligence: 5 },
          baseHp: 30,
          baseArmor: 2,
          baseEvasion: 0,
          attackCategory: 'melee',
          damageType: 'poison',
          attackRange: 1,
          requiresLos: false,
          damageMin: 4,
          damageMax: 7,
          aiBehaviorId: 'ai:charger',
          abilityIds: ['ability:spore'],
          xpReward: 20,
          scoreValue: 15,
          domainAffinities: ['domain:biology'],
          domainAffinity: { 'domain:biology': 5 },
          threatCost: 2,
          minDifficulty: 1,
          lootTable: [],
          essenceMin: 2,
          essenceMax: 4,
          hooks: {
            onAfterHit: [
              {
                when: { kind: 'book_has_domain', domainId: 'domain:biology' },
                effects: [
                  {
                    type: 'apply_status',
                    target: 'target',
                    statusId: 'status:poisoned',
                    durationTurns: 2,
                  },
                ],
              },
            ],
          },
        },
      ],
      libraries: {
        ...base.libraries,
        bookPresets: [
          {
            id: 'bp:1',
            name: 'Księga Bio',
            level: 2,
            traits: [{ domainId: 'domain:biology', level: 2 }],
          },
        ],
      },
    };

    const graph = buildReferenceGraph(pack);
    expect(graph.incomingByNode['domains:domain:biology']?.length).toBe(5);
    expect(graph.incomingByNode['statuses:status:poisoned']?.length).toBe(2);

    const renamed = renameIdInContentPack(pack, 'domains', 'domain:biology', 'domain:botany');
    expect(renamed.domains[0]?.id).toBe('domain:botany');
    expect(renamed.abilities[0]?.domainId).toBe('domain:botany');
    expect(renamed.enemies[0]?.domainAffinities).toEqual(['domain:botany']);
    expect(renamed.enemies[0]?.domainAffinity).toEqual({ 'domain:botany': 5 });
    expect(renamed.libraries.bookPresets[0]?.traits[0]?.domainId).toBe('domain:botany');
    expect(renamed.enemies[0]?.hooks?.onAfterHit?.[0]?.when).toEqual({
      kind: 'book_has_domain',
      domainId: 'domain:botany',
    });
  });
});
