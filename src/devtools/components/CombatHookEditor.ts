import type {
  AttackDraftMutation,
  CombatHookBlueprint,
  ConditionalModifierRule,
  DamageDraftMutation,
  EffectTargetSelector,
  EffectTemplate,
  HookRuleBlueprint,
  IncomingDamageDraftMutation,
  WeaponApCostRule,
} from '../../game/core/blueprints/dsl/combatHooks';
import { formatFormula, parseFormula, type FormulaValue } from '../../game/core/blueprints/dsl/formula';
import type {
  DerivedStatKey,
  ModifierOp,
  ProviderFlags,
  StatModifier,
} from '../../game/core/registry/definitions';
import type {
  AbilityApCost,
  DamageType,
  StatKey,
  StatusPolarity,
} from '../../game/core/shared/baseTypes';
import type { ContentPackJson } from '../api/types';
import { renderConditionExprEditor } from './ConditionExprEditor';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textInput,
  type SelectOption,
} from './devDomHelpers';
import { renderFormulaExprEditor } from './FormulaExprEditor';

export interface CombatHookEditorOptions {
  readonly ownerId: string;
  readonly value: CombatHookBlueprint | undefined;
  readonly pack?: ContentPackJson;
  readonly onChange: (next: CombatHookBlueprint) => void;
}

type EventHookTabKey =
  | 'onTurnStart'
  | 'onTurnEnd'
  | 'onBeforeAttack'
  | 'onCalculateDamage'
  | 'onAfterHit'
  | 'onTakeDamage'
  | 'onKill'
  | 'onWeaponSwitch'
  | 'onInteract';

const EVENT_HOOK_TABS: readonly { key: EventHookTabKey; label: string; draftKind?: 'attack' | 'damage' | 'incoming' }[] = [
  { key: 'onTurnStart', label: 'onTurnStart' },
  { key: 'onTurnEnd', label: 'onTurnEnd' },
  { key: 'onBeforeAttack', label: 'onBeforeAttack', draftKind: 'attack' },
  { key: 'onCalculateDamage', label: 'onCalculateDamage', draftKind: 'damage' },
  { key: 'onAfterHit', label: 'onAfterHit' },
  { key: 'onTakeDamage', label: 'onTakeDamage', draftKind: 'incoming' },
  { key: 'onKill', label: 'onKill' },
  { key: 'onWeaponSwitch', label: 'onWeaponSwitch' },
  { key: 'onInteract', label: 'onInteract' },
];

const ALL_STAT_TARGETS: readonly SelectOption<StatKey | DerivedStatKey>[] = [
  { value: 'speed', label: 'Base: speed' },
  { value: 'reflex', label: 'Base: reflex' },
  { value: 'strength', label: 'Base: strength' },
  { value: 'agility', label: 'Base: agility' },
  { value: 'intelligence', label: 'Base: intelligence' },
  { value: 'maxHp', label: 'Derived: maxHp' },
  { value: 'maxMana', label: 'Derived: maxMana' },
  { value: 'movementPoints', label: 'Derived: movementPoints' },
  { value: 'actionPointsPerTurn', label: 'Derived: actionPointsPerTurn' },
  { value: 'meleeAttackBonus', label: 'Derived: meleeAttackBonus' },
  { value: 'rangedAttackBonus', label: 'Derived: rangedAttackBonus' },
  { value: 'spellPower', label: 'Derived: spellPower' },
  { value: 'armorRating', label: 'Derived: armorRating' },
  { value: 'evasionChance', label: 'Derived: evasionChance' },
  { value: 'critChance', label: 'Derived: critChance' },
  { value: 'critMultiplier', label: 'Derived: critMultiplier' },
  { value: 'blockChance', label: 'Derived: blockChance' },
  { value: 'blockDamageReduction', label: 'Derived: blockDamageReduction' },
  { value: 'manaRegenPerTurn', label: 'Derived: manaRegenPerTurn' },
];

const MODIFIER_OPS: readonly SelectOption<ModifierOp>[] = [
  { value: 'flat', label: 'flat (+)' },
  { value: 'percent', label: 'percent (%)' },
  { value: 'min_floor', label: 'min_floor' },
  { value: 'max_cap', label: 'max_cap' },
];

const TARGET_SELECTORS: readonly SelectOption<EffectTargetSelector>[] = [
  { value: 'self', label: 'self' },
  { value: 'actor', label: 'actor' },
  { value: 'attacker', label: 'attacker' },
  { value: 'target', label: 'target' },
  { value: 'defender', label: 'defender' },
  { value: 'hero', label: 'hero' },
  { value: 'caster', label: 'caster' },
  { value: 'killer', label: 'killer' },
  { value: 'victim', label: 'victim' },
];

const DAMAGE_TYPES: readonly SelectOption<DamageType>[] = [
  { value: 'physical', label: 'physical' },
  { value: 'piercing', label: 'piercing' },
  { value: 'fire', label: 'fire' },
  { value: 'poison', label: 'poison' },
  { value: 'arcane', label: 'arcane' },
  { value: 'nature', label: 'nature' },
  { value: 'true', label: 'true' },
];

const EFFECT_TYPES: readonly SelectOption<EffectTemplate['type']>[] = [
  { value: 'deal_damage', label: 'deal_damage' },
  { value: 'heal_hp', label: 'heal_hp' },
  { value: 'restore_mana', label: 'restore_mana' },
  { value: 'spend_mana', label: 'spend_mana' },
  { value: 'grant_ap', label: 'grant_ap' },
  { value: 'grant_mp', label: 'grant_mp' },
  { value: 'apply_status', label: 'apply_status' },
  { value: 'remove_status', label: 'remove_status' },
  { value: 'dispel_statuses', label: 'dispel_statuses' },
  { value: 'push_entity', label: 'push_entity' },
  { value: 'modify_cooldown', label: 'modify_cooldown' },
  { value: 'bonus_harvest_yield', label: 'bonus_harvest_yield' },
  { value: 'log_message', label: 'log_message' },
];

function createDefaultEffect(type: EffectTemplate['type']): EffectTemplate {
  switch (type) {
    case 'deal_damage':
      return { type: 'deal_damage', target: 'target', amount: 5, damageType: 'physical' };
    case 'heal_hp':
      return { type: 'heal_hp', target: 'self', amount: 5 };
    case 'restore_mana':
      return { type: 'restore_mana', target: 'self', amount: 4 };
    case 'spend_mana':
      return { type: 'spend_mana', target: 'self', amount: 3 };
    case 'grant_ap':
      return { type: 'grant_ap', target: 'self', amount: 1 };
    case 'grant_mp':
      return { type: 'grant_mp', target: 'self', amount: 2 };
    case 'apply_status':
      return { type: 'apply_status', target: 'target', statusId: 'status:burn', durationTurns: 2, stacks: 1 };
    case 'remove_status':
      return { type: 'remove_status', target: 'self', statusId: 'status:burn', stacksToRemove: 1 };
    case 'dispel_statuses':
      return { type: 'dispel_statuses', target: 'self', polarity: 'debuff', maxCount: 1 };
    case 'push_entity':
      return { type: 'push_entity', target: 'target', fromTarget: 'self', distance: 1 };
    case 'modify_cooldown':
      return { type: 'modify_cooldown', target: 'self', abilityId: 'all', deltaTurns: -1 };
    case 'bonus_harvest_yield':
      return { type: 'bonus_harvest_yield', bonusQuantity: 1 };
    case 'log_message':
      return { type: 'log_message', text: 'Efekt aktywowany.', category: 'combat' };
  }
}

function createDefaultMutation(kind: 'attack' | 'damage' | 'incoming'): AttackDraftMutation | DamageDraftMutation | IncomingDamageDraftMutation {
  if (kind === 'attack') {
    return { field: 'bonusAccuracy', op: 'add', value: 0.1 };
  }
  if (kind === 'damage') {
    return { field: 'flatBonus', op: 'add', value: 3 };
  }
  return { field: 'flatReduction', op: 'add', value: 2 };
}

/**
 * Pełny edytor deklaratywnego bloku `CombatHookBlueprint`:
 * `staticModifiers`, `flags`, `modifyBaseStats`/`modifyDerivedStats`, `modifyWeaponApCost`,
 * zakładki 9 hooków zdarzeniowych oraz `customHandlerId`.
 */
export function renderCombatHookEditor(options: CombatHookEditorOptions): HTMLElement {
  let current: CombatHookBlueprint = options.value ?? {};
  let activeEventTab: EventHookTabKey = 'onTurnStart';

  const root = el('div', { className: 'dev-field-row' });

  const commit = (next: CombatHookBlueprint) => {
    current = next;
    options.onChange(next);
  };

  const renderAll = () => {
    clearChildren(root);

    // 1. Static Modifiers
    const staticMods = current.staticModifiers ?? [];
    const staticList = el('div', { className: 'dev-field-row' });
    staticMods.forEach((mod, idx) => {
      const updateMod = (patch: Partial<StatModifier>) => {
        const nextList = [...staticMods];
        nextList[idx] = { ...mod, ...patch };
        commit({ ...current, staticModifiers: nextList });
      };

      const item = el(
        'div',
        { className: 'dev-hook-item' },
        el(
          'div',
          { className: 'dev-grid-3' },
          selectInput(mod.target, ALL_STAT_TARGETS, (target) => updateMod({ target })),
          selectInput(mod.op, MODIFIER_OPS, (op) => updateMod({ op })),
          numberInput(mod.value, (value) => updateMod({ value }), { step: 0.05 }),
        ),
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            el('span', { className: 'dev-field-hint', text: 'sourceId:' }),
            textInput(mod.sourceId, (sourceId) => updateMod({ sourceId }), { mono: true }),
          ),
          btn(
            'Usuń',
            () => {
              commit({ ...current, staticModifiers: staticMods.filter((_, i) => i !== idx) });
              renderAll();
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
      staticList.appendChild(item);
    });

    root.appendChild(
      sectionCard(
        `Modyfikatory statyczne (${staticMods.length})`,
        btn(
          '+ Dodaj StatModifier',
          () => {
            const next: StatModifier = {
              sourceId: options.ownerId,
              target: 'armorRating',
              op: 'flat',
              value: 1,
            };
            commit({ ...current, staticModifiers: [...staticMods, next] });
            renderAll();
          },
          { size: 'sm', variant: 'primary' },
        ),
        staticMods.length > 0
          ? staticList
          : el('div', { className: 'dev-field-hint', text: 'Brak statycznych modyfikatorów.' }),
      ),
    );

    // 2. Flags (ProviderFlags)
    const flags: ProviderFlags = current.flags ?? {};
    const flagDefs: readonly { key: keyof ProviderFlags; label: string }[] = [
      { key: 'allowShieldWithTwoHanded', label: 'Tarcza z bronią 2H (allowShieldWithTwoHanded)' },
      { key: 'freeWeaponSwitch', label: 'Darmowa zmiana broni (freeWeaponSwitch)' },
      { key: 'ignoreHeavyArmorMovementPenalty', label: 'Ignoruj karę ruchu ciężkiego pancerza' },
      { key: 'canBlockMagic', label: 'Blokowanie magii (canBlockMagic)' },
      { key: 'preventsAction', label: 'Blokuje akcje (preventsAction)' },
      { key: 'preventsMovement', label: 'Blokuje ruch (preventsMovement)' },
    ];
    const flagsGrid = el('div', { className: 'dev-grid-2' });
    for (const f of flagDefs) {
      flagsGrid.appendChild(
        checkboxInput(Boolean(flags[f.key]), f.label, (checked) => {
          const nextFlags: ProviderFlags = { ...flags, [f.key]: checked };
          commit({ ...current, flags: nextFlags });
        }),
      );
    }
    root.appendChild(sectionCard('Flagi ProviderFlags', null, flagsGrid));

    // 3. Dynamic Modifiers (modifyBaseStats & modifyDerivedStats)
    const renderDynamicSection = (
      title: string,
      field: 'modifyBaseStats' | 'modifyDerivedStats',
    ) => {
      const rules = current[field] ?? [];
      const listEl = el('div', { className: 'dev-field-row' });

      rules.forEach((rule, idx) => {
        const updateRule = (patch: Partial<ConditionalModifierRule>) => {
          const nextRules = [...rules];
          nextRules[idx] = { ...rule, ...patch };
          commit({ ...current, [field]: nextRules });
        };

        const item = el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            el(
              'div',
              { className: 'dev-grid-3', style: { flex: '1' } },
              selectInput(rule.target, ALL_STAT_TARGETS, (target) => updateRule({ target })),
              selectInput(rule.op, MODIFIER_OPS, (op) => updateRule({ op })),
              checkboxInput(Boolean(rule.scaleByStacks), '× stacki', (scaleByStacks) =>
                updateRule({ scaleByStacks }),
              ),
            ),
            btn(
              'Usuń',
              () => {
                commit({ ...current, [field]: rules.filter((_, i) => i !== idx) });
                renderAll();
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
          renderFormulaExprEditor({
            label: 'Wartość (FormulaValue)',
            value: rule.value,
            onChange: (value) => updateRule({ value }),
          }),
          checkboxInput(Boolean(rule.when), 'Warunek aktywacji (when)', (hasWhen) => {
            updateRule({
              when: hasWhen ? { kind: 'always', value: true } : undefined,
            });
            renderAll();
          }),
          rule.when
            ? renderConditionExprEditor({
                condition: rule.when,
                pack: options.pack,
                onChange: (when) => updateRule({ when }),
              })
            : null,
        );
        listEl.appendChild(item);
      });

      root.appendChild(
        sectionCard(
          `${title} (${rules.length})`,
          btn(
            '+ Dodaj regułę',
            () => {
              const nextRule: ConditionalModifierRule = {
                target: field === 'modifyBaseStats' ? 'strength' : 'spellPower',
                op: 'flat',
                value: 2,
              };
              commit({ ...current, [field]: [...rules, nextRule] });
              renderAll();
            },
            { size: 'sm', variant: 'primary' },
          ),
          rules.length > 0
            ? listEl
            : el('div', { className: 'dev-field-hint', text: 'Brak dynamicznych reguł.' }),
        ),
      );
    };

    renderDynamicSection('Modyfikatory dynamiczne: BaseStats', 'modifyBaseStats');
    renderDynamicSection('Modyfikatory dynamiczne: DerivedStats', 'modifyDerivedStats');

    // 4. Reguły kosztu AP broni (modifyWeaponApCost)
    const apRules = current.modifyWeaponApCost ?? [];
    const apList = el('div', { className: 'dev-field-row' });
    apRules.forEach((rule, idx) => {
      const updateApRule = (patch: Partial<WeaponApCostRule>) => {
        const nextRules = [...apRules];
        nextRules[idx] = { ...rule, ...patch };
        commit({ ...current, modifyWeaponApCost: nextRules });
      };

      const item = el(
        'div',
        { className: 'dev-hook-item' },
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            el('span', { className: 'dev-field-label', text: 'Nowy koszt AP:' }),
            selectInput(
              String(rule.newApCost) as '0' | '1' | '2',
              [
                { value: '0', label: '0 AP' },
                { value: '1', label: '1 AP' },
                { value: '2', label: '2 AP' },
              ],
              (val) => updateApRule({ newApCost: Number(val) as AbilityApCost }),
            ),
          ),
          btn(
            'Usuń',
            () => {
              commit({ ...current, modifyWeaponApCost: apRules.filter((_, i) => i !== idx) });
              renderAll();
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
        checkboxInput(Boolean(rule.when), 'Warunek (when)', (hasWhen) => {
          updateApRule({
            when: hasWhen ? { kind: 'weapon_handedness_eq', handedness: 'two_handed' } : undefined,
          });
          renderAll();
        }),
        rule.when
          ? renderConditionExprEditor({
              condition: rule.when,
              pack: options.pack,
              onChange: (when) => updateApRule({ when }),
            })
          : null,
      );
      apList.appendChild(item);
    });

    root.appendChild(
      sectionCard(
        `Reguły kosztu AP broni (${apRules.length})`,
        btn(
          '+ Dodaj regułę AP',
          () => {
            commit({ ...current, modifyWeaponApCost: [...apRules, { newApCost: 1 }] });
            renderAll();
          },
          { size: 'sm', variant: 'primary' },
        ),
        apRules.length > 0
          ? apList
          : el('div', { className: 'dev-field-hint', text: 'Brak reguł modyfikacji AP broni.' }),
      ),
    );

    // 5. Zakładki 9 hooków zdarzeniowych
    const tabsBar = el('div', { className: 'dev-tabs' });
    for (const tab of EVENT_HOOK_TABS) {
      const count = current[tab.key]?.length ?? 0;
      tabsBar.appendChild(
        btn(
          count > 0 ? `${tab.label} (${count})` : tab.label,
          () => {
            activeEventTab = tab.key;
            renderAll();
          },
          { size: 'sm', active: activeEventTab === tab.key },
        ),
      );
    }

    const activeMeta = EVENT_HOOK_TABS.find((t) => t.key === activeEventTab) ?? EVENT_HOOK_TABS[0]!;
    const activeRules = (current[activeEventTab] ?? []) as readonly HookRuleBlueprint<unknown>[];
    const eventRulesEl = el('div', { className: 'dev-field-row' });

    const setEventRules = (nextRules: readonly HookRuleBlueprint<unknown>[]) => {
      commit({ ...current, [activeEventTab]: nextRules });
    };

    activeRules.forEach((rule, rIdx) => {
      const updateRule = (patch: Partial<HookRuleBlueprint<unknown>>) => {
        const next = [...activeRules];
        next[rIdx] = { ...rule, ...patch };
        setEventRules(next);
      };

      const ruleBox = el('div', { className: 'dev-hook-item' });
      ruleBox.appendChild(
        el(
          'div',
          { className: 'dev-row-between' },
          badge(`Reguła #${rIdx + 1}`, 'accent'),
          btn(
            'Usuń regułę',
            () => {
              setEventRules(activeRules.filter((_, i) => i !== rIdx));
              renderAll();
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );

      ruleBox.appendChild(
        checkboxInput(Boolean(rule.when), 'Warunek (when)', (hasWhen) => {
          updateRule({ when: hasWhen ? { kind: 'always', value: true } : undefined });
          renderAll();
        }),
      );
      if (rule.when) {
        ruleBox.appendChild(
          renderConditionExprEditor({
            condition: rule.when,
            pack: options.pack,
            onChange: (when) => updateRule({ when }),
          }),
        );
      }

      // Mutacje draftu dla hooków onBeforeAttack / onCalculateDamage / onTakeDamage
      if (activeMeta.draftKind) {
        const draftKind = activeMeta.draftKind;
        const muts = (rule.mutateDraft ?? []) as readonly (
          | AttackDraftMutation
          | DamageDraftMutation
          | IncomingDamageDraftMutation
        )[];
        const mutsWrap = el('div', { className: 'dev-field-row' });

        muts.forEach((m, mIdx) => {
          const valStr =
            typeof m.value === 'boolean'
              ? String(m.value)
              : typeof m.value === 'string'
                ? m.value
                : formatFormula(m.value);
          mutsWrap.appendChild(
            el(
              'div',
              { className: 'dev-row' },
              badge(`${m.field} (${m.op})`, 'default'),
              el(
                'div',
                { style: { flex: '1' } },
                textInput(
                  valStr,
                  (raw) => {
                    const nextMuts = [...muts];
                    if (typeof m.value === 'boolean') {
                      nextMuts[mIdx] = { ...m, value: raw === 'true' } as typeof m;
                    } else if (m.field === 'damageType' || m.field === 'cancelReason') {
                      nextMuts[mIdx] = { ...m, value: raw } as typeof m;
                    } else {
                      try {
                        const parsed: FormulaValue = parseFormula(raw);
                        nextMuts[mIdx] = { ...m, value: parsed } as typeof m;
                      } catch {
                        return;
                      }
                    }
                    updateRule({ mutateDraft: nextMuts });
                  },
                  { mono: true },
                ),
              ),
              btn(
                '×',
                () => {
                  updateRule({ mutateDraft: muts.filter((_, i) => i !== mIdx) });
                  renderAll();
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          );
        });

        ruleBox.appendChild(
          el(
            'div',
            { className: 'dev-field-row' },
            el(
              'div',
              { className: 'dev-row-between' },
              el('span', { className: 'dev-field-label', text: `Mutacje draftu (${muts.length})` }),
              btn(
                '+ Dodaj mutację',
                () => {
                  updateRule({ mutateDraft: [...muts, createDefaultMutation(draftKind)] });
                  renderAll();
                },
                { size: 'sm', variant: 'ghost' },
              ),
            ),
            mutsWrap,
          ),
        );
      }

      // Efekty (EffectTemplate[])
      const effects = rule.effects ?? [];
      const effectsWrap = el('div', { className: 'dev-field-row' });
      effects.forEach((eff, eIdx) => {
        const updateEff = (nextEff: EffectTemplate) => {
          const nextEffects = [...effects];
          nextEffects[eIdx] = nextEff;
          updateRule({ effects: nextEffects });
        };

        const effRow = el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            el(
              'div',
              { className: 'dev-row', style: { flex: '1' } },
              selectInput(eff.type, EFFECT_TYPES, (nextType) => {
                updateEff(createDefaultEffect(nextType));
                renderAll();
              }),
              'target' in eff
                ? selectInput(eff.target, TARGET_SELECTORS, (target) =>
                    updateEff({ ...eff, target } as EffectTemplate),
                  )
                : null,
            ),
            btn(
              '×',
              () => {
                updateRule({ effects: effects.filter((_, i) => i !== eIdx) });
                renderAll();
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
        );

        if ('amount' in eff) {
          effRow.appendChild(
            fieldRow(
              'Ilość (Formula)',
              textInput(
                formatFormula(eff.amount),
                (raw) => {
                  try {
                    updateEff({ ...eff, amount: parseFormula(raw) } as EffectTemplate);
                  } catch {
                    // Czekaj na poprawną składnię
                  }
                },
                { mono: true },
              ),
              { inline: true },
            ),
          );
        }

        if (eff.type === 'deal_damage') {
          effRow.appendChild(
            fieldRow(
              'Typ obrażeń',
              selectInput(eff.damageType, DAMAGE_TYPES, (damageType) =>
                updateEff({ ...eff, damageType }),
              ),
              { inline: true },
            ),
          );
        }

        if (eff.type === 'apply_status' || eff.type === 'remove_status') {
          effRow.appendChild(
            fieldRow(
              'statusId',
              textInput(
                eff.statusId,
                (statusId) => updateEff({ ...eff, statusId: statusId as `status:${string}` }),
                { mono: true },
              ),
              { inline: true },
            ),
          );
        }

        if (eff.type === 'dispel_statuses') {
          effRow.appendChild(
            fieldRow(
              'Polaryzacja',
              selectInput(
                eff.polarity,
                [
                  { value: 'debuff', label: 'debuff' },
                  { value: 'buff', label: 'buff' },
                  { value: 'neutral', label: 'neutral' },
                ] as readonly SelectOption<StatusPolarity>[],
                (polarity) => updateEff({ ...eff, polarity }),
              ),
              { inline: true },
            ),
          );
        }

        if (eff.type === 'log_message') {
          effRow.appendChild(
            fieldRow(
              'Tekst komunikatu',
              textInput(eff.text, (text) => updateEff({ ...eff, text })),
              { inline: true },
            ),
          );
        }

        effectsWrap.appendChild(effRow);
      });

      ruleBox.appendChild(
        el(
          'div',
          { className: 'dev-field-row' },
          el(
            'div',
            { className: 'dev-row-between' },
            el('span', { className: 'dev-field-label', text: `Efekty (${effects.length})` }),
            btn(
              '+ Dodaj efekt',
              () => {
                updateRule({ effects: [...effects, createDefaultEffect('heal_hp')] });
                renderAll();
              },
              { size: 'sm', variant: 'primary' },
            ),
          ),
          effectsWrap,
        ),
      );

      eventRulesEl.appendChild(ruleBox);
    });

    root.appendChild(
      sectionCard(
        'Hooki zdarzeniowe (9 etapów walki)',
        btn(
          `+ Dodaj regułę w ${activeEventTab}`,
          () => {
            setEventRules([...activeRules, { effects: [] }]);
            renderAll();
          },
          { size: 'sm', variant: 'primary' },
        ),
        tabsBar,
        activeRules.length > 0
          ? eventRulesEl
          : el('div', { className: 'dev-field-hint', text: `Brak reguł w zakładce ${activeEventTab}.` }),
      ),
    );

    // 6. customHandlerId (escape hatch TS)
    root.appendChild(
      sectionCard(
        'Natywny Handler TypeScript (customHandlerId)',
        null,
        fieldRow(
          'customHandlerId',
          textInput(
            current.customHandlerId ?? '',
            (raw) => {
              const clean = raw.trim();
              commit({
                ...current,
                customHandlerId: clean.length > 0 ? clean : undefined,
              });
            },
            { mono: true, placeholder: 'opcjonalne ID w CustomHandlerCatalog' },
          ),
          {
            inline: true,
            hint: 'Używaj wyłącznie dla nietypowej logiki wymagającej kodu TypeScript.',
          },
        ),
      ),
    );
  };

  renderAll();
  return root;
}
