import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type FeatBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileFeatBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { FeatDefinition, GameRegistries } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawFeats from '../data/feats.json';

const FEAT_BLUEPRINTS = rawFeats as unknown as readonly FeatBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const FEAT_DEFINITIONS: readonly FeatDefinition[] = FEAT_BLUEPRINTS.map((bp) =>
  compileFeatBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerFeats(registries: GameRegistries): void {
  registries.feats.registerMany(FEAT_DEFINITIONS);
}
