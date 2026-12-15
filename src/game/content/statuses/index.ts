import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type StatusBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileStatusBlueprint } from '../../core/blueprints/heroContentCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { GameRegistries, StatusDefinition } from '../../core/registry/definitions';
import { HERO_CUSTOM_HANDLERS } from '../customHandlers/heroHandlers';
import rawStatuses from '../data/statuses.json';

const STATUS_BLUEPRINTS = rawStatuses as unknown as readonly StatusBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const STATUS_DEFINITIONS: readonly StatusDefinition[] = STATUS_BLUEPRINTS.map((bp) =>
  compileStatusBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    HERO_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerStatuses(registries: GameRegistries): void {
  registries.statuses.registerMany(STATUS_DEFINITIONS);
}
