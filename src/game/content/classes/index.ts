import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type HeroClassBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileHeroClassBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { GameRegistries, HeroClassDefinition } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawClasses from '../data/classes.json';

const CLASS_BLUEPRINTS = rawClasses as unknown as readonly HeroClassBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const HERO_CLASS_DEFINITIONS: readonly HeroClassDefinition[] = CLASS_BLUEPRINTS.map((bp) =>
  compileHeroClassBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerHeroClasses(registries: GameRegistries): void {
  registries.classes.registerMany(HERO_CLASS_DEFINITIONS);
}
