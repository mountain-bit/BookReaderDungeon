import { ID_PREFIXES } from '../shared/ids';
import type {
  AbilityId,
  AiBehaviorId,
  ArmorId,
  BossId,
  CustomerArchetypeId,
  DecorationId,
  DomainId,
  DreamItemId,
  EnemyId,
  FeatId,
  HeroClassId,
  InteractableId,
  MetaUpgradeId,
  ShelfId,
  ShieldId,
  ShopEventId,
  StatusId,
  VendorId,
  WeaponId,
} from '../shared/ids';
import { ContentRegistry } from './ContentRegistry';
import type {
  AbilityDefinition,
  AiBehaviorDefinition,
  ArmorDefinition,
  BossDefinition,
  CustomerArchetypeDefinition,
  DecorationDefinition,
  DomainDefinition,
  DreamItemDefinition,
  EnemyDefinition,
  FeatDefinition,
  GameRegistries,
  HeroClassDefinition,
  InteractableDefinition,
  MetaUpgradeDefinition,
  ShelfDefinition,
  ShieldDefinition,
  ShopEventDefinition,
  StatusDefinition,
  VendorDefinition,
  WeaponDefinition,
} from './definitions';

export * from './definitions';

/**
 * Tworzy pusty kontener wszystkich 19 rejestrów polimorficznych (do bootstrapu lub testów z mockami).
 */
export function createEmptyGameRegistries(): GameRegistries {
  return {
    domains: new ContentRegistry<DomainDefinition, DomainId>('domains', ID_PREFIXES.domain),
    classes: new ContentRegistry<HeroClassDefinition, HeroClassId>('classes', ID_PREFIXES.class),
    weapons: new ContentRegistry<WeaponDefinition, WeaponId>('weapons', ID_PREFIXES.weapon),
    armors: new ContentRegistry<ArmorDefinition, ArmorId>('armors', ID_PREFIXES.armor),
    shields: new ContentRegistry<ShieldDefinition, ShieldId>('shields', ID_PREFIXES.shield),
    items: new ContentRegistry<DreamItemDefinition, DreamItemId>('items', ID_PREFIXES.item),
    feats: new ContentRegistry<FeatDefinition, FeatId>('feats', ID_PREFIXES.feat),
    abilities: new ContentRegistry<AbilityDefinition, AbilityId>('abilities', ID_PREFIXES.ability),
    statuses: new ContentRegistry<StatusDefinition, StatusId>('statuses', ID_PREFIXES.status),
    enemies: new ContentRegistry<EnemyDefinition, EnemyId>('enemies', ID_PREFIXES.enemy),
    aiBehaviors: new ContentRegistry<AiBehaviorDefinition, AiBehaviorId>('aiBehaviors', ID_PREFIXES.ai),
    bosses: new ContentRegistry<BossDefinition, BossId>('bosses', ID_PREFIXES.boss),
    interactables: new ContentRegistry<InteractableDefinition, InteractableId>('interactables', ID_PREFIXES.interactable),
    vendors: new ContentRegistry<VendorDefinition, VendorId>('vendors', ID_PREFIXES.vendor),
    shelves: new ContentRegistry<ShelfDefinition, ShelfId>('shelves', ID_PREFIXES.shelf),
    decorations: new ContentRegistry<DecorationDefinition, DecorationId>('decorations', ID_PREFIXES.decor),
    upgrades: new ContentRegistry<MetaUpgradeDefinition, MetaUpgradeId>('upgrades', ID_PREFIXES.upgrade),
    customers: new ContentRegistry<CustomerArchetypeDefinition, CustomerArchetypeId>('customers', ID_PREFIXES.customer),
    shopEvents: new ContentRegistry<ShopEventDefinition, ShopEventId>('shopEvents', ID_PREFIXES.shopEvent),
  };
}

/**
 * Zamraża wszystkie 19 rejestrów po zakończeniu inicjalizacji treści.
 */
export function freezeGameRegistries(registries: GameRegistries): GameRegistries {
  registries.domains.freeze();
  registries.classes.freeze();
  registries.weapons.freeze();
  registries.armors.freeze();
  registries.shields.freeze();
  registries.items.freeze();
  registries.feats.freeze();
  registries.abilities.freeze();
  registries.statuses.freeze();
  registries.enemies.freeze();
  registries.aiBehaviors.freeze();
  registries.bosses.freeze();
  registries.interactables.freeze();
  registries.vendors.freeze();
  registries.shelves.freeze();
  registries.decorations.freeze();
  registries.upgrades.freeze();
  registries.customers.freeze();
  registries.shopEvents.freeze();
  return registries;
}

export type RegistryKey = keyof GameRegistries;

export interface RegistryMetadataEntry {
  readonly key: RegistryKey;
  readonly label: string;
  readonly prefix: `${string}:`;
  readonly supportsCombatHooks: boolean;
  readonly supportsVisualCharacter: boolean;
}

/**
 * Metadane wszystkich 19 rejestrów polimorficznych współdzielone przez Core, Kompilator i DevTools.
 */
export const REGISTRY_METADATA: Readonly<Record<RegistryKey, RegistryMetadataEntry>> = {
  domains: {
    key: 'domains',
    label: 'Domeny',
    prefix: ID_PREFIXES.domain,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  classes: {
    key: 'classes',
    label: 'Klasy Bohatera',
    prefix: ID_PREFIXES.class,
    supportsCombatHooks: true,
    supportsVisualCharacter: true,
  },
  weapons: {
    key: 'weapons',
    label: 'Bronie',
    prefix: ID_PREFIXES.weapon,
    supportsCombatHooks: true,
    supportsVisualCharacter: false,
  },
  armors: {
    key: 'armors',
    label: 'Pancerze',
    prefix: ID_PREFIXES.armor,
    supportsCombatHooks: true,
    supportsVisualCharacter: false,
  },
  shields: {
    key: 'shields',
    label: 'Tarcze',
    prefix: ID_PREFIXES.shield,
    supportsCombatHooks: true,
    supportsVisualCharacter: false,
  },
  items: {
    key: 'items',
    label: 'Zasoby Snu',
    prefix: ID_PREFIXES.item,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  feats: {
    key: 'feats',
    label: 'Featy',
    prefix: ID_PREFIXES.feat,
    supportsCombatHooks: true,
    supportsVisualCharacter: false,
  },
  abilities: {
    key: 'abilities',
    label: 'Zdolności',
    prefix: ID_PREFIXES.ability,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  statuses: {
    key: 'statuses',
    label: 'Statusy',
    prefix: ID_PREFIXES.status,
    supportsCombatHooks: true,
    supportsVisualCharacter: false,
  },
  enemies: {
    key: 'enemies',
    label: 'Przeciwnicy',
    prefix: ID_PREFIXES.enemy,
    supportsCombatHooks: true,
    supportsVisualCharacter: true,
  },
  aiBehaviors: {
    key: 'aiBehaviors',
    label: 'Zachowania AI',
    prefix: ID_PREFIXES.ai,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  bosses: {
    key: 'bosses',
    label: 'Bossowie',
    prefix: ID_PREFIXES.boss,
    supportsCombatHooks: true,
    supportsVisualCharacter: true,
  },
  interactables: {
    key: 'interactables',
    label: 'Obiekty na Mapie',
    prefix: ID_PREFIXES.interactable,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  vendors: {
    key: 'vendors',
    label: 'Handlarze',
    prefix: ID_PREFIXES.vendor,
    supportsCombatHooks: false,
    supportsVisualCharacter: true,
  },
  shelves: {
    key: 'shelves',
    label: 'Regały',
    prefix: ID_PREFIXES.shelf,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  decorations: {
    key: 'decorations',
    label: 'Dekoracje',
    prefix: ID_PREFIXES.decor,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  upgrades: {
    key: 'upgrades',
    label: 'Ulepszenia',
    prefix: ID_PREFIXES.upgrade,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
  customers: {
    key: 'customers',
    label: 'Klienci',
    prefix: ID_PREFIXES.customer,
    supportsCombatHooks: false,
    supportsVisualCharacter: true,
  },
  shopEvents: {
    key: 'shopEvents',
    label: 'Wydarzenia Dnia',
    prefix: ID_PREFIXES.shopEvent,
    supportsCombatHooks: false,
    supportsVisualCharacter: false,
  },
};
