import type { GameBalanceConfig } from '../balance/balanceConfig';
import { evaluateStandardCustomerBookOffer } from '../bookshop/customerSimulation';
import type {
  BookCommissionDraft,
  CustomerArchetypeDefinition,
  CustomerFlowModifier,
  DecorationDefinition,
  GameRegistries,
  MetaUpgradeDefinition,
  ShelfBookBonus,
  ShelfDefinition,
  ShopEventDefinition,
} from '../registry/definitions';
import {
  clampBookLevel,
  type BookLevel,
  type CustomerArchetypeId,
  type DomainId,
} from '../shared/types';
import {
  classifyBookDomainMatch,
  doesBookMatchPrimaryDomain,
} from './bookPredicates';
import type {
  ContentPack,
  CustomerArchetypeBlueprint,
  DecorationBlueprint,
  MetaUpgradeBlueprint,
  ShelfBlueprint,
  ShopEventBlueprint,
} from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import { evaluateFormula } from './dsl/formula';
import type { ValidationIssue } from './validationTypes';

function validateNonEmptyName(
  registryKey: 'shelves' | 'decorations' | 'upgrades' | 'customers' | 'shopEvents',
  id: string,
  name: string,
  issues: ValidationIssue[],
): void {
  if (name.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_NAME',
      message: `[${registryKey}:${id}] Nazwa wpisu nie może być pusta.`,
      registryKey,
      sourceId: id,
      path: 'name',
    });
  }
}

function warnMissingCustomHandler(
  registryKey: 'shelves' | 'decorations' | 'upgrades' | 'customers' | 'shopEvents',
  id: string,
  customHandlerId: string,
  issues: ValidationIssue[],
): void {
  issues.push({
    severity: 'warning',
    code: 'MISSING_CUSTOM_HANDLER',
    message: `[${registryKey}:${id}] Brak handlera dla customHandlerId "${customHandlerId}".`,
    registryKey,
    sourceId: id,
    path: 'customHandlerId',
  });
}

function validateDomainIds(
  domains: readonly DomainId[] | undefined,
  registries: GameRegistries,
  errs: string[],
): void {
  if (!domains) return;
  for (const domId of domains) {
    if (!registries.domains.has(domId)) {
      errs.push(`Brak domeny ${domId}`);
    }
  }
}

function validateCustomerIds(
  customerIds: readonly CustomerArchetypeId[] | undefined,
  registries: GameRegistries,
  errs: string[],
): void {
  if (!customerIds) return;
  for (const custId of customerIds) {
    if (!registries.customers.has(custId)) {
      errs.push(`Brak archetypu klienta ${custId}`);
    }
  }
}

/**
 * Domyślna ewaluacja umieszczenia książki na półce na podstawie jej domen i mnożników z definicji półki.
 */
export function evaluateDefaultShelfPlacement(
  shelf: Pick<
    ShelfBlueprint,
    | 'name'
    | 'preferredDomains'
    | 'basePriceMultiplier'
    | 'baseDemandBonus'
    | 'domainMatchPriceMultiplier'
    | 'domainMatchDemandBonus'
    | 'domainMatchSpecialPriceMultiplier'
    | 'domainMatchSpecialDemandBonus'
  >,
  book: {
    readonly primaryDomainId: DomainId | null;
    readonly traits: readonly { readonly domainId: DomainId; readonly level: BookLevel }[];
    readonly level: BookLevel;
  },
  resolveDomainName: (id: DomainId) => string,
): ShelfBookBonus {
  const matchKind = classifyBookDomainMatch(book, shelf.preferredDomains);
  const isSpecial = book.primaryDomainId !== null && book.traits.length > 0;

  if (matchKind === 'primary' && book.primaryDomainId !== null) {
    const matchPriceMult =
      isSpecial && shelf.domainMatchSpecialPriceMultiplier !== undefined
        ? shelf.domainMatchSpecialPriceMultiplier
        : shelf.domainMatchPriceMultiplier;
    const matchDemand =
      isSpecial && shelf.domainMatchSpecialDemandBonus !== undefined
        ? shelf.domainMatchSpecialDemandBonus
        : shelf.domainMatchDemandBonus;
    return {
      priceMultiplier: Number((shelf.basePriceMultiplier * matchPriceMult).toFixed(4)),
      demandBonus: Number((shelf.baseDemandBonus + matchDemand).toFixed(4)),
      reputationBonus: book.level >= 8 ? 2 : 1,
      appliedSynergies: [
        `${shelf.name}: zgodna domena (${resolveDomainName(book.primaryDomainId)})`,
      ],
    };
  }

  if (matchKind === 'secondary') {
    const partialMult = 1 + (shelf.domainMatchPriceMultiplier - 1) * 0.5;
    return {
      priceMultiplier: Number((shelf.basePriceMultiplier * partialMult).toFixed(4)),
      demandBonus: Number((shelf.baseDemandBonus + shelf.domainMatchDemandBonus * 0.5).toFixed(4)),
      reputationBonus: 0,
      appliedSynergies: [`${shelf.name}: częściowa synergia cechy`],
    };
  }

  return {
    priceMultiplier: shelf.basePriceMultiplier,
    demandBonus: shelf.baseDemandBonus,
    reputationBonus: 0,
    appliedSynergies: [],
  };
}

/**
 * Kompiluje blueprint półki (`ShelfBlueprint`) do runtime'owej definicji `ShelfDefinition`.
 */
export function compileShelfBlueprint(
  bp: ShelfBlueprint,
  _pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): ShelfDefinition {
  validateNonEmptyName('shelves', bp.id, bp.name, issues);

  const custom = bp.customHandlerId ? handlers.shelves?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    warnMissingCustomHandler('shelves', bp.id, bp.customHandlerId, issues);
  }

  const evaluateBookPlacement: ShelfDefinition['evaluateBookPlacement'] =
    custom?.evaluateBookPlacement ??
    ((ctx) =>
      evaluateDefaultShelfPlacement(
        bp,
        ctx.book,
        (id) => ctx.registries.domains.tryGet(id)?.name ?? id,
      ));

  let onBookSold: ShelfDefinition['onBookSold'] = custom?.onBookSold;
  if (
    !onBookSold &&
    (bp.onSaleReputationBonus !== undefined || bp.onSaleGoldBonus !== undefined)
  ) {
    const repBonus = bp.onSaleReputationBonus ?? 0;
    const goldBonus = bp.onSaleGoldBonus ?? 0;
    onBookSold = ({ book }) => {
      const matches =
        bp.preferredDomains.length === 0 ||
        doesBookMatchPrimaryDomain(book, bp.preferredDomains);
      if (!matches) {
        return {
          ...(bp.onSaleReputationBonus !== undefined ? { bonusReputation: 0 } : {}),
          ...(bp.onSaleGoldBonus !== undefined ? { bonusGold: 0 } : {}),
        };
      }
      return {
        ...(bp.onSaleReputationBonus !== undefined ? { bonusReputation: repBonus } : {}),
        ...(bp.onSaleGoldBonus !== undefined ? { bonusGold: goldBonus } : {}),
      };
    };
  }

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    slotCapacity: bp.slotCapacity,
    preferredDomains: [...bp.preferredDomains],
    basePriceMultiplier: bp.basePriceMultiplier,
    baseDemandBonus: bp.baseDemandBonus,
    domainMatchPriceMultiplier: bp.domainMatchPriceMultiplier,
    domainMatchDemandBonus: bp.domainMatchDemandBonus,
    purchaseCost: bp.purchaseCost,
    requiredShopTier: bp.requiredShopTier,
    evaluateBookPlacement,
    ...(onBookSold !== undefined ? { onBookSold } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      validateDomainIds(this.preferredDomains, regs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje blueprint dekoracji (`DecorationBlueprint`) do runtime'owej definicji `DecorationDefinition`.
 */
export function compileDecorationBlueprint(
  bp: DecorationBlueprint,
  _pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): DecorationDefinition {
  validateNonEmptyName('decorations', bp.id, bp.name, issues);

  const custom = bp.customHandlerId ? handlers.decorations?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    warnMissingCustomHandler('decorations', bp.id, bp.customHandlerId, issues);
  }

  const preferredDomains = [...(bp.preferredDomains ?? [])];
  const favoredCustomerIds = [...(bp.favoredCustomerIds ?? [])];
  const weightMultKeys = Object.keys(bp.archetypeWeightMultipliers ?? {}) as CustomerArchetypeId[];

  let computeShelfAura: DecorationDefinition['computeShelfAura'] = custom?.computeShelfAura;
  if (
    !computeShelfAura &&
    (bp.auraPriceMultiplierDelta !== undefined ||
      bp.auraDemandBonusDelta !== undefined ||
      bp.auraReputationPerSaleDelta !== undefined ||
      bp.auraSourceLabel !== undefined)
  ) {
    const priceDelta = bp.auraPriceMultiplierDelta ?? 0;
    const demandDelta = bp.auraDemandBonusDelta ?? 0;
    const repDelta = bp.auraReputationPerSaleDelta ?? 0;
    const sourceLabel = bp.auraSourceLabel ?? bp.name;
    const matchOnly = Boolean(bp.auraDomainMatchOnly);

    computeShelfAura = ({ book }) => {
      if (matchOnly && preferredDomains.length > 0) {
        if (!doesBookMatchPrimaryDomain(book, preferredDomains)) {
          return null;
        }
      }
      return {
        priceMultiplierDelta: priceDelta,
        demandBonusDelta: demandDelta,
        reputationPerSaleDelta: repDelta,
        sourceLabel,
      };
    };
  }

  let modifyCustomerFlow: DecorationDefinition['modifyCustomerFlow'] = custom?.modifyCustomerFlow;
  if (
    !modifyCustomerFlow &&
    (bp.flowExtraVisitors !== undefined ||
      bp.flowBudgetMultiplierDelta !== undefined ||
      bp.flowPatienceBonus !== undefined ||
      bp.archetypeWeightMultipliers !== undefined)
  ) {
    const flowResult: CustomerFlowModifier = {
      ...(bp.flowExtraVisitors !== undefined ? { extraVisitors: bp.flowExtraVisitors } : {}),
      ...(bp.flowBudgetMultiplierDelta !== undefined
        ? { budgetMultiplierDelta: bp.flowBudgetMultiplierDelta }
        : {}),
      ...(bp.flowPatienceBonus !== undefined ? { patienceBonus: bp.flowPatienceBonus } : {}),
      ...(bp.archetypeWeightMultipliers !== undefined
        ? { archetypeWeightMultipliers: { ...bp.archetypeWeightMultipliers } }
        : {}),
    };
    modifyCustomerFlow = () => flowResult;
  }

  let onDayEnd: DecorationDefinition['onDayEnd'] = custom?.onDayEnd;
  if (
    !onDayEnd &&
    (bp.onDayEndBonusReputation !== undefined ||
      bp.onDayEndBonusGoldPerShelfFormula !== undefined)
  ) {
    const repBonus = bp.onDayEndBonusReputation;
    const goldPerShelfFormula = bp.onDayEndBonusGoldPerShelfFormula;
    onDayEnd = ({ bookshop }) => {
      const result: { bonusReputation?: number; bonusGold?: number } = {};
      if (repBonus !== undefined) {
        result.bonusReputation = repBonus;
      }
      if (goldPerShelfFormula !== undefined) {
        const perShelf = evaluateFormula(goldPerShelfFormula, {
          vars: {
            shelvesCount: bookshop.shelves.length,
            decorationsCount: bookshop.decorations.length,
            beautyScore: bookshop.beautyScore,
            reputation: bookshop.reputation,
            shopTier: bookshop.shopTier,
            day: bookshop.day,
          },
        });
        result.bonusGold = Math.max(0, Math.round(perShelf * bookshop.shelves.length));
      }
      return result;
    };
  }

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    beautyContribution: bp.beautyContribution,
    auraRadius: bp.auraRadius,
    purchaseCost: bp.purchaseCost,
    requiredShopTier: bp.requiredShopTier,
    ...(bp.maxCount !== undefined ? { maxCount: bp.maxCount } : {}),
    ...(computeShelfAura !== undefined ? { computeShelfAura } : {}),
    ...(modifyCustomerFlow !== undefined ? { modifyCustomerFlow } : {}),
    ...(onDayEnd !== undefined ? { onDayEnd } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      validateDomainIds(preferredDomains, regs, errs);
      validateCustomerIds(favoredCustomerIds, regs, errs);
      validateCustomerIds(weightMultKeys, regs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje blueprint meta-ulepszenia (`MetaUpgradeBlueprint`) do definicji `MetaUpgradeDefinition`.
 */
export function compileMetaUpgradeBlueprint(
  bp: MetaUpgradeBlueprint,
  _pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): MetaUpgradeDefinition {
  validateNonEmptyName('upgrades', bp.id, bp.name, issues);

  const custom = bp.customHandlerId ? handlers.upgrades?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    warnMissingCustomHandler('upgrades', bp.id, bp.customHandlerId, issues);
  }

  const initMeta = balance.bookshopEconomy.initialMeta;
  const initShop = balance.bookshopEconomy.initialBookshop;

  const getCost: MetaUpgradeDefinition['getCost'] =
    custom?.getCost ??
    ((nextLevel: number): number => {
      if (bp.costFormula !== undefined) {
        const val = evaluateFormula(bp.costFormula, {
          vars: {
            level: nextLevel,
            nextLevel,
            baseCost: bp.baseCost ?? 50,
            costStep: bp.costStep ?? bp.baseCost ?? 50,
            costMultiplier: bp.costMultiplier ?? 1,
          },
        });
        return Math.max(1, Math.round(val));
      }
      const base = bp.baseCost ?? 50;
      const step = bp.costStep ?? base;
      const levelOffset = Math.max(0, nextLevel - 1);
      if (bp.costMultiplier !== undefined && bp.costMultiplier !== 1) {
        return Math.max(
          1,
          Math.round(
            (base + (bp.costStep ?? 0) * levelOffset) * Math.pow(bp.costMultiplier, levelOffset),
          ),
        );
      }
      return Math.max(1, Math.round(base + step * levelOffset));
    });

  const mb = bp.metaBonuses;
  const bb = bp.bookshopBonuses;

  const computeUpgradePreviewVars = (level: number): Record<string, number> => {
    const slots =
      (mb?.maxDreamBookSlotsBase ?? initMeta.maxDreamBookSlots) +
      level * (mb?.maxDreamBookSlotsPerLevel ?? 0);
    const candidates =
      (mb?.heroCandidateCountBase ?? initMeta.heroCandidateCount) +
      level * (mb?.heroCandidateCountPerLevel ?? 0);
    const rerolls =
      (mb?.rerollsPerDreamBase ?? initMeta.rerollsPerDream) +
      level * (mb?.rerollsPerDreamPerLevel ?? 0);
    const heroBonusLevels =
      (mb?.startingHeroBonusLevelsBase ?? initMeta.startingHeroBonusLevels) +
      level * (mb?.startingHeroBonusLevelsPerLevel ?? 0);
    const storageBooks =
      (mb?.maxStorageBooksBase ?? initMeta.maxStorageBooks) +
      level * (mb?.maxStorageBooksPerLevel ?? 0);
    const gridW = initShop.startingGridWidth + level * (bb?.shopGridWidthDeltaPerLevel ?? 0);
    const gridH = initShop.startingGridHeight + level * (bb?.shopGridHeightDeltaPerLevel ?? 0);

    let primaryVal = level;
    if (mb?.maxDreamBookSlotsPerLevel) primaryVal = slots;
    else if (mb?.heroCandidateCountPerLevel) primaryVal = candidates;
    else if (mb?.rerollsPerDreamPerLevel) primaryVal = rerolls;
    else if (mb?.startingHeroBonusLevelsPerLevel) primaryVal = heroBonusLevels;
    else if (mb?.maxStorageBooksPerLevel) primaryVal = storageBooks;
    else if (bb?.shopGridWidthDeltaPerLevel) primaryVal = gridW;

    return {
      level,
      value: primaryVal,
      maxDreamBookSlots: slots,
      heroCandidateCount: candidates,
      rerollsPerDream: rerolls,
      startingHeroBonusLevels: heroBonusLevels,
      maxStorageBooks: storageBooks,
      shopGridWidth: gridW,
      shopGridHeight: gridH,
    };
  };

  const getEffectSummary: MetaUpgradeDefinition['getEffectSummary'] =
    custom?.getEffectSummary ??
    ((level: number): string => {
      const vars = computeUpgradePreviewVars(level);
      if (!bp.effectSummaryTemplate) {
        return `${bp.name} (Poziom ${level})`;
      }
      let formatted = bp.effectSummaryTemplate;
      for (const [key, num] of Object.entries(vars)) {
        formatted = formatted.replaceAll(`{${key}}`, String(num));
      }
      return formatted;
    });

  const applyToMeta: MetaUpgradeDefinition['applyToMeta'] =
    custom?.applyToMeta ??
    ((meta, level) => {
      if (!mb) return meta;
      return {
        ...meta,
        ...(mb.maxDreamBookSlotsPerLevel !== undefined
          ? {
              maxDreamBookSlots: Math.max(
                meta.maxDreamBookSlots,
                (mb.maxDreamBookSlotsBase ?? initMeta.maxDreamBookSlots) +
                  level * mb.maxDreamBookSlotsPerLevel,
              ),
            }
          : {}),
        ...(mb.heroCandidateCountPerLevel !== undefined
          ? {
              heroCandidateCount: Math.max(
                meta.heroCandidateCount,
                (mb.heroCandidateCountBase ?? initMeta.heroCandidateCount) +
                  level * mb.heroCandidateCountPerLevel,
              ),
            }
          : {}),
        ...(mb.rerollsPerDreamPerLevel !== undefined
          ? {
              rerollsPerDream: Math.max(
                meta.rerollsPerDream,
                (mb.rerollsPerDreamBase ?? initMeta.rerollsPerDream) +
                  level * mb.rerollsPerDreamPerLevel,
              ),
            }
          : {}),
        ...(mb.startingHeroBonusLevelsPerLevel !== undefined
          ? {
              startingHeroBonusLevels: Math.max(
                meta.startingHeroBonusLevels,
                (mb.startingHeroBonusLevelsBase ?? initMeta.startingHeroBonusLevels) +
                  level * mb.startingHeroBonusLevelsPerLevel,
              ),
            }
          : {}),
        ...(mb.maxStorageBooksPerLevel !== undefined
          ? {
              maxStorageBooks: Math.max(
                meta.maxStorageBooks,
                (mb.maxStorageBooksBase ?? initMeta.maxStorageBooks) +
                  level * mb.maxStorageBooksPerLevel,
              ),
            }
          : {}),
      };
    });

  let applyToBookshop: MetaUpgradeDefinition['applyToBookshop'] = custom?.applyToBookshop;
  if (
    !applyToBookshop &&
    bb &&
    (bb.shopGridWidthDeltaPerLevel !== undefined || bb.shopGridHeightDeltaPerLevel !== undefined)
  ) {
    const wDelta = bb.shopGridWidthDeltaPerLevel ?? 0;
    const hDelta = bb.shopGridHeightDeltaPerLevel ?? 0;
    applyToBookshop = (bookshop, level) => ({
      ...bookshop,
      shopGridWidth: Math.max(bookshop.shopGridWidth, initShop.startingGridWidth + level * wDelta),
      shopGridHeight: Math.max(
        bookshop.shopGridHeight,
        initShop.startingGridHeight + level * hDelta,
      ),
    });
  }

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    maxLevel: bp.maxLevel,
    ...(bp.requiredShopTier !== undefined ? { requiredShopTier: bp.requiredShopTier } : {}),
    ...(bp.prerequisiteUpgrade !== undefined
      ? { prerequisiteUpgrade: { ...bp.prerequisiteUpgrade } }
      : {}),
    getCost,
    getEffectSummary,
    applyToMeta,
    ...(applyToBookshop !== undefined ? { applyToBookshop } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      if (
        this.prerequisiteUpgrade &&
        !regs.upgrades.has(this.prerequisiteUpgrade.upgradeId)
      ) {
        errs.push(`Brak wymaganego ulepszenia ${this.prerequisiteUpgrade.upgradeId}`);
      }
      return errs;
    },
  };
}

/**
 * Kompiluje blueprint archetypu klienta (`CustomerArchetypeBlueprint`) do definicji `CustomerArchetypeDefinition`.
 */
export function compileCustomerArchetypeBlueprint(
  bp: CustomerArchetypeBlueprint,
  pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): CustomerArchetypeDefinition {
  validateNonEmptyName('customers', bp.id, bp.name, issues);

  const custom = bp.customHandlerId ? handlers.customers?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    warnMissingCustomHandler('customers', bp.id, bp.customHandlerId, issues);
  }

  const preferredDomains = [...bp.preferredDomains];
  const preferredLevelRange = { ...bp.preferredLevelRange };
  const packDomainIds = pack.domains.map((d) => d.id);
  const minBudgetMult = balance.bookshopEconomy.visitors.minBudgetMultiplier;

  const rollVisitProfile: CustomerArchetypeDefinition['rollVisitProfile'] =
    custom?.rollVisitProfile ??
    (({ rng, bookshop, budgetMultiplierBonus, patienceBonus }) => {
      const minRoll =
        bp.budgetGoldMin ?? 25 + preferredLevelRange.min * 8;
      const maxRoll =
        bp.budgetGoldMax ?? 45 + preferredLevelRange.max * 8;
      const lo = Math.min(minRoll, maxRoll);
      const hi = Math.max(minRoll, maxRoll);
      const baseGold = rng.nextInt(lo, hi);
      const tierScale = 1 + Math.max(0, bookshop.shopTier - 1) * 0.45;
      const mult = Math.max(minBudgetMult, bp.budgetMultiplier + budgetMultiplierBonus);
      const budget = Math.round(baseGold * tierScale * mult);

      return {
        archetypeId: bp.id,
        preferredDomainIds: preferredDomains,
        minBookLevel: clampBookLevel(Math.max(1, preferredLevelRange.min - 1)),
        budgetGold: Math.max(1, budget),
        patienceTurns: Math.max(1, bp.basePatienceTurns + patienceBonus),
      };
    });

  const evaluateBookOffer: CustomerArchetypeDefinition['evaluateBookOffer'] =
    custom?.evaluateBookOffer ??
    ((ctx) =>
      evaluateStandardCustomerBookOffer(
        ctx,
        {
          preferredDomains,
          preferredLevelRange,
          specialWillingnessBoost: bp.specialWillingnessBoost,
          prefersSpecialBooks: bp.prefersSpecialBooks,
          domainMatchBuyProbBonus: bp.domainMatchBuyProbBonus,
          levelRangeMatchBuyProbBonus: bp.levelRangeMatchBuyProbBonus,
          reasonTag: bp.id,
        },
        balance,
      ));

  const generateCommission: CustomerArchetypeDefinition['generateCommission'] =
    custom?.generateCommission ??
    (({ rng, bookshop, meta }): BookCommissionDraft | null => {
      const isSpecialGeneralist =
        preferredDomains.length === 0 &&
        Boolean(bp.prefersSpecialBooks || bp.specialWillingnessBoost);

      const domainPool =
        preferredDomains.length > 0
          ? preferredDomains
          : meta.unlockedDomainIds.length > 0
            ? meta.unlockedDomainIds
            : packDomainIds;

      if (preferredDomains.length === 0 && !isSpecialGeneralist) {
        const minLvl = clampBookLevel(
          Math.min(
            Math.max(2, preferredLevelRange.max + 2),
            Math.max(2, bookshop.shopTier + 1),
          ),
        );
        const rewardGold = Math.round(
          (40 + minLvl * 16) * (bp.commissionRewardGoldMultiplier ?? 1),
        );
        const rewardReputation = 12 + (bp.commissionRewardReputationBonus ?? 0);
        return {
          requiredDomainId: null,
          minBookLevel: minLvl,
          minTraitLevel: 0,
          durationDays: bp.commissionDurationDays ?? 3,
          rewardGold,
          rewardReputation,
        };
      }

      if (domainPool.length === 0) {
        return null;
      }

      const reqDom = rng.pick(domainPool);
      const minLvl = clampBookLevel(
        Math.min(
          preferredLevelRange.max,
          Math.max(preferredLevelRange.min, bookshop.shopTier * 2 + (isSpecialGeneralist ? 2 : 0)),
        ),
      );
      const minTraitLevel = clampBookLevel(Math.max(1, minLvl - (isSpecialGeneralist ? 3 : 2)));
      const goldMult = bp.commissionRewardGoldMultiplier ?? 1.35;
      const baseRewardGold = (isSpecialGeneralist ? 140 : 55) + minLvl * (isSpecialGeneralist ? 40 : 22);
      const rewardGold = Math.round(baseRewardGold * goldMult);
      const baseRep = Math.round((isSpecialGeneralist ? 36 : 16 + minLvl) * 1.3);
      const rewardReputation = baseRep + (bp.commissionRewardReputationBonus ?? 0);

      return {
        requiredDomainId: reqDom,
        minBookLevel: minLvl,
        minTraitLevel,
        durationDays: bp.commissionDurationDays ?? (isSpecialGeneralist ? 6 : 4),
        rewardGold,
        rewardReputation,
      };
    });

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    preferredDomains,
    spawnWeight: bp.spawnWeight,
    requiredReputation: bp.requiredReputation,
    requiredShopTier: bp.requiredShopTier,
    preferredLevelRange,
    budgetMultiplier: bp.budgetMultiplier,
    basePatienceTurns: bp.basePatienceTurns,
    commissionChance: bp.commissionChance,
    reputationOnSale: bp.reputationOnSale,
    rollVisitProfile,
    evaluateBookOffer,
    generateCommission,
    validateReferences(regs) {
      const errs: string[] = [];
      validateDomainIds(this.preferredDomains, regs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje blueprint wydarzenia dnia księgarni (`ShopEventBlueprint`) do `ShopEventDefinition`.
 */
export function compileShopEventBlueprint(
  bp: ShopEventBlueprint,
  _pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): ShopEventDefinition {
  validateNonEmptyName('shopEvents', bp.id, bp.name, issues);

  const custom = bp.customHandlerId ? handlers.shopEvents?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    warnMissingCustomHandler('shopEvents', bp.id, bp.customHandlerId, issues);
  }

  const affectedDomains = [...(bp.affectedDomains ?? [])];
  const favoredCustomerIds = [...(bp.favoredCustomerIds ?? [])];
  const weightMultKeys = Object.keys(bp.archetypeWeightMultipliers ?? {}) as CustomerArchetypeId[];

  let canOccur: ShopEventDefinition['canOccur'] = custom?.canOccur;
  if (!canOccur && bp.requiresStorageBooksMin !== undefined) {
    const minStorage = bp.requiresStorageBooksMin;
    canOccur = ({ bookshop }) => bookshop.storageBookIds.length >= minStorage;
  }

  let modifyCustomerFlow: ShopEventDefinition['modifyCustomerFlow'] = custom?.modifyCustomerFlow;
  if (
    !modifyCustomerFlow &&
    (bp.flowExtraVisitors !== undefined ||
      bp.flowBudgetMultiplierDelta !== undefined ||
      bp.flowPatienceBonus !== undefined ||
      bp.archetypeWeightMultipliers !== undefined)
  ) {
    const flowMod: CustomerFlowModifier = {
      ...(bp.flowExtraVisitors !== undefined ? { extraVisitors: bp.flowExtraVisitors } : {}),
      ...(bp.flowBudgetMultiplierDelta !== undefined
        ? { budgetMultiplierDelta: bp.flowBudgetMultiplierDelta }
        : {}),
      ...(bp.flowPatienceBonus !== undefined ? { patienceBonus: bp.flowPatienceBonus } : {}),
      ...(bp.archetypeWeightMultipliers !== undefined
        ? { archetypeWeightMultipliers: { ...bp.archetypeWeightMultipliers } }
        : {}),
    };
    modifyCustomerFlow = () => flowMod;
  }

  let modifyPricing: ShopEventDefinition['modifyPricing'] = custom?.modifyPricing;
  if (
    !modifyPricing &&
    (bp.pricingMultiplier !== undefined ||
      bp.pricingDomainMatchMultiplier !== undefined ||
      bp.pricingDemandBonus !== undefined)
  ) {
    const baseMult = bp.pricingMultiplier ?? 1.0;
    const matchMult = bp.pricingDomainMatchMultiplier;
    const demandBonus = bp.pricingDemandBonus ?? 0;

    if (affectedDomains.length > 0 && matchMult !== undefined) {
      modifyPricing = ({ book }) =>
        doesBookMatchPrimaryDomain(book, affectedDomains)
          ? { priceMultiplier: matchMult, demandBonus }
          : { priceMultiplier: baseMult, demandBonus: 0 };
    } else {
      modifyPricing = () => ({ priceMultiplier: baseMult, demandBonus });
    }
  }

  let onDayEnd: ShopEventDefinition['onDayEnd'] = custom?.onDayEnd;
  if (
    !onDayEnd &&
    (bp.onDayEndBonusGold !== undefined || bp.onDayEndBonusReputation !== undefined)
  ) {
    const endResult = {
      ...(bp.onDayEndBonusGold !== undefined ? { bonusGold: bp.onDayEndBonusGold } : {}),
      ...(bp.onDayEndBonusReputation !== undefined
        ? { bonusReputation: bp.onDayEndBonusReputation }
        : {}),
    };
    onDayEnd = () => endResult;
  }

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    weight: bp.weight,
    minDay: bp.minDay,
    ...(bp.requiredShopTier !== undefined ? { requiredShopTier: bp.requiredShopTier } : {}),
    ...(canOccur !== undefined ? { canOccur } : {}),
    ...(modifyCustomerFlow !== undefined ? { modifyCustomerFlow } : {}),
    ...(modifyPricing !== undefined ? { modifyPricing } : {}),
    ...(onDayEnd !== undefined ? { onDayEnd } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      validateDomainIds(affectedDomains, regs, errs);
      validateCustomerIds(favoredCustomerIds, regs, errs);
      validateCustomerIds(weightMultKeys, regs, errs);
      return errs;
    },
  };
}
