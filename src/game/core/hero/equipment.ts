import { DEFAULT_BALANCE_CONFIG, type HeroBalanceConfig } from '../balance/balanceConfig';
import type {
  HeroRegistries,
  ShieldDefinition,
  WeaponDefinition,
} from '../registry/definitions';
import type {
  AbilityApCost,
  AbilityId,
  ArmorInstance,
  HeroState,
  ShieldInstance,
  WeaponInstance,
  WeaponSlotIndex,
} from '../shared/types';
import {
  collectHeroHookProviders,
  hasHeroFlag,
  type BoundHookProvider,
} from './modifiers';

/**
 * Fallbackowa broń bez ekwipunku (gdy aktywny slot jest pusty).
 */
export const UNARMED_WEAPON_DEF: WeaponDefinition = {
  id: 'weapon:unarmed',
  name: 'Gołe pięści',
  description: 'Podstawowy cios wręcz bez uzbrojenia.',
  attackCategory: 'melee',
  damageType: 'physical',
  handedness: 'one_handed',
  apCost: 1,
  manaCost: 0,
  baseDamageMin: 2,
  baseDamageMax: 4,
  scaling: { strength: 0.5 },
  minRange: 1,
  maxRange: 1,
  requiresLineOfSight: false,
  bypassCoverCheck: true,
  rangeFalloffPerTile: 0,
  enhancementScaling: 0,
  tier: 1,
  minHeroLevel: 1,
  iconKey: 'weapon_unarmed',
  tags: ['melee', 'unarmed'],
};

export function getWeaponInSlot(hero: HeroState, slot: WeaponSlotIndex): WeaponInstance | null {
  return hero.loadout.weapons[slot];
}

export function getActiveWeapon(hero: HeroState): WeaponInstance | null {
  return hero.loadout.weapons[hero.loadout.activeWeaponSlot];
}

export function getWeaponDefinitionOrUnarmed(
  weapon: WeaponInstance | null,
  registries: HeroRegistries,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): WeaponDefinition {
  const resolveUnarmed = (): WeaponDefinition => {
    if (balance === DEFAULT_BALANCE_CONFIG.hero) {
      return UNARMED_WEAPON_DEF;
    }
    const eq = balance.statFormulas.equipment;
    return {
      ...UNARMED_WEAPON_DEF,
      apCost: eq.unarmedApCost,
      baseDamageMin: eq.unarmedBaseDamageMin,
      baseDamageMax: eq.unarmedBaseDamageMax,
      scaling: { strength: eq.unarmedStrengthScaling },
    };
  };

  if (!weapon) return resolveUnarmed();
  return registries.weapons.tryGet(weapon.weaponId) ?? resolveUnarmed();
}

/**
 * Sprawdza, czy tarcza jest aktywna (posiadana oraz aktywna broń nie jest 2H, chyba że flaga allowShieldWithTwoHanded).
 */
export function isShieldActive(
  hero: HeroState,
  registries: HeroRegistries,
  extraProviders?: readonly BoundHookProvider[],
): boolean {
  if (!hero.loadout.shield) return false;
  if (!registries.shields.tryGet(hero.loadout.shield.shieldId)) return false;

  const activeWeaponDef = getWeaponDefinitionOrUnarmed(getActiveWeapon(hero), registries);
  if (activeWeaponDef.handedness === 'one_handed') {
    return true;
  }

  // Zbieramy providery BEZ tarczy, aby uniknąć zależności kołowej
  const providersWithoutShield = collectHeroHookProviders(hero, registries, {
    extraProviders,
    includeShield: false,
  });
  return hasHeroFlag(providersWithoutShield, 'allowShieldWithTwoHanded');
}

export function getEffectiveBlockReduction(
  hero: HeroState,
  registries: HeroRegistries,
  extraProviders?: readonly BoundHookProvider[],
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): number {
  if (!hero.loadout.shield || !isShieldActive(hero, registries, extraProviders)) {
    return 0;
  }
  const shieldDef = registries.shields.tryGet(hero.loadout.shield.shieldId);
  if (!shieldDef) return 0;
  const clampRange = balance.statFormulas.derivedClamps.blockDamageReduction;
  return Math.max(clampRange.min, Math.min(clampRange.max, shieldDef.blockDamageReduction));
}

export interface RaiseShieldBonusResult {
  readonly hasActiveShield: boolean;
  readonly bonusArmor: number;
  readonly bonusBlockChance: number;
  readonly shieldDef?: ShieldDefinition;
}

/**
 * Zwraca bonusy akcji "Obrona / Podnieś Tarczę" (1 AP) — spójnie z K-12.
 */
export function getRaiseShieldBonus(
  hero: HeroState,
  registries: HeroRegistries,
  currentArmorRating: number,
  extraProviders?: readonly BoundHookProvider[],
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): RaiseShieldBonusResult {
  if (hero.loadout.shield && isShieldActive(hero, registries, extraProviders)) {
    const shieldDef = registries.shields.get(hero.loadout.shield.shieldId);
    return {
      hasActiveShield: true,
      bonusArmor: shieldDef.raiseShieldBonusArmor,
      bonusBlockChance: shieldDef.raiseShieldBonusBlock,
      shieldDef,
    };
  }
  const eq = balance.statFormulas.equipment;
  return {
    hasActiveShield: false,
    bonusArmor: Math.max(
      eq.defendNoShieldMinArmorBonus,
      Math.floor(currentArmorRating * eq.defendNoShieldArmorRatio),
    ),
    bonusBlockChance: 0,
  };
}

/**
 * Pierwsze przełączenie broni w turze = 0 AP, kolejne = 1 AP (lub zawsze 0 AP z flagą freeWeaponSwitch).
 */
export function getSwitchWeaponApCost(
  hero: HeroState,
  targetSlot: WeaponSlotIndex,
  weaponSwitchedThisTurn: boolean,
  registries: HeroRegistries,
  extraProviders?: readonly BoundHookProvider[],
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): AbilityApCost {
  if (hero.loadout.activeWeaponSlot === targetSlot) {
    return 0;
  }
  const eq = balance.statFormulas.equipment;
  if (!weaponSwitchedThisTurn) {
    return eq.firstWeaponSwitchApCost;
  }
  const providers = collectHeroHookProviders(hero, registries, {
    extraProviders,
    includeShield: isShieldActive(hero, registries, extraProviders),
  });
  return hasHeroFlag(providers, 'freeWeaponSwitch') ? 0 : eq.subsequentWeaponSwitchApCost;
}

export function getEffectiveWeaponApCost(
  hero: HeroState,
  weapon: WeaponInstance | null,
  weaponDef: WeaponDefinition,
  registries: HeroRegistries,
  extraProviders?: readonly BoundHookProvider[],
): AbilityApCost {
  if (!weapon) return weaponDef.apCost;
  const providers = collectHeroHookProviders(hero, registries, {
    attackingWeapon: weapon,
    extraProviders,
    includeShield: isShieldActive(hero, registries, extraProviders),
  });

  let cost: AbilityApCost = weaponDef.apCost;
  for (const bound of providers) {
    if (bound.provider.modifyWeaponApCost && (cost === 1 || cost === 2)) {
      cost = bound.provider.modifyWeaponApCost(
        { hero, weapon, weaponDef, registries },
        cost,
      );
    }
  }
  return cost;
}

export function switchActiveWeapon(hero: HeroState, slot: WeaponSlotIndex): HeroState {
  if (hero.loadout.activeWeaponSlot === slot) {
    return hero;
  }
  return {
    ...hero,
    loadout: {
      ...hero.loadout,
      activeWeaponSlot: slot,
    },
  };
}

export function equipWeapon(
  hero: HeroState,
  slot: WeaponSlotIndex,
  weapon: WeaponInstance | null,
): HeroState {
  const nextWeapons: [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null] = [
    hero.loadout.weapons[0],
    hero.loadout.weapons[1],
    hero.loadout.weapons[2],
  ];
  nextWeapons[slot] = weapon;
  return {
    ...hero,
    loadout: {
      ...hero.loadout,
      weapons: nextWeapons,
    },
  };
}

export function equipArmor(hero: HeroState, armor: ArmorInstance | null): HeroState {
  return {
    ...hero,
    loadout: {
      ...hero.loadout,
      armor,
    },
  };
}

export function equipShield(hero: HeroState, shield: ShieldInstance | null): HeroState {
  return {
    ...hero,
    loadout: {
      ...hero.loadout,
      shield,
    },
  };
}

export function enhanceWeapon(
  hero: HeroState,
  slot: WeaponSlotIndex,
  delta = 1,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): HeroState {
  const current = hero.loadout.weapons[slot];
  if (!current) return hero;
  return equipWeapon(hero, slot, {
    ...current,
    enhancementLevel: Math.max(
      0,
      Math.min(balance.progression.maxEnhancementLevel, current.enhancementLevel + delta),
    ),
  });
}

export function enhanceArmor(
  hero: HeroState,
  delta = 1,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): HeroState {
  if (!hero.loadout.armor) return hero;
  return equipArmor(hero, {
    ...hero.loadout.armor,
    enhancementLevel: Math.max(
      0,
      Math.min(balance.progression.maxEnhancementLevel, hero.loadout.armor.enhancementLevel + delta),
    ),
  });
}

export function enhanceShield(
  hero: HeroState,
  delta = 1,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): HeroState {
  if (!hero.loadout.shield) return hero;
  return equipShield(hero, {
    ...hero.loadout.shield,
    enhancementLevel: Math.max(
      0,
      Math.min(balance.progression.maxEnhancementLevel, hero.loadout.shield.enhancementLevel + delta),
    ),
  });
}

export function getGrantedWeaponAbilityIds(
  hero: HeroState,
  registries: HeroRegistries,
): AbilityId[] {
  const ids = new Set<AbilityId>();
  for (let slot = 0; slot < hero.loadout.weapons.length; slot += 1) {
    const weapon = hero.loadout.weapons[slot];
    if (!weapon) continue;
    const def = registries.weapons.tryGet(weapon.weaponId);
    if (!def?.grantedAbilityId) continue;
    const isActive = slot === hero.loadout.activeWeaponSlot;
    if (isActive || def.passiveScope === 'equipped_any_slot') {
      ids.add(def.grantedAbilityId);
    }
  }
  return [...ids];
}
