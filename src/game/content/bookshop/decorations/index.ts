import { DEFAULT_BALANCE_CONFIG } from '../../../core/balance/balanceConfig';
import { compileDecorationBlueprint } from '../../../core/blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type DecorationBlueprint,
} from '../../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../../core/blueprints/validationTypes';
import type { DecorationDefinition, GameRegistries } from '../../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../customHandlers/bookshopVendorHandlers';
import rawDecorations from '../../data/decorations.json';

const DECORATION_BLUEPRINTS = rawDecorations as unknown as readonly DecorationBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const DECORATION_DEFINITIONS: readonly DecorationDefinition[] = DECORATION_BLUEPRINTS.map(
  (bp) =>
    compileDecorationBlueprint(
      bp,
      BASE_PACK,
      DEFAULT_BALANCE_CONFIG,
      BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
      COMPILE_ISSUES,
    ),
);

export function registerDecorations(registries: GameRegistries): void {
  registries.decorations.registerMany(DECORATION_DEFINITIONS);
}
