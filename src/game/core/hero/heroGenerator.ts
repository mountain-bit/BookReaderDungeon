import { DEFAULT_BALANCE_CONFIG, type HeroBalanceConfig } from '../balance/balanceConfig';
import { SeededRng } from '../rng';
import type { HeroRegistries } from '../registry/definitions';
import { InvalidActionError } from '../shared/errors';
import {
  clampBookLevel,
  isSpecialDomainBook,
  MAX_BOOK_LEVEL,
  type AbilityId,
  type ArmorInstance,
  type BookInstance,
  type BookInstanceId,
  type BookLevel,
  type BookshopState,
  type DomainId,
  type EntityInstanceId,
  type FeatId,
  type HeroClassId,
  type HeroState,
  type MetaProgressionState,
  type ShieldInstance,
  type StatKey,
  type WeaponInstance,
} from '../shared/types';
import { calculateDerivedStats, canHeroTakeFeat, xpToNextLevel } from './statCalculator';

const STAT_KEYS: readonly StatKey[] = [
  'speed',
  'reflex',
  'strength',
  'agility',
  'intelligence',
];

const HERO_FIRST_NAMES: readonly string[] = [
  'Aelira',
  'Bram',
  'Cyra',
  'Dorian',
  'Elara',
  'Fenris',
  'Galdor',
  'Hilda',
  'Iven',
  'Jora',
  'Kael',
  'Lyra',
  'Marek',
  'Nadia',
  'Orin',
  'Sera',
  'Torin',
  'Vesper',
];

export interface RitualValidationResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Waliduje wybór książek do spalenia w Rytuale Snu (1..maxDreamBookSlots, unikalne, istniejące w booksById).
 */
export function validateRitualBookSelection(
  bookIds: readonly BookInstanceId[],
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  meta: MetaProgressionState,
): RitualValidationResult {
  if (bookIds.length === 0) {
    return { ok: false, reason: 'Wybierz co najmniej jedną książkę do Rytuału Snu.' };
  }
  if (bookIds.length > meta.maxDreamBookSlots) {
    return {
      ok: false,
      reason: `Możesz użyć maksymalnie ${meta.maxDreamBookSlots} książek w jednym śnie.`,
    };
  }
  const seen = new Set<BookInstanceId>();
  for (const id of bookIds) {
    if (seen.has(id)) {
      return { ok: false, reason: `Książka "${id}" została wybrana więcej niż raz.` };
    }
    seen.add(id);
    if (!booksById[id]) {
      return { ok: false, reason: `Nie znaleziono książki "${id}" w księgarni.` };
    }
  }
  return { ok: true };
}

export interface ConsumeBooksResult {
  readonly consumedBooks: readonly BookInstance[];
  readonly nextBooksById: Record<BookInstanceId, BookInstance>;
  readonly nextBookshop: BookshopState;
}

/**
 * Atomowo usuwa wybrane książki z booksById, magazynu ORAZ półek (K-20) i zwraca ich snapshot.
 */
export function consumeBooksForRitual(
  bookIds: readonly BookInstanceId[],
  booksById: Readonly<Record<BookInstanceId, BookInstance>>,
  bookshop: BookshopState,
  meta: MetaProgressionState,
): ConsumeBooksResult {
  const check = validateRitualBookSelection(bookIds, booksById, meta);
  if (!check.ok) {
    throw new InvalidActionError('INVALID_RITUAL_BOOKS', check.reason ?? 'Błędny wybór książek.');
  }

  const consumedSet = new Set<BookInstanceId>(bookIds);
  const consumedBooks: BookInstance[] = [];
  for (const id of bookIds) {
    const book = booksById[id];
    if (book) {
      consumedBooks.push(book);
    }
  }

  const nextBooksById: Record<BookInstanceId, BookInstance> = {};
  for (const [id, book] of Object.entries(booksById)) {
    if (!consumedSet.has(id)) {
      nextBooksById[id] = book;
    }
  }

  const nextStorageBookIds = bookshop.storageBookIds.filter((id) => !consumedSet.has(id));
  const nextShelves = bookshop.shelves.map((shelf) => ({
    ...shelf,
    slotBookIds: shelf.slotBookIds.map((slotBookId) =>
      slotBookId !== null && consumedSet.has(slotBookId) ? null : slotBookId,
    ),
  }));

  return {
    consumedBooks,
    nextBooksById,
    nextBookshop: {
      ...bookshop,
      storageBookIds: nextStorageBookIds,
      shelves: nextShelves,
    },
  };
}

export interface AggregatedBooksProfile {
  readonly consumedBookPowerTotal: number;
  readonly startingLevel: number;
  readonly domainLevels: Partial<Record<DomainId, BookLevel>>;
  readonly consumedDomainWeights: Partial<Record<DomainId, number>>;
  readonly primaryDomainId: DomainId | null;
  readonly specialBooksCount: number;
}

/**
 * Agreguje moc spalonych książek na poziom początkowy bohatera oraz kumulatywne poziomy domen (np. 2× Bio II -> Bio IV).
 */
export function aggregateConsumedBooks(
  consumedBooks: readonly BookInstance[],
  meta: MetaProgressionState,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): AggregatedBooksProfile {
  const gen = balance.progression.generator;
  let consumedBookPowerTotal = 0;
  const rawDomainSums = new Map<DomainId, number>();
  let totalRawSum = 0;
  const specialBooksCount = consumedBooks.filter(isSpecialDomainBook).length;

  for (const book of consumedBooks) {
    consumedBookPowerTotal += book.powerScore;
    for (const trait of book.traits) {
      const prev = rawDomainSums.get(trait.domainId) ?? 0;
      rawDomainSums.set(trait.domainId, prev + trait.level);
      totalRawSum += trait.level;
    }
  }

  const scaledPower = consumedBookPowerTotal / Math.max(0.0001, gen.bookPowerDivisor);
  const powerValue =
    gen.bookPowerExponent === 0.5
      ? Math.sqrt(scaledPower)
      : Math.pow(scaledPower, gen.bookPowerExponent);
  const powerLevel = Math.max(gen.minStartingLevel, Math.floor(powerValue));
  const startingLevel = powerLevel + Math.max(0, meta.startingHeroBonusLevels);

  const domainLevels: Partial<Record<DomainId, BookLevel>> = {};
  const consumedDomainWeights: Partial<Record<DomainId, number>> = {};

  let primaryDomainId: DomainId | null = null;
  let maxRaw = -1;

  for (const [domainId, rawSum] of [...rawDomainSums.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    domainLevels[domainId] = clampBookLevel(Math.min(MAX_BOOK_LEVEL, rawSum));
    consumedDomainWeights[domainId] = totalRawSum > 0 ? rawSum / totalRawSum : 0;
    if (rawSum > maxRaw) {
      maxRaw = rawSum;
      primaryDomainId = domainId;
    }
  }

  return {
    consumedBookPowerTotal,
    startingLevel,
    domainLevels,
    consumedDomainWeights,
    primaryDomainId,
    specialBooksCount,
  };
}

function countTagOverlap(tagsA: readonly string[] | undefined, tagsB: readonly string[]): number {
  if (!tagsA || tagsA.length === 0 || tagsB.length === 0) return 0;
  let matches = 0;
  for (const t of tagsA) {
    if (tagsB.includes(t)) matches += 1;
  }
  return matches;
}

export interface GenerateHeroCandidatesParams {
  readonly consumedBooks: readonly BookInstance[];
  readonly meta: MetaProgressionState;
  readonly registries: HeroRegistries;
  readonly rng: SeededRng;
  readonly nextEntityId: () => EntityInstanceId;
  readonly nextItemInstanceId: () => string;
  readonly balance?: HeroBalanceConfig;
}

/**
 * Losuje meta.heroCandidateCount zróżnicowanych kandydatów bohaterów na podstawie spalonych książek.
 */
export function generateHeroCandidates(
  params: GenerateHeroCandidatesParams,
  balance: HeroBalanceConfig = params.balance ?? DEFAULT_BALANCE_CONFIG.hero,
): readonly HeroState[] {
  const { consumedBooks, meta, registries, rng, nextEntityId, nextItemInstanceId } = params;
  const prog = balance.progression;
  const gen = prog.generator;
  const profile = aggregateConsumedBooks(consumedBooks, meta, balance);
  const candidateCount = Math.max(1, meta.heroCandidateCount);

  const unlockedPool = meta.unlockedClassIds
    .map((id) => registries.classes.tryGet(id))
    .filter((c): c is NonNullable<typeof c> => c !== undefined);

  const allClasses = unlockedPool.length > 0 ? unlockedPool : [...registries.classes.getAll()];
  if (allClasses.length === 0) {
    throw new InvalidActionError('NO_HERO_CLASSES', 'Brak zarejestrowanych klas bohaterów.');
  }

  // Zbuduj blendedDomainStatWeights z domen
  const domainStatWeights: Record<StatKey, number> = {
    speed: 0,
    reflex: 0,
    strength: 0,
    agility: 0,
    intelligence: 0,
  };
  let domainStatSum = 0;
  for (const [rawDomId, weight] of Object.entries(profile.consumedDomainWeights)) {
    if (weight === undefined || weight <= 0) continue;
    const domDef = registries.domains.tryGet(rawDomId as DomainId);
    if (!domDef) continue;
    for (const statKey of STAT_KEYS) {
      const sw = domDef.statWeights[statKey] ?? 0;
      domainStatWeights[statKey] += sw * weight;
      domainStatSum += sw * weight;
    }
  }
  if (domainStatSum > 0) {
    for (const statKey of STAT_KEYS) {
      domainStatWeights[statKey] /= domainStatSum;
    }
  } else {
    for (const statKey of STAT_KEYS) {
      domainStatWeights[statKey] = 0.2;
    }
  }

  const classWeight = (classId: HeroClassId): number => {
    const cDef = registries.classes.get(classId);
    let score = gen.classBaseScore;
    for (const [rawDomId, dWeight] of Object.entries(profile.consumedDomainWeights)) {
      if (dWeight === undefined || dWeight <= 0) continue;
      const domId = rawDomId as DomainId;
      const domDef = registries.domains.tryGet(domId);
      if (cDef.affinityDomains.includes(domId)) {
        score += dWeight * gen.classAffinityDomainWeight;
      }
      if (domDef) {
        score += dWeight * countTagOverlap(cDef.tags, domDef.preferredClassTags) * gen.classTagOverlapWeight;
      }
    }
    return score;
  };

  let remainingClasses = [...allClasses];
  const candidates: HeroState[] = [];

  // Zbierz preferowane tagi z domen
  const domainWeaponTags: string[] = [];
  const domainFeatTags: string[] = [];
  for (const rawDomId of Object.keys(profile.domainLevels)) {
    const domDef = registries.domains.tryGet(rawDomId as DomainId);
    if (!domDef) continue;
    domainWeaponTags.push(...domDef.preferredWeaponTags);
    domainFeatTags.push(...domDef.preferredFeatTags);
  }

  const firstNamesPool = gen.firstNames.length > 0 ? gen.firstNames : HERO_FIRST_NAMES;

  for (let idx = 0; idx < candidateCount; idx += 1) {
    if (remainingClasses.length === 0) {
      remainingClasses = [...allClasses];
    }

    const pickedClass = rng.pickWeighted(
      remainingClasses.map((c) => ({ item: c, weight: classWeight(c.id) })),
    );
    remainingClasses = remainingClasses.filter((c) => c.id !== pickedClass.id);

    // 1. Statystyki bazowe z klasy + budżetu poziomu + drobna wariancja
    const baseStats: Record<StatKey, number> = { ...pickedClass.startingStats };
    const lvlOffset = Math.max(0, profile.startingLevel - 1);
    const bonusPoints =
      gen.generatorBonusStatEveryNLevels > 0
        ? Math.floor(lvlOffset / gen.generatorBonusStatEveryNLevels)
        : 0;
    const budget = lvlOffset * gen.statPointsPerStartingLevel + bonusPoints;

    let classGrowthSum = 0;
    for (const k of STAT_KEYS) classGrowthSum += pickedClass.statGrowthWeights[k];
    const normClassGrowth: Record<StatKey, number> = {
      speed: classGrowthSum > 0 ? pickedClass.statGrowthWeights.speed / classGrowthSum : 0.2,
      reflex: classGrowthSum > 0 ? pickedClass.statGrowthWeights.reflex / classGrowthSum : 0.2,
      strength: classGrowthSum > 0 ? pickedClass.statGrowthWeights.strength / classGrowthSum : 0.2,
      agility: classGrowthSum > 0 ? pickedClass.statGrowthWeights.agility / classGrowthSum : 0.2,
      intelligence:
        classGrowthSum > 0 ? pickedClass.statGrowthWeights.intelligence / classGrowthSum : 0.2,
    };

    const blendedWeights = STAT_KEYS.map((k) => ({
      item: k,
      weight: Math.max(
        gen.minBlendedStatWeight,
        domainStatSum > 0
          ? gen.classStatBlendWeightWithDomains * normClassGrowth[k] +
              gen.domainStatBlendWeight * domainStatWeights[k]
          : gen.classStatBlendWeightNoDomains * normClassGrowth[k] +
              gen.uniformStatBlendWeightNoDomains * 0.2,
      ),
    }));

    for (let pt = 0; pt < budget; pt += 1) {
      const chosenStat = rng.pickWeighted(blendedWeights);
      baseStats[chosenStat] += 1;
    }

    // Drobna niepowtarzalna wariancja kandydata (+1 / -1)
    const plusStat = rng.pick(STAT_KEYS);
    const minusCandidates = STAT_KEYS.filter(
      (k) => k !== plusStat && baseStats[k] > gen.candidateVarianceMinStatFloor,
    );
    if (minusCandidates.length > 0) {
      const minusStat = rng.pick(minusCandidates);
      baseStats[plusStat] += 1;
      baseStats[minusStat] -= 1;
    }

    // 2. Zdolności klasowe + abilityMilestones + progi domenowe (plus gwarantowane featy domenowe)
    const abilityIds: AbilityId[] = [];
    const addAbility = (id: AbilityId): void => {
      if (!abilityIds.includes(id) && registries.abilities.has(id)) {
        abilityIds.push(id);
      }
    };
    for (const id of pickedClass.startingAbilityIds) addAbility(id);
    for (const ms of pickedClass.abilityMilestones) {
      if (profile.startingLevel >= ms.minLevel) {
        addAbility(ms.abilityId);
      }
    }

    const featIds: FeatId[] = [];
    for (const [rawDomId, domLvl] of Object.entries(profile.domainLevels)) {
      if (domLvl === undefined) continue;
      const domDef = registries.domains.tryGet(rawDomId as DomainId);
      if (!domDef) continue;
      for (const tier of domDef.unlockTiers) {
        if (domLvl < tier.minLevel) continue;
        for (const abId of tier.abilityIds ?? []) addAbility(abId);
        for (const fId of tier.featIds ?? []) {
          if (!featIds.includes(fId) && registries.feats.has(fId)) {
            featIds.push(fId);
          }
        }
      }
    }

    // 3. Ekwipunek startowy: 1..3 bronie + zbroja + opcjonalna tarcza
    const targetWeaponCount =
      profile.startingLevel >= gen.weaponCountThreshold3
        ? 3
        : profile.startingLevel >= gen.weaponCountThreshold2
          ? 2
          : profile.startingLevel === 2 && rng.chance(gen.weaponCountLevel2SecondChance)
            ? 2
            : 1;

    const availableWeapons = registries.weapons.filter(
      (w) => w.minHeroLevel <= profile.startingLevel,
    );
    const weaponPool = availableWeapons.length > 0 ? availableWeapons : [...registries.weapons.getAll()];
    const weapons: [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null] = [
      null,
      null,
      null,
    ];
    const pickedWeaponIds = new Set<string>();
    let firstApCost: number | null = null;
    let firstMaxRange: number | null = null;

    const enhDivisor = Math.max(1, gen.enhancementLevelStepDivisor);

    for (let slot = 0; slot < targetWeaponCount && weaponPool.length > 0; slot += 1) {
      const nonDuplicates = weaponPool.filter((w) => !pickedWeaponIds.has(w.id));
      const poolForSlot = nonDuplicates.length > 0 ? nonDuplicates : weaponPool;

      const chosenWeaponDef = rng.pickWeighted(
        poolForSlot.map((w) => {
          let weight = gen.weaponWeightBase;
          const classOverlap = countTagOverlap(w.tags, pickedClass.preferredWeaponTags);
          const domOverlap = countTagOverlap(w.tags, domainWeaponTags);
          if (slot === 0) {
            weight +=
              classOverlap * gen.weaponPrimaryClassTagWeight +
              domOverlap * gen.weaponPrimaryDomainTagWeight;
          } else {
            weight +=
              domOverlap * gen.weaponSecondaryDomainTagWeight +
              classOverlap * gen.weaponSecondaryClassTagWeight;
            if (firstApCost !== null && w.apCost !== firstApCost) {
              weight += gen.weaponDiversityApBonus;
            }
            if (firstMaxRange !== null && (w.maxRange > 1) !== (firstMaxRange > 1)) {
              weight += gen.weaponDiversityRangeBonus;
            }
          }
          if (w.domainId && profile.domainLevels[w.domainId] !== undefined) {
            weight += gen.weaponDomainMatchBonus;
          }
          return { item: w, weight };
        }),
      );

      pickedWeaponIds.add(chosenWeaponDef.id);
      if (slot === 0) {
        firstApCost = chosenWeaponDef.apCost;
        firstMaxRange = chosenWeaponDef.maxRange;
      }

      const enhancementLevel = Math.min(
        prog.maxEnhancementLevel,
        Math.floor(Math.max(0, profile.startingLevel - chosenWeaponDef.minHeroLevel) / enhDivisor),
      );
      const primaryDomLvl = profile.primaryDomainId
        ? (profile.domainLevels[profile.primaryDomainId] ?? 0)
        : 0;
      const bonusDomainId =
        slot === 0 &&
        profile.primaryDomainId &&
        primaryDomLvl >= gen.bonusDomainMinPrimaryDomainLevel
          ? profile.primaryDomainId
          : undefined;

      weapons[slot] = {
        instanceId: nextItemInstanceId(),
        weaponId: chosenWeaponDef.id,
        enhancementLevel,
        bonusDomainId,
      };
    }

    // Zbroja
    const availableArmors = registries.armors.filter(
      (a) => a.minHeroLevel <= profile.startingLevel,
    );
    const armorPool = availableArmors.length > 0 ? availableArmors : [...registries.armors.getAll()];
    let armor: ArmorInstance | null = null;
    if (armorPool.length > 0) {
      const chosenArmor = rng.pickWeighted(
        armorPool.map((a) => ({
          item: a,
          weight:
            gen.armorWeightBase +
            (pickedClass.preferredArmorWeights.includes(a.weightClass)
              ? gen.armorPreferredWeightBonus
              : 0) +
            (a.domainId && profile.domainLevels[a.domainId] !== undefined
              ? gen.armorDomainMatchBonus
              : 0),
        })),
      );
      armor = {
        instanceId: nextItemInstanceId(),
        armorId: chosenArmor.id,
        enhancementLevel: Math.min(
          prog.maxEnhancementLevel,
          Math.floor(Math.max(0, profile.startingLevel - chosenArmor.minHeroLevel) / enhDivisor),
        ),
      };
    }

    // Tarcza (jeśli klasa wspiera tarcze i bohater ma co najmniej 1 broń 1H)
    let shield: ShieldInstance | null = null;
    const hasOneHanded = weapons.some(
      (w) => w !== null && registries.weapons.get(w.weaponId).handedness === 'one_handed',
    );
    if (pickedClass.prefersShield && hasOneHanded) {
      const availableShields = registries.shields.filter(
        (s) => s.minHeroLevel <= profile.startingLevel,
      );
      const shieldPool =
        availableShields.length > 0 ? availableShields : [...registries.shields.getAll()];
      if (shieldPool.length > 0) {
        const chosenShield = rng.pickWeighted(
          shieldPool.map((s) => ({
            item: s,
            weight:
              gen.shieldWeightBase +
              (s.domainId && profile.domainLevels[s.domainId] !== undefined
                ? gen.shieldDomainMatchBonus
                : 0),
          })),
        );
        shield = {
          instanceId: nextItemInstanceId(),
          shieldId: chosenShield.id,
          enhancementLevel: Math.min(
            prog.maxEnhancementLevel,
            Math.floor(Math.max(0, profile.startingLevel - chosenShield.minHeroLevel) / enhDivisor),
          ),
        };
      }
    }

    // Wstępny stan kandydata do losowania featów (canHeroTakeFeat)
    let candidate: HeroState = {
      entityId: nextEntityId(),
      name: `${rng.pick(firstNamesPool)} (${pickedClass.name})`,
      classId: pickedClass.id,
      level: profile.startingLevel,
      xp: 0,
      xpToNextLevel: xpToNextLevel(profile.startingLevel, balance),
      baseStats,
      domainLevels: profile.domainLevels,
      currentHp: 1,
      currentMana: 0,
      loadout: {
        weapons,
        activeWeaponSlot: 0,
        armor,
        shield,
      },
      featIds,
      abilityIds,
      abilityCooldowns: {},
      statuses: [],
    };

    // 4. Losowanie featów zależnie od startingLevel
    const rollCount = Math.min(
      gen.featRollMaxCount,
      gen.featRollBaseCount +
        (gen.featRollEveryNLevels > 0
          ? Math.floor(lvlOffset / gen.featRollEveryNLevels)
          : 0),
    );
    const rolledFeats = [...candidate.featIds];

    for (let f = 0; f < rollCount; f += 1) {
      const draftHero: HeroState = { ...candidate, featIds: rolledFeats };
      const eligible = registries.feats.filter((feat) =>
        canHeroTakeFeat(draftHero, feat, registries),
      );
      if (eligible.length === 0) break;

      const pickedFeat = rng.pickWeighted(
        eligible.map((feat) => {
          let weight = gen.featWeightBase;
          if (pickedClass.classFeatPoolIds.includes(feat.id)) weight += gen.featClassPoolBonus;
          weight += countTagOverlap(feat.tags, domainFeatTags) * gen.featDomainTagWeight;
          if (
            feat.requirements?.requiredDomainId &&
            profile.domainLevels[feat.requirements.requiredDomainId] !== undefined
          ) {
            weight += gen.featRequiredDomainBonus;
          }
          return { item: feat, weight };
        }),
      );
      rolledFeats.push(pickedFeat.id);
    }

    candidate = {
      ...candidate,
      featIds: rolledFeats,
    };

    // 5. Wylicz pełne HP/Manę przez statCalculator (uwzględnia progi domenowe i featy)
    const derived = calculateDerivedStats(candidate, registries, {}, balance);
    candidates.push({
      ...candidate,
      currentHp: derived.maxHp,
      currentMana: derived.maxMana,
    });
  }

  return candidates;
}

export interface RerollCandidatesParams {
  readonly consumedBooks: readonly BookInstance[];
  readonly meta: MetaProgressionState;
  readonly rerollsRemaining: number;
  readonly rngState: number;
  readonly registries: HeroRegistries;
  readonly nextEntityId: () => EntityInstanceId;
  readonly nextItemInstanceId: () => string;
  readonly balance?: HeroBalanceConfig;
}

export interface RerollCandidatesResult {
  readonly candidates: readonly HeroState[];
  readonly rerollsRemaining: number;
  readonly nextRngState: number;
}

/**
 * Deterministyczny przerzut kandydatów w Rytuale Snu (wznawia SeededRng z rngState).
 */
export function rerollHeroCandidates(
  params: RerollCandidatesParams,
  balance: HeroBalanceConfig = params.balance ?? DEFAULT_BALANCE_CONFIG.hero,
): RerollCandidatesResult {
  if (params.rerollsRemaining <= 0) {
    throw new InvalidActionError('NO_REROLLS_LEFT', 'Brak pozostałych przerzutów kandydatów.');
  }

  const rng = new SeededRng(1);
  rng.setState(params.rngState);

  const candidates = generateHeroCandidates(
    {
      consumedBooks: params.consumedBooks,
      meta: params.meta,
      registries: params.registries,
      rng,
      nextEntityId: params.nextEntityId,
      nextItemInstanceId: params.nextItemInstanceId,
    },
    balance,
  );

  return {
    candidates,
    rerollsRemaining: params.rerollsRemaining - 1,
    nextRngState: rng.getState(),
  };
}
