import { DEFAULT_BALANCE_CONFIG } from '../../../core/balance/balanceConfig';
import { compileShelfBlueprint } from '../../../core/blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type ShelfBlueprint,
} from '../../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../../core/blueprints/validationTypes';
import type { GameRegistries, ShelfDefinition } from '../../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../customHandlers/bookshopVendorHandlers';
import rawShelves from '../../data/shelves.json';

const SHELF_BLUEPRINTS = rawShelves as unknown as readonly ShelfBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const SHELF_DEFINITIONS: readonly ShelfDefinition[] = SHELF_BLUEPRINTS.map((bp) =>
  compileShelfBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerShelves(registries: GameRegistries): void {
  registries.shelves.registerMany(SHELF_DEFINITIONS);
}
