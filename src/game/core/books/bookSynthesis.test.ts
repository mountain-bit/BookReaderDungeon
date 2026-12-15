import { describe, expect, it } from 'vitest';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type DomainDefinition,
  type DreamItemDefinition,
  type GameRegistries,
} from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import {
  getBookRarity,
  isSpecialDomainBook,
  toRomanLevel,
  type BookInstance,
  type BookLevel,
  type DreamRunTelemetry,
  type ResourceBag,
} from '../shared/types';
import {
  COMMON_TITLE_PATTERNS,
  computeBookBaseValue,
  computeBookPowerScore,
  createBookInstance,
  createStarterPamphlet,
  normalizeBookTraits,
} from './bookFactory';
import { DREAM_ESSENCE_SCORE_RATE, MIN_DREAM_SCORE, scoreDreamRun } from './dreamScoring';
import {
  computeCommonBookCount,
  computeSpecialBookChance,
  MAX_COMMON_BOOKS_PER_DREAM,
  MAX_SPECIAL_BOOKS_PER_DREAM,
  MIN_COMMON_BOOKS_PER_DREAM,
  scoreRequiredForBookLevel,
  SPECIAL_BOOK_CONFIG,
  synthesizeBooksFromDream,
} from './bookSynthesis';

function buildBookTestRegistries(): GameRegistries {
  const regs = createEmptyGameRegistries();

  const makeDomain = (
    id: `domain:${string}`,
    name: string,
    domGen: string,
    motif: string,
    suffix: string,
  ): DomainDefinition => ({
    id,
    name,
    description: name,
    colorHex: '#ffffff',
    iconKey: id,
    statWeights: { intelligence: 0.5, strength: 0.5 },
    preferredClassTags: [],
    preferredWeaponTags: [],
    preferredArmorTags: [],
    preferredShieldTags: [],
    preferredFeatTags: [],
    unlockTiers: [],
    actionCategoryWeights: {},
    preferredSourceTags: [],
    titleTemplate: {
      domainGenitive: domGen,
      motifsGenitive: [motif],
      motifsLocative: [motif],
      secondarySuffixes: [suffix],
    },
  });

  regs.domains.registerMany([
    makeDomain('domain:biology', 'Biologia', 'Biologii', 'Ziół', 'i Cierni'),
    makeDomain('domain:metallurgy', 'Metalurgia', 'Metalurgii', 'Rud', 'i Stali'),
    makeDomain('domain:forestry', 'Leśnictwo', 'Leśnictwa', 'Borów', 'i Korzeni'),
    makeDomain('domain:arcana', 'Arkana', 'Arkanów', 'Run', 'i Zaklęć'),
    makeDomain('domain:warfare', 'Sztuka Wojenna', 'Sztuki Wojennej', 'Miecza', 'i Taktyki'),
    makeDomain('domain:alchemy', 'Alchemia', 'Alchemii', 'Eliksirów', 'i Transmutacji'),
  ]);

  const herbItem: DreamItemDefinition = {
    id: 'item:moon_herb',
    name: 'Księżycowe Zioło',
    description: 'Zioło.',
    iconKey: 'item_moon_herb',
    category: 'herb',
    rarity: 'common',
    dreamScoreValue: 12,
    domainAffinity: { 'domain:biology': 16 },
    tradeValue: 10,
  };
  const oreItem: DreamItemDefinition = {
    id: 'item:iron_ore',
    name: 'Ruda Żelaza',
    description: 'Ruda.',
    iconKey: 'item_iron_ore',
    category: 'ore',
    rarity: 'common',
    dreamScoreValue: 12,
    domainAffinity: { 'domain:metallurgy': 16 },
    tradeValue: 10,
  };

  regs.items.registerMany([herbItem, oreItem]);
  return freezeGameRegistries(regs);
}

function makeTelemetry(overrides: Partial<DreamRunTelemetry> = {}): DreamRunTelemetry {
  const emptyBag: ResourceBag = { items: {}, dreamEssence: 0 };
  return {
    dreamSeed: 101,
    consumedBookIds: ['inst:book:1'],
    consumedBookPowerTotal: 12,
    consumedDomainWeights: {},
    heroClassId: 'class:vanguard',
    heroStartingLevel: 1,
    heroEndingLevel: 1,
    arenasCleared: 0,
    totalArenas: 5,
    enemiesDefeated: 0,
    bossesDefeated: [],
    turnsElapsed: 1,
    interactablesUsed: 0,
    vendorTradesCount: 0,
    domainPoints: {},
    actionScoreTotal: 0,
    remainingResources: emptyBag,
    actionLog: [],
    ...overrides,
  };
}

describe('System Książek I..XX, dreamScoring i bookSynthesis', () => {
  it('wycena baseValue i powerScore jest ściśle monotoniczna względem poziomu i cech (common < special(1) < special(2))', () => {
    let prevCommonPower = 0;
    let prevCommonValue = 0;
    let prevSinglePower = 0;
    let prevSingleValue = 0;
    let prevMultiPower = 0;
    let prevMultiValue = 0;

    for (let lvl = 1; lvl <= 20; lvl += 1) {
      const bookLvl = lvl as BookLevel;
      const commonPower = computeBookPowerScore(bookLvl, []);
      const commonValue = computeBookBaseValue(bookLvl, []);

      const singlePower = computeBookPowerScore(bookLvl, [
        { domainId: 'domain:biology', level: bookLvl },
      ]);
      const singleValue = computeBookBaseValue(bookLvl, [
        { domainId: 'domain:biology', level: bookLvl },
      ]);

      const multiPower = computeBookPowerScore(bookLvl, [
        { domainId: 'domain:biology', level: bookLvl },
        { domainId: 'domain:metallurgy', level: 1 },
      ]);
      const multiValue = computeBookBaseValue(bookLvl, [
        { domainId: 'domain:biology', level: bookLvl },
        { domainId: 'domain:metallurgy', level: 1 },
      ]);

      expect(commonPower).toBeGreaterThan(prevCommonPower);
      expect(commonValue).toBeGreaterThan(prevCommonValue);
      expect(singlePower).toBeGreaterThan(prevSinglePower);
      expect(singleValue).toBeGreaterThan(prevSingleValue);
      expect(multiPower).toBeGreaterThan(prevMultiPower);
      expect(multiValue).toBeGreaterThan(prevMultiValue);

      expect(commonPower).toBeLessThan(singlePower);
      expect(singlePower).toBeLessThan(multiPower);
      expect(commonValue).toBeLessThan(singleValue);
      expect(singleValue).toBeLessThan(multiValue);

      prevCommonPower = commonPower;
      prevCommonValue = commonValue;
      prevSinglePower = singlePower;
      prevSingleValue = singleValue;
      prevMultiPower = multiPower;
      prevMultiValue = multiValue;
    }

    expect(normalizeBookTraits(5, [])).toEqual([]);
    expect(
      normalizeBookTraits(5, [
        { domainId: 'domain:warfare', level: 2 },
        { domainId: 'domain:biology', level: 9 },
        { domainId: 'domain:biology', level: 3 },
      ]),
    ).toEqual([
      { domainId: 'domain:biology', level: 5 },
      { domainId: 'domain:warfare', level: 2 },
    ]);
  });

  it('tworzy zwykłą książkę startową i broszurę anty-softlock Poziomu I (baseValue=8, powerScore=12, traits=[])', () => {
    const regs = buildBookTestRegistries();
    const emergencyPamphlet = createStarterPamphlet(
      {
        id: 'inst:book:starter',
        day: 1,
        emergency: true,
      },
      regs,
      new SeededRng(10),
    );

    expect(emergencyPamphlet.level).toBe(1);
    expect(emergencyPamphlet.primaryDomainId).toBeNull();
    expect(emergencyPamphlet.traits).toEqual([]);
    expect(emergencyPamphlet.baseValue).toBe(8);
    expect(emergencyPamphlet.powerScore).toBe(12);
    expect(emergencyPamphlet.title).toBe('Zniszczona Broszura Zakładowa I');
    expect(isSpecialDomainBook(emergencyPamphlet)).toBe(false);
    expect(getBookRarity(emergencyPamphlet)).toBe('common');

    const regularStarter = createStarterPamphlet(
      {
        id: 'inst:book:starter_regular',
        day: 1,
        emergency: false,
      },
      regs,
      new SeededRng(11),
    );
    expect(regularStarter.primaryDomainId).toBeNull();
    expect(regularStarter.traits).toEqual([]);
    expect(regularStarter.powerScore).toBe(12);
    expect(regularStarter.baseValue).toBe(computeBookBaseValue(1, []));
    expect(getBookRarity(regularStarter)).toBe('common');

    const domainStarter = createStarterPamphlet(
      {
        id: 'inst:book:starter_domain',
        day: 1,
        domainId: 'domain:biology',
        emergency: false,
      },
      regs,
      new SeededRng(12),
    );
    expect(domainStarter.primaryDomainId).toBe('domain:biology');
    expect(domainStarter.traits).toEqual([{ domainId: 'domain:biology', level: 1 }]);
    expect(isSpecialDomainBook(domainStarter)).toBe(true);
    expect(getBookRarity(domainStarter)).toBe('special');
  });

  it('generuje neutralne polskie tytuły dla zwykłych książek (traits: []) na wszystkich 5 poziomach bez rejestru domen', () => {
    const emptyRegs = freezeGameRegistries(createEmptyGameRegistries());
    const tierSamples: Array<{ level: BookLevel; tier: 1 | 2 | 3 | 4 | 5 }> = [
      { level: 1, tier: 1 },
      { level: 5, tier: 2 },
      { level: 10, tier: 3 },
      { level: 15, tier: 4 },
      { level: 20, tier: 5 },
    ];

    for (const { level, tier } of tierSamples) {
      const book = createBookInstance(
        {
          id: `inst:book:plain:${level}`,
          level,
          traits: [],
          origin: { source: 'dream', dayCreated: 1 },
        },
        emptyRegs,
        new SeededRng(100 + level),
      );
      const roman = toRomanLevel(level);
      const expectedTitles = COMMON_TITLE_PATTERNS[tier].map((p) => p.replaceAll('{R}', roman));

      expect(book.primaryDomainId).toBeNull();
      expect(book.traits).toEqual([]);
      expect(book.title.endsWith(roman)).toBe(true);
      expect(expectedTitles).toContain(book.title);
    }
  });

  it('gwarantuje determinizm, granice I..XX, >=2 zwykłe książki, <=7 wszystkich oraz inwarianty cech', () => {
    const regs = buildBookTestRegistries();
    const consumed: BookInstance[] = [
      createBookInstance(
        {
          id: 'inst:book:c1',
          level: 20,
          traits: [
            { domainId: 'domain:arcana', level: 20 },
            { domainId: 'domain:biology', level: 15 },
          ],
          origin: { source: 'starter', dayCreated: 1 },
        },
        regs,
        new SeededRng(5),
      ),
    ];

    const telemetry = makeTelemetry({
      consumedBookPowerTotal: consumed[0]?.powerScore ?? 12,
      consumedDomainWeights: { 'domain:arcana': 0.7, 'domain:biology': 0.3 },
      actionScoreTotal: 999_999,
      heroEndingLevel: 12,
      arenasCleared: 5,
      bossesDefeated: ['boss:archivist_wyrm'],
      domainPoints: { 'domain:arcana': 300, 'domain:biology': 120, 'domain:warfare': 50 },
    });

    let seqA = 1;
    let seqB = 1;
    const resA = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry,
        consumedBooks: consumed,
        dayCreated: 2,
        nextBookId: () => `inst:book:a:${seqA++}`,
      },
      regs,
      new SeededRng(2026),
    );
    const resB = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry,
        consumedBooks: consumed,
        dayCreated: 2,
        nextBookId: () => `inst:book:a:${seqB++}`,
      },
      regs,
      new SeededRng(2026),
    );

    expect(resA).toEqual(resB);
    const plainBooks = resA.books.filter((b) => !isSpecialDomainBook(b));
    const specialBooks = resA.books.filter(isSpecialDomainBook);
    expect(plainBooks.length).toBeGreaterThanOrEqual(MIN_COMMON_BOOKS_PER_DREAM);
    expect(plainBooks.length).toBeLessThanOrEqual(MAX_COMMON_BOOKS_PER_DREAM);
    expect(specialBooks.length).toBeLessThanOrEqual(MAX_SPECIAL_BOOKS_PER_DREAM);
    expect(resA.books.length).toBeLessThanOrEqual(
      MAX_COMMON_BOOKS_PER_DREAM + MAX_SPECIAL_BOOKS_PER_DREAM,
    );

    let seenPlain = false;
    for (const book of resA.books) {
      expect(book.level).toBeGreaterThanOrEqual(1);
      expect(book.level).toBeLessThanOrEqual(20);

      if (isSpecialDomainBook(book)) {
        expect(seenPlain).toBe(false);
        expect(book.primaryDomainId).toBe(book.traits[0].domainId);
        expect(book.traits.length).toBeLessThanOrEqual(3);

        const seen = new Set<string>();
        let prevTraitLvl = 21;
        for (const trait of book.traits) {
          expect(trait.level).toBeGreaterThanOrEqual(1);
          expect(trait.level).toBeLessThanOrEqual(book.level);
          expect(trait.level).toBeLessThanOrEqual(prevTraitLvl);
          expect(seen.has(trait.domainId)).toBe(false);
          seen.add(trait.domainId);
          prevTraitLvl = trait.level;
        }
      } else {
        seenPlain = true;
        expect(book.primaryDomainId).toBeNull();
        expect(book.traits).toEqual([]);
        expect(getBookRarity(book)).toBe('common');
      }
    }

    // Wyszukaj seed, który wylosuje 2 rzadkie księgi domenowe i zweryfikuj dywersyfikację domeny głównej
    let doubleSpecialRun: ReturnType<typeof synthesizeBooksFromDream> | null = null;
    for (let seed = 1; seed <= 200; seed += 1) {
      let seq = 1;
      const run = synthesizeBooksFromDream(
        {
          outcome: 'victory',
          telemetry,
          consumedBooks: consumed,
          dayCreated: 2,
          nextBookId: () => `inst:book:dbl:${seed}:${seq++}`,
        },
        regs,
        new SeededRng(seed),
      );
      if (run.books.filter(isSpecialDomainBook).length === 2) {
        doubleSpecialRun = run;
        break;
      }
    }
    expect(doubleSpecialRun).not.toBeNull();
    const twoSpecials = doubleSpecialRun!.books.filter(isSpecialDomainBook);
    expect(twoSpecials).toHaveLength(2);
    expect(twoSpecials[0]?.primaryDomainId).not.toBe(twoSpecials[1]?.primaryDomainId);
  });

  it('chroni przed softlockiem przy porażce w 1. turze z zerowym wynikiem (2 zwykłe książki, specialBookChance = 0)', () => {
    const regs = buildBookTestRegistries();
    const consumed: BookInstance[] = [
      createStarterPamphlet(
        {
          id: 'inst:book:c0',
          day: 1,
          emergency: false,
        },
        regs,
        new SeededRng(1),
      ),
    ];

    let seq = 1;
    const res = synthesizeBooksFromDream(
      {
        outcome: 'defeat',
        telemetry: makeTelemetry(),
        consumedBooks: consumed,
        dayCreated: 1,
        nextBookId: () => `inst:book:fail:${seq++}`,
      },
      regs,
      new SeededRng(11),
    );

    expect(res.scoreBreakdown.totalScore).toBeGreaterThanOrEqual(MIN_DREAM_SCORE);
    expect(res.scoreBreakdown.activeDomainPointsTotal).toBe(0);
    expect(res.scoreBreakdown.effectiveDomainScores).toEqual({});
    expect(res.scoreBreakdown.domainProbabilities).toEqual({});
    expect(res.scoreBreakdown.specialBookChance).toBe(0);

    expect(res.books).toHaveLength(2);
    for (const book of res.books) {
      expect(book.level).toBe(1);
      expect(book.primaryDomainId).toBeNull();
      expect(book.traits).toEqual([]);
      expect(isSpecialDomainBook(book)).toBe(false);
    }
  });

  it('skaluje liczbę zwykłych książek 2 -> 3 -> 4 -> 5 w zależności od wyniku, aren i zwycięstwa', () => {
    expect(computeCommonBookCount(40, 'defeat', 0, 1)).toBe(2);
    expect(computeCommonBookCount(160, 'defeat', 1, 1)).toBe(3);
    expect(computeCommonBookCount(110, 'defeat', 2, 1)).toBe(3);
    expect(computeCommonBookCount(320, 'victory', 2, 1)).toBe(4);
    expect(computeCommonBookCount(480, 'defeat', 2, 1)).toBe(4);
    expect(computeCommonBookCount(1100, 'victory', 3, 1)).toBe(5);
    expect(computeCommonBookCount(1100, 'defeat', 4, 1)).toBe(5);
    expect(computeCommonBookCount(10_000, 'victory', 5, 1)).toBe(5);

    const regs = buildBookTestRegistries();
    const consumed: BookInstance[] = [
      createBookInstance(
        {
          id: 'inst:book:scale',
          level: 10,
          traits: [],
          origin: { source: 'starter', dayCreated: 1 },
        },
        regs,
        new SeededRng(2),
      ),
    ];

    const makePlainCount = (actionScoreTotal: number, arenasCleared: number, outcome: 'victory' | 'defeat') => {
      let seq = 1;
      const res = synthesizeBooksFromDream(
        {
          outcome,
          telemetry: makeTelemetry({
            consumedBookPowerTotal: consumed[0]?.powerScore ?? 12,
            actionScoreTotal,
            arenasCleared,
          }),
          consumedBooks: consumed,
          dayCreated: 2,
          nextBookId: () => `inst:scale:${actionScoreTotal}:${seq++}`,
        },
        regs,
        new SeededRng(42),
      );
      return res.books.filter((b) => !isSpecialDomainBook(b)).length;
    };

    expect(makePlainCount(30, 0, 'defeat')).toBe(2);
    expect(makePlainCount(150, 2, 'defeat')).toBe(3);
    expect(makePlainCount(450, 2, 'victory')).toBe(4);
    expect(makePlainCount(1500, 5, 'victory')).toBe(5);
  });

  it('stosuje tłumik progresji (książka I nie przeskakuje od razu na XX) i zasila wiele zwykłych tomów', () => {
    const regs = buildBookTestRegistries();
    const consumed: BookInstance[] = [
      createStarterPamphlet(
        {
          id: 'inst:book:low',
          day: 1,
          emergency: false,
        },
        regs,
        new SeededRng(1),
      ),
    ];

    const hugeScoreTelemetry = makeTelemetry({
      actionScoreTotal: 5000,
      arenasCleared: 5,
      bossesDefeated: ['boss:thorn_matriarch'],
      domainPoints: { 'domain:warfare': 200, 'domain:biology': 80 },
    });

    let seq = 1;
    const res = synthesizeBooksFromDream(
      {
        outcome: 'victory',
        telemetry: hugeScoreTelemetry,
        consumedBooks: consumed,
        dayCreated: 2,
        nextBookId: () => `inst:book:cap:${seq++}`,
      },
      regs,
      new SeededRng(99),
    );

    const plainBooks = res.books.filter((b) => !isSpecialDomainBook(b));
    // stepCap dla maxConsumed=1, victory (+3), <3 books (+0) => max level 4
    expect(plainBooks[0]?.level).toBeLessThanOrEqual(4);
    expect(plainBooks.length).toBeGreaterThanOrEqual(3);
    expect(scoreRequiredForBookLevel(20)).toBeGreaterThan(scoreRequiredForBookLevel(10));
  });

  it('uwzględnia niewydane zasoby, activeDomainPointsTotal i przelicznik dreamEssence = 0.75 oraz przewagę victory nad defeat', () => {
    const regs = buildBookTestRegistries();
    const baseTelemetry = makeTelemetry({
      actionScoreTotal: 250,
      arenasCleared: 3,
      domainPoints: { 'domain:warfare': 40 },
      consumedDomainWeights: { 'domain:warfare': 1 },
      remainingResources: {
        items: { 'item:moon_herb': 3 },
        dreamEssence: 40,
      },
    });

    const victoryBreakdown = scoreDreamRun(baseTelemetry, 'victory', regs);
    const defeatBreakdown = scoreDreamRun(baseTelemetry, 'defeat', regs);

    // 3 * 12 (36) + floor(40 * 0.75) (30) = 66
    expect(victoryBreakdown.remainingResourceScore).toBe(
      3 * 12 + Math.floor(40 * DREAM_ESSENCE_SCORE_RATE),
    );
    expect(victoryBreakdown.totalScore).toBeGreaterThan(defeatBreakdown.totalScore);
    expect(victoryBreakdown.domainProbabilities['domain:biology'] ?? 0).toBeGreaterThan(0.2);
    // activeDomainPointsTotal = 40 (warfare) + 3 * 16 * 0.8 (38.4 biology) = 78.4 (bez echa ksiąg)
    expect(victoryBreakdown.activeDomainPointsTotal).toBe(78.4);

    expect(
      computeSpecialBookChance({
        activeDomainPointsTotal: 19,
        domainProbabilities: { 'domain:biology': 1 },
        outcome: 'victory',
        bossesDefeatedCount: 1,
        consumedSpecialBooksCount: 2,
      }),
    ).toBe(0);
    expect(
      computeSpecialBookChance({
        activeDomainPointsTotal: 500,
        domainProbabilities: { 'domain:biology': 1 },
        outcome: 'victory',
        bossesDefeatedCount: 1,
        consumedSpecialBooksCount: 3,
      }),
    ).toBeLessThanOrEqual(SPECIAL_BOOK_CONFIG.maxFirstSpecialChance);
  });

  it('Monte Carlo (N=300): zawsze >=2 zwykłe książki, 0% specjalnych przy 0 aktywności, rzadkie przy zwycięstwie i >75% Biologii przy ziołach', () => {
    const regs = buildBookTestRegistries();
    const plainConsumed: BookInstance[] = [
      createBookInstance(
        {
          id: 'inst:book:mc_plain',
          level: 8,
          traits: [],
          origin: { source: 'starter', dayCreated: 1 },
        },
        regs,
        new SeededRng(3),
      ),
    ];
    const specialConsumed: BookInstance[] = [
      createBookInstance(
        {
          id: 'inst:book:mc_special',
          level: 8,
          traits: [{ domainId: 'domain:warfare', level: 6 }],
          origin: { source: 'starter', dayCreated: 1 },
        },
        regs,
        new SeededRng(4),
      ),
    ];

    const zeroActivityTelemetry = makeTelemetry({
      consumedBookPowerTotal: specialConsumed[0]?.powerScore ?? 12,
      consumedDomainWeights: { 'domain:warfare': 1 },
      actionScoreTotal: 50,
      arenasCleared: 0,
      domainPoints: {},
    });

    const activeVictoryTelemetry = makeTelemetry({
      consumedBookPowerTotal: plainConsumed[0]?.powerScore ?? 12,
      consumedDomainWeights: {},
      actionScoreTotal: 700,
      arenasCleared: 5,
      bossesDefeated: [],
      domainPoints: { 'domain:biology': 90, 'domain:warfare': 40 },
      remainingResources: { items: {}, dreamEssence: 20 },
    });

    const herbTelemetry = makeTelemetry({
      consumedBookPowerTotal: plainConsumed[0]?.powerScore ?? 12,
      consumedDomainWeights: {},
      actionScoreTotal: 900,
      arenasCleared: 5,
      bossesDefeated: ['boss:thorn_matriarch'],
      domainPoints: { 'domain:biology': 160, 'domain:warfare': 30 },
      remainingResources: { items: { 'item:moon_herb': 5 }, dreamEssence: 20 },
    });

    const oreTelemetry = makeTelemetry({
      consumedBookPowerTotal: plainConsumed[0]?.powerScore ?? 12,
      consumedDomainWeights: {},
      actionScoreTotal: 900,
      arenasCleared: 5,
      bossesDefeated: ['boss:forge_colossus'],
      domainPoints: { 'domain:metallurgy': 160, 'domain:warfare': 30 },
      remainingResources: { items: { 'item:iron_ore': 5 }, dreamEssence: 20 },
    });

    const N = 300;
    let zeroActivitySpecialRuns = 0;
    let activeVictorySpecialRuns = 0;
    let herbSpecialRuns = 0;
    let herbBioPrimaryCount = 0;
    let bioLevelSumUnderHerbs = 0;
    let bioLevelSumUnderOre = 0;

    for (let s = 1; s <= N; s += 1) {
      let idZ = 1;
      const zeroRun = synthesizeBooksFromDream(
        {
          outcome: 'defeat',
          telemetry: zeroActivityTelemetry,
          consumedBooks: specialConsumed,
          dayCreated: 3,
          nextBookId: () => `inst:z:${s}:${idZ++}`,
        },
        regs,
        new SeededRng(s * 17),
      );
      expect(zeroRun.books.filter((b) => !isSpecialDomainBook(b)).length).toBeGreaterThanOrEqual(
        MIN_COMMON_BOOKS_PER_DREAM,
      );
      if (zeroRun.books.some(isSpecialDomainBook)) {
        zeroActivitySpecialRuns += 1;
      }

      let idV = 1;
      const activeRun = synthesizeBooksFromDream(
        {
          outcome: 'victory',
          telemetry: activeVictoryTelemetry,
          consumedBooks: plainConsumed,
          dayCreated: 3,
          nextBookId: () => `inst:v:${s}:${idV++}`,
        },
        regs,
        new SeededRng(s * 23),
      );
      expect(activeRun.books.filter((b) => !isSpecialDomainBook(b)).length).toBeGreaterThanOrEqual(
        MIN_COMMON_BOOKS_PER_DREAM,
      );
      if (activeRun.books.some(isSpecialDomainBook)) {
        activeVictorySpecialRuns += 1;
      }

      let idH = 1;
      const herbRun = synthesizeBooksFromDream(
        {
          outcome: 'victory',
          telemetry: herbTelemetry,
          consumedBooks: plainConsumed,
          dayCreated: 3,
          nextBookId: () => `inst:h:${s}:${idH++}`,
        },
        regs,
        new SeededRng(s * 31),
      );
      expect(herbRun.books.filter((b) => !isSpecialDomainBook(b)).length).toBeGreaterThanOrEqual(
        MIN_COMMON_BOOKS_PER_DREAM,
      );
      const topHerbSpecial = herbRun.books.find(isSpecialDomainBook);
      if (topHerbSpecial) {
        herbSpecialRuns += 1;
        if (topHerbSpecial.primaryDomainId === 'domain:biology') {
          herbBioPrimaryCount += 1;
        }
        const bioTraitH = topHerbSpecial.traits.find((t) => t.domainId === 'domain:biology');
        bioLevelSumUnderHerbs += bioTraitH?.level ?? 0;
      }

      let idO = 1;
      const oreRun = synthesizeBooksFromDream(
        {
          outcome: 'victory',
          telemetry: oreTelemetry,
          consumedBooks: plainConsumed,
          dayCreated: 3,
          nextBookId: () => `inst:o:${s}:${idO++}`,
        },
        regs,
        new SeededRng(s * 31),
      );
      expect(oreRun.books.filter((b) => !isSpecialDomainBook(b)).length).toBeGreaterThanOrEqual(
        MIN_COMMON_BOOKS_PER_DREAM,
      );
      const topOreSpecial = oreRun.books.find(isSpecialDomainBook);
      if (topOreSpecial) {
        const bioTraitO = topOreSpecial.traits.find((t) => t.domainId === 'domain:biology');
        bioLevelSumUnderOre += bioTraitO?.level ?? 0;
      }
    }

    expect(zeroActivitySpecialRuns).toBe(0);
    const activeSpecialRate = activeVictorySpecialRuns / N;
    expect(activeSpecialRate).toBeGreaterThan(0.15);
    expect(activeSpecialRate).toBeLessThanOrEqual(0.55);

    expect(herbSpecialRuns).toBeGreaterThan(50);
    expect(herbBioPrimaryCount / herbSpecialRuns).toBeGreaterThan(0.75);
    expect(bioLevelSumUnderHerbs / N).toBeGreaterThan((bioLevelSumUnderOre / N) * 3 + 1);
  });
});
