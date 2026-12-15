import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type BossBlueprint,
  type ContentPack,
  type EnemyWeaponProfileBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../../core/blueprints/customHandlers';
import { compileBossBlueprint } from '../../core/blueprints/enemyCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { BossDefinition, GameRegistries } from '../../core/registry/definitions';
import rawBosses from '../data/bosses.json';
import rawEnemyWeaponProfiles from '../data/libraries/enemyWeaponProfiles.json';

const ENEMY_WEAPON_PROFILE_BLUEPRINTS =
  rawEnemyWeaponProfiles as unknown as readonly EnemyWeaponProfileBlueprint[];
const BOSS_BLUEPRINTS = rawBosses as unknown as readonly BossBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];

const EMPTY_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });
const BASE_PACK: ContentPack = {
  ...EMPTY_PACK,
  libraries: {
    ...EMPTY_PACK.libraries,
    enemyWeaponProfiles: ENEMY_WEAPON_PROFILE_BLUEPRINTS,
  },
};

export const BOSS_DEFINITIONS: readonly BossDefinition[] = BOSS_BLUEPRINTS.map((bp) =>
  compileBossBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    EMPTY_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerBosses(registries: GameRegistries): void {
  registries.bosses.registerMany(BOSS_DEFINITIONS);
}
