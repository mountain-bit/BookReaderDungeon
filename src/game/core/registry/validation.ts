import { hasIdPrefix } from '../shared/ids';
import type { ContentRegistry, RegistryEntry } from './ContentRegistry';
import type { GameRegistries } from './GameRegistries';

function validateSingleRegistry<T extends RegistryEntry<TId, GameRegistries>, TId extends string>(
  registry: ContentRegistry<T, TId>,
  registries: GameRegistries,
  errors: string[],
): void {
  for (const entry of registry.getAll()) {
    if (!hasIdPrefix(entry.id, registry.expectedPrefix)) {
      errors.push(
        `[${registry.registryName}] Wpis "${entry.id}" ma niepoprawny prefiks (oczekiwano "${registry.expectedPrefix}").`,
      );
    }
    if (entry.validateReferences) {
      const refErrors = entry.validateReferences(registries);
      for (const err of refErrors) {
        errors.push(`[${registry.registryName}:${entry.id}] ${err}`);
      }
    }
  }
}

/**
 * Waliduje spójność prefiksów ID i wszystkich referencji krzyżowych pomiędzy 19 rejestrami.
 * Zwraca listę błędów (pusta tablica oznacza pełną integralność).
 */
export function validateGameRegistries(registries: GameRegistries): string[] {
  const errors: string[] = [];

  validateSingleRegistry(registries.domains, registries, errors);
  validateSingleRegistry(registries.classes, registries, errors);
  validateSingleRegistry(registries.weapons, registries, errors);
  validateSingleRegistry(registries.armors, registries, errors);
  validateSingleRegistry(registries.shields, registries, errors);
  validateSingleRegistry(registries.items, registries, errors);
  validateSingleRegistry(registries.feats, registries, errors);
  validateSingleRegistry(registries.abilities, registries, errors);
  validateSingleRegistry(registries.statuses, registries, errors);
  validateSingleRegistry(registries.enemies, registries, errors);
  validateSingleRegistry(registries.aiBehaviors, registries, errors);
  validateSingleRegistry(registries.bosses, registries, errors);
  validateSingleRegistry(registries.interactables, registries, errors);
  validateSingleRegistry(registries.vendors, registries, errors);
  validateSingleRegistry(registries.shelves, registries, errors);
  validateSingleRegistry(registries.decorations, registries, errors);
  validateSingleRegistry(registries.upgrades, registries, errors);
  validateSingleRegistry(registries.customers, registries, errors);
  validateSingleRegistry(registries.shopEvents, registries, errors);

  return errors;
}
