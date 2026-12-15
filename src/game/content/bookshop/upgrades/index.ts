import { DEFAULT_BALANCE_CONFIG } from '../../../core/balance/balanceConfig';
import { compileMetaUpgradeBlueprint } from '../../../core/blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type MetaUpgradeBlueprint,
} from '../../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../../core/blueprints/validationTypes';
import type { GameRegistries, MetaUpgradeDefinition } from '../../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../customHandlers/bookshopVendorHandlers';
import rawUpgrades from '../../data/upgrades.json';

const UPGRADE_BLUEPRINTS = rawUpgrades as unknown as readonly MetaUpgradeBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const META_UPGRADE_DEFINITIONS: readonly MetaUpgradeDefinition[] = UPGRADE_BLUEPRINTS.map(
  (bp) =>
    compileMetaUpgradeBlueprint(
      bp,
      BASE_PACK,
      DEFAULT_BALANCE_CONFIG,
      BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
      COMPILE_ISSUES,
    ),
);

export function registerMetaUpgrades(registries: GameRegistries): void {
  registries.upgrades.registerMany(META_UPGRADE_DEFINITIONS);
}
