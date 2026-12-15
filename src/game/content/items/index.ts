import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type DreamItemBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileDreamItemBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { DreamItemDefinition, GameRegistries } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawItems from '../data/items.json';

const ITEM_BLUEPRINTS = rawItems as unknown as readonly DreamItemBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const DREAM_ITEM_DEFINITIONS: readonly DreamItemDefinition[] = ITEM_BLUEPRINTS.map((bp) =>
  compileDreamItemBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerItems(registries: GameRegistries): void {
  registries.items.registerMany(DREAM_ITEM_DEFINITIONS);
}
