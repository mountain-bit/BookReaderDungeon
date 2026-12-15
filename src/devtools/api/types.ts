import {
  DEFAULT_BALANCE_CONFIG,
  type BalanceSectionKey,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../game/core/balance/balanceConfig';
import {
  CONTENT_PACK_SCHEMA_VERSION,
  type ContentPack,
} from '../../game/core/blueprints/contentPackTypes';
import { ID_PREFIXES } from '../../game/core/shared/ids';
import type { VisualSpec } from '../../game/core/shared/baseTypes';

export type RegistryKey =
  | 'domains'
  | 'classes'
  | 'weapons'
  | 'armors'
  | 'shields'
  | 'items'
  | 'feats'
  | 'abilities'
  | 'statuses'
  | 'enemies'
  | 'aiBehaviors'
  | 'bosses'
  | 'interactables'
  | 'vendors'
  | 'shelves'
  | 'decorations'
  | 'upgrades'
  | 'customers'
  | 'shopEvents';

export type RegistryGroupId = 'core_rpg' | 'equipment' | 'dream_combat' | 'bookshop';

export interface RegistryGroupMeta {
  readonly id: RegistryGroupId;
  readonly label: string;
}

export const REGISTRY_GROUPS: readonly RegistryGroupMeta[] = [
  { id: 'core_rpg', label: '1. Rdzeń RPG' },
  { id: 'equipment', label: '2. Ekwipunek & Zasoby' },
  { id: 'dream_combat', label: '3. Świat Snu & Walka' },
  { id: 'bookshop', label: '4. Księgarnia & Meta' },
] as const;

export interface RegistryMeta {
  readonly key: RegistryKey;
  readonly label: string;
  readonly prefix: `${string}:`;
  readonly group: RegistryGroupId;
  readonly fileName: string;
}

export const REGISTRY_META: readonly RegistryMeta[] = [
  // 1. Rdzeń RPG
  { key: 'domains', label: 'Domeny', prefix: ID_PREFIXES.domain, group: 'core_rpg', fileName: 'domains.json' },
  { key: 'classes', label: 'Klasy Bohatera', prefix: ID_PREFIXES.class, group: 'core_rpg', fileName: 'classes.json' },
  { key: 'feats', label: 'Featy', prefix: ID_PREFIXES.feat, group: 'core_rpg', fileName: 'feats.json' },
  { key: 'abilities', label: 'Zdolności', prefix: ID_PREFIXES.ability, group: 'core_rpg', fileName: 'abilities.json' },
  { key: 'statuses', label: 'Statusy', prefix: ID_PREFIXES.status, group: 'core_rpg', fileName: 'statuses.json' },
  // 2. Ekwipunek & Zasoby
  { key: 'weapons', label: 'Bronie', prefix: ID_PREFIXES.weapon, group: 'equipment', fileName: 'weapons.json' },
  { key: 'armors', label: 'Pancerze', prefix: ID_PREFIXES.armor, group: 'equipment', fileName: 'armors.json' },
  { key: 'shields', label: 'Tarcze', prefix: ID_PREFIXES.shield, group: 'equipment', fileName: 'shields.json' },
  { key: 'items', label: 'Zasoby Snu', prefix: ID_PREFIXES.item, group: 'equipment', fileName: 'items.json' },
  // 3. Świat Snu & Walka
  { key: 'enemies', label: 'Przeciwnicy', prefix: ID_PREFIXES.enemy, group: 'dream_combat', fileName: 'enemies.json' },
  { key: 'aiBehaviors', label: 'Zachowania AI', prefix: ID_PREFIXES.ai, group: 'dream_combat', fileName: 'aiBehaviors.json' },
  { key: 'bosses', label: 'Bossowie', prefix: ID_PREFIXES.boss, group: 'dream_combat', fileName: 'bosses.json' },
  { key: 'interactables', label: 'Interakcje Areny', prefix: ID_PREFIXES.interactable, group: 'dream_combat', fileName: 'interactables.json' },
  { key: 'vendors', label: 'Handlarze NPC', prefix: ID_PREFIXES.vendor, group: 'dream_combat', fileName: 'vendors.json' },
  // 4. Księgarnia & Meta
  { key: 'shelves', label: 'Półki', prefix: ID_PREFIXES.shelf, group: 'bookshop', fileName: 'shelves.json' },
  { key: 'decorations', label: 'Dekoracje', prefix: ID_PREFIXES.decor, group: 'bookshop', fileName: 'decorations.json' },
  { key: 'upgrades', label: 'Meta-Ulepszenia', prefix: ID_PREFIXES.upgrade, group: 'bookshop', fileName: 'upgrades.json' },
  { key: 'customers', label: 'Klienci', prefix: ID_PREFIXES.customer, group: 'bookshop', fileName: 'customers.json' },
  { key: 'shopEvents', label: 'Wydarzenia Dnia', prefix: ID_PREFIXES.shopEvent, group: 'bookshop', fileName: 'shopEvents.json' },
] as const;

export const REGISTRY_META_BY_KEY: Readonly<Record<RegistryKey, RegistryMeta>> = Object.fromEntries(
  REGISTRY_META.map((m) => [m.key, m]),
) as Readonly<Record<RegistryKey, RegistryMeta>>;

export const PREFIX_TO_REGISTRY_KEY: Readonly<Record<string, RegistryKey>> = Object.fromEntries(
  REGISTRY_META.map((m) => [m.prefix, m.key]),
);

export type LibraryKey =
  | 'bookPresets'
  | 'enemyWeaponProfiles'
  | 'arenaPresets'
  | 'heroBuildPresets';

export interface LibraryMeta {
  readonly key: LibraryKey;
  readonly label: string;
  readonly fileName: string;
}

export const LIBRARY_META: readonly LibraryMeta[] = [
  { key: 'bookPresets', label: 'Presety Książek', fileName: 'libraries/bookPresets.json' },
  { key: 'enemyWeaponProfiles', label: 'Profile Broni Wrogów', fileName: 'libraries/enemyWeaponProfiles.json' },
  { key: 'arenaPresets', label: 'Presety Aren', fileName: 'libraries/arenaPresets.json' },
  { key: 'heroBuildPresets', label: 'Presety Buildów Bohatera', fileName: 'libraries/heroBuildPresets.json' },
] as const;

export type BalanceSectionId = BalanceSectionKey;

export interface BalanceSectionMeta {
  readonly id: BalanceSectionId;
  readonly label: string;
  readonly description: string;
}

export const BALANCE_SECTIONS_META: readonly BalanceSectionMeta[] = [
  { id: 'books', label: '1. Książki I–XX & Moc', description: 'Krzywe mocy/wartości książek, szablony tytułów oraz broszura ratunkowa.' },
  { id: 'dreamSynthesis', label: '2. Synteza & Punktacja Snu', description: 'Przeliczniki wyniku snu, progi poziomów oraz szanse rzadkich ksiąg.' },
  { id: 'hero', label: '3. Bohater & Progresja', description: 'Krzywa XP, punkty statystyk na poziom, generator kandydatów i wyliczenia pochodne.' },
  { id: 'combat', label: '4. Walka, Pancerz & LOS', description: 'Mitigacja pancerza, capy kryta i bloku, celność bazowa oraz kary osłon.' },
  { id: 'terrain', label: '5. Teren & Kafelki', description: 'Właściwości 7 typów kafelków (koszt ruchu, osłona, blokada LOS, obrażenia).' },
  { id: 'enemies', label: '6. Skalowanie Wrogów', description: 'Krzywe HP, obrażeń, XP i esencji zwykłych przeciwników na poziom trudności.' },
  { id: 'bosses', label: '7. Skalowanie Bossów', description: 'Krzywe HP, obrażeń, XP, esencji oraz mnożniki faz bossów.' },
  { id: 'arenaGen', label: '8. Generacja Aren', description: 'Wymiary aren wg typu węzła, budżety zagrożenia, gęstość przeszkód i patrole.' },
  { id: 'dreamMap', label: '9. Mapa Snu (DAG)', description: 'Liczba warstw, szerokości warstw pośrednich, szanse węzłów i rozkład biomów.' },
  { id: 'bookshopPricing', label: '10. Wycena Księgarni', description: 'Progi reputacji, mnożniki polityk cenowych, piękna i aur półek.' },
  { id: 'bookshopEconomy', label: '11. Symulacja Dnia & Zlecenia', description: 'Liczba odwiedzających, ewaluacja ofert klientów, start sklepu i zlecenia.' },
  { id: 'vendors', label: '12. Handlarze & Esencja', description: 'Kursy wymiany Esencji Snu, ceny leczenia oraz limity ofert.' },
] as const;

export interface ContentEntryJson {
  readonly id: string;
  readonly name: string;
  readonly tags?: readonly string[];
  readonly visual?: VisualSpec;
  readonly [key: string]: unknown;
}

export interface ContentManifestJson {
  readonly schemaVersion?: number;
  readonly id?: string;
  readonly packId?: string;
  readonly name: string;
  readonly version: string;
  readonly author?: string;
  readonly description?: string;
  readonly updatedAtIso?: string;
  readonly [key: string]: unknown;
}

export type RegistryCollectionMap = Record<RegistryKey, readonly ContentEntryJson[]>;
export type LibraryCollectionMap = Record<LibraryKey, readonly Record<string, unknown>[]>;

export interface ContentPackJson {
  readonly manifest: ContentManifestJson;
  readonly registries: RegistryCollectionMap;
  readonly libraries: LibraryCollectionMap;
}

export type GameBalanceConfig = Record<string, Record<string, unknown>>;

export interface ValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly code?: string;
  readonly message: string;
  readonly registry?: RegistryKey | 'balance' | 'libraries' | 'manifest';
  readonly entryId?: string;
  readonly path?: string;
}

export interface ValidationReport {
  readonly ok: boolean;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
}

export interface ReferenceEdge {
  readonly fromRegistry: RegistryKey | 'libraries';
  readonly fromId: string;
  readonly toRegistry: RegistryKey;
  readonly toId: string;
  readonly fieldPath: string;
}

export interface ReferenceGraph {
  readonly edges: readonly ReferenceEdge[];
  readonly outgoingByNode: Readonly<Record<string, readonly ReferenceEdge[]>>;
  readonly incomingByNode: Readonly<Record<string, readonly ReferenceEdge[]>>;
}

/**
 * Konwertuje edycyjną reprezentację Studio (`ContentPackJson`) do płaskiego formatu `ContentPack` używanego przez `blueprints/`.
 */
export function toCoreContentPack(pack: ContentPackJson): ContentPack {
  return {
    schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
    manifest: {
      id: pack.manifest.id ?? pack.manifest.packId ?? 'pack:core',
      name: pack.manifest.name,
      version: pack.manifest.version,
      ...(pack.manifest.author !== undefined ? { author: pack.manifest.author } : {}),
      ...(pack.manifest.description !== undefined
        ? { description: pack.manifest.description }
        : {}),
    },
    domains: pack.registries.domains as unknown as ContentPack['domains'],
    classes: pack.registries.classes as unknown as ContentPack['classes'],
    weapons: pack.registries.weapons as unknown as ContentPack['weapons'],
    armors: pack.registries.armors as unknown as ContentPack['armors'],
    shields: pack.registries.shields as unknown as ContentPack['shields'],
    items: pack.registries.items as unknown as ContentPack['items'],
    feats: pack.registries.feats as unknown as ContentPack['feats'],
    abilities: pack.registries.abilities as unknown as ContentPack['abilities'],
    statuses: pack.registries.statuses as unknown as ContentPack['statuses'],
    enemies: pack.registries.enemies as unknown as ContentPack['enemies'],
    aiBehaviors: pack.registries.aiBehaviors as unknown as ContentPack['aiBehaviors'],
    bosses: pack.registries.bosses as unknown as ContentPack['bosses'],
    interactables: pack.registries.interactables as unknown as ContentPack['interactables'],
    vendors: pack.registries.vendors as unknown as ContentPack['vendors'],
    shelves: pack.registries.shelves as unknown as ContentPack['shelves'],
    decorations: pack.registries.decorations as unknown as ContentPack['decorations'],
    upgrades: pack.registries.upgrades as unknown as ContentPack['upgrades'],
    customers: pack.registries.customers as unknown as ContentPack['customers'],
    shopEvents: pack.registries.shopEvents as unknown as ContentPack['shopEvents'],
    libraries: pack.libraries as unknown as ContentPack['libraries'],
  };
}

/**
 * Konwertuje płaską paczkę rdzenia (`ContentPack`) do edycyjnego formatu Studio (`ContentPackJson`).
 */
export function fromCoreContentPack(pack: ContentPack): ContentPackJson {
  return {
    manifest: {
      schemaVersion: pack.schemaVersion,
      id: pack.manifest.id,
      packId: pack.manifest.id.replace(/^pack:/, ''),
      name: pack.manifest.name,
      version: pack.manifest.version,
      ...(pack.manifest.author !== undefined ? { author: pack.manifest.author } : {}),
      ...(pack.manifest.description !== undefined
        ? { description: pack.manifest.description }
        : {}),
    },
    registries: {
      domains: pack.domains as unknown as readonly ContentEntryJson[],
      classes: pack.classes as unknown as readonly ContentEntryJson[],
      weapons: pack.weapons as unknown as readonly ContentEntryJson[],
      armors: pack.armors as unknown as readonly ContentEntryJson[],
      shields: pack.shields as unknown as readonly ContentEntryJson[],
      items: pack.items as unknown as readonly ContentEntryJson[],
      feats: pack.feats as unknown as readonly ContentEntryJson[],
      abilities: pack.abilities as unknown as readonly ContentEntryJson[],
      statuses: pack.statuses as unknown as readonly ContentEntryJson[],
      enemies: pack.enemies as unknown as readonly ContentEntryJson[],
      aiBehaviors: pack.aiBehaviors as unknown as readonly ContentEntryJson[],
      bosses: pack.bosses as unknown as readonly ContentEntryJson[],
      interactables: pack.interactables as unknown as readonly ContentEntryJson[],
      vendors: pack.vendors as unknown as readonly ContentEntryJson[],
      shelves: pack.shelves as unknown as readonly ContentEntryJson[],
      decorations: pack.decorations as unknown as readonly ContentEntryJson[],
      upgrades: pack.upgrades as unknown as readonly ContentEntryJson[],
      customers: pack.customers as unknown as readonly ContentEntryJson[],
      shopEvents: pack.shopEvents as unknown as readonly ContentEntryJson[],
    },
    libraries: pack.libraries as unknown as LibraryCollectionMap,
  };
}

/**
 * Tworzy pusty, poprawny strukturalnie szkielet paczki treści JSON.
 */
export function createDefaultContentPack(): ContentPackJson {
  const registries = {} as Record<RegistryKey, ContentEntryJson[]>;
  for (const meta of REGISTRY_META) {
    registries[meta.key] = [];
  }
  const libraries = {} as Record<LibraryKey, Record<string, unknown>[]>;
  for (const meta of LIBRARY_META) {
    libraries[meta.key] = [];
  }
  return {
    manifest: {
      schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
      id: 'pack:core',
      packId: 'core',
      name: 'GraBookReaders Core Pack',
      version: '0.1.0',
    },
    registries,
    libraries,
  };
}

/**
 * Tworzy głęboką kopię domyślnej konfiguracji 12 sekcji balansu z `src/game/core/balance/balanceConfig.ts`.
 */
export function createDefaultBalanceConfig(): GameBalanceConfig {
  const cloned = JSON.parse(JSON.stringify(DEFAULT_BALANCE_CONFIG)) as CoreGameBalanceConfig;
  return cloned as unknown as GameBalanceConfig;
}
