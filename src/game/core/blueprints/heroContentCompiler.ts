import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import type {
  AbilityDefinition,
  AbilityExecutionContext,
  AbilityExecutionResult,
  ArmorDefinition,
  CombatActorSnapshot,
  CombatEffect,
  DreamItemDefinition,
  FeatDefinition,
  GameRegistries,
  HeroClassDefinition,
  ShieldDefinition,
  StatusDefinition,
  StatusTickContext,
  WeaponDefinition,
} from '../registry/definitions';
import type { DomainId, EntityInstanceId, StatKey } from '../shared/types';
import {
  createEmptyContentPack,
  type AbilityBlueprint,
  type ArmorBlueprint,
  type ContentPack,
  type DreamItemBlueprint,
  type FeatBlueprint,
  type HeroClassBlueprint,
  type ShieldBlueprint,
  type StatusBlueprint,
  type WeaponBlueprint,
} from './contentPackTypes';
import type { BlueprintCompilerMap, BlueprintEntryCompiler } from './compiler';
import { EMPTY_CUSTOM_HANDLERS, type CustomHandlerCatalog } from './customHandlers';
import {
  compileCombatHookProvider,
  type CombatHookBlueprint,
  type EffectTargetSelector,
  type EffectTemplate,
} from './dsl/combatHooks';
import { evaluateFormula, type FormulaEvalScope } from './dsl/formula';
import {
  extractCombatHookReferences,
  extractConditionReferences,
  extractEffectTemplateReferences,
  type ExtractedRef,
} from './referenceExtractor';
import type { RegistryKey, ValidationIssue } from './validationTypes';

const EMPTY_PACK: ContentPack = createEmptyContentPack();

function hasRegistryEntry(regs: GameRegistries, key: RegistryKey, id: string): boolean {
  switch (key) {
    case 'domains':
      return regs.domains.has(id);
    case 'classes':
      return regs.classes.has(id);
    case 'weapons':
      return regs.weapons.has(id);
    case 'armors':
      return regs.armors.has(id);
    case 'shields':
      return regs.shields.has(id);
    case 'items':
      return regs.items.has(id);
    case 'feats':
      return regs.feats.has(id);
    case 'abilities':
      return regs.abilities.has(id);
    case 'statuses':
      return regs.statuses.has(id);
    case 'enemies':
      return regs.enemies.has(id);
    case 'aiBehaviors':
      return regs.aiBehaviors.has(id);
    case 'bosses':
      return regs.bosses.has(id);
    case 'interactables':
      return regs.interactables.has(id);
    case 'vendors':
      return regs.vendors.has(id);
    case 'shelves':
      return regs.shelves.has(id);
    case 'decorations':
      return regs.decorations.has(id);
    case 'upgrades':
      return regs.upgrades.has(id);
    case 'customers':
      return regs.customers.has(id);
    case 'shopEvents':
      return regs.shopEvents.has(id);
  }
}

function validateExtractedRefs(
  regs: GameRegistries,
  refs: readonly ExtractedRef[],
  errs: string[],
  skipKeys?: ReadonlySet<string>,
): void {
  const seen = new Set<string>();
  for (const ref of refs) {
    const dedupKey = `${ref.toRegistry}:${ref.toId}`;
    if (seen.has(dedupKey) || skipKeys?.has(dedupKey)) {
      continue;
    }
    seen.add(dedupKey);
    if (!hasRegistryEntry(regs, ref.toRegistry, ref.toId)) {
      errs.push(`Brak odniesienia ${ref.toId} w rejestrze ${ref.toRegistry} (${ref.fieldPath})`);
    }
  }
}

function warnIfMissingHookHandler(
  registryKey: RegistryKey,
  ownerId: string,
  hooks: CombatHookBlueprint | undefined,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): void {
  const customId = hooks?.customHandlerId;
  if (customId && !handlers.hooks?.[customId]) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_CUSTOM_HANDLER',
      message: `[${registryKey}:${ownerId}] Nie znaleziono handlera hooków "${customId}".`,
      registryKey,
      sourceId: ownerId,
      path: 'hooks.customHandlerId',
    });
  }
}

function resolveAbilitySnapshot(
  selector: EffectTargetSelector,
  scope: FormulaEvalScope,
): CombatActorSnapshot | undefined {
  switch (selector) {
    case 'self':
      return scope.self ?? scope.caster ?? scope.actor ?? scope.hero;
    case 'actor':
      return scope.actor ?? scope.caster ?? scope.self;
    case 'attacker':
      return scope.attacker ?? scope.caster;
    case 'target':
      return scope.target;
    case 'defender':
      return scope.defender ?? scope.target;
    case 'hero':
      return scope.hero;
    case 'caster':
      return scope.caster ?? scope.self;
    case 'killer':
      return scope.killer;
    case 'victim':
      return scope.victim;
  }
}

function resolveAbilityEntityId(
  selector: EffectTargetSelector,
  scope: FormulaEvalScope,
): EntityInstanceId | undefined {
  return resolveAbilitySnapshot(selector, scope)?.entityId;
}

function isTargetScopedEffect(tpl: EffectTemplate): boolean {
  if (tpl.type === 'log_message' || tpl.type === 'bonus_harvest_yield') {
    return false;
  }
  return tpl.target === 'target' || tpl.target === 'defender';
}

function resolveAbilityEffectTemplate(
  ownerId: string,
  tpl: EffectTemplate,
  scope: FormulaEvalScope,
  casterEntityId: EntityInstanceId,
): CombatEffect | null {
  switch (tpl.type) {
    case 'deal_damage': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'deal_damage',
        targetEntityId,
        amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
        damageType: tpl.damageType,
        sourceId: tpl.sourceIdOverride ?? ownerId,
        ...(tpl.ignoreArmor !== undefined ? { ignoreArmor: tpl.ignoreArmor } : {}),
      };
    }
    case 'heal_hp': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'heal_hp',
        targetEntityId,
        amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    }
    case 'restore_mana': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'restore_mana',
        targetEntityId,
        amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    }
    case 'spend_mana': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'spend_mana',
        targetEntityId,
        amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    }
    case 'grant_ap': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'grant_ap',
        targetEntityId,
        amount: Math.round(evaluateFormula(tpl.amount, scope)),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    }
    case 'grant_mp': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'grant_mp',
        targetEntityId,
        amount: Math.round(evaluateFormula(tpl.amount, scope)),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    }
    case 'apply_status': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      const durationTurns = Math.max(1, Math.round(evaluateFormula(tpl.durationTurns, scope)));
      const stacks =
        tpl.stacks !== undefined ? Math.max(1, Math.round(evaluateFormula(tpl.stacks, scope))) : 1;
      const sourceEntityId = tpl.sourceTarget
        ? resolveAbilityEntityId(tpl.sourceTarget, scope)
        : casterEntityId;
      return {
        type: 'apply_status',
        targetEntityId,
        statusId: tpl.statusId,
        durationTurns,
        stacks,
        ...(sourceEntityId !== undefined ? { sourceEntityId } : {}),
      };
    }
    case 'remove_status': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      const stacksToRemove =
        tpl.stacksToRemove !== undefined
          ? Math.max(1, Math.round(evaluateFormula(tpl.stacksToRemove, scope)))
          : undefined;
      return {
        type: 'remove_status',
        targetEntityId,
        statusId: tpl.statusId,
        ...(stacksToRemove !== undefined ? { stacksToRemove } : {}),
      };
    }
    case 'dispel_statuses': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'dispel_statuses',
        targetEntityId,
        polarity: tpl.polarity,
        maxCount: Math.max(0, Math.round(evaluateFormula(tpl.maxCount, scope))),
      };
    }
    case 'push_entity': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      const fromSnap = resolveAbilitySnapshot(tpl.fromTarget, scope);
      if (!targetEntityId || !fromSnap) return null;
      const collisionDamage =
        tpl.collisionDamage !== undefined
          ? Math.max(0, Math.round(evaluateFormula(tpl.collisionDamage, scope)))
          : undefined;
      return {
        type: 'push_entity',
        targetEntityId,
        fromPos: fromSnap.pos,
        distance: Math.max(0, Math.round(evaluateFormula(tpl.distance, scope))),
        ...(collisionDamage !== undefined ? { collisionDamage } : {}),
      };
    }
    case 'modify_cooldown': {
      const targetEntityId = resolveAbilityEntityId(tpl.target, scope);
      if (!targetEntityId) return null;
      return {
        type: 'modify_cooldown',
        targetEntityId,
        abilityId: tpl.abilityId,
        deltaTurns: Math.round(evaluateFormula(tpl.deltaTurns, scope)),
      };
    }
    case 'bonus_harvest_yield':
      return {
        type: 'bonus_harvest_yield',
        bonusQuantity: Math.round(evaluateFormula(tpl.bonusQuantity, scope)),
        ...(tpl.domainBonusPoints !== undefined
          ? { domainBonusPoints: { ...tpl.domainBonusPoints } }
          : {}),
        sourceId: tpl.sourceIdOverride ?? ownerId,
      };
    case 'log_message':
      return {
        type: 'log_message',
        text: tpl.text,
        category: tpl.category,
      };
  }
}

/**
 * Kompiluje deklaratywny blueprint klasy bohatera (`HeroClassBlueprint`) do `HeroClassDefinition`.
 */
export function compileHeroClassBlueprint(
  bp: HeroClassBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): HeroClassDefinition {
  warnIfMissingHookHandler('classes', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    iconKey: bp.iconKey,
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    startingStats: { ...bp.startingStats },
    statGrowthWeights: { ...bp.statGrowthWeights },
    affinityDomains: [...bp.affinityDomains],
    preferredWeaponTags: [...bp.preferredWeaponTags],
    preferredArmorWeights: [...bp.preferredArmorWeights],
    prefersShield: bp.prefersShield,
    startingAbilityIds: [...bp.startingAbilityIds],
    abilityMilestones: bp.abilityMilestones.map((ms) => ({ ...ms })),
    classFeatPoolIds: [...bp.classFeatPoolIds],
    passiveName: bp.passiveName,
    passiveDescription: bp.passiveDescription,
    ...compiledHooks,
    validateReferences(regs) {
      const errs: string[] = [];
      for (const domId of this.affinityDomains) {
        if (!regs.domains.has(domId)) errs.push(`Brak domeny ${domId}`);
      }
      for (const abId of this.startingAbilityIds) {
        if (!regs.abilities.has(abId)) errs.push(`Brak zdolności ${abId}`);
      }
      for (const ms of this.abilityMilestones) {
        if (!regs.abilities.has(ms.abilityId)) errs.push(`Brak zdolności ${ms.abilityId}`);
      }
      for (const fId of this.classFeatPoolIds) {
        if (!regs.feats.has(fId)) errs.push(`Brak featu ${fId}`);
      }
      validateExtractedRefs(regs, hookRefs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint broni (`WeaponBlueprint`) do `WeaponDefinition`.
 */
export function compileWeaponBlueprint(
  bp: WeaponBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): WeaponDefinition {
  warnIfMissingHookHandler('weapons', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);

  const scalingCopy: Partial<Record<StatKey, number>> = { ...bp.scaling };

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    attackCategory: bp.attackCategory,
    damageType: bp.damageType,
    handedness: bp.handedness,
    apCost: bp.apCost,
    manaCost: bp.manaCost,
    baseDamageMin: bp.baseDamageMin,
    baseDamageMax: bp.baseDamageMax,
    scaling: scalingCopy,
    minRange: bp.minRange,
    maxRange: bp.maxRange,
    requiresLineOfSight: bp.requiresLineOfSight,
    ...(bp.baseAccuracy !== undefined ? { baseAccuracy: bp.baseAccuracy } : {}),
    ...(bp.optimalRange !== undefined ? { optimalRange: bp.optimalRange } : {}),
    ...(bp.rangeFalloffPerTile !== undefined ? { rangeFalloffPerTile: bp.rangeFalloffPerTile } : {}),
    ...(bp.ignoresHalfCover !== undefined ? { ignoresHalfCover: bp.ignoresHalfCover } : {}),
    ...(bp.ignoresUnitCover !== undefined ? { ignoresUnitCover: bp.ignoresUnitCover } : {}),
    ...(bp.bypassCoverCheck !== undefined ? { bypassCoverCheck: bp.bypassCoverCheck } : {}),
    ...(bp.armorPenetrationRatio !== undefined ? { armorPenetrationRatio: bp.armorPenetrationRatio } : {}),
    ...(bp.critChanceBonus !== undefined ? { critChanceBonus: bp.critChanceBonus } : {}),
    ...(bp.critMultiplierBonus !== undefined ? { critMultiplierBonus: bp.critMultiplierBonus } : {}),
    enhancementScaling: bp.enhancementScaling,
    ...(bp.passiveScope !== undefined ? { passiveScope: bp.passiveScope } : {}),
    ...(bp.grantedAbilityId !== undefined ? { grantedAbilityId: bp.grantedAbilityId } : {}),
    ...(bp.domainId !== undefined ? { domainId: bp.domainId } : {}),
    tier: bp.tier,
    minHeroLevel: bp.minHeroLevel,
    iconKey: bp.iconKey,
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...compiledHooks,
    validateReferences(regs) {
      const errs: string[] = [];
      const skip = new Set<string>();
      if (this.domainId) {
        skip.add(`domains:${this.domainId}`);
        if (!regs.domains.has(this.domainId)) errs.push(`Brak domeny ${this.domainId}`);
      }
      if (this.grantedAbilityId) {
        skip.add(`abilities:${this.grantedAbilityId}`);
        if (!regs.abilities.has(this.grantedAbilityId)) {
          errs.push(`Brak zdolności ${this.grantedAbilityId}`);
        }
      }
      validateExtractedRefs(regs, hookRefs, errs, skip);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint pancerza (`ArmorBlueprint`) do `ArmorDefinition`.
 */
export function compileArmorBlueprint(
  bp: ArmorBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): ArmorDefinition {
  warnIfMissingHookHandler('armors', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    weightClass: bp.weightClass,
    armorRating: bp.armorRating,
    armorPerEnhancement: bp.armorPerEnhancement,
    maxHpBonus: bp.maxHpBonus,
    maxManaBonus: bp.maxManaBonus,
    movementPenalty: bp.movementPenalty,
    evasionModifier: bp.evasionModifier,
    ...(bp.domainId !== undefined ? { domainId: bp.domainId } : {}),
    tier: bp.tier,
    minHeroLevel: bp.minHeroLevel,
    iconKey: bp.iconKey,
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...compiledHooks,
    validateReferences(regs) {
      const errs: string[] = [];
      const skip = new Set<string>();
      if (this.domainId) {
        skip.add(`domains:${this.domainId}`);
        if (!regs.domains.has(this.domainId)) errs.push(`Brak domeny ${this.domainId}`);
      }
      validateExtractedRefs(regs, hookRefs, errs, skip);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint tarczy (`ShieldBlueprint`) wraz z opcjonalnym `onRaiseShield`.
 */
export function compileShieldBlueprint(
  bp: ShieldBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): ShieldDefinition {
  warnIfMissingHookHandler('shields', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);
  const raiseRefs: ExtractedRef[] = [];

  let onRaiseShield: ShieldDefinition['onRaiseShield'];
  if (bp.onRaiseShield && bp.onRaiseShield.length > 0) {
    const compiledRaise = compileCombatHookProvider(
      bp.id,
      { onTurnStart: bp.onRaiseShield },
      handlers,
    );
    if (compiledRaise.onTurnStart) {
      onRaiseShield = compiledRaise.onTurnStart;
    }
    for (let i = 0; i < bp.onRaiseShield.length; i += 1) {
      const r = bp.onRaiseShield[i];
      if (!r) continue;
      raiseRefs.push(...extractConditionReferences(r.when, `onRaiseShield[${i}].when`));
      raiseRefs.push(...extractEffectTemplateReferences(r.effects, `onRaiseShield[${i}].effects`));
    }
  }

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    armorRating: bp.armorRating,
    armorPerEnhancement: bp.armorPerEnhancement,
    blockChance: bp.blockChance,
    blockChancePerEnhancement: bp.blockChancePerEnhancement,
    blockDamageReduction: bp.blockDamageReduction,
    raiseShieldBonusBlock: bp.raiseShieldBonusBlock,
    raiseShieldBonusArmor: bp.raiseShieldBonusArmor,
    ...(bp.domainId !== undefined ? { domainId: bp.domainId } : {}),
    tier: bp.tier,
    minHeroLevel: bp.minHeroLevel,
    iconKey: bp.iconKey,
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...compiledHooks,
    ...(onRaiseShield ? { onRaiseShield } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      const skip = new Set<string>();
      if (this.domainId) {
        skip.add(`domains:${this.domainId}`);
        if (!regs.domains.has(this.domainId)) errs.push(`Brak domeny ${this.domainId}`);
      }
      validateExtractedRefs(regs, [...hookRefs, ...raiseRefs], errs, skip);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint surowca/przedmiotu snu (`DreamItemBlueprint`).
 */
export function compileDreamItemBlueprint(
  bp: DreamItemBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  _handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  _issues: ValidationIssue[] = [],
): DreamItemDefinition {
  const affinityCopy: Partial<Record<DomainId, number>> = { ...bp.domainAffinity };
  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    iconKey: bp.iconKey,
    category: bp.category,
    rarity: bp.rarity,
    dreamScoreValue: bp.dreamScoreValue,
    domainAffinity: affinityCopy,
    tradeValue: bp.tradeValue,
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      for (const domId of Object.keys(this.domainAffinity)) {
        if (!regs.domains.has(domId)) {
          errs.push(`Brak domeny ${domId}`);
        }
      }
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint featu (`FeatBlueprint`) wraz z opcjonalnym `customRequirement`.
 */
export function compileFeatBlueprint(
  bp: FeatBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): FeatDefinition {
  warnIfMissingHookHandler('feats', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);

  const customFeatHandler = bp.customHandlerId ? handlers.feats?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !customFeatHandler) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_CUSTOM_HANDLER',
      message: `[feats:${bp.id}] Nie znaleziono handlera featu "${bp.customHandlerId}".`,
      registryKey: 'feats',
      sourceId: bp.id,
      path: 'customHandlerId',
    });
  }

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    iconKey: bp.iconKey,
    source: bp.source,
    ...(bp.requirements
      ? {
          requirements: {
            ...(bp.requirements.minLevel !== undefined ? { minLevel: bp.requirements.minLevel } : {}),
            ...(bp.requirements.requiredClassIds
              ? { requiredClassIds: [...bp.requirements.requiredClassIds] }
              : {}),
            ...(bp.requirements.requiredDomainId !== undefined
              ? { requiredDomainId: bp.requirements.requiredDomainId }
              : {}),
            ...(bp.requirements.minDomainLevel !== undefined
              ? { minDomainLevel: bp.requirements.minDomainLevel }
              : {}),
            ...(bp.requirements.minStats ? { minStats: { ...bp.requirements.minStats } } : {}),
            ...(bp.requirements.requiredFeatIds
              ? { requiredFeatIds: [...bp.requirements.requiredFeatIds] }
              : {}),
          },
        }
      : {}),
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...compiledHooks,
    ...(customFeatHandler?.customRequirement
      ? { customRequirement: customFeatHandler.customRequirement }
      : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      const req = this.requirements;
      if (req) {
        for (const cid of req.requiredClassIds ?? []) {
          if (!regs.classes.has(cid)) errs.push(`Nieznana klasa ${cid}`);
        }
        if (req.requiredDomainId && !regs.domains.has(req.requiredDomainId)) {
          errs.push(`Nieznana domena ${req.requiredDomainId}`);
        }
        for (const fid of req.requiredFeatIds ?? []) {
          if (!regs.feats.has(fid)) errs.push(`Nieznany feat ${fid}`);
        }
      }
      validateExtractedRefs(regs, hookRefs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint zdolności (`AbilityBlueprint`) z obsługą targeting, formuł, statusów, efektów i customHandlerId.
 */
export function compileAbilityBlueprint(
  bp: AbilityBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): AbilityDefinition {
  const customAbility = bp.customHandlerId ? handlers.abilities?.[bp.customHandlerId] : undefined;
  if (bp.customHandlerId && !customAbility) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_CUSTOM_HANDLER',
      message: `[abilities:${bp.id}] Nie znaleziono handlera zdolności "${bp.customHandlerId}".`,
      registryKey: 'abilities',
      sourceId: bp.id,
      path: 'customHandlerId',
    });
  }

  const effectRefs = extractEffectTemplateReferences(bp.effects);

  const execute = (ctx: AbilityExecutionContext): AbilityExecutionResult => {
    if (customAbility?.execute) {
      const customRes = customAbility.execute(ctx);
      return {
        effects: customRes.effects,
        ...(customRes.domainAffinity !== undefined
          ? { domainAffinity: customRes.domainAffinity }
          : bp.domainAffinity !== undefined
            ? { domainAffinity: { ...bp.domainAffinity } }
            : {}),
        ...(customRes.telemetryScore !== undefined
          ? { telemetryScore: customRes.telemetryScore }
          : bp.telemetryScore !== undefined
            ? { telemetryScore: bp.telemetryScore }
            : {}),
      };
    }

    let effectiveTargets: readonly CombatActorSnapshot[];
    if (bp.targeting.kind === 'self') {
      effectiveTargets = [ctx.caster];
    } else if (
      bp.targeting.kind === 'single_tile' &&
      bp.damageFormula === undefined &&
      (bp.healFormula !== undefined || bp.dispelPolarity !== undefined)
    ) {
      const chosen =
        ctx.caster.pos.x === ctx.targetPos.x && ctx.caster.pos.y === ctx.targetPos.y
          ? ctx.caster
          : (ctx.affectedTargets[0] ?? ctx.caster);
      effectiveTargets = [chosen];
    } else {
      effectiveTargets = ctx.affectedTargets;
    }

    const effects: CombatEffect[] = [];

    if (bp.grantAp !== undefined && bp.grantAp !== 0) {
      effects.push({
        type: 'grant_ap',
        targetEntityId: ctx.caster.entityId,
        amount: bp.grantAp,
        sourceId: bp.id,
      });
    }

    for (const target of effectiveTargets) {
      const targetScope: FormulaEvalScope = {
        self: ctx.caster,
        caster: ctx.caster,
        actor: ctx.caster,
        hero: ctx.board.hero,
        target,
        turn: ctx.board.turn,
      };

      if (bp.damageFormula !== undefined) {
        const dmg = Math.max(0, Math.round(evaluateFormula(bp.damageFormula, targetScope)));
        effects.push({
          type: 'deal_damage',
          targetEntityId: target.entityId,
          amount: dmg,
          damageType: bp.damageType ?? 'physical',
          sourceId: bp.id,
        });
      }

      if (bp.healFormula !== undefined) {
        const healAmt = Math.max(0, Math.round(evaluateFormula(bp.healFormula, targetScope)));
        effects.push({
          type: 'heal_hp',
          targetEntityId: target.entityId,
          amount: healAmt,
          sourceId: bp.id,
        });
      }

      if (bp.dispelPolarity !== undefined) {
        effects.push({
          type: 'dispel_statuses',
          targetEntityId: target.entityId,
          polarity: bp.dispelPolarity,
          maxCount: bp.dispelMaxCount ?? 1,
        });
      }

      if (bp.appliedStatuses) {
        for (const st of bp.appliedStatuses) {
          if (st.target === 'self') continue;
          const durationTurns = Math.max(
            1,
            Math.round(evaluateFormula(st.durationTurns, targetScope)),
          );
          const stacks =
            st.stacks !== undefined
              ? Math.max(1, Math.round(evaluateFormula(st.stacks, targetScope)))
              : 1;
          effects.push({
            type: 'apply_status',
            targetEntityId: target.entityId,
            statusId: st.statusId,
            durationTurns,
            stacks,
            sourceEntityId: ctx.caster.entityId,
          });
        }
      }

      if (bp.effects) {
        for (const tpl of bp.effects) {
          if (!isTargetScopedEffect(tpl)) continue;
          const resolved = resolveAbilityEffectTemplate(
            bp.id,
            tpl,
            targetScope,
            ctx.caster.entityId,
          );
          if (resolved) effects.push(resolved);
        }
      }
    }

    const casterScope: FormulaEvalScope = {
      self: ctx.caster,
      caster: ctx.caster,
      actor: ctx.caster,
      hero: ctx.board.hero,
      ...(effectiveTargets[0] ? { target: effectiveTargets[0] } : {}),
      turn: ctx.board.turn,
    };

    if (bp.appliedStatuses) {
      for (const st of bp.appliedStatuses) {
        if (st.target !== 'self') continue;
        const durationTurns = Math.max(
          1,
          Math.round(evaluateFormula(st.durationTurns, casterScope)),
        );
        const stacks =
          st.stacks !== undefined
            ? Math.max(1, Math.round(evaluateFormula(st.stacks, casterScope)))
            : 1;
        effects.push({
          type: 'apply_status',
          targetEntityId: ctx.caster.entityId,
          statusId: st.statusId,
          durationTurns,
          stacks,
          sourceEntityId: ctx.caster.entityId,
        });
      }
    }

    if (bp.effects) {
      for (const tpl of bp.effects) {
        if (isTargetScopedEffect(tpl)) continue;
        const resolved = resolveAbilityEffectTemplate(
          bp.id,
          tpl,
          casterScope,
          ctx.caster.entityId,
        );
        if (resolved) effects.push(resolved);
      }
    }

    return {
      effects,
      ...(bp.domainAffinity !== undefined ? { domainAffinity: { ...bp.domainAffinity } } : {}),
      ...(bp.telemetryScore !== undefined ? { telemetryScore: bp.telemetryScore } : {}),
    };
  };

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    iconKey: bp.iconKey,
    source: bp.source,
    ...(bp.domainId !== undefined ? { domainId: bp.domainId } : {}),
    apCost: bp.apCost,
    manaCost: bp.manaCost,
    cooldownTurns: bp.cooldownTurns,
    targeting: { ...bp.targeting },
    ...(bp.baseAccuracy !== undefined ? { baseAccuracy: bp.baseAccuracy } : {}),
    ...(bp.optimalRange !== undefined ? { optimalRange: bp.optimalRange } : {}),
    ...(bp.rangeFalloffPerTile !== undefined ? { rangeFalloffPerTile: bp.rangeFalloffPerTile } : {}),
    ...(bp.ignoresHalfCover !== undefined ? { ignoresHalfCover: bp.ignoresHalfCover } : {}),
    ...(bp.ignoresUnitCover !== undefined ? { ignoresUnitCover: bp.ignoresUnitCover } : {}),
    ...(bp.bypassCoverCheck !== undefined ? { bypassCoverCheck: bp.bypassCoverCheck } : {}),
    ...(bp.unavoidable !== undefined ? { unavoidable: bp.unavoidable } : {}),
    ...(bp.vfx !== undefined ? { vfx: { ...bp.vfx } } : {}),
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...(customAbility?.canUse ? { canUse: customAbility.canUse } : {}),
    execute,
    validateReferences(regs) {
      const errs: string[] = [];
      if (bp.domainId && !regs.domains.has(bp.domainId)) {
        errs.push(`Brak domeny ${bp.domainId}`);
      }
      if (bp.domainAffinity) {
        for (const domId of Object.keys(bp.domainAffinity)) {
          if (!regs.domains.has(domId)) {
            errs.push(`Brak domeny ${domId}`);
          }
        }
      }
      for (const st of bp.appliedStatuses ?? []) {
        if (!regs.statuses.has(st.statusId)) {
          errs.push(`Brak statusu ${st.statusId}`);
        }
      }
      validateExtractedRefs(regs, effectRefs, errs);
      return errs;
    },
  };
}

/**
 * Kompiluje deklaratywny blueprint statusu (`StatusBlueprint`) wraz z `hooks` i `onTickEffects`.
 */
export function compileStatusBlueprint(
  bp: StatusBlueprint,
  _pack: ContentPack = EMPTY_PACK,
  _balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
  handlers: CustomHandlerCatalog = EMPTY_CUSTOM_HANDLERS,
  issues: ValidationIssue[] = [],
): StatusDefinition {
  warnIfMissingHookHandler('statuses', bp.id, bp.hooks, handlers, issues);
  const compiledHooks = compileCombatHookProvider(bp.id, bp.hooks, handlers);
  const hookRefs = extractCombatHookReferences(bp.hooks);
  const tickRefs = extractEffectTemplateReferences(bp.onTickEffects, 'onTickEffects');

  let onTick: StatusDefinition['onTick'];
  if (bp.onTickEffects && bp.onTickEffects.length > 0) {
    const compiledTick = compileCombatHookProvider(
      bp.id,
      { onTurnStart: [{ effects: bp.onTickEffects }] },
      handlers,
    );
    const tickFn = compiledTick.onTurnStart;
    if (tickFn) {
      onTick = (ctx: StatusTickContext) =>
        tickFn({
          ...ctx,
          sourceMeta: ctx.sourceMeta ?? {
            stacks: ctx.status.stacks,
            remainingTurns: ctx.status.remainingTurns,
          },
        });
    }
  }

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    iconKey: bp.iconKey,
    color: bp.color,
    polarity: bp.polarity,
    stackPolicy: bp.stackPolicy,
    maxStacks: bp.maxStacks,
    tickTiming: bp.tickTiming,
    decrementTiming: bp.decrementTiming,
    ...(bp.persistsBetweenArenas !== undefined
      ? { persistsBetweenArenas: bp.persistsBetweenArenas }
      : {}),
    ...(bp.tags ? { tags: [...bp.tags] } : {}),
    ...(bp.visual ? { visual: { ...bp.visual } } : {}),
    ...compiledHooks,
    ...(onTick ? { onTick } : {}),
    validateReferences(regs) {
      const errs: string[] = [];
      validateExtractedRefs(regs, [...hookRefs, ...tickRefs], errs);
      return errs;
    },
  };
}

/**
 * Mapa 8 kompilatorów blueprintów bohatera i RPG gotowa do przekazania do `compileContentPack`.
 */
export const HERO_CONTENT_COMPILERS: Pick<
  BlueprintCompilerMap,
  'classes' | 'weapons' | 'armors' | 'shields' | 'items' | 'feats' | 'abilities' | 'statuses'
> = {
  classes: compileHeroClassBlueprint as BlueprintEntryCompiler<'classes'>,
  weapons: compileWeaponBlueprint as BlueprintEntryCompiler<'weapons'>,
  armors: compileArmorBlueprint as BlueprintEntryCompiler<'armors'>,
  shields: compileShieldBlueprint as BlueprintEntryCompiler<'shields'>,
  items: compileDreamItemBlueprint as BlueprintEntryCompiler<'items'>,
  feats: compileFeatBlueprint as BlueprintEntryCompiler<'feats'>,
  abilities: compileAbilityBlueprint as BlueprintEntryCompiler<'abilities'>,
  statuses: compileStatusBlueprint as BlueprintEntryCompiler<'statuses'>,
};
