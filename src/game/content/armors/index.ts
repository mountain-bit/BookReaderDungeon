import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type ArmorBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileArmorBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { ArmorDefinition, GameRegistries } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawArmors from '../data/armors.json';

const ARMOR_BLUEPRINTS = rawArmors as unknown as readonly ArmorBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const ARMOR_DEFINITIONS: readonly ArmorDefinition[] = ARMOR_BLUEPRINTS.map((bp) =>
  compileArmorBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerArmors(registries: GameRegistries): void {
  registries.armors.registerMany(ARMOR_DEFINITIONS);
}
