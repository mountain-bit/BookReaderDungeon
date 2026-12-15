import { describe, expect, it } from 'vitest';
import { createGridMap, setTile } from '../grid';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type AbilityDefinition,
  type ArmorDefinition,
  type CombatBoardView,
  type DomainDefinition,
  type FeatDefinition,
  type GameRegistries,
  type HeroClassDefinition,
  type ShieldDefinition,
  type StatusDefinition,
  type WeaponDefinition,
} from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import type {
  BookInstance,
  BookshopState,
  HeroState,
  MetaProgressionState,
  StatusInstance,
} from '../shared/types';
import { createBookInstance } from '../books/bookFactory';
import { inferAbilityVfx, runAbility, validateAbilityUse } from './abilityRunner';
import {
  getRaiseShieldBonus,
  getSwitchWeaponApCost,
  getWeaponDefinitionOrUnarmed,
  isShieldActive,
  UNARMED_WEAPON_DEF,
} from './equipment';
import {
  aggregateConsumedBooks,
  consumeBooksForRitual,
  generateHeroCandidates,
  rerollHeroCandidates,
  validateRitualBookSelection,
} from './heroGenerator';
import {
  collectHeroHookProviders,
  createDefaultAttackDraft,
  runBeforeAttackHooks,
} from './modifiers';
import {
  calculateDerivedStats,
  calculateHeroStats,
  canHeroTakeFeat,
  computeLevelUpStats,
  computeWeaponBaseDamage,
} from './statCalculator';
import {
  applyStatus,
  clearNonPersistentStatuses,
  dispelStatuses,
  tickStatuses,
} from './statusSystem';

function buildHeroTestRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const bioDomain: DomainDefinition = {
    id: 'domain:biology',
    name: 'Biologia',
    description: 'Bio',
    colorHex: '#3FA34D',
    iconKey: 'dom_bio',
    statWeights: { intelligence: 0.5, strength: 0.5 },
    preferredClassTags: ['nature'],
    preferredWeaponTags: ['poison'],
    preferredArmorTags: ['medium'],
    preferredShieldTags: [],
    preferredFeatTags: ['botanical'],
    unlockTiers: [
      { minLevel: 1, title: 'T1', description: '+6 HP', derivedBonuses: { maxHp: 6 } },
      { minLevel: 3, title: 'T3', description: 'Spore', abilityIds: ['ability:spore_cloud'] },
    ],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    titleTemplate: {
      domainGenitive: 'Biologii',
      motifsGenitive: ['Ziół'],
      motifsLocative: ['Ziołach'],
      secondarySuffixes: ['i Ziół'],
    },
  };

  const warDomain: DomainDefinition = {
    id: 'domain:warfare',
    name: 'Wojna',
    description: 'War',
    colorHex: '#C1121F',
    iconKey: 'dom_war',
    statWeights: { strength: 0.5, reflex: 0.5 },
    preferredClassTags: ['martial'],
    preferredWeaponTags: ['sword'],
    preferredArmorTags: ['heavy'],
    preferredShieldTags: ['heavy'],
    preferredFeatTags: ['tactics'],
    unlockTiers: [{ minLevel: 1, title: 'T1', description: '+4% crit', derivedBonuses: { critChance: 0.04 } }],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    titleTemplate: {
      domainGenitive: 'Sztuki Wojennej',
      motifsGenitive: ['Miecza'],
      motifsLocative: ['Bitwach'],
      secondarySuffixes: ['i Oręża'],
    },
  };

  regs.domains.registerMany([bioDomain, warDomain]);

  const statuses: StatusDefinition[] = [
    {
      id: 'status:bleeding',
      name: 'Krwawienie',
      description: 'DoT',
      iconKey: 'bleed',
      color: '#ef4444',
      polarity: 'debuff',
      stackPolicy: 'stack_intensity',
      maxStacks: 5,
      tickTiming: 'turn_start',
      decrementTiming: 'turn_end',
      onTick: (ctx) => [
        { type: 'deal_damage', targetEntityId: ctx.actor.entityId, amount: 3 * ctx.status.stacks, damageType: 'true', sourceId: 'status:bleeding' },
      ],
    },
    {
      id: 'status:haste',
      name: 'Przyspieszenie',
      description: 'Buff',
      iconKey: 'haste',
      color: '#38bdf8',
      polarity: 'buff',
      stackPolicy: 'refresh',
      maxStacks: 1,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      persistsBetweenArenas: true,
      staticModifiers: [
        { sourceId: 'status:haste', target: 'movementPoints', op: 'flat', value: 2 },
        { sourceId: 'status:haste', target: 'actionPointsPerTurn', op: 'flat', value: 1 },
      ],
    },
    {
      id: 'status:burning',
      name: 'Podpalenie',
      description: 'Duration',
      iconKey: 'burn',
      color: '#f97316',
      polarity: 'debuff',
      stackPolicy: 'stack_duration',
      maxStacks: 1,
      tickTiming: 'turn_start',
      decrementTiming: 'turn_end',
      onTick: (ctx) => [
        { type: 'deal_damage', targetEntityId: ctx.actor.entityId, amount: 5, damageType: 'true', sourceId: 'status:burning' },
      ],
    },
    {
      id: 'status:sundered',
      name: 'Rozbity',
      description: 'Independent',
      iconKey: 'sunder',
      color: '#94a3b8',
      polarity: 'debuff',
      stackPolicy: 'independent',
      maxStacks: 3,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      staticModifiers: [
        { sourceId: 'status:sundered', target: 'armorRating', op: 'flat', value: -3 },
      ],
    },
    {
      id: 'status:rooted',
      name: 'Zakorzenienie',
      description: '0 MP',
      iconKey: 'root',
      color: '#15803d',
      polarity: 'debuff',
      stackPolicy: 'refresh',
      maxStacks: 1,
      tickTiming: 'none',
      decrementTiming: 'turn_start',
      flags: { preventsMovement: true },
      staticModifiers: [
        { sourceId: 'status:rooted', target: 'movementPoints', op: 'max_cap', value: 0 },
      ],
    },
  ];
  regs.statuses.registerMany(statuses);

  const abilities: AbilityDefinition[] = [
    {
      id: 'ability:whirlwind',
      name: 'Młyniec',
      description: 'AoE',
      iconKey: 'whirl',
      source: 'class',
      apCost: 2,
      manaCost: 5,
      cooldownTurns: 2,
      targeting: { kind: 'aoe_radius', minRange: 0, maxRange: 0, radius: 1, requiresLos: false },
      execute: (ctx) => ({
        effects: ctx.affectedTargets.map((t) => ({
          type: 'deal_damage',
          targetEntityId: t.entityId,
          amount: 10,
          damageType: 'physical',
          sourceId: 'ability:whirlwind',
        })),
      }),
    },
    {
      id: 'ability:spore_cloud',
      name: 'Chmura Zarodników',
      description: 'Bio',
      iconKey: 'spore',
      source: 'domain',
      domainId: 'domain:biology',
      apCost: 1,
      manaCost: 6,
      cooldownTurns: 3,
      targeting: { kind: 'aoe_radius', minRange: 1, maxRange: 3, radius: 1, requiresLos: true },
      execute: (ctx) => ({
        effects: ctx.affectedTargets.map((t) => ({
          type: 'deal_damage',
          targetEntityId: t.entityId,
          amount: 8,
          damageType: 'poison',
          sourceId: 'ability:spore_cloud',
        })),
      }),
    },
    {
      id: 'ability:arcane_lance',
      name: 'Lanca',
      description: 'Line',
      iconKey: 'lance',
      source: 'class',
      apCost: 1,
      manaCost: 4,
      cooldownTurns: 1,
      targeting: { kind: 'line', range: 4, stopAtWall: true },
      ignoresHalfCover: true,
      execute: (ctx) => ({
        effects: ctx.affectedTargets.map((t) => ({
          type: 'deal_damage',
          targetEntityId: t.entityId,
          amount: 12,
          damageType: 'arcane',
          sourceId: 'ability:arcane_lance',
        })),
      }),
    },
  ];
  regs.abilities.registerMany(abilities);

  const feats: FeatDefinition[] = [
    {
      id: 'feat:weapon_mastery_flow',
      name: 'Płynność Arsenału',
      description: '0 AP switch',
      iconKey: 'flow',
      source: 'general',
      flags: { freeWeaponSwitch: true },
      onBeforeAttack: (_ctx, draft) => {
        draft.bonusAccuracy += 0.1;
        return [];
      },
    },
    {
      id: 'feat:titan_grip',
      name: 'Chwyt Tytana',
      description: '2H + Tarcza',
      iconKey: 'titan',
      source: 'class',
      requirements: { minStats: { strength: 12 } },
      flags: { allowShieldWithTwoHanded: true },
    },
    {
      id: 'feat:herbalist_eye',
      name: 'Oko Zielarza',
      description: 'Bio',
      iconKey: 'herb',
      source: 'domain',
      requirements: { requiredDomainId: 'domain:biology', minDomainLevel: 2 },
      tags: ['botanical'],
    },
  ];
  regs.feats.registerMany(feats);

  const weapons: WeaponDefinition[] = [
    {
      id: 'weapon:iron_sword',
      name: 'Miecz',
      description: '1H',
      attackCategory: 'melee',
      damageType: 'physical',
      handedness: 'one_handed',
      apCost: 1,
      manaCost: 0,
      baseDamageMin: 6,
      baseDamageMax: 6,
      scaling: { strength: 1.0 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      enhancementScaling: 2,
      tier: 1,
      minHeroLevel: 1,
      iconKey: 'sw',
      tags: ['sword', 'martial'],
    },
    {
      id: 'weapon:greataxe',
      name: 'Topór 2H',
      description: '2H',
      attackCategory: 'melee',
      damageType: 'physical',
      handedness: 'two_handed',
      apCost: 2,
      manaCost: 0,
      baseDamageMin: 15,
      baseDamageMax: 15,
      scaling: { strength: 1.5 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      enhancementScaling: 4,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 'ax',
      tags: ['axe'],
    },
    {
      id: 'weapon:shadow_dagger',
      name: 'Sztylet',
      description: 'Passive any slot',
      attackCategory: 'melee',
      damageType: 'piercing',
      handedness: 'one_handed',
      apCost: 1,
      manaCost: 0,
      baseDamageMin: 4,
      baseDamageMax: 4,
      scaling: { agility: 1.0 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      enhancementScaling: 2,
      passiveScope: 'equipped_any_slot',
      grantedAbilityId: 'ability:arcane_lance',
      tier: 1,
      minHeroLevel: 1,
      iconKey: 'dg',
      tags: ['poison'],
      staticModifiers: [
        { sourceId: 'weapon:shadow_dagger', target: 'evasionChance', op: 'flat', value: 0.03 },
      ],
    },
  ];
  regs.weapons.registerMany(weapons);

  const armors: ArmorDefinition[] = [
    {
      id: 'armor:forged_plate',
      name: 'Płyta',
      description: 'Ciężka',
      weightClass: 'heavy',
      armorRating: 9,
      armorPerEnhancement: 2,
      maxHpBonus: 20,
      maxManaBonus: 0,
      movementPenalty: -1,
      evasionModifier: -0.05,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 'plate',
    },
  ];
  regs.armors.registerMany(armors);

  const shields: ShieldDefinition[] = [
    {
      id: 'shield:oak_buckler',
      name: 'Puklerz',
      description: 'Tarcza',
      armorRating: 2,
      armorPerEnhancement: 1,
      blockChance: 0.2,
      blockChancePerEnhancement: 0.02,
      blockDamageReduction: 0.4,
      raiseShieldBonusBlock: 0.2,
      raiseShieldBonusArmor: 3,
      tier: 1,
      minHeroLevel: 1,
      iconKey: 'buckler',
    },
  ];
  regs.shields.registerMany(shields);

  const classes: HeroClassDefinition[] = [
    {
      id: 'class:vanguard',
      name: 'Strażnik',
      description: 'Wojownik',
      iconKey: 'vg',
      startingStats: { speed: 5, reflex: 6, strength: 10, agility: 6, intelligence: 4 },
      statGrowthWeights: { speed: 1, reflex: 2, strength: 4, agility: 1, intelligence: 1 },
      affinityDomains: ['domain:warfare'],
      preferredWeaponTags: ['sword', 'martial'],
      preferredArmorWeights: ['heavy'],
      prefersShield: true,
      startingAbilityIds: ['ability:whirlwind'],
      abilityMilestones: [],
      classFeatPoolIds: ['feat:titan_grip'],
      passiveName: 'Postawa',
      passiveDescription: '+10 HP',
      tags: ['martial'],
      staticModifiers: [{ sourceId: 'class:vanguard', target: 'maxHp', op: 'flat', value: 10 }],
    },
    {
      id: 'class:blade_dancer',
      name: 'Tancerz',
      description: 'Zwinny',
      iconKey: 'bd',
      startingStats: { speed: 8, reflex: 8, strength: 6, agility: 10, intelligence: 4 },
      statGrowthWeights: { speed: 3, reflex: 3, strength: 1, agility: 4, intelligence: 1 },
      affinityDomains: ['domain:biology'],
      preferredWeaponTags: ['poison'],
      preferredArmorWeights: ['heavy'],
      prefersShield: false,
      startingAbilityIds: ['ability:arcane_lance'],
      abilityMilestones: [],
      classFeatPoolIds: ['feat:weapon_mastery_flow'],
      passiveName: 'Taniec',
      passiveDescription: 'Brak',
      tags: ['nature'],
    },
  ];
  regs.classes.registerMany(classes);

  return freezeGameRegistries(regs);
}

function makeTestHero(overrides: Partial<HeroState> = {}): HeroState {
  return {
    entityId: 'inst:entity:hero',
    name: 'Testowy Bohater',
    classId: 'class:vanguard',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 6, reflex: 9, strength: 10, agility: 5, intelligence: 6 },
    domainLevels: {},
    currentHp: 50,
    currentMana: 20,
    loadout: {
      weapons: [
        { instanceId: 'w0', weaponId: 'weapon:iron_sword', enhancementLevel: 0 },
        { instanceId: 'w1', weaponId: 'weapon:greataxe', enhancementLevel: 0 },
        { instanceId: 'w2', weaponId: 'weapon:shadow_dagger', enhancementLevel: 0 },
      ],
      activeWeaponSlot: 0,
      armor: null,
      shield: null,
    },
    featIds: [],
    abilityIds: ['ability:whirlwind'],
    abilityCooldowns: {},
    statuses: [],
    ...overrides,
  };
}

describe('Rdzeń RPG Bohatera (statCalculator, equipment, modifiers, statusSystem, abilityRunner, heroGenerator)', () => {
  it('statCalculator: dokładnie przelicza progi refleksu na AP, kolejność modyfikatorów, pasywy domen i capy', () => {
    const regs = buildHeroTestRegistries();

    const r9 = calculateDerivedStats(makeTestHero({ baseStats: { speed: 6, reflex: 9, strength: 10, agility: 5, intelligence: 6 } }), regs);
    const r10 = calculateDerivedStats(makeTestHero({ baseStats: { speed: 6, reflex: 10, strength: 10, agility: 5, intelligence: 6 } }), regs);
    const r18 = calculateDerivedStats(makeTestHero({ baseStats: { speed: 6, reflex: 18, strength: 10, agility: 5, intelligence: 6 } }), regs);
    const r28 = calculateDerivedStats(makeTestHero({ baseStats: { speed: 6, reflex: 28, strength: 10, agility: 5, intelligence: 6 } }), regs);

    expect(r9.actionPointsPerTurn).toBe(2);
    expect(r10.actionPointsPerTurn).toBe(3);
    expect(r18.actionPointsPerTurn).toBe(4);
    expect(r28.actionPointsPerTurn).toBe(5);
    expect(r9.movementPoints).toBe(4); // 2 + floor(6/3)
    expect(r9.manaRegenPerTurn).toBe(4); // 2 + floor(6/3)

    // Wpływ domainLevels na DerivedCombatStats oraz max_cap (rooted wymusza 0 MP mimo haste!)
    const heroRootedWithBio = makeTestHero({
      domainLevels: { 'domain:biology': 2 },
      statuses: [
        { statusId: 'status:haste', remainingTurns: 2, stacks: 1 },
        { statusId: 'status:rooted', remainingTurns: 1, stacks: 1 },
      ],
    });
    const frozenHero = Object.freeze(heroRootedWithBio);
    const calc = calculateHeroStats(frozenHero, regs);

    // 30 + 10*4 + 10 (class:vanguard) + 6 (domain:biology T1) = 86
    expect(calc.derived.maxHp).toBe(86);
    expect(calc.derived.movementPoints).toBe(0);
    // Haste daje +1 AP -> 2 + 1 = 3 AP
    expect(calc.derived.actionPointsPerTurn).toBe(3);
    // Globalny cap evasionChance <= 0.75
    const highAgi = calculateDerivedStats(
      makeTestHero({ baseStats: { speed: 30, reflex: 10, strength: 5, agility: 90, intelligence: 5 } }),
      regs,
    );
    expect(highAgi.evasionChance).toBe(0.75);

    // computeWeaponBaseDamage & computeLevelUpStats
    const dmg = computeWeaponBaseDamage(
      frozenHero.loadout.weapons[0],
      regs.weapons.get('weapon:iron_sword'),
      calc.effectiveBaseStats,
      calc.derived,
      new SeededRng(1),
    );
    expect(dmg).toBe(6 + 10 + 5); // base 6 + 10*1.0 + floor(10*0.5)

    const leveled = computeLevelUpStats(frozenHero, regs, new SeededRng(5));
    expect(leveled.level).toBe(2);
  });

  it('equipment: przełączanie 3 broni (0/1 AP), tarcza z 1H vs 2H (+ titan_grip), passiveScope i getRaiseShieldBonus', () => {
    const regs = buildHeroTestRegistries();
    const heroWithShield = makeTestHero({
      baseStats: { speed: 6, reflex: 8, strength: 14, agility: 5, intelligence: 5 },
      loadout: {
        weapons: [
          { instanceId: 'w0', weaponId: 'weapon:iron_sword', enhancementLevel: 0 },
          { instanceId: 'w1', weaponId: 'weapon:greataxe', enhancementLevel: 0 },
          { instanceId: 'w2', weaponId: 'weapon:shadow_dagger', enhancementLevel: 0 },
        ],
        activeWeaponSlot: 0,
        armor: { instanceId: 'a0', armorId: 'armor:forged_plate', enhancementLevel: 0 },
        shield: { instanceId: 's0', shieldId: 'shield:oak_buckler', enhancementLevel: 0 },
      },
    });

    // Pierwszy switch za 0 AP, drugi za 1 AP
    expect(getSwitchWeaponApCost(heroWithShield, 1, false, regs)).toBe(0);
    expect(getSwitchWeaponApCost(heroWithShield, 1, true, regs)).toBe(1);

    // Z feat:weapon_mastery_flow zawsze 0 AP
    const withFlow = { ...heroWithShield, featIds: ['feat:weapon_mastery_flow' as const] };
    expect(getSwitchWeaponApCost(withFlow, 1, true, regs)).toBe(0);

    // Tarcza aktywna przy 1H, wyłączona przy 2H (chyba że feat:titan_grip)
    expect(isShieldActive(heroWithShield, regs)).toBe(true);
    const stats1H = calculateHeroStats(heroWithShield, regs);
    expect(stats1H.shieldActive).toBe(true);
    expect(stats1H.derived.blockChance).toBe(0.2);
    expect(stats1H.derived.blockDamageReduction).toBe(0.4);
    // Pasyw w2 (shadow_dagger passiveScope: 'equipped_any_slot') działa z nieaktywnego slotu: +0.03 evasion
    expect(stats1H.derived.evasionChance).toBeGreaterThan(0);

    const hero2H = {
      ...heroWithShield,
      loadout: { ...heroWithShield.loadout, activeWeaponSlot: 1 as const },
    };
    expect(isShieldActive(hero2H, regs)).toBe(false);
    const stats2H = calculateHeroStats(hero2H, regs);
    expect(stats2H.derived.blockChance).toBe(0);
    expect(stats2H.derived.blockDamageReduction).toBe(0);

    const hero2HTitan = { ...hero2H, featIds: ['feat:titan_grip' as const] };
    expect(isShieldActive(hero2HTitan, regs)).toBe(true);

    // getRaiseShieldBonus oraz fallback UNARMED
    const shieldRaise = getRaiseShieldBonus(heroWithShield, regs, stats1H.derived.armorRating);
    expect(shieldRaise.hasActiveShield).toBe(true);
    expect(shieldRaise.bonusArmor).toBe(3);
    expect(shieldRaise.bonusBlockChance).toBe(0.2);
    expect(getWeaponDefinitionOrUnarmed(null, regs)).toBe(UNARMED_WEAPON_DEF);
  });

  it('modifiers i statusSystem: 4 polityki stackowania, tickTiming vs decrementTiming i dispel', () => {
    const regs = buildHeroTestRegistries();
    let list: readonly StatusInstance[] = [];

    // stack_intensity (bleeding)
    list = applyStatus(list, { statusId: 'status:bleeding', durationTurns: 2, stacks: 2 }, regs);
    list = applyStatus(list, { statusId: 'status:bleeding', durationTurns: 3, stacks: 4 }, regs);
    expect(list[0]?.stacks).toBe(5); // cap maxStacks=5
    expect(list[0]?.remainingTurns).toBe(3);

    // stack_duration (burning)
    list = applyStatus(list, { statusId: 'status:burning', durationTurns: 2 }, regs);
    list = applyStatus(list, { statusId: 'status:burning', durationTurns: 2 }, regs);
    expect(list.find((s) => s.statusId === 'status:burning')?.remainingTurns).toBe(4);

    // independent (sundered, max 3)
    list = applyStatus(list, { statusId: 'status:sundered', durationTurns: 2 }, regs);
    list = applyStatus(list, { statusId: 'status:sundered', durationTurns: 2 }, regs);
    expect(list.filter((s) => s.statusId === 'status:sundered')).toHaveLength(2);

    // refresh (haste, persistsBetweenArenas: true) + rooted (decrementTiming: turn_start)
    list = applyStatus(list, { statusId: 'status:haste', durationTurns: 2 }, regs);
    list = applyStatus(list, { statusId: 'status:rooted', durationTurns: 1 }, regs);

    const grid = createGridMap(4, 4, 'floor');
    const actor = {
      entityId: 'inst:entity:hero',
      isHero: true,
      pos: { x: 1, y: 1 },
      level: 1,
      maxHp: 50,
      currentHp: 50,
      baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
      derived: calculateDerivedStats(makeTestHero(), regs),
      statuses: list,
    };
    const board: CombatBoardView = {
      grid,
      turn: 1,
      hero: actor,
      enemies: [],
      isWalkableAndEmpty: () => true,
      hasLineOfSight: () => true,
    };

    const tickStart = tickStatuses(list, 'turn_start', { actor, board, rng: new SeededRng(1) }, regs);
    expect(tickStart.effects.length).toBeGreaterThanOrEqual(2); // bleeding + burning
    expect(tickStart.expiredIds).toContain('status:rooted'); // wygasł na turn_start

    const afterCleanse = clearNonPersistentStatuses(tickStart.nextStatuses, regs);
    expect(afterCleanse.map((s) => s.statusId)).toEqual(['status:haste']);

    const afterDispel = dispelStatuses(list, 'debuff', 2, regs);
    expect(afterDispel.removedIds).toHaveLength(2);

    // Sprawdzenie hooków modifiers
    const heroWithFeat = makeTestHero({ featIds: ['feat:weapon_mastery_flow'] });
    const providers = collectHeroHookProviders(heroWithFeat, regs);
    const draft = createDefaultAttackDraft();
    runBeforeAttackHooks(
      providers,
      { attacker: actor, target: actor, board, rng: new SeededRng(1) },
      draft,
    );
    expect(draft.bonusAccuracy).toBeCloseTo(0.1, 6);
  });

  it('abilityRunner: walidacja CD/AP/Many/LOS i uruchomienie zdolności line z stopAtWall', () => {
    const regs = buildHeroTestRegistries();
    const grid = createGridMap(7, 3, 'floor');
    setTile(grid, 4, 1, 'wall'); // zatrzymuje arcane_lance na (4,1)
    setTile(grid, 2, 1, 'low_cover'); // przelatuje nad półosłoną!

    const caster = {
      entityId: 'inst:entity:hero',
      isHero: true,
      pos: { x: 1, y: 1 },
      level: 1,
      maxHp: 50,
      currentHp: 50,
      maxMana: 20,
      currentMana: 10,
      baseStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 10 },
      derived: calculateDerivedStats(makeTestHero(), regs),
      statuses: [],
    };
    const enemyInLine = { ...caster, entityId: 'e1', isHero: false, pos: { x: 3, y: 1 } };
    const enemyBehindWall = { ...caster, entityId: 'e2', isHero: false, pos: { x: 5, y: 1 } };

    const board: CombatBoardView = {
      grid,
      turn: 1,
      hero: caster,
      enemies: [enemyInLine, enemyBehindWall],
      isWalkableAndEmpty: () => true,
      hasLineOfSight: () => true,
    };

    const lance = regs.abilities.get('ability:arcane_lance');
    const unknown = validateAbilityUse(
      { caster, targetPos: { x: 3, y: 1 }, board, remainingAp: 2, registries: regs },
      lance,
      ['ability:whirlwind'],
      {},
    );
    expect(unknown.ok).toBe(false);

    const run = runAbility(
      { caster, targetPos: { x: 5, y: 1 }, board, remainingAp: 2, registries: regs },
      lance,
      ['ability:arcane_lance'],
      {},
      new SeededRng(1),
    );
    expect(run.ok).toBe(true);
    if (run.ok) {
      expect(run.affectedTiles).toEqual([
        { x: 2, y: 1 },
        { x: 3, y: 1 },
      ]);
      expect(run.affectedTargets.map((t) => t.entityId)).toEqual(['e1']);
      expect(run.apSpent).toBe(1);
      expect(run.manaSpent).toBe(4);
    }
  });

  it('abilityRunner: pudło za osłoną/unikiem, niezależne rzuty wielocelowe, auto-hit dla unavoidable/sojuszników oraz inferAbilityVfx', () => {
    const regs = buildHeroTestRegistries();
    const grid = createGridMap(7, 5, 'floor');
    setTile(grid, 3, 2, 'low_cover');

    const baseHero = makeTestHero();
    const baseDerived = calculateDerivedStats(baseHero, regs);
    const caster = {
      entityId: 'inst:entity:hero',
      isHero: true,
      pos: { x: 1, y: 2 },
      level: 1,
      maxHp: 50,
      currentHp: 50,
      maxMana: 20,
      currentMana: 20,
      baseStats: baseHero.baseStats,
      derived: { ...baseDerived, evasionChance: 0 },
      statuses: [],
    };

    const findSeedForRoll = (predicate: (roll: number) => boolean): number => {
      for (let seed = 1; seed <= 2000; seed += 1) {
        if (predicate(new SeededRng(seed).next())) return seed;
      }
      throw new Error('Nie znaleziono seeda testowego.');
    };

    // 1) Pudło za półosłoną (low_cover na (3,2)) -> missReason: 'cover', brak efektów, AP/Mana/CD zużyte
    const enemyCovered = {
      ...caster,
      entityId: 'e_cov',
      isHero: false,
      pos: { x: 4, y: 2 },
      derived: { ...baseDerived, evasionChance: 0 },
    };
    const boardCover: CombatBoardView = {
      grid,
      turn: 1,
      hero: caster,
      enemies: [enemyCovered],
      isWalkableAndEmpty: () => true,
      hasLineOfSight: () => true,
    };
    const boltAbility: AbilityDefinition = {
      id: 'ability:arcane_bolt',
      name: 'Pocisk',
      description: 'Test',
      iconKey: 'bolt',
      source: 'class',
      apCost: 1,
      manaCost: 5,
      cooldownTurns: 2,
      targeting: { kind: 'single_enemy', minRange: 1, maxRange: 5, requiresLos: true },
      baseAccuracy: 0.92,
      unavoidable: false,
      execute: (ctx) => ({
        effects: ctx.affectedTargets.map((t) => ({
          type: 'deal_damage' as const,
          targetEntityId: t.entityId,
          amount: 10,
          damageType: 'arcane' as const,
          sourceId: 'ability:arcane_bolt',
        })),
      }),
    };

    // computedHitChance ~= 0.92 * 0.65 = 0.598; roll w [0.60, 0.85) gwarantuje missReason === 'cover'
    const coverMissSeed = findSeedForRoll((r) => r >= 0.61 && r < 0.82);
    const coverMissRes = runAbility(
      { caster, targetPos: { x: 4, y: 2 }, board: boardCover, remainingAp: 2, registries: regs },
      boltAbility,
      ['ability:arcane_bolt'],
      {},
      new SeededRng(coverMissSeed),
    );
    expect(coverMissRes.ok).toBe(true);
    if (coverMissRes.ok) {
      expect(coverMissRes.affectedTargets.map((t) => t.entityId)).toEqual(['e_cov']);
      expect(coverMissRes.hitTargets).toEqual([]);
      expect(coverMissRes.missedTargets.map((t) => t.entityId)).toEqual(['e_cov']);
      expect(coverMissRes.effects).toEqual([]);
      expect(coverMissRes.apSpent).toBe(1);
      expect(coverMissRes.manaSpent).toBe(5);
      expect(coverMissRes.cooldownSet).toBe(2);
      expect(coverMissRes.targetOutcomes[0]?.hit).toBe(false);
      expect(coverMissRes.targetOutcomes[0]?.missReason).toBe('cover');
      expect(coverMissRes.targetOutcomes[0]?.coverObstacleTile).toEqual({ x: 3, y: 2 });
    }

    // 2) Pudło z powodu uniku celu -> missReason: 'evaded'
    const clearGrid = createGridMap(7, 5, 'floor');
    const enemyEvader = {
      ...caster,
      entityId: 'e_evd',
      isHero: false,
      pos: { x: 2, y: 2 },
      derived: { ...baseDerived, evasionChance: 0.7 },
    };
    const boardEvade: CombatBoardView = {
      grid: clearGrid,
      turn: 1,
      hero: caster,
      enemies: [enemyEvader],
      isWalkableAndEmpty: () => true,
      hasLineOfSight: () => true,
    };
    const evadeMissSeed = findSeedForRoll((r) => r >= 0.3);
    const evadeMissRes = runAbility(
      { caster, targetPos: { x: 2, y: 2 }, board: boardEvade, remainingAp: 2, registries: regs },
      boltAbility,
      ['ability:arcane_bolt'],
      {},
      new SeededRng(evadeMissSeed),
    );
    expect(evadeMissRes.ok).toBe(true);
    if (evadeMissRes.ok) {
      expect(evadeMissRes.hitTargets).toEqual([]);
      expect(evadeMissRes.targetOutcomes[0]?.missReason).toBe('evaded');
      expect(evadeMissRes.targetOutcomes[0]?.coverObstacleTile).toBeUndefined();
    }

    // 3) Wielocelowe AoE: niezależne rzuty dla każdego wroga (jeden trafiony, drugi spudłowany)
    const enemyEasy = {
      ...caster,
      entityId: 'e_easy',
      isHero: false,
      pos: { x: 2, y: 2 },
      derived: { ...baseDerived, evasionChance: 0 },
    };
    const enemyAgile = {
      ...caster,
      entityId: 'e_agile',
      isHero: false,
      pos: { x: 3, y: 2 },
      derived: { ...baseDerived, evasionChance: 0.65 },
    };
    const boardMulti: CombatBoardView = {
      grid: clearGrid,
      turn: 1,
      hero: caster,
      enemies: [enemyEasy, enemyAgile],
      isWalkableAndEmpty: () => true,
      hasLineOfSight: () => true,
    };
    const aoeAbility = regs.abilities.get('ability:whirlwind');
    // Dla whirlwinding w hero.test: brak bypassCoverCheck, baseAccuracy=0.92: e_easy ~0.92, e_agile ~0.27
    let splitSeed = 1;
    for (let s = 1; s <= 2000; s += 1) {
      const probe = new SeededRng(s);
      const r1 = probe.next();
      const r2 = probe.next();
      if (r1 < 0.85 && r2 >= 0.35) {
        splitSeed = s;
        break;
      }
    }
    const multiRes = runAbility(
      { caster, targetPos: { x: 1, y: 2 }, board: boardMulti, remainingAp: 2, registries: regs },
      { ...aoeAbility, targeting: { kind: 'aoe_radius', minRange: 0, maxRange: 3, radius: 1, requiresLos: false } },
      ['ability:whirlwind'],
      {},
      new SeededRng(splitSeed),
    );
    // Upewniamy się z targetPos: (2,2) żeby objąć e_easy (2,2) i e_agile (3,2)
    const multiResCentered = runAbility(
      { caster, targetPos: { x: 2, y: 2 }, board: boardMulti, remainingAp: 2, registries: regs },
      { ...aoeAbility, targeting: { kind: 'aoe_radius', minRange: 0, maxRange: 3, radius: 1, requiresLos: false } },
      ['ability:whirlwind'],
      {},
      new SeededRng(splitSeed),
    );
    void multiRes;
    expect(multiResCentered.ok).toBe(true);
    if (multiResCentered.ok) {
      expect(multiResCentered.affectedTargets.map((t) => t.entityId)).toEqual(['e_easy', 'e_agile']);
      expect(multiResCentered.hitTargets.map((t) => t.entityId)).toEqual(['e_easy']);
      expect(multiResCentered.missedTargets.map((t) => t.entityId)).toEqual(['e_agile']);
      expect(multiResCentered.effects).toHaveLength(1);
      expect(multiResCentered.effects[0]?.type === 'deal_damage' && multiResCentered.effects[0].targetEntityId).toBe('e_easy');
    }

    // 4) Auto-hit dla unavoidable oraz leczenia sojuszników (0 wywołań RNG!)
    const rngUnavoidable = new SeededRng(99);
    const rngStateBefore = rngUnavoidable.getState();
    const unavoidableRes = runAbility(
      { caster, targetPos: { x: 4, y: 2 }, board: boardCover, remainingAp: 2, registries: regs },
      { ...boltAbility, unavoidable: true },
      ['ability:arcane_bolt'],
      {},
      rngUnavoidable,
    );
    expect(rngUnavoidable.getState()).toBe(rngStateBefore);
    expect(unavoidableRes.ok).toBe(true);
    if (unavoidableRes.ok) {
      expect(unavoidableRes.hitTargets.map((t) => t.entityId)).toEqual(['e_cov']);
      expect(unavoidableRes.missedTargets).toEqual([]);
      expect(unavoidableRes.targetOutcomes[0]?.hitChance).toBe(1);
    }

    const ally = { ...caster, entityId: 'ally_1', isHero: true, pos: { x: 2, y: 2 } };
    const healAbility: AbilityDefinition = {
      id: 'ability:test_ally_heal',
      name: 'Leczenie',
      description: 'Heal',
      iconKey: 'heal',
      source: 'domain',
      apCost: 1,
      manaCost: 4,
      cooldownTurns: 1,
      targeting: { kind: 'single_tile', minRange: 0, maxRange: 3, requiresLos: false },
      execute: (ctx) => ({
        effects: ctx.affectedTargets.map((t) => ({
          type: 'heal_hp' as const,
          targetEntityId: t.entityId,
          amount: 10,
          sourceId: 'ability:test_ally_heal',
        })),
      }),
    };
    const rngAlly = new SeededRng(77);
    const allyStateBefore = rngAlly.getState();
    const allyHealRes = runAbility(
      {
        caster,
        targetPos: { x: 2, y: 2 },
        board: { ...boardCover, enemies: [ally] },
        remainingAp: 2,
        registries: regs,
      },
      healAbility,
      ['ability:test_ally_heal'],
      {},
      rngAlly,
    );
    expect(rngAlly.getState()).toBe(allyStateBefore);
    expect(allyHealRes.ok && allyHealRes.hitTargets.map((t) => t.entityId)).toEqual(['ally_1']);

    // 5) inferAbilityVfx: jawne vfx + polimorficzny fallback po targeting.kind
    expect(
      inferAbilityVfx({
        ...boltAbility,
        vfx: { kind: 'ground_snare', color: 0x123456, secondaryColor: 0x654321 },
      }),
    ).toEqual({ kind: 'ground_snare', color: 0x123456, secondaryColor: 0x654321 });
    expect(inferAbilityVfx(regs.abilities.get('ability:arcane_lance')).kind).toBe('beam');
    expect(inferAbilityVfx(regs.abilities.get('ability:whirlwind')).kind).toBe('aoe_burst');
    expect(inferAbilityVfx(boltAbility).kind).toBe('projectile');
    expect(inferAbilityVfx({ ...healAbility, tags: ['heal'] }).kind).toBe('heal_pulse');
    expect(inferAbilityVfx({ ...healAbility, targeting: { kind: 'self' } }).kind).toBe('self_aura');
  });

  it('heroGenerator: waliduje wybór, usuwa książki z magazynu i półek, kumuluje domeny (2× Bio II -> IV) i obsługuje reroll', () => {
    const regs = buildHeroTestRegistries();
    const book1: BookInstance = createBookInstance(
      {
        id: 'inst:book:1',
        level: 2,
        traits: [{ domainId: 'domain:biology', level: 2 }],
        origin: { source: 'starter', dayCreated: 1 },
      },
      regs,
      new SeededRng(1),
    );
    const book2: BookInstance = createBookInstance(
      {
        id: 'inst:book:2',
        level: 2,
        traits: [{ domainId: 'domain:biology', level: 2 }],
        origin: { source: 'starter', dayCreated: 1 },
      },
      regs,
      new SeededRng(2),
    );

    const booksById: Record<string, BookInstance> = {
      [book1.id]: book1,
      [book2.id]: book2,
    };
    const bookshop: BookshopState = {
      day: 1,
      dayPhase: 'prep',
      gold: 100,
      reputation: 0,
      shopTier: 1,
      shopGridWidth: 6,
      shopGridHeight: 4,
      beautyScore: 0,
      pricePolicy: 'fair',
      dailyEventId: 'shop_event:ordinary_day',
      storageBookIds: [book1.id],
      shelves: [
        {
          instanceId: 'shelf-1',
          shelfId: 'shelf:oak_standard',
          gridPos: { x: 1, y: 1 },
          slotBookIds: [book2.id, null],
        },
      ],
      decorations: [],
      activeCustomers: [],
      activeCommissions: [],
      dailySalesLog: [],
      dailySalesGold: 0,
      dailyBooksSold: 0,
      dailyReputationEarned: 0,
      emergencyBookGrantedToday: false,
    };
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 2,
      heroCandidateCount: 2,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 0,
      maxStorageBooks: 10,
      unlockedDomainIds: ['domain:biology', 'domain:warfare'],
      unlockedClassIds: ['class:vanguard', 'class:blade_dancer'],
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 1,
    };

    expect(validateRitualBookSelection([], booksById, meta).ok).toBe(false);
    expect(validateRitualBookSelection([book1.id, book1.id], booksById, meta).ok).toBe(false);
    expect(validateRitualBookSelection([book1.id, book2.id], booksById, meta).ok).toBe(true);

    const consumed = consumeBooksForRitual([book1.id, book2.id], booksById, bookshop, meta);
    expect(consumed.consumedBooks).toHaveLength(2);
    expect(Object.keys(consumed.nextBooksById)).toHaveLength(0);
    expect(consumed.nextBookshop.storageBookIds).toHaveLength(0);
    expect(consumed.nextBookshop.shelves[0]?.slotBookIds).toEqual([null, null]);

    const profile = aggregateConsumedBooks(consumed.consumedBooks, meta);
    // 2× Bio II => skumulowane domainLevels['domain:biology'] === 4 -> odblokowanie progu III (ability:spore_cloud)
    expect(profile.domainLevels['domain:biology']).toBe(4);
    expect(profile.primaryDomainId).toBe('domain:biology');
    expect(profile.specialBooksCount).toBe(2);

    let uid = 1;
    const rng = new SeededRng(500);
    const candidates = generateHeroCandidates({
      consumedBooks: consumed.consumedBooks,
      meta,
      registries: regs,
      rng,
      nextEntityId: () => `inst:entity:${uid++}`,
      nextItemInstanceId: () => `inst:item:${uid++}`,
    });

    expect(candidates).toHaveLength(2);
    // Różnorodność klas (2 różne klasy z 2 odblokowanych)
    expect(new Set(candidates.map((c) => c.classId)).size).toBe(2);
    for (const c of candidates) {
      expect(c.domainLevels['domain:biology']).toBe(4);
      expect(c.abilityIds).toContain('ability:spore_cloud');
      expect(c.currentHp).toBeGreaterThan(0);
    }

    // canHeroTakeFeat
    expect(canHeroTakeFeat(makeTestHero(), regs.feats.get('feat:herbalist_eye'), regs)).toBe(false);
    expect(
      canHeroTakeFeat(
        makeTestHero({ domainLevels: { 'domain:biology': 2 } }),
        regs.feats.get('feat:herbalist_eye'),
        regs,
      ),
    ).toBe(true);

    // Deterministyczny reroll
    const rngState = rng.getState();
    let uidR1 = 100;
    let uidR2 = 100;
    const rerollA = rerollHeroCandidates({
      consumedBooks: consumed.consumedBooks,
      meta,
      rerollsRemaining: 1,
      rngState,
      registries: regs,
      nextEntityId: () => `inst:entity:${uidR1++}`,
      nextItemInstanceId: () => `inst:item:${uidR1++}`,
    });
    const rerollB = rerollHeroCandidates({
      consumedBooks: consumed.consumedBooks,
      meta,
      rerollsRemaining: 1,
      rngState,
      registries: regs,
      nextEntityId: () => `inst:entity:${uidR2++}`,
      nextItemInstanceId: () => `inst:item:${uidR2++}`,
    });

    expect(rerollA).toEqual(rerollB);
    expect(rerollA.rerollsRemaining).toBe(0);
    expect(() =>
      rerollHeroCandidates({
        consumedBooks: consumed.consumedBooks,
        meta,
        rerollsRemaining: 0,
        rngState,
        registries: regs,
        nextEntityId: () => 'x',
        nextItemInstanceId: () => 'y',
      }),
    ).toThrow();
  });

  it('heroGenerator: zwykłe książki zachowują tożsamość klasy bez domen, a rzadka księga podnosi poziom i odblokowuje domenę', () => {
    const regs = buildHeroTestRegistries();
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 2,
      heroCandidateCount: 2,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 0,
      maxStorageBooks: 10,
      unlockedDomainIds: ['domain:biology', 'domain:warfare'],
      unlockedClassIds: ['class:vanguard', 'class:blade_dancer'],
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 6,
    };

    const plainA = createBookInstance(
      {
        id: 'inst:book:plain_a',
        level: 6,
        traits: [],
        origin: { source: 'dream', dayCreated: 2 },
      },
      regs,
      new SeededRng(11),
    );
    const plainB = createBookInstance(
      {
        id: 'inst:book:plain_b',
        level: 6,
        traits: [],
        origin: { source: 'dream', dayCreated: 2 },
      },
      regs,
      new SeededRng(12),
    );

    const plainProfile = aggregateConsumedBooks([plainA, plainB], meta);
    expect(plainProfile.domainLevels).toEqual({});
    expect(plainProfile.consumedDomainWeights).toEqual({});
    expect(plainProfile.primaryDomainId).toBeNull();
    expect(plainProfile.specialBooksCount).toBe(0);

    let uid = 1;
    const plainCandidates = generateHeroCandidates({
      consumedBooks: [plainA, plainB],
      meta,
      registries: regs,
      rng: new SeededRng(777),
      nextEntityId: () => `inst:entity:p:${uid++}`,
      nextItemInstanceId: () => `inst:item:p:${uid++}`,
    });

    expect(plainCandidates).toHaveLength(2);
    for (const candidate of plainCandidates) {
      expect(candidate.domainLevels).toEqual({});
      expect(candidate.abilityIds).not.toContain('ability:spore_cloud');
      for (const weapon of candidate.loadout.weapons) {
        if (weapon) {
          expect(weapon.bonusDomainId).toBeUndefined();
        }
      }
    }

    const vanguardPlain = plainCandidates.find((c) => c.classId === 'class:vanguard');
    const dancerPlain = plainCandidates.find((c) => c.classId === 'class:blade_dancer');
    expect(vanguardPlain).toBeDefined();
    expect(dancerPlain).toBeDefined();
    if (vanguardPlain && dancerPlain) {
      // Tożsamość klasy zachowana (0.85 wagi klasy przy zwykłych księgach)
      expect(vanguardPlain.baseStats.strength - 10).toBeGreaterThan(
        vanguardPlain.baseStats.intelligence - 4,
      );
      expect(dancerPlain.baseStats.agility - 10).toBeGreaterThan(
        dancerPlain.baseStats.strength - 6,
      );
    }

    // Dodanie rzadkiej księgi domenowej poziomu VI zwiększa moc (startingLevel) oraz odblokowuje domenę i bonusDomainId
    const specialBio = createBookInstance(
      {
        id: 'inst:book:special_bio',
        level: 6,
        traits: [{ domainId: 'domain:biology', level: 6 }],
        origin: { source: 'dream', dayCreated: 2 },
      },
      regs,
      new SeededRng(13),
    );
    const mixedProfile = aggregateConsumedBooks([plainA, specialBio], meta);
    expect(mixedProfile.specialBooksCount).toBe(1);
    expect(mixedProfile.primaryDomainId).toBe('domain:biology');
    expect(mixedProfile.domainLevels['domain:biology']).toBe(6);
    expect(mixedProfile.startingLevel).toBeGreaterThan(plainProfile.startingLevel);

    const mixedCandidates = generateHeroCandidates({
      consumedBooks: [plainA, specialBio],
      meta,
      registries: regs,
      rng: new SeededRng(777),
      nextEntityId: () => `inst:entity:m:${uid++}`,
      nextItemInstanceId: () => `inst:item:m:${uid++}`,
    });

    for (const candidate of mixedCandidates) {
      expect(candidate.level).toBe(mixedProfile.startingLevel);
      expect(candidate.domainLevels['domain:biology']).toBe(6);
      expect(candidate.abilityIds).toContain('ability:spore_cloud');
      expect(candidate.loadout.weapons[0]?.bonusDomainId).toBe('domain:biology');
    }
  });
});
