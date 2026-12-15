import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import { compileAiBehaviorBlueprint } from '../../core/blueprints/aiCompiler';
import {
  createEmptyContentPack,
  type AiBehaviorBlueprint,
} from '../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { AiBehaviorDefinition, GameRegistries } from '../../core/registry/definitions';
import { AI_CUSTOM_HANDLERS } from '../customHandlers/aiHandlers';
import rawAiBehaviors from '../data/aiBehaviors.json';

const AI_BLUEPRINTS = rawAiBehaviors as unknown as readonly AiBehaviorBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const AI_BEHAVIOR_DEFINITIONS: readonly AiBehaviorDefinition[] = AI_BLUEPRINTS.map((bp) =>
  compileAiBehaviorBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    AI_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerAiBehaviors(registries: GameRegistries): void {
  registries.aiBehaviors.registerMany(AI_BEHAVIOR_DEFINITIONS);
}
