import type { GameBalanceConfig } from '../balance/balanceConfig';
import type {
  BookTitleTemplate,
  DomainDefinition,
  DomainUnlockTier,
  GameRegistries,
} from '../registry/definitions';
import type { ContentPack, DomainBlueprint } from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import type { ValidationIssue } from './validationTypes';

function validateCompiledDomainReferences(
  domain: DomainDefinition,
  registries: GameRegistries,
): string[] {
  const errs: string[] = [];

  for (const tier of domain.unlockTiers) {
    for (const abId of tier.abilityIds ?? []) {
      if (!registries.abilities.has(abId)) {
        errs.push(`Brak zdolności ${abId}`);
      }
    }
    for (const fId of tier.featIds ?? []) {
      if (!registries.feats.has(fId)) {
        errs.push(`Brak featu ${fId}`);
      }
    }
  }

  for (const tag of domain.preferredClassTags) {
    if (tag.trim().length === 0) {
      errs.push('preferredClassTags zawiera pusty tag.');
    }
  }

  return errs;
}

/**
 * Kompiluje deklaratywny blueprint domeny wiedzy (`DomainBlueprint`) do runtime'owej definicji `DomainDefinition`.
 */
export function compileDomainBlueprint(
  bp: DomainBlueprint,
  _pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): DomainDefinition {
  if (bp.name.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_NAME',
      message: `[domains:${bp.id}] Nazwa domeny nie może być pusta.`,
      registryKey: 'domains',
      sourceId: bp.id,
      path: 'name',
    });
  }

  if (bp.titleTemplate.domainGenitive.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_TITLE_TEMPLATE',
      message: `[domains:${bp.id}] Pole titleTemplate.domainGenitive nie może być puste.`,
      registryKey: 'domains',
      sourceId: bp.id,
      path: 'titleTemplate.domainGenitive',
    });
  }

  let computeBonusDreamPoints: DomainDefinition['computeBonusDreamPoints'];
  if (bp.customHandlerId && bp.customHandlerId.trim().length > 0) {
    const customEntry = handlers.domains?.[bp.customHandlerId];
    if (customEntry?.computeBonusDreamPoints) {
      computeBonusDreamPoints = customEntry.computeBonusDreamPoints;
    } else {
      issues.push({
        severity: 'warning',
        code: 'MISSING_CUSTOM_HANDLER',
        message: `[domains:${bp.id}] Brak handlera computeBonusDreamPoints dla customHandlerId "${bp.customHandlerId}".`,
        registryKey: 'domains',
        sourceId: bp.id,
        path: 'customHandlerId',
      });
    }
  }

  const unlockTiers: DomainUnlockTier[] = bp.unlockTiers.map((tier) => ({
    minLevel: tier.minLevel,
    title: tier.title,
    description: tier.description,
    ...(tier.abilityIds !== undefined ? { abilityIds: [...tier.abilityIds] } : {}),
    ...(tier.featIds !== undefined ? { featIds: [...tier.featIds] } : {}),
    ...(tier.flatStatBonuses !== undefined
      ? { flatStatBonuses: { ...tier.flatStatBonuses } }
      : {}),
    ...(tier.derivedBonuses !== undefined ? { derivedBonuses: { ...tier.derivedBonuses } } : {}),
  }));

  const titleTemplate: BookTitleTemplate = {
    domainGenitive: bp.titleTemplate.domainGenitive,
    motifsGenitive: [...bp.titleTemplate.motifsGenitive],
    motifsLocative: [...bp.titleTemplate.motifsLocative],
    secondarySuffixes: [...bp.titleTemplate.secondarySuffixes],
    ...(bp.titleTemplate.customPatternsByTier !== undefined
      ? { customPatternsByTier: structuredClone(bp.titleTemplate.customPatternsByTier) }
      : {}),
  };

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    description: bp.description,
    colorHex: bp.colorHex,
    iconKey: bp.iconKey,
    statWeights: { ...bp.statWeights },
    preferredClassTags: [...bp.preferredClassTags],
    preferredWeaponTags: [...bp.preferredWeaponTags],
    preferredArmorTags: [...bp.preferredArmorTags],
    preferredShieldTags: [...bp.preferredShieldTags],
    preferredFeatTags: [...bp.preferredFeatTags],
    unlockTiers,
    actionCategoryWeights: { ...bp.actionCategoryWeights },
    preferredSourceTags: [...bp.preferredSourceTags],
    ...(bp.biomeTerrainWeights !== undefined
      ? { biomeTerrainWeights: { ...bp.biomeTerrainWeights } }
      : {}),
    titleTemplate,
    ...(computeBonusDreamPoints !== undefined ? { computeBonusDreamPoints } : {}),
    validateReferences(registries: GameRegistries) {
      return validateCompiledDomainReferences(this, registries);
    },
  };
}
