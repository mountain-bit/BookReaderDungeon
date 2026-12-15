import type { CustomHandlerCatalog } from '../../core/blueprints/customHandlers';
import { AI_CUSTOM_HANDLERS } from './aiHandlers';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from './bookshopVendorHandlers';
import { HERO_CUSTOM_HANDLERS } from './heroHandlers';
import { INTERACTABLE_CUSTOM_HANDLERS } from './interactableHandlers';

/**
 * Zbiorczy katalog wszystkich ręcznych implementacji TypeScript ("escape hatch")
 * używanych przez kompilator blueprintów paczki treści (`compileContentPack`).
 */
export const DEFAULT_CUSTOM_HANDLERS: CustomHandlerCatalog = {
  hooks: HERO_CUSTOM_HANDLERS.hooks,
  feats: HERO_CUSTOM_HANDLERS.feats,
  abilities: HERO_CUSTOM_HANDLERS.abilities,
  aiBehaviors: AI_CUSTOM_HANDLERS.aiBehaviors,
  interactables: INTERACTABLE_CUSTOM_HANDLERS.interactables,
  vendors: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.vendors,
  shelves: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.shelves,
  decorations: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.decorations,
  upgrades: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.upgrades,
  customers: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.customers,
  shopEvents: BOOKSHOP_VENDOR_CUSTOM_HANDLERS.shopEvents,
};
