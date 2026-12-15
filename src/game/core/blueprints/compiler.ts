import {
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  validateBalanceConfig,
  type BalanceSectionKey,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { RegistryEntry } from '../registry/ContentRegistry';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  REGISTRY_METADATA,
  type GameRegistries,
  type RegistryKey,
} from '../registry/GameRegistries';
import { hasIdPrefix } from '../shared/ids';
import type { VisualSpec } from '../shared/baseTypes';
import type { BlueprintBase, ContentPack } from './contentPackTypes';
import { EMPTY_CUSTOM_HANDLERS, type CustomHandlerCatalog } from './customHandlers';
import { compileAiBehaviorBlueprint } from './aiCompiler';
import {
  compileCustomerArchetypeBlueprint,
  compileDecorationBlueprint,
  compileMetaUpgradeBlueprint,
  compileShelfBlueprint,
  compileShopEventBlueprint,
} from './bookshopCompiler';
import { compileDomainBlueprint } from './domainCompiler';
import { compileBossBlueprint, compileEnemyBlueprint } from './enemyCompiler';
import { HERO_CONTENT_COMPILERS } from './heroContentCompiler';
import { compileInteractableBlueprint } from './interactableCompiler';
import type { ValidationIssue } from './validationTypes';
import { compileVendorBlueprint } from './vendorCompiler';

type RegistryEntryOf<K extends RegistryKey> = ReturnType<GameRegistries[K]['get']>;

export type BlueprintEntryCompiler<K extends RegistryKey> = (
  blueprint: ContentPack[K][number],
  pack: ContentPack,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
) => RegistryEntryOf<K>;

export type BlueprintCompilerMap = {
  readonly [K in RegistryKey]?: BlueprintEntryCompiler<K>;
};

export interface CompileContentPackOptions {
  readonly balance?: GameBalanceConfig;
  readonly handlers?: CustomHandlerCatalog;
  /**
   * Tryb nakładki (Overlay Mode): dla rejestrów, które w `pack` są puste albo nie mają jeszcze
   * dedykowanego kompilatora (Fala 1), używa wpisów z podanych rejestrów bazowych.
   */
  readonly baseRegistriesFallback?: GameRegistries;
  readonly compilers?: BlueprintCompilerMap;
}

export interface CompileContentPackResult {
  readonly registries: GameRegistries;
  readonly balance: GameBalanceConfig;
  readonly issues: readonly ValidationIssue[];
  readonly valid: boolean;
}

const REGISTRY_KEYS = Object.keys(REGISTRY_METADATA) as readonly RegistryKey[];

const BALANCE_SECTION_KEYS: readonly BalanceSectionKey[] = [
  'books',
  'dreamSynthesis',
  'hero',
  'combat',
  'terrain',
  'enemies',
  'bosses',
  'arenaGen',
  'dreamMap',
  'bookshopPricing',
  'bookshopEconomy',
  'vendors',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepMergePlain(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override;
  }
  const result: Record<string, unknown> = { ...base };
  for (const key of Object.keys(override)) {
    result[key] = deepMergePlain(base[key], override[key]);
  }
  return result;
}

/**
 * Łączy bazowy `GameBalanceConfig` z opcjonalnymi nadpisaniami (12 sekcji bez wzajemnych nadpisań).
 */
export function mergeBalanceConfig(
  base: GameBalanceConfig,
  overrides?: Partial<GameBalanceConfig>,
): GameBalanceConfig {
  if (!overrides) {
    return deepFreezeBalanceConfig(structuredClone(base));
  }
  const cloned = structuredClone(base) as unknown as Record<string, unknown>;
  const ovRecord = overrides as unknown as Record<string, unknown>;
  for (const section of BALANCE_SECTION_KEYS) {
    if (ovRecord[section] !== undefined) {
      cloned[section] = deepMergePlain(cloned[section], ovRecord[section]);
    }
  }
  return deepFreezeBalanceConfig(cloned as unknown as GameBalanceConfig);
}

const DEFAULT_BLUEPRINT_COMPILERS: BlueprintCompilerMap = {
  domains: compileDomainBlueprint as BlueprintEntryCompiler<'domains'>,
  ...HERO_CONTENT_COMPILERS,
  enemies: compileEnemyBlueprint as BlueprintEntryCompiler<'enemies'>,
  aiBehaviors: compileAiBehaviorBlueprint as BlueprintEntryCompiler<'aiBehaviors'>,
  bosses: compileBossBlueprint as BlueprintEntryCompiler<'bosses'>,
  interactables: compileInteractableBlueprint as BlueprintEntryCompiler<'interactables'>,
  vendors: compileVendorBlueprint as BlueprintEntryCompiler<'vendors'>,
  shelves: compileShelfBlueprint as BlueprintEntryCompiler<'shelves'>,
  decorations: compileDecorationBlueprint as BlueprintEntryCompiler<'decorations'>,
  upgrades: compileMetaUpgradeBlueprint as BlueprintEntryCompiler<'upgrades'>,
  customers: compileCustomerArchetypeBlueprint as BlueprintEntryCompiler<'customers'>,
  shopEvents: compileShopEventBlueprint as BlueprintEntryCompiler<'shopEvents'>,
};

function overlayBaseEntry<K extends RegistryKey>(
  baseEntry: RegistryEntryOf<K>,
  blueprint: BlueprintBase & { readonly depletedVisual?: VisualSpec },
): RegistryEntryOf<K> {
  const next: Record<string, unknown> = {
    ...(baseEntry as unknown as Record<string, unknown>),
    name: blueprint.name,
  };
  if (blueprint.tags !== undefined) {
    next.tags = [...blueprint.tags];
  }
  if (blueprint.visual !== undefined) {
    next.visual = blueprint.visual;
  }
  if ('depletedVisual' in blueprint && blueprint.depletedVisual !== undefined) {
    next.depletedVisual = blueprint.depletedVisual;
  }
  return next as unknown as RegistryEntryOf<K>;
}

function registerRegistryEntries<K extends RegistryKey>(
  key: K,
  pack: ContentPack,
  targetRegistries: GameRegistries,
  balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  compilers: BlueprintCompilerMap,
  baseFallback: GameRegistries | undefined,
  issues: ValidationIssue[],
): void {
  const meta = REGISTRY_METADATA[key];
  const target = targetRegistries[key] as unknown as {
    register(entry: RegistryEntry<string, GameRegistries>): void;
    getAll(): readonly RegistryEntry<string, GameRegistries>[];
    tryGet(id: string): RegistryEntry<string, GameRegistries> | undefined;
  };
  const blueprints = pack[key] as readonly BlueprintBase[];
  const compiler = compilers[key] as BlueprintEntryCompiler<K> | undefined;
  const fallbackRegistry = baseFallback
    ? (baseFallback[key] as unknown as {
        getAll(): readonly RegistryEntry<string, GameRegistries>[];
        tryGet(id: string): RegistryEntry<string, GameRegistries> | undefined;
      })
    : undefined;

  if (blueprints.length === 0 && fallbackRegistry) {
    for (const entry of fallbackRegistry.getAll()) {
      target.register(entry);
    }
    return;
  }

  const seenIds = new Set<string>();
  for (const bp of blueprints) {
    if (!bp || typeof bp.id !== 'string' || bp.id.trim().length === 0) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ID',
        message: `[${key}] Wpis nie ma poprawnego identyfikatora ID.`,
        registryKey: key,
      });
      continue;
    }
    if (!hasIdPrefix(bp.id, meta.prefix)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ID_PREFIX',
        message: `[${key}:${bp.id}] Niepoprawny prefiks ID (oczekiwano "${meta.prefix}").`,
        registryKey: key,
        sourceId: bp.id,
        path: 'id',
      });
      continue;
    }
    if (seenIds.has(bp.id)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_ID',
        message: `[${key}] Zduplikowany identyfikator "${bp.id}".`,
        registryKey: key,
        sourceId: bp.id,
        path: 'id',
      });
      continue;
    }
    seenIds.add(bp.id);

    if (compiler) {
      try {
        const compiled = compiler(
          bp as ContentPack[K][number],
          pack,
          balance,
          handlers,
          issues,
        );
        target.register(compiled as unknown as RegistryEntry<string, GameRegistries>);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Nieznany błąd kompilacji wpisu.';
        issues.push({
          severity: 'error',
          code: 'COMPILE_EXCEPTION',
          message: `[${key}:${bp.id}] ${msg}`,
          registryKey: key,
          sourceId: bp.id,
        });
      }
      continue;
    }

    if (fallbackRegistry) {
      const baseEntry = fallbackRegistry.tryGet(bp.id);
      if (baseEntry) {
        target.register(
          overlayBaseEntry(
            baseEntry as RegistryEntryOf<K>,
            bp as BlueprintBase & { readonly depletedVisual?: VisualSpec },
          ) as unknown as RegistryEntry<string, GameRegistries>,
        );
      } else {
        issues.push({
          severity: 'warning',
          code: 'NO_BLUEPRINT_COMPILER',
          message: `[${key}:${bp.id}] Brak kompilatora blueprintów dla nowego wpisu w trybie nakładki.`,
          registryKey: key,
          sourceId: bp.id,
        });
      }
      continue;
    }

    issues.push({
      severity: 'error',
      code: 'NO_BLUEPRINT_COMPILER',
      message: `[${key}:${bp.id}] Brak kompilatora blueprintów dla rejestru "${key}".`,
      registryKey: key,
      sourceId: bp.id,
    });
  }
}

/**
 * Kompiluje deklaratywny `ContentPack` + `GameBalanceConfig` do zamrożonych 19 rejestrów gry.
 * Obsługuje zarówno pełną kompilację paczki (Fala 2), jak i tryb nakładki Overlay Mode (Fala 1).
 */
export function compileContentPack(
  pack: ContentPack,
  options: CompileContentPackOptions = {},
): CompileContentPackResult {
  const issues: ValidationIssue[] = [];
  const baseBalance = options.balance ?? DEFAULT_BALANCE_CONFIG;
  const balance = mergeBalanceConfig(baseBalance, pack.balanceOverrides);
  const handlers = options.handlers ?? EMPTY_CUSTOM_HANDLERS;
  const compilers = options.compilers ?? DEFAULT_BLUEPRINT_COMPILERS;
  const registries = createEmptyGameRegistries();

  for (const key of REGISTRY_KEYS) {
    registerRegistryEntries(
      key,
      pack,
      registries,
      balance,
      handlers,
      compilers,
      options.baseRegistriesFallback,
      issues,
    );
  }

  freezeGameRegistries(registries);

  for (const key of REGISTRY_KEYS) {
    const reg = registries[key] as unknown as {
      getAll(): readonly RegistryEntry<string, GameRegistries>[];
    };
    for (const entry of reg.getAll()) {
      if (!entry.validateReferences) continue;
      try {
        const refErrors = entry.validateReferences(registries);
        for (const err of refErrors) {
          issues.push({
            severity: 'error',
            code: 'MISSING_REFERENCE',
            message: `[${key}:${entry.id}] ${err}`,
            registryKey: key,
            sourceId: entry.id,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Wyjątek podczas walidacji referencji.';
        issues.push({
          severity: 'error',
          code: 'REFERENCE_VALIDATION_THROW',
          message: `[${key}:${entry.id}] ${msg}`,
          registryKey: key,
          sourceId: entry.id,
        });
      }
    }
  }

  const balanceIssues = validateBalanceConfig(balance, registries);
  for (const issue of balanceIssues) {
    issues.push(issue);
  }

  const valid = !issues.some((issue) => issue.severity === 'error');
  return { registries, balance, issues, valid };
}

/**
 * Waliduje `ContentPack` bez rzucania wyjątków i zwraca kompletną listę błędów oraz ostrzeżeń.
 */
export function validateContentPackSafe(
  pack: ContentPack,
  options: CompileContentPackOptions = {},
): readonly ValidationIssue[] {
  return compileContentPack(pack, options).issues;
}
