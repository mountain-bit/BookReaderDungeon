import type {
  AbilityDefinition,
  AiBehaviorDefinition,
  CombatHookProvider,
  CustomerArchetypeDefinition,
  DecorationDefinition,
  DomainDefinition,
  FeatDefinition,
  InteractableDefinition,
  MetaUpgradeDefinition,
  ShelfDefinition,
  ShopEventDefinition,
  VendorDefinition,
} from '../registry/definitions';

/**
 * Katalog opcjonalnych, ręcznych implementacji TypeScript („escape hatch”) dla skomplikowanych zachowań,
 * których logika nie mieści się w deklaratywnym DSL.
 */
export interface CustomHandlerCatalog {
  readonly hooks?: Readonly<Record<string, CombatHookProvider>>;
  readonly domains?: Readonly<Record<string, Pick<DomainDefinition, 'computeBonusDreamPoints'>>>;
  readonly feats?: Readonly<Record<string, Pick<FeatDefinition, 'customRequirement'>>>;
  readonly abilities?: Readonly<Record<string, Pick<AbilityDefinition, 'canUse' | 'execute'>>>;
  readonly aiBehaviors?: Readonly<
    Record<string, Pick<AiBehaviorDefinition, 'decideTurn' | 'previewIntent'>>
  >;
  readonly interactables?: Readonly<
    Record<string, Pick<InteractableDefinition, 'canInteract' | 'executeInteract'>>
  >;
  readonly vendors?: Readonly<
    Record<string, Pick<VendorDefinition, 'generateOffers' | 'canExecuteOffer' | 'executeOffer'>>
  >;
  readonly shelves?: Readonly<
    Record<string, Pick<ShelfDefinition, 'evaluateBookPlacement' | 'onBookSold'>>
  >;
  readonly decorations?: Readonly<
    Record<
      string,
      Pick<DecorationDefinition, 'computeShelfAura' | 'modifyCustomerFlow' | 'onDayEnd'>
    >
  >;
  readonly customers?: Readonly<
    Record<
      string,
      Pick<
        CustomerArchetypeDefinition,
        'rollVisitProfile' | 'evaluateBookOffer' | 'generateCommission'
      >
    >
  >;
  readonly upgrades?: Readonly<
    Record<
      string,
      Pick<
        MetaUpgradeDefinition,
        'getCost' | 'getEffectSummary' | 'applyToMeta' | 'applyToBookshop'
      >
    >
  >;
  readonly shopEvents?: Readonly<
    Record<
      string,
      Pick<
        ShopEventDefinition,
        'canOccur' | 'modifyCustomerFlow' | 'modifyPricing' | 'onDayEnd'
      >
    >
  >;
}

export const EMPTY_CUSTOM_HANDLERS: CustomHandlerCatalog = Object.freeze({});
