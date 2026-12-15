import type { GameBalanceConfig } from '../balance/balanceConfig';
import {
  canExecuteStandardVendorOffer,
  computeBuyItemEssencePrice,
  computeSellItemEssenceGain,
  executeStandardVendorOffer,
  scaleVendorEssencePrice,
} from '../dream/vendorSystem';
import type {
  GameRegistries,
  VendorContext,
  VendorDefinition,
} from '../registry/definitions';
import type { DomainId, VendorOffer, VendorOfferPayload, VendorPrice } from '../shared/types';
import type {
  ContentPack,
  VendorBlueprint,
  VendorOfferTemplateBlueprint,
} from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import type { ValidationIssue } from './validationTypes';

function validateOfferTemplateRefs(
  offer: VendorOfferTemplateBlueprint,
  registries: GameRegistries,
  errs: string[],
): void {
  if (offer.domainAffinity) {
    for (const domId of Object.keys(offer.domainAffinity) as DomainId[]) {
      if (!registries.domains.has(domId)) {
        errs.push(`Oferta "${offer.id}": brak domeny ${domId}`);
      }
    }
  }
  for (const req of offer.price.items ?? []) {
    if (!registries.items.has(req.itemId)) {
      errs.push(`Oferta "${offer.id}": brak przedmiotu ceny ${req.itemId}`);
    }
  }
  const p = offer.payload;
  if (p.weaponId && !registries.weapons.has(p.weaponId)) {
    errs.push(`Oferta "${offer.id}": brak broni ${p.weaponId}`);
  }
  if (p.armorId && !registries.armors.has(p.armorId)) {
    errs.push(`Oferta "${offer.id}": brak zbroi ${p.armorId}`);
  }
  if (p.shieldId && !registries.shields.has(p.shieldId)) {
    errs.push(`Oferta "${offer.id}": brak tarczy ${p.shieldId}`);
  }
  if (p.enchantDomainId && !registries.domains.has(p.enchantDomainId)) {
    errs.push(`Oferta "${offer.id}": brak domeny zaklęcia ${p.enchantDomainId}`);
  }
  if (p.abilityId && !registries.abilities.has(p.abilityId)) {
    errs.push(`Oferta "${offer.id}": brak zdolności ${p.abilityId}`);
  }
  if (p.featId && !registries.feats.has(p.featId)) {
    errs.push(`Oferta "${offer.id}": brak talentu ${p.featId}`);
  }
  if (p.itemId && !registries.items.has(p.itemId)) {
    errs.push(`Oferta "${offer.id}": brak przedmiotu ${p.itemId}`);
  }
}

function buildDeclarativeVendorOffer(
  vendorId: VendorBlueprint['id'],
  tpl: VendorOfferTemplateBlueprint,
  ctx: VendorContext,
  balance: GameBalanceConfig,
): VendorOffer {
  let price: VendorPrice = {
    ...(tpl.price.dreamEssence !== undefined
      ? {
          dreamEssence: scaleVendorEssencePrice(
            tpl.price.dreamEssence,
            ctx.difficultyLevel,
            balance,
          ),
        }
      : {}),
    ...(tpl.price.items !== undefined ? { items: tpl.price.items.map((i) => ({ ...i })) } : {}),
    ...(tpl.price.anyCategoryItems !== undefined
      ? { anyCategoryItems: tpl.price.anyCategoryItems.map((c) => ({ ...c })) }
      : {}),
  };

  let payload: VendorOfferPayload = { ...tpl.payload };

  if (tpl.effectKind === 'buy_item' && payload.itemId && price.dreamEssence === undefined) {
    const itemDef = ctx.registries.items.tryGet(payload.itemId);
    if (itemDef) {
      const qty = Math.max(1, payload.itemQuantity ?? 1);
      price = {
        ...price,
        dreamEssence: computeBuyItemEssencePrice(
          itemDef.tradeValue * qty,
          ctx.difficultyLevel,
          balance,
        ),
      };
    }
  }

  if (
    tpl.effectKind === 'sell_item_for_essence' &&
    payload.itemId &&
    payload.essenceGained === undefined
  ) {
    const itemDef = ctx.registries.items.tryGet(payload.itemId);
    if (itemDef) {
      const qty = Math.max(1, payload.itemQuantity ?? 1);
      payload = {
        ...payload,
        essenceGained: computeSellItemEssenceGain(itemDef.tradeValue * qty, balance),
      };
    }
  }

  if (tpl.effectKind === 'restore_vitals') {
    payload = {
      ...payload,
      healHpRatio: payload.healHpRatio ?? balance.vendors.defaultHealHpRatio,
      restoreManaRatio: payload.restoreManaRatio ?? balance.vendors.defaultRestoreManaRatio,
    };
  }

  return {
    offerId: tpl.id,
    vendorId,
    title: tpl.title,
    description: tpl.description,
    effectKind: tpl.effectKind,
    price,
    purchased: false,
    domainAffinity: tpl.domainAffinity ? { ...tpl.domainAffinity } : {},
    scoreValue: tpl.scoreValue ?? 10,
    payload,
  };
}

/**
 * Kompiluje blueprint handlarza NPC (`VendorBlueprint`) do runtime'owej definicji `VendorDefinition`.
 */
export function compileVendorBlueprint(
  bp: VendorBlueprint,
  _pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): VendorDefinition {
  if (bp.name.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_NAME',
      message: `[vendors:${bp.id}] Nazwa handlarza nie może być pusta.`,
      registryKey: 'vendors',
      sourceId: bp.id,
      path: 'name',
    });
  }

  const custom = bp.customHandlerId ? handlers.vendors?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !custom) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_CUSTOM_HANDLER',
      message: `[vendors:${bp.id}] Brak handlera dla customHandlerId "${bp.customHandlerId}".`,
      registryKey: 'vendors',
      sourceId: bp.id,
      path: 'customHandlerId',
    });
  }

  const offerTemplates = [...(bp.offers ?? [])];
  const maxOffers = balance.vendors.defaultMaxOffersPerVendor;

  const generateOffers: VendorDefinition['generateOffers'] =
    custom?.generateOffers ??
    ((ctx) => {
      const eligible = offerTemplates.filter(
        (tpl) =>
          (tpl.minDifficulty === undefined || ctx.difficultyLevel >= tpl.minDifficulty) &&
          (tpl.maxDifficulty === undefined || ctx.difficultyLevel <= tpl.maxDifficulty),
      );
      const sliced = maxOffers > 0 ? eligible.slice(0, maxOffers) : eligible;
      return sliced.map((tpl) => buildDeclarativeVendorOffer(bp.id, tpl, ctx, balance));
    });

  const canExecuteOffer: VendorDefinition['canExecuteOffer'] =
    custom?.canExecuteOffer ??
    ((ctx, offer, targetWeaponSlot) =>
      canExecuteStandardVendorOffer(ctx, offer, targetWeaponSlot));

  const executeOffer: VendorDefinition['executeOffer'] =
    custom?.executeOffer ??
    ((ctx, offer, targetWeaponSlot) =>
      executeStandardVendorOffer(bp.name, ctx, offer, targetWeaponSlot, balance));

  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    title: bp.title,
    description: bp.description,
    portraitKey: bp.portraitKey,
    greeting: bp.greeting,
    primaryDomainId: bp.primaryDomainId,
    generateOffers,
    canExecuteOffer,
    executeOffer,
    validateReferences(regs) {
      const errs: string[] = [];
      if (!regs.domains.has(this.primaryDomainId)) {
        errs.push(`Brak domeny ${this.primaryDomainId}`);
      }
      for (const offer of offerTemplates) {
        validateOfferTemplateRefs(offer, regs, errs);
      }
      return errs;
    },
  };
}
