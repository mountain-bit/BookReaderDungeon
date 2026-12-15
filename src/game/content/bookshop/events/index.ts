import { DEFAULT_BALANCE_CONFIG } from '../../../core/balance/balanceConfig';
import { compileShopEventBlueprint } from '../../../core/blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type ShopEventBlueprint,
} from '../../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../../core/blueprints/validationTypes';
import type { GameRegistries, ShopEventDefinition } from '../../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../customHandlers/bookshopVendorHandlers';
import rawShopEvents from '../../data/shopEvents.json';

const SHOP_EVENT_BLUEPRINTS = rawShopEvents as unknown as readonly ShopEventBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const SHOP_EVENT_DEFINITIONS: readonly ShopEventDefinition[] = SHOP_EVENT_BLUEPRINTS.map(
  (bp) =>
    compileShopEventBlueprint(
      bp,
      BASE_PACK,
      DEFAULT_BALANCE_CONFIG,
      BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
      COMPILE_ISSUES,
    ),
);

export function registerShopEvents(registries: GameRegistries): void {
  registries.shopEvents.registerMany(SHOP_EVENT_DEFINITIONS);
}
