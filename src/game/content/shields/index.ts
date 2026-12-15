import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type ShieldBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileShieldBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { GameRegistries, ShieldDefinition } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawShields from '../data/shields.json';

const SHIELD_BLUEPRINTS = rawShields as unknown as readonly ShieldBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const SHIELD_DEFINITIONS: readonly ShieldDefinition[] = SHIELD_BLUEPRINTS.map((bp) =>
  compileShieldBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerShields(registries: GameRegistries): void {
  registries.shields.registerMany(SHIELD_DEFINITIONS);
}
