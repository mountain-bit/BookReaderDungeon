import { DEFAULT_BALANCE_CONFIG } from '../../core/balance/balanceConfig';
import {
  createEmptyContentPack,
  type DomainBlueprint,
} from '../../core/blueprints/contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS } from '../../core/blueprints/customHandlers';
import { compileDomainBlueprint } from '../../core/blueprints/domainCompiler';
import type { ValidationIssue } from '../../core/blueprints/validationTypes';
import type { DomainDefinition, GameRegistries } from '../../core/registry/definitions';
import rawDomains from '../data/domains.json';

const DOMAIN_BLUEPRINTS = rawDomains as unknown as readonly DomainBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const DOMAIN_DEFINITIONS: readonly DomainDefinition[] = DOMAIN_BLUEPRINTS.map((bp) =>
  compileDomainBlueprint(
    bp,
    BASE_PACK,
    DEFAULT_BALANCE_CONFIG,
    EMPTY_CUSTOM_HANDLERS,
    COMPILE_ISSUES,
  ),
);

export function registerDomains(registries: GameRegistries): void {
  registries.domains.registerMany(DOMAIN_DEFINITIONS);
}
