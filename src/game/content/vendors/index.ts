import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type VendorBlueprint,
} from '../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import { compileVendorBlueprint } from '../../core/blueprints/vendorCompiler';
import type { GameRegistries, VendorDefinition } from '../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../customHandlers/bookshopVendorHandlers';
import rawVendors from '../data/vendors.json';

const VENDOR_BLUEPRINTS = rawVendors as unknown as readonly VendorBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const VENDOR_DEFINITIONS: readonly VendorDefinition[] = VENDOR_BLUEPRINTS.map((bp) =>
  compileVendorBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerVendors(registries: GameRegistries): void {
  registries.vendors.registerMany(VENDOR_DEFINITIONS);
}
