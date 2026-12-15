import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../core/balance/balanceConfig';
import { compileContentPack } from '../core/blueprints/compiler';
import {
  CONTENT_PACK_SCHEMA_VERSION,
  type AiBehaviorBlueprint,
  type ArenaPresetBlueprint,
  type ArmorBlueprint,
  type AbilityBlueprint,
  type BookPresetBlueprint,
  type BossBlueprint,
  type ContentPack,
  type ContentPackManifest,
  type CustomerArchetypeBlueprint,
  type DecorationBlueprint,
  type DomainBlueprint,
  type DreamItemBlueprint,
  type EnemyBlueprint,
  type EnemyWeaponProfileBlueprint,
  type FeatBlueprint,
  type HeroBuildPresetBlueprint,
  type HeroClassBlueprint,
  type InteractableBlueprint,
  type MetaUpgradeBlueprint,
  type ShelfBlueprint,
  type ShieldBlueprint,
  type ShopEventBlueprint,
  type StatusBlueprint,
  type VendorBlueprint,
  type WeaponBlueprint,
} from '../core/blueprints/contentPackTypes';
import type { GameRegistries } from '../core/registry/GameRegistries';
import { DEFAULT_CUSTOM_HANDLERS } from './customHandlers';
import rawAbilities from './data/abilities.json';
import rawAiBehaviors from './data/aiBehaviors.json';
import rawArmors from './data/armors.json';
import rawBalanceConfig from './data/balanceConfig.json';
import rawBosses from './data/bosses.json';
import rawClasses from './data/classes.json';
import rawCustomers from './data/customers.json';
import rawDecorations from './data/decorations.json';
import rawDomains from './data/domains.json';
import rawEnemies from './data/enemies.json';
import rawFeats from './data/feats.json';
import rawInteractables from './data/interactables.json';
import rawItems from './data/items.json';
import rawArenaPresets from './data/libraries/arenaPresets.json';
import rawBookPresets from './data/libraries/bookPresets.json';
import rawEnemyWeaponProfiles from './data/libraries/enemyWeaponProfiles.json';
import rawHeroBuildPresets from './data/libraries/heroBuildPresets.json';
import rawManifest from './data/manifest.json';
import rawShelves from './data/shelves.json';
import rawShields from './data/shields.json';
import rawShopEvents from './data/shopEvents.json';
import rawStatuses from './data/statuses.json';
import rawUpgrades from './data/upgrades.json';
import rawVendors from './data/vendors.json';
import rawWeapons from './data/weapons.json';

/**
 * Domyślna paczka deklaratywna ładowana z plików JSON (`src/game/content/data/**`).
 */
export const DEFAULT_CONTENT_PACK: ContentPack = {
  schemaVersion: CONTENT_PACK_SCHEMA_VERSION,
  manifest: rawManifest as unknown as ContentPackManifest,
  domains: rawDomains as unknown as readonly DomainBlueprint[],
  classes: rawClasses as unknown as readonly HeroClassBlueprint[],
  weapons: rawWeapons as unknown as readonly WeaponBlueprint[],
  armors: rawArmors as unknown as readonly ArmorBlueprint[],
  shields: rawShields as unknown as readonly ShieldBlueprint[],
  items: rawItems as unknown as readonly DreamItemBlueprint[],
  feats: rawFeats as unknown as readonly FeatBlueprint[],
  abilities: rawAbilities as unknown as readonly AbilityBlueprint[],
  statuses: rawStatuses as unknown as readonly StatusBlueprint[],
  enemies: rawEnemies as unknown as readonly EnemyBlueprint[],
  aiBehaviors: rawAiBehaviors as unknown as readonly AiBehaviorBlueprint[],
  bosses: rawBosses as unknown as readonly BossBlueprint[],
  interactables: rawInteractables as unknown as readonly InteractableBlueprint[],
  vendors: rawVendors as unknown as readonly VendorBlueprint[],
  shelves: rawShelves as unknown as readonly ShelfBlueprint[],
  decorations: rawDecorations as unknown as readonly DecorationBlueprint[],
  upgrades: rawUpgrades as unknown as readonly MetaUpgradeBlueprint[],
  customers: rawCustomers as unknown as readonly CustomerArchetypeBlueprint[],
  shopEvents: rawShopEvents as unknown as readonly ShopEventBlueprint[],
  libraries: {
    bookPresets: rawBookPresets as unknown as readonly BookPresetBlueprint[],
    enemyWeaponProfiles: rawEnemyWeaponProfiles as unknown as readonly EnemyWeaponProfileBlueprint[],
    arenaPresets: rawArenaPresets as unknown as readonly ArenaPresetBlueprint[],
    heroBuildPresets: rawHeroBuildPresets as unknown as readonly HeroBuildPresetBlueprint[],
  },
};

export const DEFAULT_BALANCE_CONFIG_FROM_JSON: GameBalanceConfig =
  (rawBalanceConfig as unknown as GameBalanceConfig) ?? DEFAULT_BALANCE_CONFIG;

export { DEFAULT_CUSTOM_HANDLERS };

/**
 * Bootstrapuje i zamraża komplet 19 rejestrów polimorficznych treści gry na bazie `DEFAULT_CONTENT_PACK` i `DEFAULT_CUSTOM_HANDLERS`.
 */
export function createGameRegistries(): GameRegistries {
  const compiled = compileContentPack(DEFAULT_CONTENT_PACK, {
    balance: DEFAULT_BALANCE_CONFIG_FROM_JSON,
    handlers: DEFAULT_CUSTOM_HANDLERS,
  });
  return compiled.registries;
}
