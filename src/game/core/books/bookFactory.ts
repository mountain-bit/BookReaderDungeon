import {
  DEFAULT_BALANCE_CONFIG,
  type BooksBalanceConfig,
} from '../balance/balanceConfig';
import { evaluateNumericCurve } from '../balance/curves';
import type { BookTitleTemplate, GameRegistries } from '../registry/GameRegistries';
import type { SeededRng } from '../rng';
import {
  clampBookLevel,
  toRomanLevel,
  type BookDomainTrait,
  type BookInstance,
  type BookInstanceId,
  type BookLevel,
  type BookOriginMeta,
  type DomainId,
} from '../shared/types';

export type BookRegistriesView = Pick<GameRegistries, 'domains'>;

export const SPECIAL_BOOK_VALUE_MULTIPLIER =
  DEFAULT_BALANCE_CONFIG.books.baseValueCurve.specialBookValueMultiplier;

export const COMMON_TITLE_PATTERNS = DEFAULT_BALANCE_CONFIG.books.titles.commonTitlePatterns;

const FALLBACK_DOMAIN_TITLE_TEMPLATE: BookTitleTemplate = {
  domainGenitive: 'Zapomnienia',
  motifsGenitive: ['Zapomnienia', 'Echa'],
  motifsLocative: ['Zapomnieniu', 'Mgle'],
  secondarySuffixes: [],
};

function getTitleTier(
  level: BookLevel,
  titles: BooksBalanceConfig['titles'] = DEFAULT_BALANCE_CONFIG.books.titles,
): 1 | 2 | 3 | 4 | 5 {
  if (level <= titles.tier1MaxLevel) return 1;
  if (level <= titles.tier2MaxLevel) return 2;
  if (level <= titles.tier3MaxLevel) return 3;
  if (level <= titles.tier4MaxLevel) return 4;
  return 5;
}

/**
 * Normalizuje cechy domenowe książki: zwraca [] dla zwykłej książki lub 1..maxTraits unikalnych cech
 * w zakresie 1..level, posortowane malejąco po poziomie (a następnie leksykograficznie po domainId).
 */
export function normalizeBookTraits(
  level: BookLevel,
  traits: readonly BookDomainTrait[],
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): readonly BookDomainTrait[] {
  if (traits.length === 0) {
    return [];
  }

  const maxTraits = Math.max(1, Math.floor(balance.maxTraitsPerBook));
  const byDomain = new Map<DomainId, BookLevel>();

  for (const trait of traits) {
    const capped = clampBookLevel(Math.min(level, Math.max(1, trait.level)));
    const existing = byDomain.get(trait.domainId);
    if (existing === undefined || capped > existing) {
      byDomain.set(trait.domainId, capped);
    }
  }

  return [...byDomain.entries()]
    .map(([domainId, traitLevel]) => ({ domainId, level: traitLevel }))
    .sort((a, b) => b.level - a.level || a.domainId.localeCompare(b.domainId))
    .slice(0, maxTraits);
}

/**
 * Oblicza wkład mocy książki do Rytuału Snu (ściśle monotoniczny po poziomie i rzadkości/cechach).
 */
export function computeBookPowerScore(
  level: BookLevel,
  traits: readonly BookDomainTrait[],
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): number {
  const pc = balance.powerCurve;
  const levelBase = evaluateNumericCurve(pc.levelBaseCurve, level);
  if (traits.length === 0) {
    return Math.round(levelBase);
  }

  const fallbackWeight = pc.traitPowerWeights[pc.traitPowerWeights.length - 1] ?? 3;
  const sortedTraits = [...traits].sort((a, b) => b.level - a.level);
  let traitPower = 0;
  for (let i = 0; i < sortedTraits.length; i += 1) {
    const trait = sortedTraits[i];
    if (!trait) continue;
    const weight = pc.traitPowerWeights[i] ?? fallbackWeight;
    traitPower += trait.level * weight;
  }

  const specialResonance = Math.round(pc.specialResonanceBase + level * pc.specialResonancePerLevel);
  const multiTraitSynergy =
    sortedTraits.length > 1
      ? Math.floor(level * (sortedTraits.length - 1) * pc.multiTraitSynergyPerExtraTraitPerLevel)
      : 0;

  return Math.round(levelBase + specialResonance + traitPower + multiTraitSynergy);
}

/**
 * Oblicza bazową wartość książki w złocie (balans między zwykłymi tomami a rzadkimi księgami domenowymi).
 */
export function computeBookBaseValue(
  level: BookLevel,
  traits: readonly BookDomainTrait[],
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): number {
  const bvc = balance.baseValueCurve;
  const commonCurve = evaluateNumericCurve(bvc.commonCurve, level);
  if (traits.length === 0) {
    return Math.max(bvc.minBaseValue, Math.round(commonCurve));
  }

  let totalTraitLevels = 0;
  for (const trait of traits) {
    totalTraitLevels += trait.level;
  }
  const specialMult =
    bvc.specialBookValueMultiplier +
    bvc.specialTraitLevelMultiplierBonus * totalTraitLevels +
    bvc.specialExtraTraitMultiplierBonus * Math.max(0, traits.length - 1);

  return Math.max(bvc.minBaseValue, Math.round(commonCurve * specialMult));
}

/**
 * Proceduralnie generuje polski tytuł książki zależny od jej poziomu (I..XX) i ewentualnych domen.
 * Korzysta z `tryGet` dla bezpieczeństwa przy hot-reloadzie po usunięciu domeny.
 */
export function generateBookTitle(
  level: BookLevel,
  traits: readonly BookDomainTrait[],
  registries: BookRegistriesView,
  rng: SeededRng,
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): string {
  const tier = getTitleTier(level, balance.titles);
  const primaryTrait = traits[0];

  if (!primaryTrait) {
    const commonPatterns = balance.titles.commonTitlePatterns[tier];
    const pattern = commonPatterns.length > 0 ? rng.pick(commonPatterns) : 'Księga Snów {R}';
    return pattern.replaceAll('{R}', toRomanLevel(level));
  }

  const primaryDef = registries.domains.tryGet(primaryTrait.domainId);
  const template = primaryDef?.titleTemplate ?? FALLBACK_DOMAIN_TITLE_TEMPLATE;

  const patterns =
    template.customPatternsByTier?.[tier] ?? balance.titles.defaultTitlePatterns[tier];
  const pattern = patterns.length > 0 ? rng.pick(patterns) : 'Kodeks {domGen} {R}';

  const motifGen =
    template.motifsGenitive.length > 0 ? rng.pick(template.motifsGenitive) : template.domainGenitive;
  const motifLoc =
    template.motifsLocative.length > 0 ? rng.pick(template.motifsLocative) : template.domainGenitive;

  let secSuf = '';
  const secondaryTrait = traits[1];
  if (secondaryTrait) {
    const secDef = registries.domains.tryGet(secondaryTrait.domainId);
    if (secDef && secDef.titleTemplate.secondarySuffixes.length > 0) {
      secSuf = ` ${rng.pick(secDef.titleTemplate.secondarySuffixes)}`;
    }
  }

  return pattern
    .replaceAll('{domGen}', template.domainGenitive)
    .replaceAll('{motifGen}', motifGen)
    .replaceAll('{motifLoc}', motifLoc)
    .replaceAll('{secSuf}', secSuf)
    .replaceAll('{R}', toRomanLevel(level));
}

export interface CreateBookInstanceParams {
  readonly id: BookInstanceId;
  readonly level: BookLevel;
  readonly traits: readonly BookDomainTrait[];
  readonly origin: BookOriginMeta;
  readonly title?: string;
  readonly overrideBaseValue?: number;
}

/**
 * Tworzy w pełni znormalizowaną i wycenioną instancję książki (plain-JSON).
 */
export function createBookInstance(
  params: CreateBookInstanceParams,
  registries: BookRegistriesView,
  rng: SeededRng,
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): BookInstance {
  const clampedLevel = clampBookLevel(params.level);
  const normalizedTraits = normalizeBookTraits(clampedLevel, params.traits, balance);
  const primaryDomainId = normalizedTraits[0]?.domainId ?? null;
  const title =
    params.title ?? generateBookTitle(clampedLevel, normalizedTraits, registries, rng, balance);

  const baseValue =
    params.overrideBaseValue !== undefined
      ? Math.max(1, Math.round(params.overrideBaseValue))
      : computeBookBaseValue(clampedLevel, normalizedTraits, balance);
  const powerScore = computeBookPowerScore(clampedLevel, normalizedTraits, balance);

  return {
    id: params.id,
    title,
    level: clampedLevel,
    primaryDomainId,
    traits: normalizedTraits,
    baseValue,
    powerScore,
    origin: params.origin,
  };
}

export interface CreateStarterPamphletParams {
  readonly id: BookInstanceId;
  readonly day: number;
  readonly unlockedDomainIds?: readonly DomainId[];
  readonly domainId?: DomainId;
  readonly emergency?: boolean;
}

/**
 * Tworzy książkę startową lub darmową broszurę anty-softlock Poziomu I (baseValue = 8g, powerScore = 12 przy emergency).
 * Domyślnie tworzy zwykłą książkę bez cech domenowych, chyba że jawnie podano domainId.
 */
export function createStarterPamphlet(
  params: CreateStarterPamphletParams,
  registries: BookRegistriesView,
  rng: SeededRng,
  balance: BooksBalanceConfig = DEFAULT_BALANCE_CONFIG.books,
): BookInstance {
  const isEmergency = params.emergency ?? true;
  const level = isEmergency ? clampBookLevel(balance.starterPamphlet.emergencyLevel) : (1 as BookLevel);
  const traits: readonly BookDomainTrait[] = params.domainId
    ? [{ domainId: params.domainId, level: 1 }]
    : [];

  return createBookInstance(
    {
      id: params.id,
      level,
      traits,
      origin: {
        source: 'starter',
        dayCreated: params.day,
      },
      title: isEmergency ? balance.starterPamphlet.emergencyTitle : undefined,
      overrideBaseValue: isEmergency ? balance.starterPamphlet.emergencyBaseValue : undefined,
    },
    registries,
    rng,
    balance,
  );
}
