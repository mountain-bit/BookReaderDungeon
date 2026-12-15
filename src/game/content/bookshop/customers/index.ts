import { DEFAULT_BALANCE_CONFIG } from '../../../core/balance/balanceConfig';
import { compileCustomerArchetypeBlueprint } from '../../../core/blueprints/bookshopCompiler';
import {
  createEmptyContentPack,
  type CustomerArchetypeBlueprint,
  type DomainBlueprint,
} from '../../../core/blueprints/contentPackTypes';
import type { ValidationIssue } from '../../../core/blueprints/validationTypes';
import type {
  CustomerArchetypeDefinition,
  GameRegistries,
} from '../../../core/registry/definitions';
import { BOOKSHOP_VENDOR_CUSTOM_HANDLERS } from '../../customHandlers/bookshopVendorHandlers';
import rawCustomers from '../../data/customers.json';

const CUSTOMER_BLUEPRINTS = rawCustomers as unknown as readonly CustomerArchetypeBlueprint[];
const COMPILE_ISSUES: ValidationIssue[] = [];
const BASE_PACK = createEmptyContentPack({ id: 'pack:base', name: 'Base Game Content' });

export const CUSTOMER_ARCHETYPE_DEFINITIONS: readonly CustomerArchetypeDefinition[] =
  CUSTOMER_BLUEPRINTS.map((bp) =>
    compileCustomerArchetypeBlueprint(
      bp,
      BASE_PACK,
      DEFAULT_BALANCE_CONFIG,
      BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
      COMPILE_ISSUES,
    ),
  );

export function registerCustomers(registries: GameRegistries): void {
  if (registries.domains.size === 0) {
    registries.customers.registerMany(CUSTOMER_ARCHETYPE_DEFINITIONS);
    return;
  }
  const packWithDomains = {
    ...BASE_PACK,
    domains: registries.domains.ids().map((id) => ({ id }) as unknown as DomainBlueprint),
  };
  const issues: ValidationIssue[] = [];
  const compiled = CUSTOMER_BLUEPRINTS.map((bp) =>
    compileCustomerArchetypeBlueprint(
      bp,
      packWithDomains,
      DEFAULT_BALANCE_CONFIG,
      BOOKSHOP_VENDOR_CUSTOM_HANDLERS,
      issues,
    ),
  );
  registries.customers.registerMany(compiled);
}
