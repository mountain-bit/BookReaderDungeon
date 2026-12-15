import type {
  AfterHitHookContext,
  AttackDraft,
  AttackHookContext,
  CombatActorSnapshot,
  CombatEffect,
  CombatHookProvider,
  DamageDraft,
  DamageHookContext,
  DerivedStatKey,
  IncomingDamageDraft,
  InteractHookContext,
  KillHookContext,
  ModifierOp,
  ProviderFlags,
  StatCalcContext,
  StatModifier,
  TakeDamageHookContext,
  TurnHookContext,
  WeaponCostContext,
  WeaponSwitchHookContext,
} from '../../registry/definitions';
import type {
  AbilityApCost,
  AbilityId,
  BaseStats,
  DamageType,
  DomainId,
  EntityInstanceId,
  StatKey,
  StatusId,
  StatusPolarity,
} from '../../shared/types';
import type { CustomHandlerCatalog } from '../customHandlers';
import { evaluateCondition, type ConditionEvalScope, type ConditionExpr } from './condition';
import { evaluateFormula, type FormulaValue } from './formula';

export type EffectTargetSelector =
  | 'self'
  | 'actor'
  | 'attacker'
  | 'target'
  | 'defender'
  | 'hero'
  | 'caster'
  | 'killer'
  | 'victim';

export type EffectTemplate =
  | {
      readonly type: 'deal_damage';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly damageType: DamageType;
      readonly ignoreArmor?: boolean;
      readonly isCounter?: boolean;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'heal_hp';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'restore_mana';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'spend_mana';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'grant_ap';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'grant_mp';
      readonly target: EffectTargetSelector;
      readonly amount: FormulaValue;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'apply_status';
      readonly target: EffectTargetSelector;
      readonly statusId: StatusId;
      readonly durationTurns: FormulaValue;
      readonly stacks?: FormulaValue;
      readonly sourceTarget?: EffectTargetSelector;
    }
  | {
      readonly type: 'remove_status';
      readonly target: EffectTargetSelector;
      readonly statusId: StatusId;
      readonly stacksToRemove?: FormulaValue;
    }
  | {
      readonly type: 'dispel_statuses';
      readonly target: EffectTargetSelector;
      readonly polarity: StatusPolarity;
      readonly maxCount: FormulaValue;
    }
  | {
      readonly type: 'push_entity';
      readonly target: EffectTargetSelector;
      readonly fromTarget: EffectTargetSelector;
      readonly distance: FormulaValue;
      readonly collisionDamage?: FormulaValue;
    }
  | {
      readonly type: 'modify_cooldown';
      readonly target: EffectTargetSelector;
      readonly abilityId: AbilityId | 'all';
      readonly deltaTurns: FormulaValue;
    }
  | {
      readonly type: 'bonus_harvest_yield';
      readonly bonusQuantity: FormulaValue;
      readonly domainBonusPoints?: Partial<Record<DomainId, number>>;
      readonly sourceIdOverride?: string;
    }
  | {
      readonly type: 'log_message';
      readonly text: string;
      readonly category: 'combat' | 'status' | 'ability' | 'feat';
    };

export type AttackDraftMutation =
  | {
      readonly field:
        | 'bonusAccuracy'
        | 'bonusCritChance'
        | 'bonusCritMultiplier'
        | 'ignoreArmorFlat'
        | 'ignoreArmorRatio'
        | 'optimalRangeBonus';
      readonly op: 'add' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field: 'coverPenaltyMultiplier';
      readonly op: 'mul' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field:
        | 'unavoidable'
        | 'unblockable'
        | 'ignoresHalfCover'
        | 'ignoresUnitCover'
        | 'bypassCoverCheck';
      readonly op: 'set';
      readonly value: boolean;
    }
  | {
      readonly field: 'cancelReason';
      readonly op: 'set';
      readonly value: string;
    };

export type DamageDraftMutation =
  | {
      readonly field:
        | 'flatBonus'
        | 'armorPenetrationFlat'
        | 'armorPenetrationRatio'
        | 'lifestealRatio';
      readonly op: 'add' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field: 'multiplier';
      readonly op: 'mul' | 'add' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field: 'damageType';
      readonly op: 'set';
      readonly value: DamageType;
    };

export type IncomingDamageDraftMutation =
  | {
      readonly field:
        | 'flatReduction'
        | 'damageAbsorbedByMana'
        | 'blockDamageReduction';
      readonly op: 'add' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field: 'multiplier';
      readonly op: 'mul' | 'add' | 'set';
      readonly value: FormulaValue;
    }
  | {
      readonly field: 'wasBlocked';
      readonly op: 'set';
      readonly value: boolean;
    };

export type DraftMutationSpec =
  | AttackDraftMutation
  | DamageDraftMutation
  | IncomingDamageDraftMutation;

export interface HookRuleBlueprint<TMutation = never> {
  readonly when?: ConditionExpr;
  readonly mutateDraft?: readonly TMutation[];
  readonly effects?: readonly EffectTemplate[];
}

export interface ConditionalModifierRule {
  readonly when?: ConditionExpr;
  readonly target: StatKey | DerivedStatKey;
  readonly op: ModifierOp;
  readonly value: FormulaValue;
  readonly priority?: number;
  readonly scaleByStacks?: boolean;
}

export interface WeaponApCostRule {
  readonly when?: ConditionExpr;
  readonly newApCost: AbilityApCost;
}

export interface CombatHookBlueprint {
  readonly staticModifiers?: readonly StatModifier[];
  readonly flags?: ProviderFlags;
  readonly modifyBaseStats?: readonly ConditionalModifierRule[];
  readonly modifyDerivedStats?: readonly ConditionalModifierRule[];
  readonly modifyWeaponApCost?: readonly WeaponApCostRule[];
  readonly onTurnStart?: readonly HookRuleBlueprint[];
  readonly onTurnEnd?: readonly HookRuleBlueprint[];
  readonly onBeforeAttack?: readonly HookRuleBlueprint<AttackDraftMutation>[];
  readonly onCalculateDamage?: readonly HookRuleBlueprint<DamageDraftMutation>[];
  readonly onAfterHit?: readonly HookRuleBlueprint[];
  readonly onTakeDamage?: readonly HookRuleBlueprint<IncomingDamageDraftMutation>[];
  readonly onKill?: readonly HookRuleBlueprint[];
  readonly onWeaponSwitch?: readonly HookRuleBlueprint[];
  readonly onInteract?: readonly HookRuleBlueprint[];
  readonly customHandlerId?: string;
}

function resolveSnapshotBySelector(
  selector: EffectTargetSelector,
  scope: ConditionEvalScope,
): CombatActorSnapshot | undefined {
  switch (selector) {
    case 'self':
      return (
        scope.self ??
        scope.actor ??
        scope.attacker ??
        scope.defender ??
        scope.hero ??
        scope.caster ??
        scope.killer
      );
    case 'actor':
      return scope.actor ?? scope.self;
    case 'attacker':
      return scope.attacker;
    case 'target':
      return scope.target;
    case 'defender':
      return scope.defender;
    case 'hero':
      return scope.hero;
    case 'caster':
      return scope.caster;
    case 'killer':
      return scope.killer;
    case 'victim':
      return scope.victim;
  }
}

function resolveEntityIdBySelector(
  selector: EffectTargetSelector,
  scope: ConditionEvalScope,
): EntityInstanceId | undefined {
  const snap = resolveSnapshotBySelector(selector, scope);
  if (snap) return snap.entityId;
  if (selector === 'hero' || selector === 'self') return scope.heroState?.entityId;
  return undefined;
}

function resolveEffectTemplates(
  ownerId: string,
  templates: readonly EffectTemplate[],
  scope: ConditionEvalScope,
): CombatEffect[] {
  const effects: CombatEffect[] = [];

  for (const tpl of templates) {
    switch (tpl.type) {
      case 'deal_damage': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        const amount = Math.max(0, Math.round(evaluateFormula(tpl.amount, scope)));
        const sourceId =
          tpl.sourceIdOverride ?? (tpl.isCounter ? `${ownerId}:counter` : ownerId);
        effects.push({
          type: 'deal_damage',
          targetEntityId,
          amount,
          damageType: tpl.damageType,
          sourceId,
          ...(tpl.ignoreArmor !== undefined ? { ignoreArmor: tpl.ignoreArmor } : {}),
        });
        break;
      }
      case 'heal_hp': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'heal_hp',
          targetEntityId,
          amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'restore_mana': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'restore_mana',
          targetEntityId,
          amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'spend_mana': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'spend_mana',
          targetEntityId,
          amount: Math.max(0, Math.round(evaluateFormula(tpl.amount, scope))),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'grant_ap': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'grant_ap',
          targetEntityId,
          amount: Math.round(evaluateFormula(tpl.amount, scope)),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'grant_mp': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'grant_mp',
          targetEntityId,
          amount: Math.round(evaluateFormula(tpl.amount, scope)),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'apply_status': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        const durationTurns = Math.max(1, Math.round(evaluateFormula(tpl.durationTurns, scope)));
        const stacks =
          tpl.stacks !== undefined ? Math.max(1, Math.round(evaluateFormula(tpl.stacks, scope))) : 1;
        const sourceEntityId = tpl.sourceTarget
          ? resolveEntityIdBySelector(tpl.sourceTarget, scope)
          : resolveEntityIdBySelector('self', scope);
        effects.push({
          type: 'apply_status',
          targetEntityId,
          statusId: tpl.statusId,
          durationTurns,
          stacks,
          ...(sourceEntityId !== undefined ? { sourceEntityId } : {}),
        });
        break;
      }
      case 'remove_status': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        const stacksToRemove =
          tpl.stacksToRemove !== undefined
            ? Math.max(1, Math.round(evaluateFormula(tpl.stacksToRemove, scope)))
            : undefined;
        effects.push({
          type: 'remove_status',
          targetEntityId,
          statusId: tpl.statusId,
          ...(stacksToRemove !== undefined ? { stacksToRemove } : {}),
        });
        break;
      }
      case 'dispel_statuses': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'dispel_statuses',
          targetEntityId,
          polarity: tpl.polarity,
          maxCount: Math.max(0, Math.round(evaluateFormula(tpl.maxCount, scope))),
        });
        break;
      }
      case 'push_entity': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        const fromSnap = resolveSnapshotBySelector(tpl.fromTarget, scope);
        if (!targetEntityId || !fromSnap) break;
        const collisionDamage =
          tpl.collisionDamage !== undefined
            ? Math.max(0, Math.round(evaluateFormula(tpl.collisionDamage, scope)))
            : undefined;
        effects.push({
          type: 'push_entity',
          targetEntityId,
          fromPos: fromSnap.pos,
          distance: Math.max(0, Math.round(evaluateFormula(tpl.distance, scope))),
          ...(collisionDamage !== undefined ? { collisionDamage } : {}),
        });
        break;
      }
      case 'modify_cooldown': {
        const targetEntityId = resolveEntityIdBySelector(tpl.target, scope);
        if (!targetEntityId) break;
        effects.push({
          type: 'modify_cooldown',
          targetEntityId,
          abilityId: tpl.abilityId,
          deltaTurns: Math.round(evaluateFormula(tpl.deltaTurns, scope)),
        });
        break;
      }
      case 'bonus_harvest_yield': {
        effects.push({
          type: 'bonus_harvest_yield',
          bonusQuantity: Math.round(evaluateFormula(tpl.bonusQuantity, scope)),
          ...(tpl.domainBonusPoints !== undefined
            ? { domainBonusPoints: tpl.domainBonusPoints }
            : {}),
          sourceId: tpl.sourceIdOverride ?? ownerId,
        });
        break;
      }
      case 'log_message': {
        effects.push({
          type: 'log_message',
          text: tpl.text,
          category: tpl.category,
        });
        break;
      }
    }
  }

  return effects;
}

function applyAttackDraftMutations(
  draft: AttackDraft,
  mutations: readonly AttackDraftMutation[],
  scope: ConditionEvalScope,
): void {
  for (const mut of mutations) {
    switch (mut.field) {
      case 'unavoidable':
      case 'unblockable':
      case 'ignoresHalfCover':
      case 'ignoresUnitCover':
      case 'bypassCoverCheck':
        draft[mut.field] = mut.value;
        break;
      case 'cancelReason':
        draft.cancelReason = mut.value;
        break;
      case 'coverPenaltyMultiplier': {
        const val = evaluateFormula(mut.value, scope);
        draft.coverPenaltyMultiplier = mut.op === 'mul' ? draft.coverPenaltyMultiplier * val : val;
        break;
      }
      case 'bonusAccuracy':
      case 'bonusCritChance':
      case 'bonusCritMultiplier':
      case 'ignoreArmorFlat':
      case 'ignoreArmorRatio':
      case 'optimalRangeBonus': {
        const val = evaluateFormula(mut.value, scope);
        draft[mut.field] = mut.op === 'add' ? draft[mut.field] + val : val;
        break;
      }
    }
  }
}

function applyDamageDraftMutations(
  draft: DamageDraft,
  mutations: readonly DamageDraftMutation[],
  scope: ConditionEvalScope,
): void {
  for (const mut of mutations) {
    if (mut.field === 'damageType') {
      draft.damageType = mut.value;
      continue;
    }
    const val = evaluateFormula(mut.value, scope);
    if (mut.field === 'multiplier') {
      if (mut.op === 'mul') draft.multiplier *= val;
      else if (mut.op === 'add') draft.multiplier += val;
      else draft.multiplier = val;
      continue;
    }
    draft[mut.field] = mut.op === 'add' ? draft[mut.field] + val : val;
  }
}

function applyIncomingDraftMutations(
  draft: IncomingDamageDraft,
  mutations: readonly IncomingDamageDraftMutation[],
  scope: ConditionEvalScope,
): void {
  for (const mut of mutations) {
    if (mut.field === 'wasBlocked') {
      draft.wasBlocked = mut.value;
      continue;
    }
    const val = evaluateFormula(mut.value, scope);
    if (mut.field === 'multiplier') {
      if (mut.op === 'mul') draft.multiplier *= val;
      else if (mut.op === 'add') draft.multiplier += val;
      else draft.multiplier = val;
      continue;
    }
    draft[mut.field] = mut.op === 'add' ? draft[mut.field] + val : val;
  }
}

function executeEffectRules<TMutation>(
  ownerId: string,
  rules: readonly HookRuleBlueprint<TMutation>[],
  scope: ConditionEvalScope,
  applyMut?: (mutations: readonly TMutation[]) => void,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const rule of rules) {
    if (rule.when && !evaluateCondition(rule.when, scope)) {
      continue;
    }
    if (applyMut && rule.mutateDraft && rule.mutateDraft.length > 0) {
      applyMut(rule.mutateDraft);
    }
    if (rule.effects && rule.effects.length > 0) {
      effects.push(...resolveEffectTemplates(ownerId, rule.effects, scope));
    }
  }
  return effects;
}

function buildTurnScope(ctx: TurnHookContext): ConditionEvalScope {
  return {
    self: ctx.actor,
    actor: ctx.actor,
    hero: ctx.board.hero,
    turn: ctx.board.turn,
    stacks: ctx.sourceMeta?.stacks,
    remainingTurns: ctx.sourceMeta?.remainingTurns,
    flags: { isHero: ctx.actor.isHero },
  };
}

function buildAttackScope(
  ctx: AttackHookContext,
  extra?: Partial<ConditionEvalScope>,
): ConditionEvalScope {
  return {
    self: ctx.attacker,
    attacker: ctx.attacker,
    target: ctx.target,
    hero: ctx.board.hero,
    weapon: ctx.weapon,
    weaponDef: ctx.weaponDef,
    turn: ctx.board.turn,
    damageType: ctx.weaponDef?.damageType,
    attackCategory: ctx.weaponDef?.attackCategory,
    weaponApCost: ctx.weaponDef?.apCost,
    weaponEnhancementLevel: ctx.weapon?.enhancementLevel,
    ...extra,
  };
}

function buildStatScope(
  ctx: StatCalcContext,
  effectiveBase?: BaseStats,
): ConditionEvalScope {
  const activeWeapon = ctx.hero.loadout.weapons[ctx.hero.loadout.activeWeaponSlot];
  const weaponDef = activeWeapon ? ctx.registries.weapons.tryGet(activeWeapon.weaponId) : undefined;
  return {
    heroState: ctx.hero,
    registries: ctx.registries,
    effectiveBase,
    weapon: activeWeapon ?? undefined,
    weaponDef,
    stacks: ctx.sourceMeta?.stacks,
    remainingTurns: ctx.sourceMeta?.remainingTurns,
  };
}

/**
 * Kompiluje deklaratywny `CombatHookBlueprint` w obiekt `CombatHookProvider` zawierający wyłącznie niepuste metody.
 */
export function compileCombatHookProvider(
  ownerId: string,
  bp: CombatHookBlueprint | undefined,
  customHandlers?: CustomHandlerCatalog,
): CombatHookProvider {
  if (!bp) {
    return {};
  }

  const compiled: {
    staticModifiers?: readonly StatModifier[];
    flags?: ProviderFlags;
    modifyBaseStats?: CombatHookProvider['modifyBaseStats'];
    modifyDerivedStats?: CombatHookProvider['modifyDerivedStats'];
    modifyWeaponApCost?: CombatHookProvider['modifyWeaponApCost'];
    onTurnStart?: CombatHookProvider['onTurnStart'];
    onTurnEnd?: CombatHookProvider['onTurnEnd'];
    onBeforeAttack?: CombatHookProvider['onBeforeAttack'];
    onCalculateDamage?: CombatHookProvider['onCalculateDamage'];
    onAfterHit?: CombatHookProvider['onAfterHit'];
    onTakeDamage?: CombatHookProvider['onTakeDamage'];
    onKill?: CombatHookProvider['onKill'];
    onWeaponSwitch?: CombatHookProvider['onWeaponSwitch'];
    onInteract?: CombatHookProvider['onInteract'];
  } = {};

  if (bp.staticModifiers && bp.staticModifiers.length > 0) {
    compiled.staticModifiers = bp.staticModifiers.map((m) => ({
      ...m,
      sourceId: m.sourceId || ownerId,
    }));
  }

  if (bp.flags && Object.values(bp.flags).some((v) => v !== undefined)) {
    compiled.flags = { ...bp.flags };
  }

  if (bp.modifyBaseStats && bp.modifyBaseStats.length > 0) {
    const rules = bp.modifyBaseStats;
    compiled.modifyBaseStats = (ctx: StatCalcContext, add: (mod: StatModifier) => void) => {
      const scope = buildStatScope(ctx);
      const stackMult = ctx.sourceMeta?.stacks ?? 1;
      for (const rule of rules) {
        if (rule.when && !evaluateCondition(rule.when, scope)) continue;
        const baseVal = evaluateFormula(rule.value, scope);
        const value = rule.scaleByStacks ? baseVal * stackMult : baseVal;
        add({
          sourceId: ownerId,
          target: rule.target,
          op: rule.op,
          value,
          ...(rule.priority !== undefined ? { priority: rule.priority } : {}),
        });
      }
    };
  }

  if (bp.modifyDerivedStats && bp.modifyDerivedStats.length > 0) {
    const rules = bp.modifyDerivedStats;
    compiled.modifyDerivedStats = (
      ctx: StatCalcContext,
      effectiveBase: BaseStats,
      add: (mod: StatModifier) => void,
    ) => {
      const scope = buildStatScope(ctx, effectiveBase);
      const stackMult = ctx.sourceMeta?.stacks ?? 1;
      for (const rule of rules) {
        if (rule.when && !evaluateCondition(rule.when, scope)) continue;
        const baseVal = evaluateFormula(rule.value, scope);
        const value = rule.scaleByStacks ? baseVal * stackMult : baseVal;
        add({
          sourceId: ownerId,
          target: rule.target,
          op: rule.op,
          value,
          ...(rule.priority !== undefined ? { priority: rule.priority } : {}),
        });
      }
    };
  }

  if (bp.modifyWeaponApCost && bp.modifyWeaponApCost.length > 0) {
    const rules = bp.modifyWeaponApCost;
    compiled.modifyWeaponApCost = (
      ctx: WeaponCostContext,
      currentApCost: 1 | 2,
    ): AbilityApCost => {
      let result: AbilityApCost = currentApCost;
      const scope: ConditionEvalScope = {
        heroState: ctx.hero,
        registries: ctx.registries,
        weapon: ctx.weapon,
        weaponDef: ctx.weaponDef,
        weaponApCost: ctx.weaponDef.apCost,
        weaponEnhancementLevel: ctx.weapon.enhancementLevel,
      };
      for (const rule of rules) {
        if (rule.when && !evaluateCondition(rule.when, scope)) continue;
        result = rule.newApCost;
      }
      return result;
    };
  }

  if (bp.onTurnStart && bp.onTurnStart.length > 0) {
    const rules = bp.onTurnStart;
    compiled.onTurnStart = (ctx: TurnHookContext) =>
      executeEffectRules(ownerId, rules, buildTurnScope(ctx));
  }

  if (bp.onTurnEnd && bp.onTurnEnd.length > 0) {
    const rules = bp.onTurnEnd;
    compiled.onTurnEnd = (ctx: TurnHookContext) =>
      executeEffectRules(ownerId, rules, buildTurnScope(ctx));
  }

  if (bp.onBeforeAttack && bp.onBeforeAttack.length > 0) {
    const rules = bp.onBeforeAttack;
    compiled.onBeforeAttack = (ctx: AttackHookContext, draft: AttackDraft) =>
      executeEffectRules(ownerId, rules, buildAttackScope(ctx), (muts) =>
        applyAttackDraftMutations(draft, muts, buildAttackScope(ctx)),
      );
  }

  if (bp.onCalculateDamage && bp.onCalculateDamage.length > 0) {
    const rules = bp.onCalculateDamage;
    compiled.onCalculateDamage = (ctx: DamageHookContext, draft: DamageDraft) => {
      const scope = buildAttackScope(ctx, {
        baseDamage: ctx.baseDamage,
        damageType: draft.damageType,
      });
      return executeEffectRules(ownerId, rules, scope, (muts) =>
        applyDamageDraftMutations(draft, muts, scope),
      );
    };
  }

  if (bp.onAfterHit && bp.onAfterHit.length > 0) {
    const rules = bp.onAfterHit;
    compiled.onAfterHit = (ctx: AfterHitHookContext) =>
      executeEffectRules(
        ownerId,
        rules,
        buildAttackScope(ctx, {
          damageDealt: ctx.damageDealt,
          flags: { wasCrit: ctx.wasCrit, wasBlocked: ctx.wasBlocked },
        }),
      );
  }

  if (bp.onTakeDamage && bp.onTakeDamage.length > 0) {
    const rules = bp.onTakeDamage;
    compiled.onTakeDamage = (ctx: TakeDamageHookContext, draft: IncomingDamageDraft) => {
      const scope: ConditionEvalScope = {
        self: ctx.defender,
        defender: ctx.defender,
        attacker: ctx.attacker,
        hero: ctx.board.hero,
        turn: ctx.board.turn,
        incomingDamage: ctx.incomingDamage,
        damageType: ctx.damageType,
        attackCategory: ctx.attackCategory,
        flags: { wasBlocked: draft.wasBlocked },
      };
      return executeEffectRules(ownerId, rules, scope, (muts) =>
        applyIncomingDraftMutations(draft, muts, scope),
      );
    };
  }

  if (bp.onKill && bp.onKill.length > 0) {
    const rules = bp.onKill;
    compiled.onKill = (ctx: KillHookContext) =>
      executeEffectRules(ownerId, rules, {
        self: ctx.killer,
        killer: ctx.killer,
        victim: ctx.victim,
        target: ctx.victim,
        hero: ctx.board.hero,
        weaponDef: ctx.weaponDef,
        weaponApCost: ctx.weaponDef?.apCost,
        turn: ctx.board.turn,
      });
  }

  if (bp.onWeaponSwitch && bp.onWeaponSwitch.length > 0) {
    const rules = bp.onWeaponSwitch;
    compiled.onWeaponSwitch = (ctx: WeaponSwitchHookContext) =>
      executeEffectRules(ownerId, rules, {
        self: ctx.hero,
        hero: ctx.hero,
        weapon: ctx.newWeapon ?? undefined,
        turn: ctx.board.turn,
        flags: { isFirstSwitchThisTurn: ctx.isFirstSwitchThisTurn },
      });
  }

  if (bp.onInteract && bp.onInteract.length > 0) {
    const rules = bp.onInteract;
    compiled.onInteract = (ctx: InteractHookContext) =>
      executeEffectRules(ownerId, rules, {
        self: ctx.hero,
        hero: ctx.hero,
        interactableDef: ctx.interactableDef,
        turn: ctx.board.turn,
      });
  }

  if (bp.customHandlerId) {
    const custom = customHandlers?.hooks?.[bp.customHandlerId];
    if (custom) {
      return composeCombatHookProviders([compiled, custom]);
    }
  }

  return compiled;
}

/**
 * Składa tablicę providerów `CombatHookProvider` w jeden obiekt (bez tworzenia pustych metod).
 */
export function composeCombatHookProviders(
  providers: readonly CombatHookProvider[],
): CombatHookProvider {
  if (providers.length === 0) return {};
  if (providers.length === 1) {
    return providers[0] ?? {};
  }

  const staticModifiers: StatModifier[] = [];
  const mergedFlags: {
    allowShieldWithTwoHanded?: boolean;
    freeWeaponSwitch?: boolean;
    ignoreHeavyArmorMovementPenalty?: boolean;
    canBlockMagic?: boolean;
    preventsAction?: boolean;
    preventsMovement?: boolean;
  } = {};
  let hasFlags = false;

  for (const p of providers) {
    if (p.staticModifiers && p.staticModifiers.length > 0) {
      staticModifiers.push(...p.staticModifiers);
    }
    if (p.flags) {
      if (p.flags.allowShieldWithTwoHanded) {
        mergedFlags.allowShieldWithTwoHanded = true;
        hasFlags = true;
      }
      if (p.flags.freeWeaponSwitch) {
        mergedFlags.freeWeaponSwitch = true;
        hasFlags = true;
      }
      if (p.flags.ignoreHeavyArmorMovementPenalty) {
        mergedFlags.ignoreHeavyArmorMovementPenalty = true;
        hasFlags = true;
      }
      if (p.flags.canBlockMagic) {
        mergedFlags.canBlockMagic = true;
        hasFlags = true;
      }
      if (p.flags.preventsAction) {
        mergedFlags.preventsAction = true;
        hasFlags = true;
      }
      if (p.flags.preventsMovement) {
        mergedFlags.preventsMovement = true;
        hasFlags = true;
      }
    }
  }

  const modifyBaseFns = providers
    .map((p) => p.modifyBaseStats)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const modifyDerivedFns = providers
    .map((p) => p.modifyDerivedStats)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const modifyApFns = providers
    .map((p) => p.modifyWeaponApCost)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const turnStartFns = providers
    .map((p) => p.onTurnStart)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const turnEndFns = providers
    .map((p) => p.onTurnEnd)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const beforeAttackFns = providers
    .map((p) => p.onBeforeAttack)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const calcDamageFns = providers
    .map((p) => p.onCalculateDamage)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const afterHitFns = providers
    .map((p) => p.onAfterHit)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const takeDamageFns = providers
    .map((p) => p.onTakeDamage)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const killFns = providers
    .map((p) => p.onKill)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const weaponSwitchFns = providers
    .map((p) => p.onWeaponSwitch)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);
  const interactFns = providers
    .map((p) => p.onInteract)
    .filter((fn): fn is NonNullable<typeof fn> => fn !== undefined);

  return {
    ...(staticModifiers.length > 0 ? { staticModifiers } : {}),
    ...(hasFlags ? { flags: mergedFlags } : {}),
    ...(modifyBaseFns.length > 0
      ? {
          modifyBaseStats(ctx, add) {
            for (const fn of modifyBaseFns) fn(ctx, add);
          },
        }
      : {}),
    ...(modifyDerivedFns.length > 0
      ? {
          modifyDerivedStats(ctx, effectiveBase, add) {
            for (const fn of modifyDerivedFns) fn(ctx, effectiveBase, add);
          },
        }
      : {}),
    ...(modifyApFns.length > 0
      ? {
          modifyWeaponApCost(ctx, currentApCost) {
            let cost: AbilityApCost = currentApCost;
            for (const fn of modifyApFns) {
              if (cost === 1 || cost === 2) {
                cost = fn(ctx, cost);
              }
            }
            return cost;
          },
        }
      : {}),
    ...(turnStartFns.length > 0
      ? {
          onTurnStart(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of turnStartFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
    ...(turnEndFns.length > 0
      ? {
          onTurnEnd(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of turnEndFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
    ...(beforeAttackFns.length > 0
      ? {
          onBeforeAttack(ctx, draft) {
            const out: CombatEffect[] = [];
            for (const fn of beforeAttackFns) out.push(...fn(ctx, draft));
            return out;
          },
        }
      : {}),
    ...(calcDamageFns.length > 0
      ? {
          onCalculateDamage(ctx, draft) {
            const out: CombatEffect[] = [];
            for (const fn of calcDamageFns) out.push(...fn(ctx, draft));
            return out;
          },
        }
      : {}),
    ...(afterHitFns.length > 0
      ? {
          onAfterHit(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of afterHitFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
    ...(takeDamageFns.length > 0
      ? {
          onTakeDamage(ctx, draft) {
            const out: CombatEffect[] = [];
            for (const fn of takeDamageFns) out.push(...fn(ctx, draft));
            return out;
          },
        }
      : {}),
    ...(killFns.length > 0
      ? {
          onKill(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of killFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
    ...(weaponSwitchFns.length > 0
      ? {
          onWeaponSwitch(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of weaponSwitchFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
    ...(interactFns.length > 0
      ? {
          onInteract(ctx) {
            const out: CombatEffect[] = [];
            for (const fn of interactFns) out.push(...fn(ctx));
            return out;
          },
        }
      : {}),
  };
}
