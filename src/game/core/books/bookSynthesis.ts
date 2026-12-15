import {
  DEFAULT_BALANCE_CONFIG,
  type DreamSynthesisBalanceConfig,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import { evaluateNumericCurve } from '../balance/curves';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import {
  clampBookLevel,
  isSpecialDomainBook,
  MAX_BOOK_LEVEL,
  type BookDomainTrait,
  type BookInstance,
  type BookInstanceId,
  type BookLevel,
  type BossId,
  type DomainId,
  type DreamRunTelemetry,
  type DreamScoreBreakdown,
  type HeroClassId,
  type ResourceBag,
  type RunOutcome,
} from '../shared/types';
import { createBookInstance } from './bookFactory';
import { scoreDreamRun, type DreamScoringRegistriesView } from './dreamScoring';

export const MIN_COMMON_BOOKS_PER_DREAM =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.commonBooks.minCount;
export const MAX_COMMON_BOOKS_PER_DREAM =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.commonBooks.maxCount;
export const MAX_SPECIAL_BOOKS_PER_DREAM =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.specialBooks.maxPerDream;

export const SPECIAL_BOOK_CONFIG = DEFAULT_BALANCE_CONFIG.dreamSynthesis.specialBooks;

/**
 * Zwraca próg punktowy wymagany do osiągnięcia danego poziomu książki (1..20).
 */
export function scoreRequiredForBookLevel(
  level: BookLevel,
  balance: DreamSynthesisBalanceConfig = DEFAULT_BALANCE_CONFIG.dreamSynthesis,
): number {
  if (level <= 1) return 0;
  const lt = balance.levelThresholds;
  if (lt.overrideCurve) {
    return Math.max(0, Math.round(evaluateNumericCurve(lt.overrideCurve, level)));
  }
  return Math.round(
    lt.formulaCoefficient * Math.pow(level - 1, lt.formulaExponent) +
      lt.formulaLinear * (level - 1),
  );
}

/**
 * Wyznacza maksymalny surowy poziom książki osiągalny dla danej liczby punktów.
 */
export function computeRawBookLevelFromScore(
  score: number,
  balance: DreamSynthesisBalanceConfig = DEFAULT_BALANCE_CONFIG.dreamSynthesis,
): BookLevel {
  let achieved: BookLevel = 1;
  for (let lvl = 2; lvl <= MAX_BOOK_LEVEL; lvl += 1) {
    const candidate = lvl as BookLevel;
    if (score >= scoreRequiredForBookLevel(candidate, balance)) {
      achieved = candidate;
    } else {
      break;
    }
  }
  return achieved;
}

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Wylicza gwarantowaną liczbę zwykłych książek wyśnionych po zakończeniu snu.
 */
export function computeCommonBookCount(
  totalScore: number,
  outcome: RunOutcome,
  arenasCleared: number,
  primaryBookLevel: BookLevel,
  balance: DreamSynthesisBalanceConfig = DEFAULT_BALANCE_CONFIG.dreamSynthesis,
): number {
  const cb = balance.commonBooks;
  let count = cb.minCount;
  const levelOffset = (primaryBookLevel - 1) * cb.levelOffsetPerPrimaryLevel;

  if (
    totalScore >= cb.thirdBookScoreThreshold + levelOffset ||
    (arenasCleared >= cb.thirdBookArenaClearMin && totalScore >= cb.thirdBookArenaClearScoreMin)
  ) {
    count += 1;
  }
  if (
    totalScore >=
      cb.fourthBookScoreThreshold + Math.round(levelOffset * cb.fourthBookLevelOffsetMultiplier) ||
    (outcome === 'victory' && totalScore >= cb.fourthBookVictoryScoreThreshold + levelOffset)
  ) {
    count += 1;
  }
  if (
    totalScore >=
      cb.fifthBookScoreThreshold + Math.round(levelOffset * cb.fifthBookLevelOffsetMultiplier) &&
    (outcome === 'victory' || arenasCleared >= cb.fifthBookMinArenasCleared)
  ) {
    count += 1;
  }

  return Math.min(cb.maxCount, count);
}

/**
 * Wylicza prawdopodobieństwo wylosowania rzadkiej książki domenowej po zakończeniu snu.
 */
export function computeSpecialBookChance(
  params: {
    readonly activeDomainPointsTotal: number;
    readonly domainProbabilities: Partial<Record<DomainId, number>>;
    readonly outcome: RunOutcome;
    readonly bossesDefeatedCount: number;
    readonly consumedSpecialBooksCount: number;
  },
  balance: DreamSynthesisBalanceConfig = DEFAULT_BALANCE_CONFIG.dreamSynthesis,
): number {
  const sb = balance.specialBooks;
  if (params.activeDomainPointsTotal < sb.minActiveDomainPoints) {
    return 0;
  }

  let dominantShare = 0;
  for (const prob of Object.values(params.domainProbabilities)) {
    if (prob !== undefined && prob > dominantShare) {
      dominantShare = prob;
    }
  }
  if (dominantShare <= 0) {
    return 0;
  }

  const activityBonus =
    sb.activityScaleDivisor > 0
      ? Math.min(
          sb.maxActivityBonus,
          (params.activeDomainPointsTotal - sb.minActiveDomainPoints) / sb.activityScaleDivisor,
        )
      : sb.maxActivityBonus;
  const concentrationBonus =
    Math.max(0, dominantShare - sb.concentrationThreshold) * sb.concentrationSlope;
  const bossBonus = params.bossesDefeatedCount > 0 ? sb.bossDefeatedBonus : 0;
  const victoryBonus = params.outcome === 'victory' ? sb.victoryBonus : 0;
  const resonanceBonus = Math.min(
    sb.maxConsumedSpecialBonus,
    Math.max(0, params.consumedSpecialBooksCount) * sb.consumedSpecialBonusEach,
  );

  const rawChance =
    sb.baseChance +
    activityBonus +
    concentrationBonus +
    bossBonus +
    victoryBonus +
    resonanceBonus;

  return Number(clampNum(rawChance, 0, sb.maxFirstSpecialChance).toFixed(4));
}

function rollTraitCount(
  level: BookLevel,
  availableDomains: number,
  maxTraitsPerBook: number,
  td: DreamSynthesisBalanceConfig['traitDistribution'],
  rng: SeededRng,
): number {
  const roll = rng.next();
  let desired: number;
  if (level <= td.lowTierMaxBookLevel) {
    desired = roll < td.lowTierOneTraitChance ? 1 : 2;
  } else if (level <= td.midTierMaxBookLevel) {
    desired =
      roll < td.midTierOneTraitChance
        ? 1
        : roll < td.midTierTwoTraitsCumulativeChance
          ? 2
          : 3;
  } else {
    desired =
      roll < td.highTierOneTraitChance
        ? 1
        : roll < td.highTierTwoTraitsCumulativeChance
          ? 2
          : 3;
  }
  const cap = Math.max(1, Math.min(availableDomains, Math.max(1, Math.floor(maxTraitsPerBook))));
  return Math.max(1, Math.min(cap, desired));
}

function rollBookTraits(
  level: BookLevel,
  domainProbabilities: Partial<Record<DomainId, number>>,
  isPrimaryBook: boolean,
  primaryBookMainDomain: DomainId | null,
  maxTraitsPerBook: number,
  td: DreamSynthesisBalanceConfig['traitDistribution'],
  rng: SeededRng,
): readonly BookDomainTrait[] {
  const activeEntries = Object.entries(domainProbabilities)
    .filter((entry): entry is [DomainId, number] => entry[1] !== undefined && entry[1] > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));

  if (activeEntries.length === 0) {
    return [];
  }

  const traitCount = rollTraitCount(level, activeEntries.length, maxTraitsPerBook, td, rng);
  const remaining = [...activeEntries];
  const chosenDomains: { domainId: DomainId; prob: number }[] = [];

  for (let i = 0; i < traitCount && remaining.length > 0; i += 1) {
    const canDiversifyPrimary =
      !isPrimaryBook &&
      i === 0 &&
      primaryBookMainDomain !== null &&
      remaining.some(([otherId]) => otherId !== primaryBookMainDomain);

    const weighted = remaining.map(([domainId, prob]) => {
      let weight = prob;
      if (isPrimaryBook && i === 0) {
        // Wzmocnienie sprawczości gracza dla cechy głównej pierwszej księgi domenowej
        weight = Math.pow(prob, td.primaryFirstTraitWeightExponent);
      } else if (canDiversifyPrimary && domainId === primaryBookMainDomain) {
        // Druga księga domenowa musi mieć inną domenę główną niż pierwsza
        weight = 0;
      }
      return { item: { domainId, prob }, weight };
    });

    const picked = rng.pickWeighted(weighted);
    chosenDomains.push(picked);
    const removeIdx = remaining.findIndex(([id]) => id === picked.domainId);
    if (removeIdx >= 0) {
      remaining.splice(removeIdx, 1);
    }
  }

  const result: BookDomainTrait[] = [];
  let prevTraitLevel: BookLevel = level;
  const primaryChosen = chosenDomains[0];

  for (let i = 0; i < chosenDomains.length; i += 1) {
    const item = chosenDomains[i];
    if (!item) continue;

    const band =
      i === 0
        ? td.traitLevelRatios.slot0
        : i === 1
          ? td.traitLevelRatios.slot1
          : td.traitLevelRatios.slot2;
    const ratio = clampNum(
      band.base + band.probSlope * item.prob + rng.nextFloat(-band.jitter, band.jitter),
      band.min,
      band.max,
    );

    const rawTraitLvl = Math.max(1, Math.round(level * ratio));
    let cappedLvl = clampBookLevel(Math.min(level, prevTraitLevel, rawTraitLvl));

    // Zapobiega przejęciu slotu #0 w normalizeBookTraits przy remisie poziomów i alfabetycznej kolejności
    const firstResult = result[0];
    if (
      i > 0 &&
      !isPrimaryBook &&
      primaryChosen &&
      firstResult &&
      item.domainId === primaryBookMainDomain &&
      cappedLvl === firstResult.level &&
      item.domainId.localeCompare(firstResult.domainId) < 0
    ) {
      if (firstResult.level > 1) {
        cappedLvl = clampBookLevel(firstResult.level - 1);
      } else {
        continue;
      }
    }

    result.push({ domainId: item.domainId, level: cappedLvl });
    prevTraitLevel = cappedLvl;
  }

  return result;
}

export interface SynthesizeBooksParams {
  readonly outcome: RunOutcome;
  readonly telemetry: DreamRunTelemetry;
  readonly consumedBooks: readonly BookInstance[];
  readonly dayCreated: number;
  readonly nextBookId: () => BookInstanceId;
}

export interface SynthesizeBooksResult {
  readonly scoreBreakdown: DreamScoreBreakdown;
  readonly books: readonly BookInstance[];
}

/**
 * Przelicza wynik zakończonego snu na pulę zwykłych książek oraz rzadkich książek domenowych
 * z cechami proporcjonalnymi do aktywności gracza w śnie.
 */
export function synthesizeBooksFromDream(
  params: SynthesizeBooksParams,
  registries: DreamScoringRegistriesView,
  rng: SeededRng,
  fullRegistriesForHooks?: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): SynthesizeBooksResult {
  const synthBalance = balance.dreamSynthesis;
  const booksBalance = balance.books;

  const scoreBreakdown = scoreDreamRun(
    params.telemetry,
    params.outcome,
    registries,
    fullRegistriesForHooks,
    synthBalance,
  );

  const rawLevel = computeRawBookLevelFromScore(scoreBreakdown.totalScore, synthBalance);
  let maxConsumedLevel = 1;
  for (const book of params.consumedBooks) {
    if (book.level > maxConsumedLevel) {
      maxConsumedLevel = book.level;
    }
  }

  const capCfg = synthBalance.progressionCap;
  const stepCap =
    maxConsumedLevel +
    (params.outcome === 'victory' ? capCfg.victoryLevelStepCap : capCfg.defeatLevelStepCap) +
    (params.consumedBooks.length >= capCfg.multiBookBonusThreshold
      ? capCfg.multiBookLevelStepBonus
      : 0);
  const primaryBookLevel = clampBookLevel(Math.min(rawLevel, stepCap));

  const bossDefeatedId = params.telemetry.bossesDefeated[0];
  const baseOrigin = {
    source: 'dream' as const,
    dayCreated: params.dayCreated,
    dreamSeed: params.telemetry.dreamSeed,
    dreamOutcome: params.outcome,
    heroClassId: params.telemetry.heroClassId,
    bossDefeatedId,
    totalDreamScore: scoreBreakdown.totalScore,
  };

  const books: BookInstance[] = [];

  // Pula 1: gwarantowane zwykłe książki bez cech domenowych
  const cb = synthBalance.commonBooks;
  const commonCount = computeCommonBookCount(
    scoreBreakdown.totalScore,
    params.outcome,
    params.telemetry.arenasCleared,
    primaryBookLevel,
    synthBalance,
  );

  for (let i = 0; i < commonCount; i += 1) {
    let bookLevel: BookLevel;
    if (i === 0) {
      bookLevel = primaryBookLevel;
    } else if (i === 1) {
      const stepDown =
        params.outcome === 'victory'
          ? rng.nextInt(0, Math.max(0, cb.secondBookVictoryMaxDrop))
          : cb.secondBookDefeatDrop;
      bookLevel = clampBookLevel(Math.max(1, primaryBookLevel - stepDown));
    } else {
      const drop =
        Math.floor((i + 1) / 2) +
        (rng.chance(cb.extraBookRandomDropChance) ? cb.extraBookRandomDropAmount : 0);
      bookLevel = clampBookLevel(Math.max(1, primaryBookLevel - drop));
    }

    books.push(
      createBookInstance(
        {
          id: params.nextBookId(),
          level: bookLevel,
          traits: [],
          origin: baseOrigin,
        },
        registries,
        rng,
        booksBalance,
      ),
    );
  }

  // Pula 2: rzadkie książki domenowe zależne od aktywności domenowej w śnie
  const sb = synthBalance.specialBooks;
  const consumedSpecialBooksCount = params.consumedBooks.filter(isSpecialDomainBook).length;
  const rawSpecialChance = computeSpecialBookChance(
    {
      activeDomainPointsTotal: scoreBreakdown.activeDomainPointsTotal ?? 0,
      domainProbabilities: scoreBreakdown.domainProbabilities,
      outcome: params.outcome,
      bossesDefeatedCount: params.telemetry.bossesDefeated.length,
      consumedSpecialBooksCount,
    },
    synthBalance,
  );
  const specialChance = sb.maxPerDream >= 1 ? rawSpecialChance : 0;

  let firstSpecialBook: BookInstance | null = null;

  if (sb.maxPerDream >= 1 && specialChance > 0 && rng.chance(specialChance)) {
    const firstTraits = rollBookTraits(
      primaryBookLevel,
      scoreBreakdown.domainProbabilities,
      true,
      null,
      booksBalance.maxTraitsPerBook,
      synthBalance.traitDistribution,
      rng,
    );
    if (firstTraits.length > 0) {
      firstSpecialBook = createBookInstance(
        {
          id: params.nextBookId(),
          level: primaryBookLevel,
          traits: firstTraits,
          origin: baseOrigin,
        },
        registries,
        rng,
        booksBalance,
      );
      books.push(firstSpecialBook);
    }
  }

  if (
    sb.maxPerDream >= 2 &&
    firstSpecialBook !== null &&
    params.outcome === 'victory' &&
    params.telemetry.bossesDefeated.length > 0 &&
    scoreBreakdown.totalScore >= sb.secondSpecialMinScore
  ) {
    const qualifyingDomains = Object.values(scoreBreakdown.effectiveDomainScores).filter(
      (score): score is number => score !== undefined && score >= sb.secondSpecialMinSecondDomainPts,
    ).length;

    if (qualifyingDomains >= 2) {
      const divisor = sb.secondSpecialChanceDivisor > 0 ? sb.secondSpecialChanceDivisor : 1;
      const secondChance = clampNum(
        (scoreBreakdown.totalScore - sb.secondSpecialChanceScoreOffset) / divisor,
        sb.secondSpecialChanceMin,
        sb.secondSpecialChanceMax,
      );
      if (rng.chance(secondChance)) {
        const secondLevel = clampBookLevel(Math.max(1, primaryBookLevel - sb.secondSpecialLevelDrop));
        const secondTraits = rollBookTraits(
          secondLevel,
          scoreBreakdown.domainProbabilities,
          false,
          firstSpecialBook.primaryDomainId,
          booksBalance.maxTraitsPerBook,
          synthBalance.traitDistribution,
          rng,
        );
        if (secondTraits.length > 0) {
          books.push(
            createBookInstance(
              {
                id: params.nextBookId(),
                level: secondLevel,
                traits: secondTraits,
                origin: baseOrigin,
              },
              registries,
              rng,
              booksBalance,
            ),
          );
        }
      }
    }
  }

  books.sort((a, b) => {
    const aSpecial = isSpecialDomainBook(a) ? 1 : 0;
    const bSpecial = isSpecialDomainBook(b) ? 1 : 0;
    if (aSpecial !== bSpecial) {
      return bSpecial - aSpecial;
    }
    return b.level - a.level || b.baseValue - a.baseValue || a.id.localeCompare(b.id);
  });

  return {
    scoreBreakdown: {
      ...scoreBreakdown,
      specialBookChance: specialChance,
    },
    books,
  };
}

export interface SimulateDreamSynthesisInput {
  readonly outcome: RunOutcome;
  readonly telemetry?: DreamRunTelemetry;
  readonly consumedBooks?: readonly BookInstance[];
  readonly seed?: number;
  readonly dayCreated?: number;
  readonly actionScoreTotal?: number;
  readonly arenasCleared?: number;
  readonly totalArenas?: number;
  readonly enemiesDefeated?: number;
  readonly heroStartingLevel?: number;
  readonly heroEndingLevel?: number;
  readonly bossesDefeated?: readonly BossId[];
  readonly domainPoints?: Partial<Record<DomainId, number>>;
  readonly remainingResources?: ResourceBag;
  readonly consumedBookPowerTotal?: number;
  readonly consumedDomainWeights?: Partial<Record<DomainId, number>>;
  readonly heroClassId?: HeroClassId;
}

export interface SimulateDreamSynthesisResult {
  readonly iterations: number;
  readonly avgTotalScore: number;
  readonly avgBookLevel: number;
  readonly avgPrimaryBookLevel: number;
  readonly commonCountAvg: number;
  readonly specialChance: number;
  readonly observedSpecialRunRate: number;
  readonly specialCountAvg: number;
  readonly domainDistribution: Partial<Record<DomainId, number>>;
  readonly sampleBooks: readonly BookInstance[];
  readonly scoreBreakdown: DreamScoreBreakdown;
}

function buildSimulatedTelemetry(
  input: SimulateDreamSynthesisInput,
  consumedBooks: readonly BookInstance[],
  registries: GameRegistries,
  seed: number,
): DreamRunTelemetry {
  if (input.telemetry) {
    return {
      ...input.telemetry,
      ...(input.actionScoreTotal !== undefined ? { actionScoreTotal: input.actionScoreTotal } : {}),
      ...(input.arenasCleared !== undefined ? { arenasCleared: input.arenasCleared } : {}),
      ...(input.totalArenas !== undefined ? { totalArenas: input.totalArenas } : {}),
      ...(input.enemiesDefeated !== undefined ? { enemiesDefeated: input.enemiesDefeated } : {}),
      ...(input.heroStartingLevel !== undefined
        ? { heroStartingLevel: input.heroStartingLevel }
        : {}),
      ...(input.heroEndingLevel !== undefined ? { heroEndingLevel: input.heroEndingLevel } : {}),
      ...(input.bossesDefeated !== undefined ? { bossesDefeated: input.bossesDefeated } : {}),
      ...(input.domainPoints !== undefined ? { domainPoints: input.domainPoints } : {}),
      ...(input.remainingResources !== undefined
        ? { remainingResources: input.remainingResources }
        : {}),
      ...(input.consumedBookPowerTotal !== undefined
        ? { consumedBookPowerTotal: input.consumedBookPowerTotal }
        : {}),
      ...(input.consumedDomainWeights !== undefined
        ? { consumedDomainWeights: input.consumedDomainWeights }
        : {}),
      ...(input.heroClassId !== undefined ? { heroClassId: input.heroClassId } : {}),
    };
  }

  let powerSum = 0;
  const rawWeights: Partial<Record<DomainId, number>> = {};
  let totalTraitWeight = 0;
  for (const book of consumedBooks) {
    powerSum += book.powerScore;
    for (const trait of book.traits) {
      const w = trait.level * book.level;
      if (w > 0) {
        rawWeights[trait.domainId] = (rawWeights[trait.domainId] ?? 0) + w;
        totalTraitWeight += w;
      }
    }
  }

  const computedWeights: Partial<Record<DomainId, number>> = {};
  if (totalTraitWeight > 0) {
    for (const [domId, w] of Object.entries(rawWeights)) {
      if (w !== undefined && w > 0) {
        computedWeights[domId as DomainId] = Number((w / totalTraitWeight).toFixed(4));
      }
    }
  }

  const defaultClassId =
    input.heroClassId ?? registries.classes.ids()[0] ?? ('class:vanguard' as HeroClassId);

  return {
    dreamSeed: seed,
    consumedBookIds: consumedBooks.map((b) => b.id),
    consumedBookPowerTotal: input.consumedBookPowerTotal ?? powerSum,
    consumedDomainWeights: input.consumedDomainWeights ?? computedWeights,
    heroClassId: defaultClassId,
    heroStartingLevel: input.heroStartingLevel ?? 1,
    heroEndingLevel: input.heroEndingLevel ?? input.heroStartingLevel ?? 1,
    arenasCleared: input.arenasCleared ?? 0,
    totalArenas: input.totalArenas ?? 5,
    enemiesDefeated: input.enemiesDefeated ?? 0,
    bossesDefeated: input.bossesDefeated ?? [],
    turnsElapsed: 1,
    interactablesUsed: 0,
    vendorTradesCount: 0,
    domainPoints: input.domainPoints ?? {},
    actionScoreTotal: input.actionScoreTotal ?? 0,
    remainingResources: input.remainingResources ?? { items: {}, dreamEssence: 0 },
    actionLog: [],
  };
}

/**
 * Uruchamia deterministyczną symulację Monte Carlo syntezy książek na potrzeby Dev Studio.
 */
export function simulateDreamSynthesis(
  input: SimulateDreamSynthesisInput,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  iterations = 200,
): SimulateDreamSynthesisResult {
  const safeIterations = Math.max(1, Math.floor(Number.isFinite(iterations) ? iterations : 1));
  const baseSeed = input.seed ?? 1337;
  const masterRng = new SeededRng(baseSeed);
  const consumedBooks = input.consumedBooks ?? [];
  const dayCreated = input.dayCreated ?? 1;
  const telemetry = buildSimulatedTelemetry(input, consumedBooks, registries, baseSeed);

  let totalScoreSum = 0;
  let totalBookLevelSum = 0;
  let totalBooksCount = 0;
  let primaryLevelSum = 0;
  let commonCountSum = 0;
  let specialCountSum = 0;
  let specialRunsCount = 0;
  const specialDomainCounts = new Map<DomainId, number>();

  let firstRun: SynthesizeBooksResult | undefined;
  let firstSpecialSample: readonly BookInstance[] | undefined;

  for (let i = 0; i < safeIterations; i += 1) {
    let seq = 1;
    const iterRng = masterRng.fork(i);
    const res = synthesizeBooksFromDream(
      {
        outcome: input.outcome,
        telemetry,
        consumedBooks,
        dayCreated,
        nextBookId: () => `inst:sim:${i}:${seq++}`,
      },
      registries,
      iterRng,
      registries,
      balance,
    );

    if (i === 0) {
      firstRun = res;
    }

    totalScoreSum += res.scoreBreakdown.totalScore;
    let runMaxLevel = 1;
    let runCommon = 0;
    let runSpecial = 0;

    for (const book of res.books) {
      totalBookLevelSum += book.level;
      totalBooksCount += 1;
      if (book.level > runMaxLevel) {
        runMaxLevel = book.level;
      }
      if (isSpecialDomainBook(book)) {
        runSpecial += 1;
        specialDomainCounts.set(
          book.primaryDomainId,
          (specialDomainCounts.get(book.primaryDomainId) ?? 0) + 1,
        );
      } else {
        runCommon += 1;
      }
    }

    if (runSpecial > 0 && !firstSpecialSample) {
      firstSpecialSample = res.books;
    }
    if (runSpecial > 0) {
      specialRunsCount += 1;
    }

    primaryLevelSum += runMaxLevel;
    commonCountSum += runCommon;
    specialCountSum += runSpecial;
  }

  const domainDistribution: Partial<Record<DomainId, number>> = {};
  if (specialCountSum > 0) {
    const sortedEntries = [...specialDomainCounts.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    for (const [domainId, count] of sortedEntries) {
      domainDistribution[domainId] = Number((count / specialCountSum).toFixed(4));
    }
  }

  const fallbackResult = firstRun!;
  return {
    iterations: safeIterations,
    avgTotalScore: Number((totalScoreSum / safeIterations).toFixed(2)),
    avgBookLevel:
      totalBooksCount > 0 ? Number((totalBookLevelSum / totalBooksCount).toFixed(2)) : 0,
    avgPrimaryBookLevel: Number((primaryLevelSum / safeIterations).toFixed(2)),
    commonCountAvg: Number((commonCountSum / safeIterations).toFixed(3)),
    specialChance: fallbackResult.scoreBreakdown.specialBookChance ?? 0,
    observedSpecialRunRate: Number((specialRunsCount / safeIterations).toFixed(4)),
    specialCountAvg: Number((specialCountSum / safeIterations).toFixed(3)),
    domainDistribution,
    sampleBooks: firstSpecialSample ?? fallbackResult.books,
    scoreBreakdown: fallbackResult.scoreBreakdown,
  };
}
