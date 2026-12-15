import { describe, expect, it } from 'vitest';
import bookPresetsRaw from '../../content/data/libraries/bookPresets.json';
import domainsRaw from '../../content/data/domains.json';
import { DOMAIN_DEFINITIONS } from '../../content/domains';
import { createGameRegistries } from '../../content';
import {
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  type BooksBalanceConfig,
  type DreamSynthesisBalanceConfig,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import {
  createEmptyContentPack,
  type BookPresetBlueprint,
  type DomainBlueprint,
} from '../blueprints/contentPackTypes';
import type { CustomHandlerCatalog } from '../blueprints/customHandlers';
import { compileDomainBlueprint } from '../blueprints/domainCompiler';
import type { ValidationIssue } from '../blueprints/validationTypes';
import {
  addTelemetryDamageTotals,
  createInitialDreamTelemetry,
  recordTelemetryEntries,
} from '../dream/dreamTelemetry';
import { createEmptyGameRegistries, freezeGameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import type { DomainId, DreamRunTelemetry, HeroState } from '../shared/types';
import {
  computeBookBaseValue,
  computeBookPowerScore,
  createBookInstance,
  createStarterPamphlet,
  generateBookTitle,
  normalizeBookTraits,
} from './bookFactory';
import {
  computeCommonBookCount,
  computeRawBookLevelFromScore,
  computeSpecialBookChance,
  scoreRequiredForBookLevel,
  simulateDreamSynthesis,
  synthesizeBooksFromDream,
} from './bookSynthesis';
import { scoreDreamRun } from './dreamScoring';

function makeDummyHero(): HeroState {
  return {
    entityId: 'inst:entity:hero_test',
    name: 'Testowy Bohater',
    classId: 'class:vanguard',
    level: 1,
    xp: 0,
    xpToNextLevel: 40,
    baseStats: { speed: 5, reflex: 5, strength: 8, agility: 5, intelligence: 5 },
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
  };
}

function makeSampleTelemetry(overrides: Partial<DreamRunTelemetry> = {}): DreamRunTelemetry {
  return {
    dreamSeed: 777,
    consumedBookIds: ['inst:book:c1'],
    consumedBookPowerTotal: 28,
    consumedDomainWeights: { 'domain:biology': 1 },
    heroClassId: 'class:vanguard',
    heroStartingLevel: 1,
    heroEndingLevel: 3,
    arenasCleared: 4,
    totalArenas: 5,
    enemiesDefeated: 10,
    bossesDefeated: ['boss:thorn_matriarch'],
    turnsElapsed: 20,
    interactablesUsed: 4,
    vendorTradesCount: 1,
    domainPoints: { 'domain:biology': 140, 'domain:warfare': 40 },
    actionScoreTotal: 420,
    remainingResources: { items: {}, dreamEssence: 40 },
    actionLog: [],
    ...overrides,
  };
}

describe('Fala 2 Agent 2: domainCompiler, parametryzacja balansu książek/syntezy, tryGet i Monte Carlo', () => {
  it('compileDomainBlueprint kompiluje domains.json zgodnie z DOMAIN_DEFINITIONS i obsługuje customHandlerId + walidację referencji', () => {
    const blueprints = domainsRaw as unknown as readonly DomainBlueprint[];
    expect(blueprints).toHaveLength(6);
    expect(DOMAIN_DEFINITIONS).toHaveLength(6);

    const dummyPack = createEmptyContentPack({ id: 'pack:test', name: 'Test Pack' });
    const fullRegistries = createGameRegistries();

    for (let i = 0; i < blueprints.length; i += 1) {
      const bp = blueprints[i]!;
      const expectedDef = DOMAIN_DEFINITIONS[i]!;
      const issues: ValidationIssue[] = [];
      const compiled = compileDomainBlueprint(
        bp,
        dummyPack,
        DEFAULT_BALANCE_CONFIG,
        {},
        issues,
      );

      expect(issues).toEqual([]);
      expect(compiled.id).toBe(expectedDef.id);
      expect(compiled.name).toBe(expectedDef.name);
      expect(compiled.description).toBe(expectedDef.description);
      expect(compiled.colorHex).toBe(expectedDef.colorHex);
      expect(compiled.iconKey).toBe(expectedDef.iconKey);
      expect(compiled.visual).toEqual(expectedDef.visual);
      expect(compiled.statWeights).toEqual(expectedDef.statWeights);
      expect(compiled.preferredClassTags).toEqual(expectedDef.preferredClassTags);
      expect(compiled.preferredWeaponTags).toEqual(expectedDef.preferredWeaponTags);
      expect(compiled.preferredArmorTags).toEqual(expectedDef.preferredArmorTags);
      expect(compiled.preferredShieldTags).toEqual(expectedDef.preferredShieldTags);
      expect(compiled.preferredFeatTags).toEqual(expectedDef.preferredFeatTags);
      expect(compiled.actionCategoryWeights).toEqual(expectedDef.actionCategoryWeights);
      expect(compiled.preferredSourceTags).toEqual(expectedDef.preferredSourceTags);
      expect(compiled.biomeTerrainWeights).toEqual(expectedDef.biomeTerrainWeights);
      expect(compiled.unlockTiers).toEqual(expectedDef.unlockTiers);
      expect(compiled.titleTemplate).toEqual(expectedDef.titleTemplate);
      expect(compiled.validateReferences?.(fullRegistries)).toEqual([]);
    }

    // Custom handler wiring + ostrzeżenie przy braku handlera
    const customBp: DomainBlueprint = {
      ...blueprints[0]!,
      id: 'domain:custom_echo',
      name: 'Echo Snów',
      customHandlerId: 'handler:echo_bonus',
      preferredClassTags: ['magic', '   '],
      unlockTiers: [
        {
          minLevel: 3,
          title: 'Widmowy Cios',
          description: 'Brakująca zdolność i feat.',
          abilityIds: ['ability:nonexistent'],
          featIds: ['feat:nonexistent'],
        },
      ],
    };

    const missingIssues: ValidationIssue[] = [];
    const compiledMissing = compileDomainBlueprint(
      customBp,
      dummyPack,
      DEFAULT_BALANCE_CONFIG,
      {},
      missingIssues,
    );
    expect(compiledMissing.computeBonusDreamPoints).toBeUndefined();
    expect(
      missingIssues.some(
        (iss) => iss.severity === 'warning' && iss.code === 'MISSING_CUSTOM_HANDLER',
      ),
    ).toBe(true);

    const refErrors = compiledMissing.validateReferences?.(fullRegistries) ?? [];
    expect(refErrors.some((e) => e.includes('ability:nonexistent'))).toBe(true);
    expect(refErrors.some((e) => e.includes('feat:nonexistent'))).toBe(true);
    expect(refErrors.some((e) => e.includes('preferredClassTags'))).toBe(true);

    const handlers: CustomHandlerCatalog = {
      domains: {
        'handler:echo_bonus': {
          computeBonusDreamPoints: (telemetry) => telemetry.arenasCleared * 25,
        },
      },
    };
    const okIssues: ValidationIssue[] = [];
    const compiledWithHandler = compileDomainBlueprint(
      { ...blueprints[0]!, id: 'domain:custom_echo', customHandlerId: 'handler:echo_bonus' },
      dummyPack,
      DEFAULT_BALANCE_CONFIG,
      handlers,
      okIssues,
    );
    expect(okIssues).toEqual([]);
    expect(compiledWithHandler.computeBonusDreamPoints).toBeTypeOf('function');

    const hookRegs = createEmptyGameRegistries();
    hookRegs.domains.register(compiledWithHandler);
    freezeGameRegistries(hookRegs);
    const baseScoring = scoreDreamRun(
      makeSampleTelemetry({ domainPoints: {}, arenasCleared: 4 }),
      'victory',
      hookRegs,
    );
    const hookScoring = scoreDreamRun(
      makeSampleTelemetry({ domainPoints: {}, arenasCleared: 4 }),
      'victory',
      hookRegs,
      hookRegs,
    );
    expect(baseScoring.activeDomainPointsTotal).toBe(0);
    expect(hookScoring.activeDomainPointsTotal).toBe(100);
  });

  it('nadpisania BooksBalanceConfig widocznie zmieniają powerScore, baseValue, limity cech, tytuły i broszurę startową', () => {
    const customBooks: BooksBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG.books,
      maxTraitsPerBook: 2,
      powerCurve: {
        levelBaseCurve: { kind: 'linear', base: 50, perLevel: 30 },
        traitPowerWeights: [12, 8, 5],
        specialResonanceBase: 10,
        specialResonancePerLevel: 3,
        multiTraitSynergyPerExtraTraitPerLevel: 2,
      },
      baseValueCurve: {
        commonCurve: { kind: 'linear', base: 100, perLevel: 50 },
        specialBookValueMultiplier: 2.5,
        specialTraitLevelMultiplierBonus: 0.1,
        specialExtraTraitMultiplierBonus: 0.25,
        minBaseValue: 120,
      },
      titles: {
        ...DEFAULT_BALANCE_CONFIG.books.titles,
        commonTitlePatterns: {
          ...DEFAULT_BALANCE_CONFIG.books.titles.commonTitlePatterns,
          1: ['Zmodyfikowany Tom {R}'],
        },
      },
      starterPamphlet: {
        emergencyTitle: 'Księga Ratunkowa II',
        emergencyLevel: 2,
        emergencyBaseValue: 42,
      },
    });

    const traits = [
      { domainId: 'domain:biology' as DomainId, level: 4 as const },
      { domainId: 'domain:warfare' as DomainId, level: 3 as const },
      { domainId: 'domain:arcana' as DomainId, level: 2 as const },
    ];

    expect(normalizeBookTraits(4, traits, DEFAULT_BALANCE_CONFIG.books)).toHaveLength(3);
    expect(normalizeBookTraits(4, traits, customBooks)).toHaveLength(2);

    const defPower = computeBookPowerScore(5, traits, DEFAULT_BALANCE_CONFIG.books);
    const ovPower = computeBookPowerScore(5, traits, customBooks);
    expect(ovPower).toBeGreaterThan(defPower);

    const defVal = computeBookBaseValue(1, [], DEFAULT_BALANCE_CONFIG.books);
    const ovVal = computeBookBaseValue(1, [], customBooks);
    expect(defVal).toBe(20);
    expect(ovVal).toBe(120);

    const regs = createGameRegistries();
    const customCommon = createBookInstance(
      {
        id: 'inst:book:custom_common',
        level: 1,
        traits: [],
        origin: { source: 'dream', dayCreated: 1 },
      },
      regs,
      new SeededRng(1),
      customBooks,
    );
    expect(customCommon.title).toBe('Zmodyfikowany Tom I');
    expect(customCommon.baseValue).toBe(120);

    const customEmergency = createStarterPamphlet(
      { id: 'inst:book:emg_custom', day: 1, emergency: true },
      regs,
      new SeededRng(2),
      customBooks,
    );
    expect(customEmergency.title).toBe('Księga Ratunkowa II');
    expect(customEmergency.level).toBe(2);
    expect(customEmergency.baseValue).toBe(42);
  });

  it('nadpisania DreamSynthesisBalanceConfig widocznie zmieniają progi poziomów, punktację snu i liczbę książek', () => {
    const customSynth: DreamSynthesisBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG.dreamSynthesis,
      scoring: {
        ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring,
        victoryScoreMultiplier: 2.5,
        dreamEssenceScoreRate: 2.0,
        bossDefeatedScoreBonus: 500,
      },
      levelThresholds: {
        ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.levelThresholds,
        overrideCurve: { kind: 'linear', base: 50, perLevel: 100 },
      },
      commonBooks: {
        ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.commonBooks,
        minCount: 4,
        maxCount: 6,
      },
      specialBooks: {
        ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.specialBooks,
        baseChance: 0.4,
        maxFirstSpecialChance: 0.85,
      },
    });

    expect(scoreRequiredForBookLevel(3, customSynth)).toBe(250);
    expect(scoreRequiredForBookLevel(3, DEFAULT_BALANCE_CONFIG.dreamSynthesis)).not.toBe(250);
    expect(computeRawBookLevelFromScore(250, customSynth)).toBe(3);

    expect(computeCommonBookCount(0, 'defeat', 0, 1, customSynth)).toBe(4);
    expect(computeCommonBookCount(0, 'defeat', 0, 1, DEFAULT_BALANCE_CONFIG.dreamSynthesis)).toBe(2);

    const chanceDefault = computeSpecialBookChance(
      {
        activeDomainPointsTotal: 100,
        domainProbabilities: { 'domain:biology': 1 },
        outcome: 'victory',
        bossesDefeatedCount: 1,
        consumedSpecialBooksCount: 0,
      },
      DEFAULT_BALANCE_CONFIG.dreamSynthesis,
    );
    const chanceCustom = computeSpecialBookChance(
      {
        activeDomainPointsTotal: 100,
        domainProbabilities: { 'domain:biology': 1 },
        outcome: 'victory',
        bossesDefeatedCount: 1,
        consumedSpecialBooksCount: 0,
      },
      customSynth,
    );
    expect(chanceCustom).toBeGreaterThan(chanceDefault);

    const regs = createGameRegistries();
    const telemetry = makeSampleTelemetry();
    const defaultScore = scoreDreamRun(telemetry, 'victory', regs);
    const customScore = scoreDreamRun(telemetry, 'victory', regs, regs, customSynth);
    expect(customScore.totalScore).toBeGreaterThan(defaultScore.totalScore);

    let seq = 1;
    const customBalance: GameBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      dreamSynthesis: customSynth,
    });
    const customSynthRes = synthesizeBooksFromDream(
      {
        outcome: 'defeat',
        telemetry: makeSampleTelemetry({ actionScoreTotal: 0, bossesDefeated: [], arenasCleared: 0 }),
        consumedBooks: [],
        dayCreated: 1,
        nextBookId: () => `inst:book:ov_${seq++}`,
      },
      regs,
      new SeededRng(33),
      regs,
      customBalance,
    );
    expect(customSynthRes.books.filter((b) => b.primaryDomainId === null).length).toBeGreaterThanOrEqual(4);
  });

  it('generateBookTitle nie rzuca błędu gdy domena została usunięta w trakcie hot-reloadu (tryGet fallback)', () => {
    const emptyRegs = freezeGameRegistries(createEmptyGameRegistries());
    const missingTraits = [
      { domainId: 'domain:deleted_primary' as DomainId, level: 5 as const },
      { domainId: 'domain:deleted_secondary' as DomainId, level: 2 as const },
    ];

    const title = generateBookTitle(5, missingTraits, emptyRegs, new SeededRng(42));
    expect(title.length).toBeGreaterThan(0);
    expect(title).toMatch(/Zapomnienia|Zapomnieniu|Echa|Mgle/);
    expect(title.endsWith('V')).toBe(true);

    const book = createBookInstance(
      {
        id: 'inst:book:orphan',
        level: 4,
        traits: [{ domainId: 'domain:deleted_primary' as DomainId, level: 4 }],
        origin: { source: 'dream', dayCreated: 1 },
      },
      emptyRegs,
      new SeededRng(99),
    );
    expect(book.primaryDomainId).toBe('domain:deleted_primary');
    expect(book.title).toMatch(/Zapomnienia|Zapomnieniu|Echa|Mgle/);
  });

  it('simulateDreamSynthesis zwraca deterministyczne statystyki Monte Carlo oraz reaguje na zmiany balansu', () => {
    const regs = createGameRegistries();
    const starter = createBookInstance(
      {
        id: 'inst:book:sim_in',
        level: 5,
        traits: [{ domainId: 'domain:biology', level: 4 }],
        origin: { source: 'starter', dayCreated: 1 },
      },
      regs,
      new SeededRng(10),
    );

    const input = {
      outcome: 'victory' as const,
      consumedBooks: [starter],
      seed: 2026,
      actionScoreTotal: 750,
      arenasCleared: 5,
      totalArenas: 5,
      heroStartingLevel: 1,
      heroEndingLevel: 4,
      bossesDefeated: ['boss:thorn_matriarch' as const],
      domainPoints: { 'domain:biology': 160, 'domain:warfare': 40 },
      remainingResources: { items: {}, dreamEssence: 40 },
    };

    const simA = simulateDreamSynthesis(input, regs, DEFAULT_BALANCE_CONFIG, 40);
    const simB = simulateDreamSynthesis(input, regs, DEFAULT_BALANCE_CONFIG, 40);
    expect(simA).toEqual(simB);

    expect(simA.iterations).toBe(40);
    expect(simA.avgTotalScore).toBeGreaterThan(0);
    expect(simA.avgBookLevel).toBeGreaterThanOrEqual(1);
    expect(simA.avgBookLevel).toBeLessThanOrEqual(20);
    expect(simA.commonCountAvg).toBeGreaterThanOrEqual(2);
    expect(simA.specialChance).toBeGreaterThan(0.1);
    expect(simA.specialChance).toBeLessThanOrEqual(0.55);
    expect(simA.specialCountAvg).toBeGreaterThan(0);
    expect(simA.sampleBooks.length).toBeGreaterThanOrEqual(2);

    const distEntries = Object.values(simA.domainDistribution).filter(
      (v): v is number => v !== undefined,
    );
    expect(distEntries.length).toBeGreaterThan(0);
    const distSum = distEntries.reduce((acc, v) => acc + v, 0);
    expect(distSum).toBeCloseTo(1, 2);
    expect(simA.domainDistribution['domain:biology'] ?? 0).toBeGreaterThan(
      simA.domainDistribution['domain:warfare'] ?? 0,
    );

    const boostedBalance: GameBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      dreamSynthesis: {
        ...DEFAULT_BALANCE_CONFIG.dreamSynthesis,
        scoring: {
          ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring,
          victoryScoreMultiplier: 2.2,
        },
        specialBooks: {
          ...DEFAULT_BALANCE_CONFIG.dreamSynthesis.specialBooks,
          baseChance: 0.45,
          maxFirstSpecialChance: 0.9,
        },
      },
    });
    const simBoosted = simulateDreamSynthesis(input, regs, boostedBalance, 40);
    expect(simBoosted.avgTotalScore).toBeGreaterThan(simA.avgTotalScore);
    expect(simBoosted.specialChance).toBeGreaterThan(simA.specialChance);
  });

  it('dreamTelemetry akumuluje elitesDefeated i sumy obrażeń przy zachowaniu wstecznej zgodności', () => {
    const regs = createGameRegistries();
    let telemetry = createInitialDreamTelemetry({
      dreamSeed: 123,
      consumedBooks: [],
      hero: makeDummyHero(),
      totalArenas: 4,
    });

    telemetry = recordTelemetryEntries(
      telemetry,
      [
        {
          seq: 1,
          arenaNodeId: 'node_L1_0',
          turn: 2,
          category: 'combat_kill',
          sourceDefId: 'enemy:runic_sentinel',
          domainAffinity: { 'domain:metallurgy': 10 },
          scoreValue: 25,
          isElite: true,
        },
        {
          seq: 2,
          arenaNodeId: 'node_L1_0',
          turn: 3,
          category: 'combat_kill',
          sourceDefId: 'enemy:spore_shambler',
          domainAffinity: { 'domain:biology': 6 },
          scoreValue: 12,
        },
      ],
      regs,
      { damageDealtDelta: 45, damageTakenDelta: 12 },
    );

    telemetry = addTelemetryDamageTotals(telemetry, 15, 8);
    expect(telemetry.enemiesDefeated).toBe(2);
    expect(telemetry.elitesDefeated).toBe(1);
    expect(telemetry.damageDealtTotal).toBe(60);
    expect(telemetry.damageTakenTotal).toBe(20);
  });

  it('bookPresets.json zawiera 6–8 poprawnych presetów książek referencjonujących istniejące domeny', () => {
    const presets = bookPresetsRaw as unknown as readonly BookPresetBlueprint[];
    expect(presets.length).toBeGreaterThanOrEqual(6);
    expect(presets.length).toBeLessThanOrEqual(8);

    const regs = createGameRegistries();
    const rng = new SeededRng(55);
    for (const preset of presets) {
      expect(preset.id.length).toBeGreaterThan(0);
      expect(preset.name.length).toBeGreaterThan(0);
      for (const trait of preset.traits) {
        expect(regs.domains.has(trait.domainId)).toBe(true);
      }
      const inst = createBookInstance(
        {
          id: `inst:${preset.id}`,
          level: preset.level,
          traits: preset.traits,
          origin: { source: 'starter', dayCreated: 1 },
          title: preset.titleOverride,
          overrideBaseValue: preset.baseValueOverride,
        },
        regs,
        rng,
      );
      expect(inst.level).toBe(preset.level);
      expect(inst.baseValue).toBeGreaterThan(0);
    }
  });
});
