import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type AbilityBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileAbilityBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { AbilityDefinition, GameRegistries } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawAbilities from '../data/abilities.json';

const ABILITY_BLUEPRINTS = rawAbilities as unknown as readonly AbilityBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const ABILITY_DEFINITIONS: readonly AbilityDefinition[] = ABILITY_BLUEPRINTS.map((bp) =>
  compileAbilityBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerAbilities(registries: GameRegistries): void {
  registries.abilities.registerMany(ABILITY_DEFINITIONS);
}
