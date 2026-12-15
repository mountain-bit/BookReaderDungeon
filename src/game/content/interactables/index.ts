import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type InteractableBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { compileInteractableBlueprint } from '../../core/blueprints/interactableCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { GameRegistries, InteractableDefinition } from '../../core/registry/definitions';
import { INTERACTABLE_CUSTOM_HANDLERS } from '../customHandlers/interactableHandlers';
import rawInteractables from '../data/interactables.json';

const INTERACTABLE_BLUEPRINTS = rawInteractables as unknown as readonly InteractableBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const INTERACTABLE_DEFINITIONS: readonly InteractableDefinition[] =
  INTERACTABLE_BLUEPRINTS.map((bp) =>
    compileInteractableBlueprint(
      bp,
      BASE_PACK,
      DEFAULT_BALANCE_CONFIG,
      INTERACTABLE_CUSTOM_HANDLERS,
      COMPILE_ISSUES,
    ),
  );

export function registerInteractables(registries: GameRegistries): void {
  registries.interactables.registerMany(INTERACTABLE_DEFINITIONS);
}
