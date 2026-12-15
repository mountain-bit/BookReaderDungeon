import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type WeaponBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileWeaponBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { GameRegistries, WeaponDefinition } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawWeapons from '../data/weapons.json';

const WEAPON_BLUEPRINTS = rawWeapons as unknown as readonly WeaponBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const WEAPON_DEFINITIONS: readonly WeaponDefinition[] = WEAPON_BLUEPRINTS.map((bp) =>
  compileWeaponBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerWeapons(registries: GameRegistries): void {
  registries.weapons.registerMany(WEAPON_DEFINITIONS);
}
