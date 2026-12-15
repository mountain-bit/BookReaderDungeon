import type {
  AbilityDefinition,
  ArmorDefinition,
  CombatActorSnapshot,
  HeroClassDefinition,
  HeroRegistries,
  InteractableDefinition,
  ShieldDefinition,
  WeaponDefinition,
} from '../../registry/definitions';
import type {
  ActionPointCost,
  ArmorWeightClass,
  AttackCategory,
  BookInstance,
  BookLevel,
  DamageType,
  DomainId,
  FeatId,
  HeroState,
  InteractableId,
  StatusId,
  WeaponHandedness,
  WeaponInstance,
} from '../../shared/types';
import { evaluateFormula, type FormulaEvalScope, type FormulaValue } from './formula';

export type ComparisonOp = 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte';

export type ConditionActorTarget =
  | 'self'
  | 'actor'
  | 'attacker'
  | 'target'
  | 'defender'
  | 'hero'
  | 'caster'
  | 'killer'
  | 'victim';

export type ConditionTagTarget =
  | 'interactable'
  | 'weapon'
  | 'armor'
  | 'shield'
  | 'hero_class'
  | 'ability'
  | 'self';

export type ConditionExpr =
  | { readonly kind: 'always'; readonly value: boolean }
  | { readonly kind: 'and'; readonly conditions: readonly ConditionExpr[] }
  | { readonly kind: 'or'; readonly conditions: readonly ConditionExpr[] }
  | { readonly kind: 'not'; readonly condition: ConditionExpr }
  | {
      readonly kind: 'compare';
      readonly left: FormulaValue;
      readonly op: ComparisonOp;
      readonly right: FormulaValue;
    }
  | { readonly kind: 'flag'; readonly name: string; readonly expected?: boolean }
  | {
      readonly kind: 'eq_enum';
      readonly field: string;
      readonly value: string | readonly string[];
    }
  | {
      readonly kind: 'has_tag';
      readonly target: ConditionTagTarget;
      readonly tag: string | readonly string[];
      readonly match?: 'any' | 'all';
    }
  | {
      readonly kind: 'has_status';
      readonly target: ConditionActorTarget;
      readonly statusId: StatusId | readonly StatusId[];
      readonly match?: 'any' | 'all';
    }
  | { readonly kind: 'hero_level_cmp'; readonly op: ComparisonOp; readonly value: number }
  | { readonly kind: 'hero_has_feat'; readonly featId: FeatId }
  | {
      readonly kind: 'hero_domain_level_cmp';
      readonly domainId: DomainId;
      readonly op: ComparisonOp;
      readonly value: number;
    }
  | {
      readonly kind: 'book_has_domain';
      readonly domainId: DomainId;
      readonly minLevel?: BookLevel | number;
      readonly primaryOnly?: boolean;
    }
  | { readonly kind: 'armor_weight_in'; readonly weights: readonly ArmorWeightClass[] }
  | {
      readonly kind: 'weapon_handedness_eq';
      readonly handedness: WeaponHandedness;
      readonly slot?: 'active' | 'attacking';
    }
  | { readonly kind: 'weapon_ap_cost_eq'; readonly apCost: ActionPointCost | number }
  | { readonly kind: 'has_shield_equipped'; readonly expected?: boolean }
  | { readonly kind: 'shield_is_active'; readonly expected?: boolean }
  | { readonly kind: 'interactable_id_in'; readonly ids: readonly InteractableId[] };

export interface ConditionEvalScope extends FormulaEvalScope {
  readonly heroState?: HeroState;
  readonly registries?: HeroRegistries;
  readonly weapon?: WeaponInstance;
  readonly weaponDef?: WeaponDefinition;
  readonly armorDef?: ArmorDefinition;
  readonly shieldDef?: ShieldDefinition;
  readonly heroClassDef?: HeroClassDefinition;
  readonly abilityDef?: AbilityDefinition;
  readonly interactableDef?: InteractableDefinition;
  readonly book?: BookInstance;
  readonly shieldActive?: boolean;
  readonly damageType?: DamageType;
  readonly attackCategory?: AttackCategory;
  readonly flags?: Readonly<Record<string, boolean>>;
  readonly enums?: Readonly<Record<string, string>>;
}

function compareNumbers(left: number, op: ComparisonOp, right: number): boolean {
  switch (op) {
    case 'eq':
      return left === right;
    case 'neq':
      return left !== right;
    case 'lt':
      return left < right;
    case 'lte':
      return left <= right;
    case 'gt':
      return left > right;
    case 'gte':
      return left >= right;
  }
}

function resolveActorForCondition(
  target: ConditionActorTarget,
  scope: ConditionEvalScope,
): CombatActorSnapshot | undefined {
  switch (target) {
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

function resolveWeaponDef(
  scope: ConditionEvalScope,
  slotPref?: 'active' | 'attacking',
): WeaponDefinition | undefined {
  if (slotPref !== 'active' && scope.weaponDef) {
    return scope.weaponDef;
  }
  if (scope.heroState && scope.registries) {
    const wInst =
      slotPref === 'active'
        ? scope.heroState.loadout.weapons[scope.heroState.loadout.activeWeaponSlot]
        : (scope.weapon ?? scope.heroState.loadout.weapons[scope.heroState.loadout.activeWeaponSlot]);
    if (wInst) {
      return scope.registries.weapons.tryGet(wInst.weaponId);
    }
  }
  return scope.weaponDef;
}

function resolveArmorDef(scope: ConditionEvalScope): ArmorDefinition | undefined {
  if (scope.armorDef) return scope.armorDef;
  const armorId = scope.heroState?.loadout.armor?.armorId;
  if (armorId && scope.registries) {
    return scope.registries.armors.tryGet(armorId);
  }
  return undefined;
}

function resolveShieldDef(scope: ConditionEvalScope): ShieldDefinition | undefined {
  if (scope.shieldDef) return scope.shieldDef;
  const shieldId = scope.heroState?.loadout.shield?.shieldId;
  if (shieldId && scope.registries) {
    return scope.registries.shields.tryGet(shieldId);
  }
  return undefined;
}

function resolveHeroClassDef(scope: ConditionEvalScope): HeroClassDefinition | undefined {
  if (scope.heroClassDef) return scope.heroClassDef;
  if (scope.heroState && scope.registries) {
    return scope.registries.classes.tryGet(scope.heroState.classId);
  }
  return undefined;
}

function resolveEnumValue(field: string, scope: ConditionEvalScope): string | undefined {
  const explicit = scope.enums?.[field];
  if (explicit !== undefined) return explicit;

  switch (field) {
    case 'damageType':
      return scope.damageType;
    case 'attackCategory':
      return scope.attackCategory;
    case 'weapon.handedness':
      return resolveWeaponDef(scope)?.handedness;
    case 'weapon.attackCategory':
      return resolveWeaponDef(scope)?.attackCategory;
    case 'weapon.damageType':
      return resolveWeaponDef(scope)?.damageType;
    case 'armor.weightClass':
      return resolveArmorDef(scope)?.weightClass;
    case 'hero.classId':
      return scope.heroState?.classId;
    case 'ability.id':
      return scope.abilityDef?.id;
    case 'interactable.id':
      return scope.interactableDef?.id;
    default:
      return undefined;
  }
}

function resolveTagsForTarget(
  target: ConditionTagTarget,
  scope: ConditionEvalScope,
): readonly string[] {
  switch (target) {
    case 'interactable':
      return scope.interactableDef?.tags ?? [];
    case 'weapon':
      return resolveWeaponDef(scope)?.tags ?? [];
    case 'armor':
      return resolveArmorDef(scope)?.tags ?? [];
    case 'shield':
      return resolveShieldDef(scope)?.tags ?? [];
    case 'hero_class':
      return resolveHeroClassDef(scope)?.tags ?? [];
    case 'ability':
      return scope.abilityDef?.tags ?? [];
    case 'self':
      return (
        scope.interactableDef?.tags ??
        scope.weaponDef?.tags ??
        scope.armorDef?.tags ??
        scope.shieldDef?.tags ??
        scope.abilityDef?.tags ??
        scope.heroClassDef?.tags ??
        []
      );
  }
}

/**
 * Deterministycznie ewaluuje deklaratywne wyrażenie warunkowe `ConditionExpr`.
 */
export function evaluateCondition(
  cond: ConditionExpr,
  scope: ConditionEvalScope = {},
): boolean {
  switch (cond.kind) {
    case 'always':
      return cond.value;
    case 'and':
      return cond.conditions.every((c) => evaluateCondition(c, scope));
    case 'or':
      return cond.conditions.some((c) => evaluateCondition(c, scope));
    case 'not':
      return !evaluateCondition(cond.condition, scope);
    case 'compare': {
      const left = evaluateFormula(cond.left, scope);
      const right = evaluateFormula(cond.right, scope);
      return compareNumbers(left, cond.op, right);
    }
    case 'flag': {
      const actual = Boolean(scope.flags?.[cond.name]);
      return actual === (cond.expected ?? true);
    }
    case 'eq_enum': {
      const actual = resolveEnumValue(cond.field, scope);
      if (actual === undefined) return false;
      return typeof cond.value === 'string'
        ? actual === cond.value
        : cond.value.includes(actual);
    }
    case 'has_tag': {
      const tags = resolveTagsForTarget(cond.target, scope);
      const wanted = typeof cond.tag === 'string' ? [cond.tag] : cond.tag;
      if (wanted.length === 0) return false;
      return cond.match === 'all'
        ? wanted.every((t) => tags.includes(t))
        : wanted.some((t) => tags.includes(t));
    }
    case 'has_status': {
      const actor = resolveActorForCondition(cond.target, scope);
      const statuses =
        actor?.statuses ??
        ((cond.target === 'hero' || cond.target === 'self' || cond.target === 'actor')
          ? scope.heroState?.statuses
          : undefined);
      if (!statuses) return false;
      const wanted = typeof cond.statusId === 'string' ? [cond.statusId] : cond.statusId;
      if (wanted.length === 0) return false;
      const hasOne = (id: StatusId) => statuses.some((s) => s.statusId === id && s.remainingTurns > 0);
      return cond.match === 'all' ? wanted.every(hasOne) : wanted.some(hasOne);
    }
    case 'hero_level_cmp': {
      const level = scope.heroState?.level ?? scope.hero?.level ?? scope.actor?.level ?? 0;
      return compareNumbers(level, cond.op, cond.value);
    }
    case 'hero_has_feat':
      return scope.heroState?.featIds.includes(cond.featId) ?? false;
    case 'hero_domain_level_cmp': {
      const domLvl = scope.heroState?.domainLevels[cond.domainId] ?? 0;
      return compareNumbers(domLvl, cond.op, cond.value);
    }
    case 'book_has_domain': {
      const book = scope.book;
      if (!book) return false;
      const minLvl = cond.minLevel ?? 1;
      if (cond.primaryOnly) {
        if (book.primaryDomainId !== cond.domainId) return false;
        const primaryTrait = book.traits.find((t) => t.domainId === cond.domainId);
        return (primaryTrait?.level ?? book.level) >= minLvl;
      }
      if (cond.minLevel === undefined && book.primaryDomainId === cond.domainId) {
        return true;
      }
      return book.traits.some((t) => t.domainId === cond.domainId && t.level >= minLvl);
    }
    case 'armor_weight_in': {
      const armorDef = resolveArmorDef(scope);
      return armorDef !== undefined && cond.weights.includes(armorDef.weightClass);
    }
    case 'weapon_handedness_eq': {
      const wDef = resolveWeaponDef(scope, cond.slot);
      return wDef !== undefined && wDef.handedness === cond.handedness;
    }
    case 'weapon_ap_cost_eq': {
      const wDef = resolveWeaponDef(scope);
      return wDef !== undefined && wDef.apCost === cond.apCost;
    }
    case 'has_shield_equipped': {
      const equipped =
        scope.heroState !== undefined
          ? scope.heroState.loadout.shield !== null
          : scope.shieldDef !== undefined;
      return equipped === (cond.expected ?? true);
    }
    case 'shield_is_active': {
      const active = scope.shieldActive ?? Boolean(scope.flags?.shieldActive);
      return active === (cond.expected ?? true);
    }
    case 'interactable_id_in':
      return (
        scope.interactableDef !== undefined &&
        cond.ids.includes(scope.interactableDef.id)
      );
  }
}
