import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type ContentPack,
  type EnemyBlueprint,
  type EnemyWeaponProfileBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../../core/blueprints/customHandlers';
import { compileEnemyBlueprint } from '../../core/blueprints/enemyCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { EnemyDefinition, GameRegistries } from '../../core/registry/definitions';
import rawEnemies from '../data/enemies.json';
import rawEnemyWeaponProfiles from '../data/libraries/enemyWeaponProfiles.json';

export const ENEMY_WEAPON_PROFILE_BLUEPRINTS =
  rawEnemyWeaponProfiles as unknown as readonly EnemyWeaponProfileBlueprint[];
const ENEMY_BLUEPRINTS = rawEnemies as unknown as readonly EnemyBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];

const EMPTY_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });
const BASE_PACK: ContentPack = {
  ...EMPTY_PACK,
  libraries: {
    ...EMPTY_PACK.libraries,
    enemyWeaponProfiles: ENEMY_WEAPON_PROFILE_BLUEPRINTS,
  },
};

export const ENEMY_DEFINITIONS: readonly EnemyDefinition[] = ENEMY_BLUEPRINTS.map((bp) =>
  compileEnemyBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    EMPTY_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerEnemies(registries: GameRegistries): void {
  registries.enemies.registerMany(ENEMY_DEFINITIONS);
}
