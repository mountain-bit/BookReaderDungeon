import type {
  AbilityId,
  AiBehaviorId,
  ArmorId,
  BookDomainTrait,
  BookLevel,
  BossId,
  CustomerArchetypeId,
  DecorationId,
  DomainId,
  DreamInventoryItem,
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
  StatusInstance,
  VendorId,
  WeaponId,
} from '../shared/types';
import type { LootDropEntry } from '../registry/definitions';
import type {
  AbilityBlueprint,
  AiBehaviorBlueprint,
  ArenaPresetBlueprint,
  ArmorBlueprint,
  BookPresetBlueprint,
  BossBlueprint,
  ContentPack,
  CustomerArchetypeBlueprint,
  DecorationBlueprint,
  DomainBlueprint,
  DreamItemBlueprint,
  EnemyBlueprint,
  EnemyWeaponProfileBlueprint,
  FeatBlueprint,
  HeroBuildPresetBlueprint,
  HeroClassBlueprint,
  InteractableBlueprint,
  MetaUpgradeBlueprint,
  RegistryKey,
  ShelfBlueprint,
  ShieldBlueprint,
  ShopEventBlueprint,
  StatusBlueprint,
  VendorBlueprint,
  WeaponBlueprint,
} from './contentPackTypes';
import type {
  CombatHookBlueprint,
  EffectTemplate,
  HookRuleBlueprint,
} from './dsl/combatHooks';
import type { ConditionExpr } from './dsl/condition';
import type { ReferenceEdge, ReferenceGraph } from './validationTypes';

export interface ExtractedRef {
  readonly toRegistry: RegistryKey;
  readonly toId: string;
  readonly fieldPath: string;
}

export type ReferenceExtractor<T> = (entry: T) => readonly ExtractedRef[];

function pushRecordKeys(
  out: ExtractedRef[],
  record: Readonly<Record<string, unknown>> | undefined,
  toRegistry: RegistryKey,
  fieldPath: string,
): void {
  if (!record) return;
  for (const key of Object.keys(record)) {
    out.push({ toRegistry, toId: key, fieldPath: `${fieldPath}.${key}` });
  }
}

/**
 * Wydobywa referencje ID z drzewa wyrażeń warunkowych `ConditionExpr`.
 */
export function extractConditionReferences(
  cond: ConditionExpr | undefined,
  prefix = 'when',
): ExtractedRef[] {
  if (!cond) return [];
  const refs: ExtractedRef[] = [];

  switch (cond.kind) {
    case 'and':
    case 'or':
      for (let i = 0; i < cond.conditions.length; i += 1) {
        refs.push(...extractConditionReferences(cond.conditions[i], `${prefix}.conditions[${i}]`));
      }
      break;
    case 'not':
      refs.push(...extractConditionReferences(cond.condition, `${prefix}.condition`));
      break;
    case 'has_status': {
      const ids = typeof cond.statusId === 'string' ? [cond.statusId] : cond.statusId;
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i];
        if (id) refs.push({ toRegistry: 'statuses', toId: id, fieldPath: `${prefix}.statusId` });
      }
      break;
    }
    case 'hero_has_feat':
      refs.push({ toRegistry: 'feats', toId: cond.featId, fieldPath: `${prefix}.featId` });
      break;
    case 'hero_domain_level_cmp':
    case 'book_has_domain':
      refs.push({ toRegistry: 'domains', toId: cond.domainId, fieldPath: `${prefix}.domainId` });
      break;
    case 'interactable_id_in':
      for (let i = 0; i < cond.ids.length; i += 1) {
        const id = cond.ids[i];
        if (id) {
          refs.push({ toRegistry: 'interactables', toId: id, fieldPath: `${prefix}.ids[${i}]` });
        }
      }
      break;
    default:
      break;
  }

  return refs;
}

/**
 * Wydobywa referencje ID z szablonów efektów bojowych `EffectTemplate`.
 */
export function extractEffectTemplateReferences(
  effects: readonly EffectTemplate[] | undefined,
  prefix = 'effects',
): ExtractedRef[] {
  if (!effects) return [];
  const refs: ExtractedRef[] = [];

  for (let i = 0; i < effects.length; i += 1) {
    const eff = effects[i];
    if (!eff) continue;
    const p = `${prefix}[${i}]`;
    if (eff.type === 'apply_status' || eff.type === 'remove_status') {
      refs.push({ toRegistry: 'statuses', toId: eff.statusId, fieldPath: `${p}.statusId` });
    } else if (eff.type === 'modify_cooldown' && eff.abilityId !== 'all') {
      refs.push({ toRegistry: 'abilities', toId: eff.abilityId, fieldPath: `${p}.abilityId` });
    } else if (eff.type === 'bonus_harvest_yield') {
      pushRecordKeys(refs, eff.domainBonusPoints, 'domains', `${p}.domainBonusPoints`);
    }
  }

  return refs;
}

/**
 * Wydobywa referencje ID z deklaratywnego bloku `CombatHookBlueprint`.
 */
export function extractCombatHookReferences(
  hooks: CombatHookBlueprint | undefined,
  prefix = 'hooks',
): ExtractedRef[] {
  if (!hooks) return [];
  const refs: ExtractedRef[] = [];

  const scanModRules = (
    rules: readonly { readonly when?: ConditionExpr }[] | undefined,
    name: string,
  ) => {
    if (!rules) return;
    for (let i = 0; i < rules.length; i += 1) {
      const r = rules[i];
      if (r?.when) {
        refs.push(...extractConditionReferences(r.when, `${prefix}.${name}[${i}].when`));
      }
    }
  };

  const scanHookRules = <T,>(
    rules: readonly HookRuleBlueprint<T>[] | undefined,
    name: string,
  ) => {
    if (!rules) return;
    for (let i = 0; i < rules.length; i += 1) {
      const r = rules[i];
      if (!r) continue;
      if (r.when) {
        refs.push(...extractConditionReferences(r.when, `${prefix}.${name}[${i}].when`));
      }
      if (r.effects) {
        refs.push(...extractEffectTemplateReferences(r.effects, `${prefix}.${name}[${i}].effects`));
      }
    }
  };

  scanModRules(hooks.modifyBaseStats, 'modifyBaseStats');
  scanModRules(hooks.modifyDerivedStats, 'modifyDerivedStats');
  scanModRules(hooks.modifyWeaponApCost, 'modifyWeaponApCost');
  scanHookRules(hooks.onTurnStart, 'onTurnStart');
  scanHookRules(hooks.onTurnEnd, 'onTurnEnd');
  scanHookRules(hooks.onBeforeAttack, 'onBeforeAttack');
  scanHookRules(hooks.onCalculateDamage, 'onCalculateDamage');
  scanHookRules(hooks.onAfterHit, 'onAfterHit');
  scanHookRules(hooks.onTakeDamage, 'onTakeDamage');
  scanHookRules(hooks.onKill, 'onKill');
  scanHookRules(hooks.onWeaponSwitch, 'onWeaponSwitch');
  scanHookRules(hooks.onInteract, 'onInteract');

  return refs;
}

const extractDomainRefs: ReferenceExtractor<DomainBlueprint> = (d) => {
  const refs: ExtractedRef[] = [];
  for (let i = 0; i < d.unlockTiers.length; i += 1) {
    const tier = d.unlockTiers[i];
    if (!tier) continue;
    for (const abId of tier.abilityIds ?? []) {
      refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: `unlockTiers[${i}].abilityIds` });
    }
    for (const fId of tier.featIds ?? []) {
      refs.push({ toRegistry: 'feats', toId: fId, fieldPath: `unlockTiers[${i}].featIds` });
    }
  }
  return refs;
};

const extractClassRefs: ReferenceExtractor<HeroClassBlueprint> = (c) => {
  const refs: ExtractedRef[] = [];
  for (const domId of c.affinityDomains) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'affinityDomains' });
  }
  for (const abId of c.startingAbilityIds) {
    refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: 'startingAbilityIds' });
  }
  for (let i = 0; i < c.abilityMilestones.length; i += 1) {
    const ms = c.abilityMilestones[i];
    if (ms) {
      refs.push({
        toRegistry: 'abilities',
        toId: ms.abilityId,
        fieldPath: `abilityMilestones[${i}].abilityId`,
      });
    }
  }
  for (const fId of c.classFeatPoolIds) {
    refs.push({ toRegistry: 'feats', toId: fId, fieldPath: 'classFeatPoolIds' });
  }
  refs.push(...extractCombatHookReferences(c.hooks));
  return refs;
};

const extractWeaponRefs: ReferenceExtractor<WeaponBlueprint> = (w) => {
  const refs: ExtractedRef[] = [];
  if (w.domainId) refs.push({ toRegistry: 'domains', toId: w.domainId, fieldPath: 'domainId' });
  if (w.grantedAbilityId) {
    refs.push({ toRegistry: 'abilities', toId: w.grantedAbilityId, fieldPath: 'grantedAbilityId' });
  }
  refs.push(...extractCombatHookReferences(w.hooks));
  return refs;
};

const extractArmorRefs: ReferenceExtractor<ArmorBlueprint> = (a) => {
  const refs: ExtractedRef[] = [];
  if (a.domainId) refs.push({ toRegistry: 'domains', toId: a.domainId, fieldPath: 'domainId' });
  refs.push(...extractCombatHookReferences(a.hooks));
  return refs;
};

const extractShieldRefs: ReferenceExtractor<ShieldBlueprint> = (s) => {
  const refs: ExtractedRef[] = [];
  if (s.domainId) refs.push({ toRegistry: 'domains', toId: s.domainId, fieldPath: 'domainId' });
  refs.push(...extractCombatHookReferences(s.hooks));
  if (s.onRaiseShield) {
    for (let i = 0; i < s.onRaiseShield.length; i += 1) {
      const r = s.onRaiseShield[i];
      if (!r) continue;
      refs.push(...extractConditionReferences(r.when, `onRaiseShield[${i}].when`));
      refs.push(...extractEffectTemplateReferences(r.effects, `onRaiseShield[${i}].effects`));
    }
  }
  return refs;
};

const extractItemRefs: ReferenceExtractor<DreamItemBlueprint> = (item) => {
  const refs: ExtractedRef[] = [];
  pushRecordKeys(refs, item.domainAffinity, 'domains', 'domainAffinity');
  return refs;
};

const extractFeatRefs: ReferenceExtractor<FeatBlueprint> = (f) => {
  const refs: ExtractedRef[] = [];
  const req = f.requirements;
  if (req) {
    for (const cid of req.requiredClassIds ?? []) {
      refs.push({ toRegistry: 'classes', toId: cid, fieldPath: 'requirements.requiredClassIds' });
    }
    if (req.requiredDomainId) {
      refs.push({
        toRegistry: 'domains',
        toId: req.requiredDomainId,
        fieldPath: 'requirements.requiredDomainId',
      });
    }
    for (const fid of req.requiredFeatIds ?? []) {
      refs.push({ toRegistry: 'feats', toId: fid, fieldPath: 'requirements.requiredFeatIds' });
    }
  }
  refs.push(...extractCombatHookReferences(f.hooks));
  return refs;
};

const extractAbilityRefs: ReferenceExtractor<AbilityBlueprint> = (a) => {
  const refs: ExtractedRef[] = [];
  if (a.domainId) refs.push({ toRegistry: 'domains', toId: a.domainId, fieldPath: 'domainId' });
  for (let i = 0; i < (a.appliedStatuses?.length ?? 0); i += 1) {
    const st = a.appliedStatuses?.[i];
    if (st) {
      refs.push({
        toRegistry: 'statuses',
        toId: st.statusId,
        fieldPath: `appliedStatuses[${i}].statusId`,
      });
    }
  }
  pushRecordKeys(refs, a.domainAffinity, 'domains', 'domainAffinity');
  refs.push(...extractEffectTemplateReferences(a.effects));
  return refs;
};

const extractStatusRefs: ReferenceExtractor<StatusBlueprint> = (s) => [
  ...extractCombatHookReferences(s.hooks),
  ...extractEffectTemplateReferences(s.onTickEffects, 'onTickEffects'),
];

const extractEnemyRefs: ReferenceExtractor<EnemyBlueprint> = (e) => {
  const refs: ExtractedRef[] = [
    { toRegistry: 'aiBehaviors', toId: e.aiBehaviorId, fieldPath: 'aiBehaviorId' },
  ];
  for (const abId of e.abilityIds) {
    refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: 'abilityIds' });
  }
  for (const domId of e.domainAffinities) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'domainAffinities' });
  }
  pushRecordKeys(refs, e.domainAffinity, 'domains', 'domainAffinity');
  for (let i = 0; i < e.lootTable.length; i += 1) {
    const drop = e.lootTable[i];
    if (drop) {
      refs.push({ toRegistry: 'items', toId: drop.itemId, fieldPath: `lootTable[${i}].itemId` });
    }
  }
  refs.push(...extractCombatHookReferences(e.hooks));
  return refs;
};

const extractAiRefs: ReferenceExtractor<AiBehaviorBlueprint> = (ai) => {
  const refs: ExtractedRef[] = [];
  for (const abId of ai.preferredAbilityIds ?? []) {
    refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: 'preferredAbilityIds' });
  }
  return refs;
};

const extractBossRefs: ReferenceExtractor<BossBlueprint> = (b) => {
  const refs: ExtractedRef[] = [
    { toRegistry: 'aiBehaviors', toId: b.aiBehaviorId, fieldPath: 'aiBehaviorId' },
  ];
  for (const abId of b.abilityIds) {
    refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: 'abilityIds' });
  }
  for (const domId of b.domainAffinities) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'domainAffinities' });
  }
  pushRecordKeys(refs, b.domainAffinity, 'domains', 'domainAffinity');
  pushRecordKeys(refs, b.guaranteedDomainPoints, 'domains', 'guaranteedDomainPoints');
  for (let i = 0; i < b.lootTable.length; i += 1) {
    const drop = b.lootTable[i];
    if (drop) {
      refs.push({ toRegistry: 'items', toId: drop.itemId, fieldPath: `lootTable[${i}].itemId` });
    }
  }
  for (let i = 0; i < b.guaranteedLoot.length; i += 1) {
    const gl = b.guaranteedLoot[i];
    if (gl) {
      refs.push({ toRegistry: 'items', toId: gl.itemId, fieldPath: `guaranteedLoot[${i}].itemId` });
    }
  }
  refs.push(...extractCombatHookReferences(b.hooks));

  for (let i = 0; i < b.phases.length; i += 1) {
    const ph = b.phases[i];
    if (!ph) continue;
    refs.push({
      toRegistry: 'aiBehaviors',
      toId: ph.aiBehaviorId,
      fieldPath: `phases[${i}].aiBehaviorId`,
    });
    for (const uAb of ph.unlockedAbilityIds ?? []) {
      refs.push({
        toRegistry: 'abilities',
        toId: uAb,
        fieldPath: `phases[${i}].unlockedAbilityIds`,
      });
    }
    refs.push(...extractCombatHookReferences(ph.phaseHooks, `phases[${i}].phaseHooks`));

    for (let j = 0; j < (ph.onPhaseEnter.summonedEnemies?.length ?? 0); j += 1) {
      const se = ph.onPhaseEnter.summonedEnemies?.[j];
      if (se) {
        refs.push({
          toRegistry: 'enemies',
          toId: se.enemyId,
          fieldPath: `phases[${i}].onPhaseEnter.summonedEnemies[${j}].enemyId`,
        });
      }
    }
    for (let j = 0; j < (ph.onPhaseEnter.appliedSelfStatuses?.length ?? 0); j += 1) {
      const st = ph.onPhaseEnter.appliedSelfStatuses?.[j];
      if (st) {
        refs.push({
          toRegistry: 'statuses',
          toId: st.statusId,
          fieldPath: `phases[${i}].onPhaseEnter.appliedSelfStatuses[${j}].statusId`,
        });
      }
    }
    for (let j = 0; j < (ph.onPhaseEnter.addedTelegraphs?.length ?? 0); j += 1) {
      const tele = ph.onPhaseEnter.addedTelegraphs?.[j];
      if (tele?.statusId) {
        refs.push({
          toRegistry: 'statuses',
          toId: tele.statusId,
          fieldPath: `phases[${i}].onPhaseEnter.addedTelegraphs[${j}].statusId`,
        });
      }
      if (tele?.sourceAbilityId) {
        refs.push({
          toRegistry: 'abilities',
          toId: tele.sourceAbilityId,
          fieldPath: `phases[${i}].onPhaseEnter.addedTelegraphs[${j}].sourceAbilityId`,
        });
      }
    }
  }
  return refs;
};

const extractInteractableRefs: ReferenceExtractor<InteractableBlueprint> = (inter) => {
  const refs: ExtractedRef[] = [];
  for (const domId of inter.domainAffinities) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'domainAffinities' });
  }
  pushRecordKeys(refs, inter.domainRewards, 'domains', 'domainRewards');
  for (let i = 0; i < (inter.guaranteedItems?.length ?? 0); i += 1) {
    const item = inter.guaranteedItems?.[i];
    if (item) {
      refs.push({
        toRegistry: 'items',
        toId: item.itemId,
        fieldPath: `guaranteedItems[${i}].itemId`,
      });
    }
  }
  for (let i = 0; i < (inter.bonusItems?.length ?? 0); i += 1) {
    const item = inter.bonusItems?.[i];
    if (item) {
      refs.push({ toRegistry: 'items', toId: item.itemId, fieldPath: `bonusItems[${i}].itemId` });
    }
  }
  for (let i = 0; i < (inter.statusesAppliedToHero?.length ?? 0); i += 1) {
    const st = inter.statusesAppliedToHero?.[i];
    if (st) {
      refs.push({
        toRegistry: 'statuses',
        toId: st.statusId,
        fieldPath: `statusesAppliedToHero[${i}].statusId`,
      });
    }
  }
  return refs;
};

const extractVendorRefs: ReferenceExtractor<VendorBlueprint> = (v) => [
  { toRegistry: 'domains', toId: v.primaryDomainId, fieldPath: 'primaryDomainId' },
];

const extractShelfRefs: ReferenceExtractor<ShelfBlueprint> = (s) =>
  s.preferredDomains.map((d) => ({
    toRegistry: 'domains',
    toId: d,
    fieldPath: 'preferredDomains',
  }));

const extractDecorationRefs: ReferenceExtractor<DecorationBlueprint> = (d) => {
  const refs: ExtractedRef[] = [];
  for (const domId of d.preferredDomains ?? []) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'preferredDomains' });
  }
  for (const custId of d.favoredCustomerIds ?? []) {
    refs.push({ toRegistry: 'customers', toId: custId, fieldPath: 'favoredCustomerIds' });
  }
  return refs;
};

const extractUpgradeRefs: ReferenceExtractor<MetaUpgradeBlueprint> = (u) =>
  u.prerequisiteUpgrade
    ? [
        {
          toRegistry: 'upgrades',
          toId: u.prerequisiteUpgrade.upgradeId,
          fieldPath: 'prerequisiteUpgrade.upgradeId',
        },
      ]
    : [];

const extractCustomerRefs: ReferenceExtractor<CustomerArchetypeBlueprint> = (c) =>
  c.preferredDomains.map((d) => ({
    toRegistry: 'domains',
    toId: d,
    fieldPath: 'preferredDomains',
  }));

const extractShopEventRefs: ReferenceExtractor<ShopEventBlueprint> = (ev) => {
  const refs: ExtractedRef[] = [];
  for (const domId of ev.affectedDomains ?? []) {
    refs.push({ toRegistry: 'domains', toId: domId, fieldPath: 'affectedDomains' });
  }
  for (const custId of ev.favoredCustomerIds ?? []) {
    refs.push({ toRegistry: 'customers', toId: custId, fieldPath: 'favoredCustomerIds' });
  }
  return refs;
};

function collectFromList<T extends { readonly id: string }>(
  edges: ReferenceEdge[],
  fromRegistry: RegistryKey | 'libraries',
  entries: readonly T[],
  extractor: ReferenceExtractor<T>,
  fieldPrefix = '',
): void {
  for (const entry of entries) {
    for (const ref of extractor(entry)) {
      edges.push({
        fromRegistry,
        fromId: entry.id,
        toRegistry: ref.toRegistry,
        toId: ref.toId,
        fieldPath: fieldPrefix ? `${fieldPrefix}.${ref.fieldPath}` : ref.fieldPath,
      });
    }
  }
}

/**
 * Ekstrahuje wszystkie krawędzie referencji krzyżowych z 19 rejestrów oraz 4 bibliotek `ContentPack`.
 */
export function extractContentPackReferences(pack: ContentPack): ReferenceEdge[] {
  const edges: ReferenceEdge[] = [];

  collectFromList(edges, 'domains', pack.domains, extractDomainRefs);
  collectFromList(edges, 'classes', pack.classes, extractClassRefs);
  collectFromList(edges, 'weapons', pack.weapons, extractWeaponRefs);
  collectFromList(edges, 'armors', pack.armors, extractArmorRefs);
  collectFromList(edges, 'shields', pack.shields, extractShieldRefs);
  collectFromList(edges, 'items', pack.items, extractItemRefs);
  collectFromList(edges, 'feats', pack.feats, extractFeatRefs);
  collectFromList(edges, 'abilities', pack.abilities, extractAbilityRefs);
  collectFromList(edges, 'statuses', pack.statuses, extractStatusRefs);
  collectFromList(edges, 'enemies', pack.enemies, extractEnemyRefs);
  collectFromList(edges, 'aiBehaviors', pack.aiBehaviors, extractAiRefs);
  collectFromList(edges, 'bosses', pack.bosses, extractBossRefs);
  collectFromList(edges, 'interactables', pack.interactables, extractInteractableRefs);
  collectFromList(edges, 'vendors', pack.vendors, extractVendorRefs);
  collectFromList(edges, 'shelves', pack.shelves, extractShelfRefs);
  collectFromList(edges, 'decorations', pack.decorations, extractDecorationRefs);
  collectFromList(edges, 'upgrades', pack.upgrades, extractUpgradeRefs);
  collectFromList(edges, 'customers', pack.customers, extractCustomerRefs);
  collectFromList(edges, 'shopEvents', pack.shopEvents, extractShopEventRefs);

  // Biblioteki pomocnicze
  collectFromList<BookPresetBlueprint>(
    edges,
    'libraries',
    pack.libraries.bookPresets,
    (bp) =>
      bp.traits.map((t, idx) => ({
        toRegistry: 'domains',
        toId: t.domainId,
        fieldPath: `traits[${idx}].domainId`,
      })),
    'bookPresets',
  );

  collectFromList<EnemyWeaponProfileBlueprint>(
    edges,
    'libraries',
    pack.libraries.enemyWeaponProfiles,
    (prof) => extractCombatHookReferences(prof.hooks),
    'enemyWeaponProfiles',
  );

  collectFromList<ArenaPresetBlueprint>(
    edges,
    'libraries',
    pack.libraries.arenaPresets,
    (preset) => {
      const refs: ExtractedRef[] = [];
      for (let i = 0; i < (preset.enemies?.length ?? 0); i += 1) {
        const en = preset.enemies?.[i];
        if (!en) continue;
        refs.push({
          toRegistry: en.definitionKind === 'boss' ? 'bosses' : 'enemies',
          toId: en.definitionId,
          fieldPath: `enemies[${i}].definitionId`,
        });
      }
      for (let i = 0; i < (preset.interactables?.length ?? 0); i += 1) {
        const inter = preset.interactables?.[i];
        if (!inter) continue;
        refs.push({
          toRegistry: 'interactables',
          toId: inter.interactableId,
          fieldPath: `interactables[${i}].interactableId`,
        });
      }
      return refs;
    },
    'arenaPresets',
  );

  collectFromList<HeroBuildPresetBlueprint>(
    edges,
    'libraries',
    pack.libraries.heroBuildPresets,
    (hb) => {
      const refs: ExtractedRef[] = [
        { toRegistry: 'classes', toId: hb.classId, fieldPath: 'classId' },
      ];
      pushRecordKeys(refs, hb.domainLevels, 'domains', 'domainLevels');
      for (const wId of hb.weaponIds ?? []) {
        refs.push({ toRegistry: 'weapons', toId: wId, fieldPath: 'weaponIds' });
      }
      if (hb.armorId) refs.push({ toRegistry: 'armors', toId: hb.armorId, fieldPath: 'armorId' });
      if (hb.shieldId) refs.push({ toRegistry: 'shields', toId: hb.shieldId, fieldPath: 'shieldId' });
      for (const fId of hb.featIds ?? []) {
        refs.push({ toRegistry: 'feats', toId: fId, fieldPath: 'featIds' });
      }
      for (const abId of hb.abilityIds ?? []) {
        refs.push({ toRegistry: 'abilities', toId: abId, fieldPath: 'abilityIds' });
      }
      return refs;
    },
    'heroBuildPresets',
  );

  return edges;
}

/**
 * Buduje graf referencji krzyżowych `ReferenceGraph` dla paczki treści `ContentPack`.
 */
export function buildReferenceGraph(pack: ContentPack): ReferenceGraph {
  const edges = extractContentPackReferences(pack);
  const outgoingByNode: Record<string, ReferenceEdge[]> = {};
  const incomingByNode: Record<string, ReferenceEdge[]> = {};

  for (const edge of edges) {
    const fromKey = `${edge.fromRegistry}:${edge.fromId}`;
    const toKey = `${edge.toRegistry}:${edge.toId}`;

    const outList = outgoingByNode[fromKey] ?? [];
    outList.push(edge);
    outgoingByNode[fromKey] = outList;

    const inList = incomingByNode[toKey] ?? [];
    inList.push(edge);
    incomingByNode[toKey] = inList;
  }

  return {
    edges,
    outgoingByNode,
    incomingByNode,
  };
}

function replaceStr(val: string, oldId: string, newId: string): string {
  return val === oldId ? newId : val;
}

function renameArrayIds<T extends string>(
  arr: readonly T[] | undefined,
  oldId: string,
  newId: string,
): readonly T[] | undefined {
  if (!arr) return undefined;
  return arr.map((id) => (id === oldId ? (newId as T) : id));
}

function renameRecordKeys<TVal>(
  rec: Partial<Record<string, TVal>> | undefined,
  oldId: string,
  newId: string,
): Partial<Record<string, TVal>> | undefined {
  if (!rec) return undefined;
  const next: Record<string, TVal> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v === undefined) continue;
    const targetKey = k === oldId ? newId : k;
    next[targetKey] = v;
  }
  return next;
}

function renameInCondition(
  cond: ConditionExpr | undefined,
  registryKey: RegistryKey,
  oldId: string,
  newId: string,
): ConditionExpr | undefined {
  if (!cond) return undefined;
  switch (cond.kind) {
    case 'and':
      return {
        ...cond,
        conditions: cond.conditions.map(
          (c) => renameInCondition(c, registryKey, oldId, newId) ?? c,
        ),
      };
    case 'or':
      return {
        ...cond,
        conditions: cond.conditions.map(
          (c) => renameInCondition(c, registryKey, oldId, newId) ?? c,
        ),
      };
    case 'not':
      return {
        ...cond,
        condition: renameInCondition(cond.condition, registryKey, oldId, newId) ?? cond.condition,
      };
    case 'has_status':
      if (registryKey !== 'statuses') return cond;
      return {
        ...cond,
        statusId:
          typeof cond.statusId === 'string'
            ? (replaceStr(cond.statusId, oldId, newId) as StatusId)
            : (cond.statusId.map((id) => replaceStr(id, oldId, newId)) as StatusId[]),
      };
    case 'hero_has_feat':
      if (registryKey !== 'feats') return cond;
      return { ...cond, featId: replaceStr(cond.featId, oldId, newId) as FeatId };
    case 'hero_domain_level_cmp':
    case 'book_has_domain':
      if (registryKey !== 'domains') return cond;
      return { ...cond, domainId: replaceStr(cond.domainId, oldId, newId) as DomainId };
    case 'interactable_id_in':
      if (registryKey !== 'interactables') return cond;
      return {
        ...cond,
        ids: cond.ids.map((id) => replaceStr(id, oldId, newId) as InteractableId),
      };
    default:
      return cond;
  }
}

function renameInEffects(
  effects: readonly EffectTemplate[] | undefined,
  registryKey: RegistryKey,
  oldId: string,
  newId: string,
): readonly EffectTemplate[] | undefined {
  if (!effects) return undefined;
  return effects.map((eff): EffectTemplate => {
    if ((eff.type === 'apply_status' || eff.type === 'remove_status') && registryKey === 'statuses') {
      return { ...eff, statusId: replaceStr(eff.statusId, oldId, newId) as StatusId };
    }
    if (eff.type === 'modify_cooldown' && registryKey === 'abilities' && eff.abilityId !== 'all') {
      return { ...eff, abilityId: replaceStr(eff.abilityId, oldId, newId) as AbilityId };
    }
    if (eff.type === 'bonus_harvest_yield' && registryKey === 'domains' && eff.domainBonusPoints) {
      return {
        ...eff,
        domainBonusPoints: renameRecordKeys(eff.domainBonusPoints, oldId, newId) as Partial<
          Record<DomainId, number>
        >,
      };
    }
    return eff;
  });
}

function renameInHooks(
  hooks: CombatHookBlueprint | undefined,
  registryKey: RegistryKey,
  oldId: string,
  newId: string,
  ownerRenamed: boolean,
): CombatHookBlueprint | undefined {
  if (!hooks) return undefined;

  const mapModRules = (
    rules: CombatHookBlueprint['modifyBaseStats'],
  ): CombatHookBlueprint['modifyBaseStats'] =>
    rules?.map((r) =>
      r.when ? { ...r, when: renameInCondition(r.when, registryKey, oldId, newId) } : r,
    );

  const mapHookRules = <T,>(
    rules: readonly HookRuleBlueprint<T>[] | undefined,
  ): readonly HookRuleBlueprint<T>[] | undefined =>
    rules?.map((r) => ({
      ...r,
      ...(r.when ? { when: renameInCondition(r.when, registryKey, oldId, newId) } : {}),
      ...(r.effects ? { effects: renameInEffects(r.effects, registryKey, oldId, newId) } : {}),
    }));

  return {
    ...hooks,
    ...(hooks.staticModifiers && ownerRenamed
      ? {
          staticModifiers: hooks.staticModifiers.map((m) =>
            m.sourceId === oldId ? { ...m, sourceId: newId } : m,
          ),
        }
      : {}),
    ...(hooks.modifyBaseStats
      ? { modifyBaseStats: mapModRules(hooks.modifyBaseStats) }
      : {}),
    ...(hooks.modifyDerivedStats
      ? { modifyDerivedStats: mapModRules(hooks.modifyDerivedStats) }
      : {}),
    ...(hooks.modifyWeaponApCost
      ? {
          modifyWeaponApCost: hooks.modifyWeaponApCost.map((r) =>
            r.when ? { ...r, when: renameInCondition(r.when, registryKey, oldId, newId) } : r,
          ),
        }
      : {}),
    ...(hooks.onTurnStart ? { onTurnStart: mapHookRules(hooks.onTurnStart) } : {}),
    ...(hooks.onTurnEnd ? { onTurnEnd: mapHookRules(hooks.onTurnEnd) } : {}),
    ...(hooks.onBeforeAttack ? { onBeforeAttack: mapHookRules(hooks.onBeforeAttack) } : {}),
    ...(hooks.onCalculateDamage
      ? { onCalculateDamage: mapHookRules(hooks.onCalculateDamage) }
      : {}),
    ...(hooks.onAfterHit ? { onAfterHit: mapHookRules(hooks.onAfterHit) } : {}),
    ...(hooks.onTakeDamage ? { onTakeDamage: mapHookRules(hooks.onTakeDamage) } : {}),
    ...(hooks.onKill ? { onKill: mapHookRules(hooks.onKill) } : {}),
    ...(hooks.onWeaponSwitch ? { onWeaponSwitch: mapHookRules(hooks.onWeaponSwitch) } : {}),
    ...(hooks.onInteract ? { onInteract: mapHookRules(hooks.onInteract) } : {}),
  };
}

/**
 * Bezpiecznie i niemutowalnie przepisuje identyfikator definicji we wszystkich 19 rejestrach oraz bibliotekach `ContentPack`.
 */
export function renameIdInContentPack(
  pack: ContentPack,
  registryKey: RegistryKey,
  oldId: string,
  newId: string,
): ContentPack {
  if (oldId === newId) {
    return pack;
  }

  const renameLoot = (loot: readonly LootDropEntry[]): readonly LootDropEntry[] =>
    registryKey === 'items'
      ? loot.map((l) => ({ ...l, itemId: replaceStr(l.itemId, oldId, newId) as DreamItemId }))
      : loot;

  const renameInvItems = (items: readonly DreamInventoryItem[]): readonly DreamInventoryItem[] =>
    registryKey === 'items'
      ? items.map((it) => ({ ...it, itemId: replaceStr(it.itemId, oldId, newId) as DreamItemId }))
      : items;

  const renameStatuses = (list: readonly StatusInstance[]): readonly StatusInstance[] =>
    registryKey === 'statuses'
      ? list.map((st) => ({ ...st, statusId: replaceStr(st.statusId, oldId, newId) as StatusId }))
      : list;

  return {
    ...pack,
    domains: pack.domains.map((d) => ({
      ...d,
      id: registryKey === 'domains' ? (replaceStr(d.id, oldId, newId) as DomainId) : d.id,
      unlockTiers: d.unlockTiers.map((t) => ({
        ...t,
        ...(t.abilityIds && registryKey === 'abilities'
          ? { abilityIds: renameArrayIds(t.abilityIds, oldId, newId) }
          : {}),
        ...(t.featIds && registryKey === 'feats'
          ? { featIds: renameArrayIds(t.featIds, oldId, newId) }
          : {}),
      })),
    })),
    classes: pack.classes.map((c) => {
      const selfRenamed = registryKey === 'classes' && c.id === oldId;
      return {
        ...c,
        id: selfRenamed ? (newId as HeroClassId) : c.id,
        ...(registryKey === 'domains'
          ? { affinityDomains: renameArrayIds(c.affinityDomains, oldId, newId) ?? c.affinityDomains }
          : {}),
        ...(registryKey === 'abilities'
          ? {
              startingAbilityIds:
                renameArrayIds(c.startingAbilityIds, oldId, newId) ?? c.startingAbilityIds,
              abilityMilestones: c.abilityMilestones.map((m) => ({
                ...m,
                abilityId: replaceStr(m.abilityId, oldId, newId) as AbilityId,
              })),
            }
          : {}),
        ...(registryKey === 'feats'
          ? { classFeatPoolIds: renameArrayIds(c.classFeatPoolIds, oldId, newId) ?? c.classFeatPoolIds }
          : {}),
        ...(c.hooks ? { hooks: renameInHooks(c.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
      };
    }),
    weapons: pack.weapons.map((w) => {
      const selfRenamed = registryKey === 'weapons' && w.id === oldId;
      return {
        ...w,
        id: selfRenamed ? (newId as WeaponId) : w.id,
        ...(w.domainId && registryKey === 'domains'
          ? { domainId: replaceStr(w.domainId, oldId, newId) as DomainId }
          : {}),
        ...(w.grantedAbilityId && registryKey === 'abilities'
          ? { grantedAbilityId: replaceStr(w.grantedAbilityId, oldId, newId) as AbilityId }
          : {}),
        ...(w.hooks ? { hooks: renameInHooks(w.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
      };
    }),
    armors: pack.armors.map((a) => {
      const selfRenamed = registryKey === 'armors' && a.id === oldId;
      return {
        ...a,
        id: selfRenamed ? (newId as ArmorId) : a.id,
        ...(a.domainId && registryKey === 'domains'
          ? { domainId: replaceStr(a.domainId, oldId, newId) as DomainId }
          : {}),
        ...(a.hooks ? { hooks: renameInHooks(a.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
      };
    }),
    shields: pack.shields.map((s) => {
      const selfRenamed = registryKey === 'shields' && s.id === oldId;
      return {
        ...s,
        id: selfRenamed ? (newId as ShieldId) : s.id,
        ...(s.domainId && registryKey === 'domains'
          ? { domainId: replaceStr(s.domainId, oldId, newId) as DomainId }
          : {}),
        ...(s.hooks ? { hooks: renameInHooks(s.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
        ...(s.onRaiseShield
          ? {
              onRaiseShield: s.onRaiseShield.map((r) => ({
                ...r,
                ...(r.when ? { when: renameInCondition(r.when, registryKey, oldId, newId) } : {}),
                ...(r.effects
                  ? { effects: renameInEffects(r.effects, registryKey, oldId, newId) }
                  : {}),
              })),
            }
          : {}),
      };
    }),
    items: pack.items.map((it) => ({
      ...it,
      id: registryKey === 'items' ? (replaceStr(it.id, oldId, newId) as DreamItemId) : it.id,
      ...(registryKey === 'domains'
        ? {
            domainAffinity: renameRecordKeys(it.domainAffinity, oldId, newId) as Partial<
              Record<DomainId, number>
            >,
          }
        : {}),
    })),
    feats: pack.feats.map((f) => {
      const selfRenamed = registryKey === 'feats' && f.id === oldId;
      return {
        ...f,
        id: selfRenamed ? (newId as FeatId) : f.id,
        ...(f.requirements
          ? {
              requirements: {
                ...f.requirements,
                ...(f.requirements.requiredClassIds && registryKey === 'classes'
                  ? {
                      requiredClassIds: renameArrayIds(
                        f.requirements.requiredClassIds,
                        oldId,
                        newId,
                      ),
                    }
                  : {}),
                ...(f.requirements.requiredDomainId && registryKey === 'domains'
                  ? {
                      requiredDomainId: replaceStr(
                        f.requirements.requiredDomainId,
                        oldId,
                        newId,
                      ) as DomainId,
                    }
                  : {}),
                ...(f.requirements.requiredFeatIds && registryKey === 'feats'
                  ? {
                      requiredFeatIds: renameArrayIds(
                        f.requirements.requiredFeatIds,
                        oldId,
                        newId,
                      ),
                    }
                  : {}),
              },
            }
          : {}),
        ...(f.hooks ? { hooks: renameInHooks(f.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
      };
    }),
    abilities: pack.abilities.map((ab) => ({
      ...ab,
      id: registryKey === 'abilities' ? (replaceStr(ab.id, oldId, newId) as AbilityId) : ab.id,
      ...(ab.domainId && registryKey === 'domains'
        ? { domainId: replaceStr(ab.domainId, oldId, newId) as DomainId }
        : {}),
      ...(ab.appliedStatuses && registryKey === 'statuses'
        ? {
            appliedStatuses: ab.appliedStatuses.map((st) => ({
              ...st,
              statusId: replaceStr(st.statusId, oldId, newId) as StatusId,
            })),
          }
        : {}),
      ...(ab.domainAffinity && registryKey === 'domains'
        ? {
            domainAffinity: renameRecordKeys(ab.domainAffinity, oldId, newId) as Partial<
              Record<DomainId, number>
            >,
          }
        : {}),
      ...(ab.effects ? { effects: renameInEffects(ab.effects, registryKey, oldId, newId) } : {}),
    })),
    statuses: pack.statuses.map((st) => {
      const selfRenamed = registryKey === 'statuses' && st.id === oldId;
      return {
        ...st,
        id: selfRenamed ? (newId as StatusId) : st.id,
        ...(st.hooks
          ? { hooks: renameInHooks(st.hooks, registryKey, oldId, newId, selfRenamed) }
          : {}),
        ...(st.onTickEffects
          ? { onTickEffects: renameInEffects(st.onTickEffects, registryKey, oldId, newId) }
          : {}),
      };
    }),
    enemies: pack.enemies.map((e) => {
      const selfRenamed = registryKey === 'enemies' && e.id === oldId;
      return {
        ...e,
        id: selfRenamed ? (newId as EnemyId) : e.id,
        ...(registryKey === 'aiBehaviors'
          ? { aiBehaviorId: replaceStr(e.aiBehaviorId, oldId, newId) as AiBehaviorId }
          : {}),
        ...(registryKey === 'abilities'
          ? { abilityIds: renameArrayIds(e.abilityIds, oldId, newId) ?? e.abilityIds }
          : {}),
        ...(registryKey === 'domains'
          ? {
              domainAffinities:
                renameArrayIds(e.domainAffinities, oldId, newId) ?? e.domainAffinities,
              domainAffinity: renameRecordKeys(e.domainAffinity, oldId, newId) as Partial<
                Record<DomainId, number>
              >,
            }
          : {}),
        lootTable: renameLoot(e.lootTable),
        ...(e.hooks ? { hooks: renameInHooks(e.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
      };
    }),
    aiBehaviors: pack.aiBehaviors.map((ai) => ({
      ...ai,
      id: registryKey === 'aiBehaviors' ? (replaceStr(ai.id, oldId, newId) as AiBehaviorId) : ai.id,
      ...(ai.preferredAbilityIds && registryKey === 'abilities'
        ? { preferredAbilityIds: renameArrayIds(ai.preferredAbilityIds, oldId, newId) }
        : {}),
    })),
    bosses: pack.bosses.map((b) => {
      const selfRenamed = registryKey === 'bosses' && b.id === oldId;
      return {
        ...b,
        id: selfRenamed ? (newId as BossId) : b.id,
        ...(registryKey === 'aiBehaviors'
          ? { aiBehaviorId: replaceStr(b.aiBehaviorId, oldId, newId) as AiBehaviorId }
          : {}),
        ...(registryKey === 'abilities'
          ? { abilityIds: renameArrayIds(b.abilityIds, oldId, newId) ?? b.abilityIds }
          : {}),
        ...(registryKey === 'domains'
          ? {
              domainAffinities:
                renameArrayIds(b.domainAffinities, oldId, newId) ?? b.domainAffinities,
              domainAffinity: renameRecordKeys(b.domainAffinity, oldId, newId) as Partial<
                Record<DomainId, number>
              >,
              guaranteedDomainPoints: renameRecordKeys(
                b.guaranteedDomainPoints,
                oldId,
                newId,
              ) as Partial<Record<DomainId, number>>,
            }
          : {}),
        lootTable: renameLoot(b.lootTable),
        guaranteedLoot: renameInvItems(b.guaranteedLoot),
        ...(b.hooks ? { hooks: renameInHooks(b.hooks, registryKey, oldId, newId, selfRenamed) } : {}),
        phases: b.phases.map((ph) => ({
          ...ph,
          ...(registryKey === 'aiBehaviors'
            ? { aiBehaviorId: replaceStr(ph.aiBehaviorId, oldId, newId) as AiBehaviorId }
            : {}),
          ...(ph.unlockedAbilityIds && registryKey === 'abilities'
            ? { unlockedAbilityIds: renameArrayIds(ph.unlockedAbilityIds, oldId, newId) }
            : {}),
          ...(ph.phaseHooks
            ? { phaseHooks: renameInHooks(ph.phaseHooks, registryKey, oldId, newId, selfRenamed) }
            : {}),
          onPhaseEnter: {
            ...ph.onPhaseEnter,
            ...(ph.onPhaseEnter.summonedEnemies && registryKey === 'enemies'
              ? {
                  summonedEnemies: ph.onPhaseEnter.summonedEnemies.map((se) => ({
                    ...se,
                    enemyId: replaceStr(se.enemyId, oldId, newId) as EnemyId,
                  })),
                }
              : {}),
            ...(ph.onPhaseEnter.appliedSelfStatuses
              ? { appliedSelfStatuses: renameStatuses(ph.onPhaseEnter.appliedSelfStatuses) }
              : {}),
            ...(ph.onPhaseEnter.addedTelegraphs
              ? {
                  addedTelegraphs: ph.onPhaseEnter.addedTelegraphs.map((tele) => ({
                    ...tele,
                    ...(tele.statusId && registryKey === 'statuses'
                      ? { statusId: replaceStr(tele.statusId, oldId, newId) as StatusId }
                      : {}),
                    ...(tele.sourceAbilityId && registryKey === 'abilities'
                      ? {
                          sourceAbilityId: replaceStr(
                            tele.sourceAbilityId,
                            oldId,
                            newId,
                          ) as AbilityId,
                        }
                      : {}),
                  })),
                }
              : {}),
          },
        })),
      };
    }),
    interactables: pack.interactables.map((inter) => ({
      ...inter,
      id:
        registryKey === 'interactables'
          ? (replaceStr(inter.id, oldId, newId) as InteractableId)
          : inter.id,
      ...(registryKey === 'domains'
        ? {
            domainAffinities:
              renameArrayIds(inter.domainAffinities, oldId, newId) ?? inter.domainAffinities,
            domainRewards: renameRecordKeys(inter.domainRewards, oldId, newId) as Partial<
              Record<DomainId, number>
            >,
          }
        : {}),
      ...(inter.guaranteedItems
        ? { guaranteedItems: renameInvItems(inter.guaranteedItems) }
        : {}),
      ...(inter.bonusItems ? { bonusItems: renameLoot(inter.bonusItems) } : {}),
      ...(inter.statusesAppliedToHero
        ? { statusesAppliedToHero: renameStatuses(inter.statusesAppliedToHero) }
        : {}),
    })),
    vendors: pack.vendors.map((v) => ({
      ...v,
      id: registryKey === 'vendors' ? (replaceStr(v.id, oldId, newId) as VendorId) : v.id,
      ...(registryKey === 'domains'
        ? { primaryDomainId: replaceStr(v.primaryDomainId, oldId, newId) as DomainId }
        : {}),
    })),
    shelves: pack.shelves.map((s) => ({
      ...s,
      id: registryKey === 'shelves' ? (replaceStr(s.id, oldId, newId) as ShelfId) : s.id,
      ...(registryKey === 'domains'
        ? {
            preferredDomains:
              renameArrayIds(s.preferredDomains, oldId, newId) ?? s.preferredDomains,
          }
        : {}),
    })),
    decorations: pack.decorations.map((dec) => ({
      ...dec,
      id:
        registryKey === 'decorations'
          ? (replaceStr(dec.id, oldId, newId) as DecorationId)
          : dec.id,
      ...(dec.preferredDomains && registryKey === 'domains'
        ? { preferredDomains: renameArrayIds(dec.preferredDomains, oldId, newId) }
        : {}),
      ...(dec.favoredCustomerIds && registryKey === 'customers'
        ? { favoredCustomerIds: renameArrayIds(dec.favoredCustomerIds, oldId, newId) }
        : {}),
    })),
    upgrades: pack.upgrades.map((u) => ({
      ...u,
      id:
        registryKey === 'upgrades' ? (replaceStr(u.id, oldId, newId) as MetaUpgradeId) : u.id,
      ...(u.prerequisiteUpgrade && registryKey === 'upgrades'
        ? {
            prerequisiteUpgrade: {
              ...u.prerequisiteUpgrade,
              upgradeId: replaceStr(
                u.prerequisiteUpgrade.upgradeId,
                oldId,
                newId,
              ) as MetaUpgradeId,
            },
          }
        : {}),
    })),
    customers: pack.customers.map((c) => ({
      ...c,
      id:
        registryKey === 'customers'
          ? (replaceStr(c.id, oldId, newId) as CustomerArchetypeId)
          : c.id,
      ...(registryKey === 'domains'
        ? {
            preferredDomains:
              renameArrayIds(c.preferredDomains, oldId, newId) ?? c.preferredDomains,
          }
        : {}),
    })),
    shopEvents: pack.shopEvents.map((ev) => ({
      ...ev,
      id:
        registryKey === 'shopEvents' ? (replaceStr(ev.id, oldId, newId) as ShopEventId) : ev.id,
      ...(ev.affectedDomains && registryKey === 'domains'
        ? { affectedDomains: renameArrayIds(ev.affectedDomains, oldId, newId) }
        : {}),
      ...(ev.favoredCustomerIds && registryKey === 'customers'
        ? { favoredCustomerIds: renameArrayIds(ev.favoredCustomerIds, oldId, newId) }
        : {}),
    })),
    libraries: {
      bookPresets: pack.libraries.bookPresets.map((bp) => ({
        ...bp,
        traits:
          registryKey === 'domains'
            ? bp.traits.map(
                (t): BookDomainTrait => ({
                  ...t,
                  domainId: replaceStr(t.domainId, oldId, newId) as DomainId,
                }),
              )
            : bp.traits,
      })),
      enemyWeaponProfiles: pack.libraries.enemyWeaponProfiles.map((prof) => ({
        ...prof,
        ...(prof.hooks
          ? { hooks: renameInHooks(prof.hooks, registryKey, oldId, newId, false) }
          : {}),
      })),
      arenaPresets: pack.libraries.arenaPresets.map((ap) => ({
        ...ap,
        ...(ap.enemies && (registryKey === 'enemies' || registryKey === 'bosses')
          ? {
              enemies: ap.enemies.map((en) => {
                const matchesKind =
                  (registryKey === 'enemies' && en.definitionKind === 'enemy') ||
                  (registryKey === 'bosses' && en.definitionKind === 'boss');
                if (!matchesKind) return en;
                return {
                  ...en,
                  definitionId: replaceStr(en.definitionId, oldId, newId) as EnemyId | BossId,
                };
              }),
            }
          : {}),
        ...(ap.interactables && registryKey === 'interactables'
          ? {
              interactables: ap.interactables.map((inter) => ({
                ...inter,
                interactableId: replaceStr(inter.interactableId, oldId, newId) as InteractableId,
              })),
            }
          : {}),
      })),
      heroBuildPresets: pack.libraries.heroBuildPresets.map((hb) => ({
        ...hb,
        classId:
          registryKey === 'classes'
            ? (replaceStr(hb.classId, oldId, newId) as HeroClassId)
            : hb.classId,
        ...(hb.domainLevels && registryKey === 'domains'
          ? {
              domainLevels: renameRecordKeys(hb.domainLevels, oldId, newId) as Partial<
                Record<DomainId, BookLevel>
              >,
            }
          : {}),
        ...(hb.weaponIds && registryKey === 'weapons'
          ? { weaponIds: renameArrayIds(hb.weaponIds, oldId, newId) }
          : {}),
        ...(hb.armorId && registryKey === 'armors'
          ? { armorId: replaceStr(hb.armorId, oldId, newId) as ArmorId }
          : {}),
        ...(hb.shieldId && registryKey === 'shields'
          ? { shieldId: replaceStr(hb.shieldId, oldId, newId) as ShieldId }
          : {}),
        ...(hb.featIds && registryKey === 'feats'
          ? { featIds: renameArrayIds(hb.featIds, oldId, newId) }
          : {}),
        ...(hb.abilityIds && registryKey === 'abilities'
          ? { abilityIds: renameArrayIds(hb.abilityIds, oldId, newId) }
          : {}),
      })),
    },
  };
}
