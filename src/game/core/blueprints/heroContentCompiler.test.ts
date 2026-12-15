import { describe, expect, it } from 'vitest';
import abilitiesRaw from '../../content/data/abilities.json';
import armorsRaw from '../../content/data/armors.json';
import classesRaw from '../../content/data/classes.json';
import domainsRaw from '../../content/data/domains.json';
import featsRaw from '../../content/data/feats.json';
import itemsRaw from '../../content/data/items.json';
import heroBuildPresetsRaw from '../../content/data/libraries/heroBuildPresets.json';
import shieldsRaw from '../../content/data/shields.json';
import statusesRaw from '../../content/data/statuses.json';
import weaponsRaw from '../../content/data/weapons.json';
import { HERO_CUSTOM_HANDLERS } from '../../content/customHandlers/heroHandlers';
import { createGameRegistries } from '../../content';
import {
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  type GameBalanceConfig,
  type HeroBalanceConfig,
} from '../balance/balanceConfig';
import { createGridMap } from '../grid';
import { runAbility } from '../hero/abilityRunner';
import {
  enhanceWeapon,
  getRaiseShieldBonus,
  getSwitchWeaponApCost,
  getWeaponDefinitionOrUnarmed,
  UNARMED_WEAPON_DEF,
} from '../hero/equipment';
import { aggregateConsumedBooks, generateHeroCandidates } from '../hero/heroGenerator';
import { createDefaultDamageDraft, createDefaultIncomingDamageDraft } from '../hero/modifiers';
import {
  calculateHeroStats,
  calculateInitiativeScore,
  computeLevelUpStats,
  computeWeaponBaseDamage,
  getNextApReflexThreshold,
  previewHeroLevelTable,
  xpToNextLevel,
} from '../hero/statCalculator';
import { createEmptyGameRegistries, freezeGameRegistries } from '../registry/GameRegistries';
import type { CombatActorSnapshot, CombatBoardView } from '../registry/definitions';
import { SeededRng } from '../rng';
import type { BookInstance, HeroState, MetaProgressionState } from '../shared/types';
import { compileContentPack } from './compiler';
import {
  createEmptyContentPack,
  type AbilityBlueprint,
  type ArmorBlueprint,
  type ContentPack,
  type DomainBlueprint,
  type DreamItemBlueprint,
  type FeatBlueprint,
  type HeroBuildPresetBlueprint,
  type HeroClassBlueprint,
  type ShieldBlueprint,
  type StatusBlueprint,
  type WeaponBlueprint,
} from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import { compileDomainBlueprint } from './domainCompiler';
import {
  compileAbilityBlueprint,
  compileArmorBlueprint,
  compileDreamItemBlueprint,
  compileFeatBlueprint,
  compileHeroClassBlueprint,
  compileShieldBlueprint,
  compileStatusBlueprint,
  compileWeaponBlueprint,
  HERO_CONTENT_COMPILERS,
} from './heroContentCompiler';
import { extractContentPackReferences } from './referenceExtractor';
import type { ValidationIssue } from './validationTypes';

function makeActor(id: string, isHero: boolean, x = 2, y = 2): CombatActorSnapshot {
  return {
    entityId: id,
    isHero,
    pos: { x, y },
    level: 3,
    maxHp: 60,
    currentHp: 50,
    maxMana: 40,
    currentMana: 30,
    baseStats: { speed: 7, reflex: 8, strength: 10, agility: 8, intelligence: 12 },
    derived: {
      maxHp: 60,
      maxMana: 40,
      movementPoints: 4,
      actionPointsPerTurn: 2,
      meleeAttackBonus: 6,
      rangedAttackBonus: 4,
      spellPower: 12,
      armorRating: 5,
      evasionChance: 0.1,
      critChance: 0.15,
      critMultiplier: 1.5,
      blockChance: 0.2,
      blockDamageReduction: 0.4,
      manaRegenPerTurn: 5,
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

function makeHeroState(overrides: Partial<HeroState> = {}): HeroState {
  return {
    entityId: 'inst:entity:hero',
    name: 'Testowy Bohater',
    classId: 'class:vanguard',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 6, reflex: 8, strength: 10, agility: 6, intelligence: 8 },
    domainLevels: {},
    currentHp: 70,
    currentMana: 30,
    loadout: {
      weapons: [
        { instanceId: 'w0', weaponId: 'weapon:iron_sword', enhancementLevel: 0 },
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
    ...overrides,
  };
}

describe('heroContentCompiler: kompilacja 8 rejestrów RPG i walidacja referencji', () => {
  it('kompiluje pełny ContentPack z 8 zmigrowanych plików JSON + domains bez błędów i z pełną walidacją referencji', () => {
    const basePack = createEmptyContentPack({ id: 'pack:hero_test', name: 'Hero Test Pack' });
    const pack: ContentPack = {
      ...basePack,
      domains: domainsRaw as unknown as readonly DomainBlueprint[],
      classes: classesRaw as unknown as readonly HeroClassBlueprint[],
      weapons: weaponsRaw as unknown as readonly WeaponBlueprint[],
      armors: armorsRaw as unknown as readonly ArmorBlueprint[],
      shields: shieldsRaw as unknown as readonly ShieldBlueprint[],
      items: itemsRaw as unknown as readonly DreamItemBlueprint[],
      feats: featsRaw as unknown as readonly FeatBlueprint[],
      abilities: abilitiesRaw as unknown as readonly AbilityBlueprint[],
      statuses: statusesRaw as unknown as readonly StatusBlueprint[],
      libraries: {
        ...basePack.libraries,
        heroBuildPresets: heroBuildPresetsRaw as unknown as readonly HeroBuildPresetBlueprint[],
      },
    };

    const result = compileContentPack(pack, {
      handlers: HERO_CUSTOM_HANDLERS,
      compilers: {
        domains: compileDomainBlueprint,
        ...HERO_CONTENT_COMPILERS,
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.registries.classes.size).toBe(4);
    expect(result.registries.weapons.size).toBe(8);
    expect(result.registries.armors.size).toBe(4);
    expect(result.registries.shields.size).toBe(3);
    expect(result.registries.items.size).toBe(10);
    expect(result.registries.feats.size).toBe(11);
    expect(result.registries.abilities.size).toBe(11);
    expect(result.registries.statuses.size).toBe(8);

    // Weryfikacja biblioteki heroBuildPresets.json (4-6 presetów wskazujących wyłącznie na istniejące ID)
    const presets = pack.libraries.heroBuildPresets;
    expect(presets.length).toBeGreaterThanOrEqual(4);
    expect(presets.length).toBeLessThanOrEqual(6);
    for (const preset of presets) {
      expect(result.registries.classes.has(preset.classId)).toBe(true);
      for (const domId of Object.keys(preset.domainLevels ?? {})) {
        expect(result.registries.domains.has(domId)).toBe(true);
      }
      for (const wId of preset.weaponIds ?? []) {
        expect(result.registries.weapons.has(wId)).toBe(true);
      }
      if (preset.armorId) expect(result.registries.armors.has(preset.armorId)).toBe(true);
      if (preset.shieldId) expect(result.registries.shields.has(preset.shieldId)).toBe(true);
      for (const fId of preset.featIds ?? []) {
        expect(result.registries.feats.has(fId)).toBe(true);
      }
      for (const aId of preset.abilityIds ?? []) {
        expect(result.registries.abilities.has(aId)).toBe(true);
      }
    }

    // Graf referencji obejmuje presety bohaterów
    const edges = extractContentPackReferences(pack);
    expect(edges.some((e) => e.fromRegistry === 'libraries' && e.fieldPath.startsWith('heroBuildPresets'))).toBe(true);
  });

  it('wykrywa brakujące referencje w validateReferences dla wszystkich kompilowanych typów RPG', () => {
    const regs = createEmptyGameRegistries();
    const pack = createEmptyContentPack();
    const issues: ValidationIssue[] = [];

    const cls = compileHeroClassBlueprint(
      {
        id: 'class:broken',
        name: 'Broken Class',
        description: 'Test',
        iconKey: 'x',
        startingStats: { speed: 5, reflex: 5, strength: 5, agility: 5, intelligence: 5 },
        statGrowthWeights: { speed: 1, reflex: 1, strength: 1, agility: 1, intelligence: 1 },
        affinityDomains: ['domain:missing'],
        preferredWeaponTags: [],
        preferredArmorWeights: ['light'],
        prefersShield: false,
        startingAbilityIds: ['ability:missing'],
        abilityMilestones: [{ minLevel: 2, abilityId: 'ability:missing_2' }],
        classFeatPoolIds: ['feat:missing'],
        passiveName: 'P',
        passiveDescription: 'P',
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      HERO_CUSTOM_HANDLERS,
      issues,
    );
    const wpn = compileWeaponBlueprint(
      {
        id: 'weapon:broken',
        name: 'Broken Weapon',
        description: 'Test',
        attackCategory: 'melee',
        damageType: 'physical',
        handedness: 'one_handed',
        apCost: 1,
        manaCost: 0,
        baseDamageMin: 2,
        baseDamageMax: 4,
        scaling: {},
        minRange: 1,
        maxRange: 1,
        requiresLineOfSight: false,
        enhancementScaling: 1,
        domainId: 'domain:missing',
        grantedAbilityId: 'ability:missing',
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'w',
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      HERO_CUSTOM_HANDLERS,
      issues,
    );
    const arm = compileArmorBlueprint(
      {
        id: 'armor:broken',
        name: 'Broken Armor',
        description: 'Test',
        weightClass: 'light',
        armorRating: 1,
        armorPerEnhancement: 1,
        maxHpBonus: 0,
        maxManaBonus: 0,
        movementPenalty: 0,
        evasionModifier: 0,
        domainId: 'domain:missing',
        tier: 1,
        minHeroLevel: 1,
        iconKey: 'a',
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      HERO_CUSTOM_HANDLERS,
      issues,
    );
    const shd = compileShieldBlueprint(
      {
        id: 'shield:broken',
        name: 'Broken Shield',
        description: 'Test',
        armorRating: 1,
        armorPerEnhancement: 1,
        blockChance: 0.1,
        blockChancePerEnhancement: 0.01,
        blockDamageReduction: 0.3,
        raiseShieldBonusBlock: 0.1,
        raiseShieldBonusArmor: 2,
        domainId: 'domain:missing',
        tier: 1,
        minHeroLevel: 1,
        iconKey: 's',
        onRaiseShield: [
          {
            effects: [{ type: 'apply_status', target: 'self', statusId: 'status:missing', durationTurns: 1 }],
          },
        ],
      },
      pack,
      DEFAULT_BALANCE_CONFIG,
      HERO_CUSTOM_HANDLERS,
      issues,
    );
    const item = compileDreamItemBlueprint({
      id: 'item:broken',
      name: 'Broken Item',
      description: 'Test',
      iconKey: 'i',
      category: 'ore',
      rarity: 'common',
      dreamScoreValue: 8,
      domainAffinity: { 'domain:missing': 5 },
      tradeValue: 8,
    });
    const feat = compileFeatBlueprint({
      id: 'feat:broken',
      name: 'Broken Feat',
      description: 'Test',
      iconKey: 'f',
      source: 'general',
      requirements: {
        requiredClassIds: ['class:missing'],
        requiredDomainId: 'domain:missing',
        requiredFeatIds: ['feat:missing'],
      },
    });
    const ab = compileAbilityBlueprint({
      id: 'ability:broken',
      name: 'Broken Ability',
      description: 'Test',
      iconKey: 'ab',
      source: 'domain',
      domainId: 'domain:missing',
      apCost: 1,
      manaCost: 0,
      cooldownTurns: 0,
      targeting: { kind: 'self' },
      appliedStatuses: [{ statusId: 'status:missing', durationTurns: 1 }],
    });
    const st = compileStatusBlueprint({
      id: 'status:broken',
      name: 'Broken Status',
      description: 'Test',
      iconKey: 'st',
      color: '#fff',
      polarity: 'debuff',
      stackPolicy: 'refresh',
      maxStacks: 1,
      tickTiming: 'turn_start',
      decrementTiming: 'turn_end',
      onTickEffects: [
        { type: 'apply_status', target: 'actor', statusId: 'status:missing_tick', durationTurns: 1 },
      ],
    });

    const frozen = freezeGameRegistries(regs);
    expect(cls.validateReferences?.(frozen).length).toBeGreaterThanOrEqual(4);
    expect(wpn.validateReferences?.(frozen).length).toBeGreaterThanOrEqual(2);
    expect(arm.validateReferences?.(frozen).length).toBe(1);
    expect(shd.validateReferences?.(frozen).length).toBeGreaterThanOrEqual(2);
    expect(item.validateReferences?.(frozen).length).toBe(1);
    expect(feat.validateReferences?.(frozen).length).toBe(3);
    expect(ab.validateReferences?.(frozen).length).toBe(2);
    expect(st.validateReferences?.(frozen).length).toBe(1);
  });

  it('kompiluje deklaratywne AbilityBlueprint (damageFormula, healFormula, appliedStatuses, grantAp, dispel, effects, vfx, customHandlerId) oraz ShieldBlueprint.onRaiseShield', () => {
    const hero = makeActor('inst:entity:hero', true, 1, 1);
    const enemy = makeActor('inst:entity:enemy', false, 2, 1);
    const board = makeBoard(hero, [enemy]);
    const rng = new SeededRng(42);

    // 1. Deklaratywna zdolność ofensywno-lecząca z formułami i effects
    const customAb = compileAbilityBlueprint({
      id: 'ability:solar_flare',
      name: 'Rozbłysk Słońca',
      description: 'Obrażenia z formuły + podpalenie + leczenie rzucającego + effects.',
      iconKey: 'solar',
      source: 'domain',
      domainId: 'domain:arcana',
      apCost: 1,
      manaCost: 5,
      cooldownTurns: 2,
      targeting: { kind: 'single_enemy', minRange: 1, maxRange: 4, requiresLos: true },
      vfx: { kind: 'beam', color: 0xf97316, secondaryColor: 0xfef08a },
      damageFormula: {
        kind: 'bin',
        op: '+',
        left: 10,
        right: { kind: 'var', path: 'caster.derived.spellPower' },
      },
      damageType: 'fire',
      appliedStatuses: [
        { statusId: 'status:burning', durationTurns: 2, stacks: 1, target: 'target' },
        { statusId: 'status:haste', durationTurns: 1, target: 'self' },
      ],
      effects: [
        {
          type: 'heal_hp',
          target: 'caster',
          amount: { kind: 'bin', op: '*', left: 2, right: { kind: 'var', path: 'hero.level' } },
        },
        {
          type: 'log_message',
          text: 'Słoneczny blask!',
          category: 'ability',
        },
      ],
      domainAffinity: { 'domain:arcana': 5 },
      telemetryScore: 9,
    });

    expect(customAb.vfx).toEqual({ kind: 'beam', color: 0xf97316, secondaryColor: 0xfef08a });
    const res = customAb.execute({
      caster: hero,
      targetPos: enemy.pos,
      board,
      remainingAp: 2,
      registries: createEmptyGameRegistries(),
      affectedTargets: [enemy],
      affectedTiles: [enemy.pos],
      rng,
    });

    expect(res.domainAffinity).toEqual({ 'domain:arcana': 5 });
    expect(res.telemetryScore).toBe(9);
    expect(res.effects).toEqual([
      {
        type: 'deal_damage',
        targetEntityId: 'inst:entity:enemy',
        amount: 22, // 10 + spellPower (12)
        damageType: 'fire',
        sourceId: 'ability:solar_flare',
      },
      {
        type: 'apply_status',
        targetEntityId: 'inst:entity:enemy',
        statusId: 'status:burning',
        durationTurns: 2,
        stacks: 1,
        sourceEntityId: 'inst:entity:hero',
      },
      {
        type: 'apply_status',
        targetEntityId: 'inst:entity:hero',
        statusId: 'status:haste',
        durationTurns: 1,
        stacks: 1,
        sourceEntityId: 'inst:entity:hero',
      },
      {
        type: 'heal_hp',
        targetEntityId: 'inst:entity:hero',
        amount: 6, // 2 * hero.level (3)
        sourceId: 'ability:solar_flare',
      },
      {
        type: 'log_message',
        text: 'Słoneczny blask!',
        category: 'ability',
      },
    ]);

    // 2. Zdolność self z grantAp, healFormula, dispelPolarity
    const selfAb = compileAbilityBlueprint({
      id: 'ability:second_wind',
      name: 'Drugi Oddech',
      description: 'Leczy, oczyszcza i daje AP.',
      iconKey: 'wind',
      source: 'class',
      apCost: 0,
      manaCost: 0,
      cooldownTurns: 3,
      targeting: { kind: 'self' },
      healFormula: 14,
      grantAp: 1,
      dispelPolarity: 'debuff',
      dispelMaxCount: 2,
    });
    const selfRes = selfAb.execute({
      caster: hero,
      targetPos: hero.pos,
      board,
      remainingAp: 1,
      registries: createEmptyGameRegistries(),
      affectedTargets: [hero],
      affectedTiles: [hero.pos],
      rng,
    });
    expect(selfRes.effects).toEqual([
      { type: 'grant_ap', targetEntityId: 'inst:entity:hero', amount: 1, sourceId: 'ability:second_wind' },
      { type: 'heal_hp', targetEntityId: 'inst:entity:hero', amount: 14, sourceId: 'ability:second_wind' },
      { type: 'dispel_statuses', targetEntityId: 'inst:entity:hero', polarity: 'debuff', maxCount: 2 },
    ]);

    // 3. Zdolność i feat z customHandlerId
    const customHandlers: CustomHandlerCatalog = {
      abilities: {
        'ab:custom_gate': {
          canUse: (ctx) =>
            ctx.caster.currentHp > 20
              ? { ok: true }
              : { ok: false, reason: 'Za mało HP do użycia.' },
          execute: (ctx) => ({
            effects: [
              { type: 'restore_mana', targetEntityId: ctx.caster.entityId, amount: 7, sourceId: 'ab:custom_gate' },
            ],
          }),
        },
      },
      feats: {
        'feat:custom_gate': {
          customRequirement: (h) => h.level >= 3,
        },
      },
    };
    const gatedAb = compileAbilityBlueprint(
      {
        id: 'ability:custom_gate',
        name: 'Brama',
        description: 'Custom',
        iconKey: 'g',
        source: 'class',
        apCost: 1,
        manaCost: 0,
        cooldownTurns: 1,
        targeting: { kind: 'self' },
        domainAffinity: { 'domain:arcana': 4 },
        telemetryScore: 5,
        customHandlerId: 'ab:custom_gate',
      },
      createEmptyContentPack(),
      DEFAULT_BALANCE_CONFIG,
      customHandlers,
      [],
    );
    expect(
      gatedAb.canUse?.({
        caster: { ...hero, currentHp: 10 },
        targetPos: hero.pos,
        board,
        remainingAp: 2,
        registries: createEmptyGameRegistries(),
      }),
    ).toEqual({ ok: false, reason: 'Za mało HP do użycia.' });
    const gatedExec = gatedAb.execute({
      caster: hero,
      targetPos: hero.pos,
      board,
      remainingAp: 2,
      registries: createEmptyGameRegistries(),
      affectedTargets: [hero],
      affectedTiles: [hero.pos],
      rng,
    });
    expect(gatedExec.domainAffinity).toEqual({ 'domain:arcana': 4 });
    expect(gatedExec.telemetryScore).toBe(5);
    expect(gatedExec.effects[0]?.type).toBe('restore_mana');

    const gatedFeat = compileFeatBlueprint(
      {
        id: 'feat:custom_gate',
        name: 'Custom Feat',
        description: 'Req lvl 3',
        iconKey: 'cf',
        source: 'general',
        customHandlerId: 'feat:custom_gate',
      },
      createEmptyContentPack(),
      DEFAULT_BALANCE_CONFIG,
      customHandlers,
      [],
    );
    expect(gatedFeat.customRequirement?.(makeHeroState({ level: 2 }), createEmptyGameRegistries())).toBe(false);
    expect(gatedFeat.customRequirement?.(makeHeroState({ level: 3 }), createEmptyGameRegistries())).toBe(true);

    // 4. ShieldBlueprint.onRaiseShield
    const bastionShield = compileShieldBlueprint({
      id: 'shield:bastion_aegis',
      name: 'Bastionowa Pawęż',
      description: 'Przy podniesieniu tarczy leczy i nakłada buffa.',
      armorRating: 4,
      armorPerEnhancement: 1,
      blockChance: 0.25,
      blockChancePerEnhancement: 0.02,
      blockDamageReduction: 0.5,
      raiseShieldBonusBlock: 0.2,
      raiseShieldBonusArmor: 5,
      tier: 2,
      minHeroLevel: 1,
      iconKey: 'ba',
      onRaiseShield: [
        {
          effects: [
            { type: 'heal_hp', target: 'actor', amount: 4 },
            { type: 'apply_status', target: 'actor', statusId: 'status:runic_armor', durationTurns: 1 },
          ],
        },
      ],
    });
    const raiseEffects = bastionShield.onRaiseShield?.({ actor: hero, board, rng });
    expect(raiseEffects).toEqual([
      { type: 'heal_hp', targetEntityId: 'inst:entity:hero', amount: 4, sourceId: 'shield:bastion_aegis' },
      {
        type: 'apply_status',
        targetEntityId: 'inst:entity:hero',
        statusId: 'status:runic_armor',
        durationTurns: 1,
        stacks: 1,
        sourceEntityId: 'inst:entity:hero',
      },
    ]);
  });

  it('utrzymuje pełną równoważność zachowań zmigrowanych definicji JSON vs runtime (round-trip parity)', () => {
    const regs = createGameRegistries();
    const heroSnap = makeActor('inst:entity:hero', true, 1, 1);
    const enemySnap = makeActor('inst:entity:enemy', false, 2, 1);
    const board = makeBoard(heroSnap, [enemySnap]);
    const rng = new SeededRng(10);

    // class:vanguard -> +2 heal po bloku
    const vanguard = regs.classes.get('class:vanguard');
    const blockDraft = createDefaultIncomingDamageDraft({ wasBlocked: true, blockDamageReduction: 0.4 });
    const vanguardEffects = vanguard.onTakeDamage?.(
      {
        defender: heroSnap,
        attacker: enemySnap,
        incomingDamage: 10,
        damageType: 'physical',
        attackCategory: 'melee',
        board,
        rng,
      },
      blockDraft,
    );
    expect(vanguardEffects).toEqual([
      { type: 'heal_hp', targetEntityId: 'inst:entity:hero', amount: 2, sourceId: 'class:vanguard' },
    ]);

    // class:dream_arcanist -> używa rawDerived.maxMana przekazanego przez statCalculator
    const arcanistHero = makeHeroState({
      classId: 'class:dream_arcanist',
      level: 1,
      baseStats: { speed: 6, reflex: 7, strength: 4, agility: 6, intelligence: 11 },
      currentMana: 25,
    });
    const customManaBalance: HeroBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG.hero,
      statFormulas: {
        ...DEFAULT_BALANCE_CONFIG.hero.statFormulas,
        manaBase: 100, // maxMana = 100 + 33 = 133; currentMana 25 < 66.5 -> brak +10% spellPower!
      },
    };
    const defaultArc = calculateHeroStats(arcanistHero, regs);
    const highManaArc = calculateHeroStats(arcanistHero, regs, {}, customManaBalance);
    expect(defaultArc.derived.spellPower).toBe(12); // floor(11 * 1.1)
    expect(highManaArc.derived.spellPower).toBe(11); // 25 < 133 * 0.5 -> brak bonusu!

    // weapon:iron_sword (+20% vs full HP), weapon:spellblade (+floor(spellPower*0.3) & +3 mana)
    const swordDmgDraft = createDefaultDamageDraft('physical');
    regs.weapons.get('weapon:iron_sword').onCalculateDamage?.(
      { attacker: heroSnap, target: { ...enemySnap, currentHp: enemySnap.maxHp }, board, rng, baseDamage: 10 },
      swordDmgDraft,
    );
    expect(swordDmgDraft.multiplier).toBeCloseTo(1.2, 6);

    const spellblade = regs.weapons.get('weapon:spellblade');
    const sbDraft = createDefaultDamageDraft('arcane');
    const sbAfter = spellblade.onAfterHit?.({
      attacker: heroSnap,
      target: enemySnap,
      board,
      rng,
      damageDealt: 10,
      wasCrit: false,
      wasBlocked: false,
    });
    spellblade.onCalculateDamage?.(
      { attacker: heroSnap, target: enemySnap, board, rng, baseDamage: 10 },
      sbDraft,
    );
    expect(sbDraft.flatBonus).toBe(3); // floor(12 * 0.3)
    expect(sbAfter).toEqual([
      { type: 'restore_mana', targetEntityId: 'inst:entity:hero', amount: 3, sourceId: 'weapon:spellblade' },
    ]);

    // status:bleeding onTick z 3 ładunkami = 9 true dmg
    const bleeding = regs.statuses.get('status:bleeding');
    const bleedTick = bleeding.onTick?.({
      actor: enemySnap,
      board,
      rng,
      status: { statusId: 'status:bleeding', remainingTurns: 2, stacks: 3 },
    });
    expect(bleedTick).toEqual([
      {
        type: 'deal_damage',
        targetEntityId: 'inst:entity:enemy',
        amount: 9,
        damageType: 'true',
        sourceId: 'status:bleeding',
        ignoreArmor: true,
      },
    ]);

    // ability:whirlwind (AoE) oraz ability:blight_mend (self-tile heal + dispel)
    const whirl = regs.abilities.get('ability:whirlwind');
    const whirlRes = whirl.execute({
      caster: heroSnap,
      targetPos: heroSnap.pos,
      board,
      remainingAp: 2,
      registries: regs,
      affectedTargets: [enemySnap],
      affectedTiles: [enemySnap.pos],
      rng,
    });
    expect(whirlRes.effects).toEqual([
      {
        type: 'deal_damage',
        targetEntityId: 'inst:entity:enemy',
        amount: 22, // round((10 + 6 * 1.5) * 1.15) = round(21.85) = 22
        damageType: 'physical',
        sourceId: 'ability:whirlwind',
      },
      {
        type: 'apply_status',
        targetEntityId: 'inst:entity:enemy',
        statusId: 'status:bleeding',
        durationTurns: 2,
        stacks: 1,
        sourceEntityId: 'inst:entity:hero',
      },
    ]);

    const mend = regs.abilities.get('ability:blight_mend');
    const mendRes = mend.execute({
      caster: heroSnap,
      targetPos: heroSnap.pos,
      board,
      remainingAp: 1,
      registries: regs,
      affectedTargets: [],
      affectedTiles: [heroSnap.pos],
      rng,
    });
    expect(mendRes.effects).toEqual([
      {
        type: 'heal_hp',
        targetEntityId: 'inst:entity:hero',
        amount: 16, // 12 + floor(12 * 0.4)
        sourceId: 'ability:blight_mend',
      },
      {
        type: 'dispel_statuses',
        targetEntityId: 'inst:entity:hero',
        polarity: 'debuff',
        maxCount: 1,
      },
    ]);
  });

  it('obsługuje nadpisania HeroBalanceConfig i GameBalanceConfig w statCalculator, equipment, heroGenerator i abilityRunner', () => {
    const regs = createGameRegistries();

    // 1. Krzywa XP i previewHeroLevelTable
    const customHeroBalance: HeroBalanceConfig = {
      ...DEFAULT_BALANCE_CONFIG.hero,
      progression: {
        ...DEFAULT_BALANCE_CONFIG.hero.progression,
        xpToNextLevelCurve: { kind: 'exponential', base: 100, growthRate: 0.5 },
        levelUpStatPoints: 5,
        maxEnhancementLevel: 3,
        inRunFeatEveryNLevels: 2,
        inRunFeatSelectionMode: 'auto_random',
        generator: {
          ...DEFAULT_BALANCE_CONFIG.hero.progression.generator,
          minStartingLevel: 3,
        },
      },
      statFormulas: {
        ...DEFAULT_BALANCE_CONFIG.hero.statFormulas,
        hpBase: 50,
        hpPerLevel: 12,
        apReflexThresholds: [8, 14],
        weaponSpellPowerCoeff: 1.0,
        equipment: {
          ...DEFAULT_BALANCE_CONFIG.hero.statFormulas.equipment,
          unarmedBaseDamageMin: 5,
          unarmedBaseDamageMax: 7,
          defendNoShieldMinArmorBonus: 6,
          firstWeaponSwitchApCost: 1,
        },
      },
    };

    expect(xpToNextLevel(1, customHeroBalance)).toBe(100);
    expect(xpToNextLevel(3, customHeroBalance)).toBe(225);

    const preview = previewHeroLevelTable(3, customHeroBalance, regs.classes.get('class:vanguard'));
    expect(preview).toHaveLength(3);
    expect(preview[0]?.xpToNextLevel).toBe(100);
    expect(preview[2]?.cumulativeXp).toBe(100 + 150);
    expect(preview[0]?.expectedMaxHp).toBe(50 + 10 * 4);

    // 2. Statystyki pochodne i skalowanie stacków statusów w statCalculator
    const testRegs = createEmptyGameRegistries();
    for (const c of regs.classes.getAll()) testRegs.classes.register(c);
    for (const w of regs.weapons.getAll()) testRegs.weapons.register(w);
    for (const f of regs.feats.getAll()) testRegs.feats.register(f);
    testRegs.statuses.register({
      id: 'status:stacked_ward',
      name: 'Warstwowa Bariera',
      description: 'Test stacków',
      iconKey: 'sw',
      color: '#38bdf8',
      polarity: 'buff',
      stackPolicy: 'stack_intensity',
      maxStacks: 5,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      staticModifiers: [
        { sourceId: 'status:stacked_ward', target: 'armorRating', op: 'flat', value: 3 },
      ],
    });
    testRegs.statuses.register(regs.statuses.get('status:rooted'));
    const frozenTestRegs = freezeGameRegistries(testRegs);

    const stackedHero = makeHeroState({
      level: 1,
      baseStats: { speed: 6, reflex: 9, strength: 10, agility: 6, intelligence: 8 },
      statuses: [
        { statusId: 'status:stacked_ward', remainingTurns: 2, stacks: 3 },
        { statusId: 'status:rooted', remainingTurns: 1, stacks: 1 },
      ],
    });

    const stats = calculateHeroStats(stackedHero, frozenTestRegs, {}, customHeroBalance);
    expect(stats.derived.armorRating).toBe(9); // 3 * 3 stacks!
    expect(stats.derived.movementPoints).toBe(0); // max_cap 0 NIE jest mnożony!
    expect(stats.derived.actionPointsPerTurn).toBe(3); // próg refleksu 8 <= 9
    expect(getNextApReflexThreshold(9, customHeroBalance)).toBe(14);
    expect(calculateInitiativeScore(stackedHero.baseStats, customHeroBalance)).toBe(9 * 2 + 6);

    // computeLevelUpStats z levelUpStatPoints = 5 oraz auto_random featem na parzystych poziomach
    const leveled = computeLevelUpStats(stackedHero, frozenTestRegs, new SeededRng(12), customHeroBalance);
    expect(leveled.level).toBe(2);
    expect(leveled.xpToNextLevel).toBe(150);
    const statSumBefore = Object.values(stackedHero.baseStats).reduce((a, b) => a + b, 0);
    const statSumAfter = Object.values(leveled.baseStats).reduce((a, b) => a + b, 0);
    expect(statSumAfter - statSumBefore).toBe(5);
    expect(leveled.featIds.length).toBe(1);

    // computeWeaponBaseDamage z weaponSpellPowerCoeff = 1.0
    const staffDmg = computeWeaponBaseDamage(
      null,
      regs.weapons.get('weapon:runic_staff'),
      stats.effectiveBaseStats,
      { ...stats.derived, spellPower: 10 },
      new SeededRng(5),
      customHeroBalance,
    );
    expect(staffDmg).toBeGreaterThanOrEqual(5 + Math.floor(8 * 1.15) + 10);

    // 3. equipment.ts z customHeroBalance
    expect(getWeaponDefinitionOrUnarmed(null, regs)).toBe(UNARMED_WEAPON_DEF);
    expect(getWeaponDefinitionOrUnarmed(null, regs, customHeroBalance).baseDamageMin).toBe(5);
    expect(getRaiseShieldBonus(stackedHero, regs, 10, undefined, customHeroBalance).bonusArmor).toBe(6);
    expect(getSwitchWeaponApCost(stackedHero, 1, false, regs, undefined, customHeroBalance)).toBe(1);
    const enhanced = enhanceWeapon(stackedHero, 0, 10, customHeroBalance);
    expect(enhanced.loadout.weapons[0]?.enhancementLevel).toBe(3);

    // 4. heroGenerator.ts z customHeroBalance
    const dummyBook: BookInstance = {
      id: 'inst:book:b1',
      title: 'Księga',
      level: 1,
      primaryDomainId: null,
      traits: [],
      baseValue: 10,
      powerScore: 10,
      origin: { source: 'starter', dayCreated: 1 },
    };
    const meta: MetaProgressionState = {
      maxDreamBookSlots: 2,
      heroCandidateCount: 2,
      rerollsPerDream: 1,
      startingHeroBonusLevels: 0,
      maxStorageBooks: 10,
      unlockedDomainIds: regs.domains.ids(),
      unlockedClassIds: regs.classes.ids(),
      upgradeLevels: {},
      totalDreamsCompleted: 0,
      highestBookLevelCrafted: 1,
    };
    expect(aggregateConsumedBooks([dummyBook], meta, customHeroBalance).startingLevel).toBe(3);
    let idSeq = 1;
    const cands = generateHeroCandidates(
      {
        consumedBooks: [dummyBook],
        meta,
        registries: regs,
        rng: new SeededRng(33),
        nextEntityId: () => `inst:entity:c:${idSeq++}`,
        nextItemInstanceId: () => `inst:item:c:${idSeq++}`,
      },
      customHeroBalance,
    );
    expect(cands[0]?.level).toBe(3);
    expect(cands[0]?.xpToNextLevel).toBe(225);

    // 5. abilityRunner.ts z GameBalanceConfig override
    const customGameBalance: GameBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      combat: {
        ...DEFAULT_BALANCE_CONFIG.combat,
        coverLos: {
          ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
          defaultAbilityAccuracy: 0.25,
        },
      },
    });
    const caster = makeActor('inst:entity:hero', true, 1, 1);
    const enemy = makeActor('inst:entity:enemy', false, 2, 1);
    const lowAccAbility = compileAbilityBlueprint({
      id: 'ability:test_acc',
      name: 'Test Acc',
      description: 'Test',
      iconKey: 't',
      source: 'class',
      apCost: 1,
      manaCost: 0,
      cooldownTurns: 0,
      targeting: { kind: 'single_enemy', minRange: 1, maxRange: 3, requiresLos: false },
      bypassCoverCheck: true,
      damageFormula: 5,
    });
    const runRes = runAbility(
      {
        caster,
        targetPos: enemy.pos,
        board: makeBoard(caster, [{ ...enemy, derived: { ...enemy.derived, evasionChance: 0 } }]),
        remainingAp: 2,
        registries: regs,
      },
      lowAccAbility,
      ['ability:test_acc'],
      {},
      new SeededRng(1),
      customGameBalance,
    );
    expect(runRes.ok).toBe(true);
    if (runRes.ok) {
      expect(runRes.targetOutcomes[0]?.hitChance).toBeCloseTo(0.25, 6);
    }
  });
});
