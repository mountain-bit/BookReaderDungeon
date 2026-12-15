import type {
  AfterHitHookContext,
  AttackDraft,
  AttackHookContext,
  CombatEffect,
  CombatHookProvider,
  DamageDraft,
  DamageHookContext,
  DerivedStatKey,
  HeroRegistries,
  IncomingDamageDraft,
  InteractHookContext,
  KillHookContext,
  ProviderFlags,
  StatModifier,
  TakeDamageHookContext,
  TurnHookContext,
  WeaponSwitchHookContext,
} from '../registry/definitions';
import type {
  DamageType,
  DomainId,
  HeroState,
  StatKey,
  WeaponInstance,
} from '../shared/types';

export interface BoundHookProvider {
  readonly sourceId: string;
  readonly priority: number;
  readonly provider: CombatHookProvider;
  readonly sourceMeta?: {
    readonly stacks?: number;
    readonly remainingTurns?: number;
  };
}

export interface CollectProvidersOptions {
  readonly attackingWeapon?: WeaponInstance | null;
  readonly extraProviders?: readonly BoundHookProvider[];
  readonly includeShield?: boolean;
}

/**
 * Konwertuje aktywne progi domen (DomainUnlockTier z hero.domainLevels) w providerów StatModifier.
 */
export function collectDomainTierProviders(
  hero: HeroState,
  registries: HeroRegistries,
): BoundHookProvider[] {
  const providers: BoundHookProvider[] = [];
  const entries: Array<readonly [DomainId, number]> = [];
  for (const [rawId, lvl] of Object.entries(hero.domainLevels)) {
    if (lvl !== undefined && lvl > 0) {
      entries.push([rawId as DomainId, lvl]);
    }
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));

  for (const [domainId, domainLevel] of entries) {
    const domainDef = registries.domains.tryGet(domainId);
    if (!domainDef) continue;

    for (const tier of domainDef.unlockTiers) {
      if (domainLevel < tier.minLevel) continue;
      const modifiers: StatModifier[] = [];
      const sourceId = `${domainId}:tier:${tier.minLevel}`;

      if (tier.flatStatBonuses) {
        for (const [statKey, val] of Object.entries(tier.flatStatBonuses)) {
          if (val !== undefined && val !== 0) {
            modifiers.push({
              sourceId,
              target: statKey as StatKey,
              op: 'flat',
              value: val,
              priority: -10,
            });
          }
        }
      }

      if (tier.derivedBonuses) {
        for (const [derivedKey, val] of Object.entries(tier.derivedBonuses)) {
          if (val !== undefined && val !== 0) {
            modifiers.push({
              sourceId,
              target: derivedKey as DerivedStatKey,
              op: 'flat',
              value: val,
              priority: -10,
            });
          }
        }
      }

      if (modifiers.length > 0) {
        providers.push({
          sourceId,
          priority: -10,
          provider: { staticModifiers: modifiers },
        });
      }
    }
  }

  return providers;
}

/**
 * Zbiera wszystkich aktywnych providerów hooków bohatera w deterministycznej kolejności:
 * klasa -> progi domen -> extraProviders -> zbroja -> (opcjonalnie tarcza) -> bronie -> featy -> statusy.
 */
export function collectHeroHookProviders(
  hero: HeroState,
  registries: HeroRegistries,
  opts: CollectProvidersOptions = {},
): BoundHookProvider[] {
  const result: BoundHookProvider[] = [];

  // 1. Klasa
  const classDef = registries.classes.tryGet(hero.classId);
  if (classDef) {
    result.push({ sourceId: classDef.id, priority: 0, provider: classDef });
  }

  // 2. Progi domen książek
  result.push(...collectDomainTierProviders(hero, registries));

  // 3. Dodatkowe providery (sortowane deterministycznie)
  if (opts.extraProviders && opts.extraProviders.length > 0) {
    const sortedExtra = [...opts.extraProviders].sort(
      (a, b) => a.priority - b.priority || a.sourceId.localeCompare(b.sourceId),
    );
    result.push(...sortedExtra);
  }

  // 4. Zbroja
  if (hero.loadout.armor) {
    const armorDef = registries.armors.tryGet(hero.loadout.armor.armorId);
    if (armorDef) {
      result.push({ sourceId: armorDef.id, priority: 10, provider: armorDef });
    }
  }

  // 5. Tarcza (włączana dopiero po weryfikacji isShieldActive albo domyślnie gdy includeShield !== false)
  if (opts.includeShield !== false && hero.loadout.shield) {
    const shieldDef = registries.shields.tryGet(hero.loadout.shield.shieldId);
    if (shieldDef) {
      result.push({ sourceId: shieldDef.id, priority: 15, provider: shieldDef });
    }
  }

  // 6. Bronie (aktywna + passiveScope: 'equipped_any_slot' + ewentualnie attackingWeapon)
  const includedWeaponInstanceIds = new Set<string>();
  const activeWeapon = hero.loadout.weapons[hero.loadout.activeWeaponSlot];
  if (activeWeapon) {
    const wDef = registries.weapons.tryGet(activeWeapon.weaponId);
    if (wDef) {
      result.push({ sourceId: wDef.id, priority: 20, provider: wDef });
      includedWeaponInstanceIds.add(activeWeapon.instanceId);
    }
  }

  for (let slot = 0; slot < hero.loadout.weapons.length; slot += 1) {
    const weapon = hero.loadout.weapons[slot];
    if (!weapon || includedWeaponInstanceIds.has(weapon.instanceId)) continue;
    const wDef = registries.weapons.tryGet(weapon.weaponId);
    if (wDef && wDef.passiveScope === 'equipped_any_slot') {
      result.push({ sourceId: `${wDef.id}:slot:${slot}`, priority: 22, provider: wDef });
      includedWeaponInstanceIds.add(weapon.instanceId);
    }
  }

  if (opts.attackingWeapon && !includedWeaponInstanceIds.has(opts.attackingWeapon.instanceId)) {
    const atkDef = registries.weapons.tryGet(opts.attackingWeapon.weaponId);
    if (atkDef) {
      result.push({ sourceId: `${atkDef.id}:attacking`, priority: 24, provider: atkDef });
      includedWeaponInstanceIds.add(opts.attackingWeapon.instanceId);
    }
  }

  // 7. Featy
  for (const featId of hero.featIds) {
    const featDef = registries.feats.tryGet(featId);
    if (featDef) {
      result.push({ sourceId: featDef.id, priority: 30, provider: featDef });
    }
  }

  // 8. Statusy
  for (const statusInst of hero.statuses) {
    const statusDef = registries.statuses.tryGet(statusInst.statusId);
    if (statusDef) {
      result.push({
        sourceId: statusDef.id,
        priority: 40,
        provider: statusDef,
        sourceMeta: {
          stacks: statusInst.stacks,
          remainingTurns: statusInst.remainingTurns,
        },
      });
    }
  }

  return result;
}

export function hasHeroFlag(
  providers: readonly BoundHookProvider[],
  flag: keyof ProviderFlags,
): boolean {
  for (const bound of providers) {
    if (bound.provider.flags?.[flag] === true) {
      return true;
    }
  }
  return false;
}

export function createDefaultAttackDraft(overrides: Partial<AttackDraft> = {}): AttackDraft {
  return {
    bonusAccuracy: 0,
    bonusCritChance: 0,
    bonusCritMultiplier: 0,
    ignoreArmorFlat: 0,
    ignoreArmorRatio: 0,
    unavoidable: false,
    unblockable: false,
    ignoresHalfCover: false,
    ignoresUnitCover: false,
    coverPenaltyMultiplier: 1.0,
    optimalRangeBonus: 0,
    bypassCoverCheck: false,
    ...overrides,
  };
}

export function createDefaultDamageDraft(
  damageType: DamageType,
  overrides: Partial<DamageDraft> = {},
): DamageDraft {
  return {
    flatBonus: 0,
    multiplier: 1.0,
    armorPenetrationFlat: 0,
    armorPenetrationRatio: 0,
    damageType,
    lifestealRatio: 0,
    ...overrides,
  };
}

export function createDefaultIncomingDamageDraft(
  overrides: Partial<IncomingDamageDraft> = {},
): IncomingDamageDraft {
  return {
    flatReduction: 0,
    multiplier: 1.0,
    damageAbsorbedByMana: 0,
    wasBlocked: false,
    blockDamageReduction: 0,
    ...overrides,
  };
}

export function runTurnStartHooks(
  providers: readonly BoundHookProvider[],
  ctx: TurnHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onTurnStart) {
      effects.push(
        ...bound.provider.onTurnStart({
          ...ctx,
          sourceMeta: bound.sourceMeta,
        }),
      );
    }
  }
  return effects;
}

export function runTurnEndHooks(
  providers: readonly BoundHookProvider[],
  ctx: TurnHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onTurnEnd) {
      effects.push(
        ...bound.provider.onTurnEnd({
          ...ctx,
          sourceMeta: bound.sourceMeta,
        }),
      );
    }
  }
  return effects;
}

export function runBeforeAttackHooks(
  providers: readonly BoundHookProvider[],
  ctx: AttackHookContext,
  draft: AttackDraft,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onBeforeAttack) {
      effects.push(...bound.provider.onBeforeAttack(ctx, draft));
    }
  }
  return effects;
}

export function runCalculateDamageHooks(
  providers: readonly BoundHookProvider[],
  ctx: DamageHookContext,
  draft: DamageDraft,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onCalculateDamage) {
      effects.push(...bound.provider.onCalculateDamage(ctx, draft));
    }
  }
  return effects;
}

export function runAfterHitHooks(
  providers: readonly BoundHookProvider[],
  ctx: AfterHitHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onAfterHit) {
      effects.push(...bound.provider.onAfterHit(ctx));
    }
  }
  return effects;
}

export function runTakeDamageHooks(
  providers: readonly BoundHookProvider[],
  ctx: TakeDamageHookContext,
  draft: IncomingDamageDraft,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onTakeDamage) {
      effects.push(...bound.provider.onTakeDamage(ctx, draft));
    }
  }
  return effects;
}

export function runKillHooks(
  providers: readonly BoundHookProvider[],
  ctx: KillHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onKill) {
      effects.push(...bound.provider.onKill(ctx));
    }
  }
  return effects;
}

export function runWeaponSwitchHooks(
  providers: readonly BoundHookProvider[],
  ctx: WeaponSwitchHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onWeaponSwitch) {
      effects.push(...bound.provider.onWeaponSwitch(ctx));
    }
  }
  return effects;
}

export function runInteractHooks(
  providers: readonly BoundHookProvider[],
  ctx: InteractHookContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const bound of providers) {
    if (bound.provider.onInteract) {
      effects.push(...bound.provider.onInteract(ctx));
    }
  }
  return effects;
}
