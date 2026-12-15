import type {
  CombatHookBlueprint,
  EffectTargetSelector,
  EffectTemplate,
  HookRuleBlueprint,
} from '../../../game/core/blueprints/dsl/combatHooks';
import {
  formatFormula,
  parseFormula,
  type FormulaValue,
} from '../../../game/core/blueprints/dsl/formula';
import type {
  ArmorBlueprint,
  ShieldBlueprint,
  WeaponBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type {
  AbilityId,
  ActionPointCost,
  ArmorId,
  ArmorWeightClass,
  AttackCategory,
  DamageType,
  DomainId,
  ShieldId,
  StatKey,
  StatusId,
  StatusPolarity,
  WeaponHandedness,
  WeaponId,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textInput,
  textareaInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

const STAT_KEYS: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'speed', label: 'Szybkość (SPD)' },
  { key: 'reflex', label: 'Refleks (REF)' },
  { key: 'strength', label: 'Siła (STR)' },
  { key: 'agility', label: 'Zręczność (AGI)' },
  { key: 'intelligence', label: 'Intelekt (INT)' },
];

const ATTACK_CATEGORIES: readonly SelectOption<AttackCategory>[] = [
  { value: 'melee', label: 'Wręcz (melee)' },
  { value: 'ranged', label: 'Dystansowy (ranged)' },
  { value: 'magic', label: 'Magiczny (magic)' },
];

export const DAMAGE_TYPE_OPTIONS: readonly SelectOption<DamageType>[] = [
  { value: 'physical', label: 'Fizyczne (physical)' },
  { value: 'piercing', label: 'Kłute (piercing)' },
  { value: 'fire', label: 'Ogień (fire)' },
  { value: 'poison', label: 'Trucizna (poison)' },
  { value: 'arcane', label: 'Arkana (arcane)' },
  { value: 'nature', label: 'Natura (nature)' },
  { value: 'true', label: 'Czyste (true)' },
];

const HANDEDNESS_OPTIONS: readonly SelectOption<WeaponHandedness>[] = [
  { value: 'one_handed', label: 'Jednoręczna (1H)' },
  { value: 'two_handed', label: 'Dwuręczna (2H)' },
];

const TIER_OPTIONS: readonly SelectOption<'1' | '2' | '3' | '4' | '5'>[] = [
  { value: '1', label: 'Tier I (1)' },
  { value: '2', label: 'Tier II (2)' },
  { value: '3', label: 'Tier III (3)' },
  { value: '4', label: 'Tier IV (4)' },
  { value: '5', label: 'Tier V (5)' },
];

const ARMOR_WEIGHT_OPTIONS: readonly SelectOption<ArmorWeightClass>[] = [
  { value: 'robe', label: 'Szaty (robe)' },
  { value: 'light', label: 'Lekka (light)' },
  { value: 'medium', label: 'Średnia (medium)' },
  { value: 'heavy', label: 'Ciężka (heavy)' },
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

const EFFECT_TYPE_OPTIONS: readonly SelectOption<EffectTemplate['type']>[] = [
  { value: 'deal_damage', label: 'Zadaj obrażenia (deal_damage)' },
  { value: 'heal_hp', label: 'Lecz PŻ (heal_hp)' },
  { value: 'restore_mana', label: 'Odnów Manę (restore_mana)' },
  { value: 'spend_mana', label: 'Zużyj Manę (spend_mana)' },
  { value: 'grant_ap', label: 'Dodaj AP (grant_ap)' },
  { value: 'grant_mp', label: 'Dodaj MP (grant_mp)' },
  { value: 'apply_status', label: 'Nałóż status (apply_status)' },
  { value: 'remove_status', label: 'Usuń status (remove_status)' },
  { value: 'dispel_statuses', label: 'Rozprosz statusy (dispel_statuses)' },
  { value: 'push_entity', label: 'Odepchnij cel (push_entity)' },
  { value: 'modify_cooldown', label: 'Zmień cooldown (modify_cooldown)' },
  { value: 'bonus_harvest_yield', label: 'Bonus zbiorów (bonus_harvest_yield)' },
  { value: 'log_message', label: 'Wpis w logu (log_message)' },
];

const POLARITY_OPTIONS: readonly SelectOption<StatusPolarity>[] = [
  { value: 'debuff', label: 'Osłabienie (debuff)' },
  { value: 'buff', label: 'Wzmocnienie (buff)' },
  { value: 'neutral', label: 'Neutralny (neutral)' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function patchEntryWithOptionals(
  base: ContentEntryJson,
  patch: Record<string, unknown>,
): ContentEntryJson {
  const next: Record<string, unknown> = { ...base };
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) {
      delete next[key];
    } else {
      next[key] = val;
    }
  }
  return next as ContentEntryJson;
}

export function optionalNumberControl(
  value: number | undefined,
  defaultValue: number,
  onChange: (next: number | undefined, coalesceKey?: string) => void,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly coalesceKey?: string;
  } = {},
): HTMLElement {
  const isSet = value !== undefined;
  return el(
    'div',
    { className: 'dev-row' },
    checkboxInput(isSet, isSet ? 'Ustaw.' : 'Domyślna', (enabled) => {
      onChange(enabled ? defaultValue : undefined);
    }),
    isSet
      ? el(
          'div',
          { style: { flex: '1', minWidth: '80px' } },
          numberInput(
            value,
            (num) => onChange(num, options.coalesceKey),
            { min: options.min, max: options.max, step: options.step },
          ),
        )
      : el('span', { className: 'dev-field-hint', text: '— brak nadpisania —' }),
  );
}

function createDefaultEffectTemplate(type: EffectTemplate['type'], ctx: StudioContext): EffectTemplate {
  const firstStatusId =
    (ctx.store.getState().draftPack.registries.statuses[0]?.id as StatusId | undefined) ??
    ('status:bleeding' as StatusId);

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
      return { type: 'apply_status', target: 'target', statusId: firstStatusId, durationTurns: 2, stacks: 1 };
    case 'remove_status':
      return { type: 'remove_status', target: 'self', statusId: firstStatusId, stacksToRemove: 1 };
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

function formulaTextControl(
  value: FormulaValue,
  onChange: (next: FormulaValue) => void,
  placeholder = 'np. 5 lub stacks * 2',
): HTMLElement {
  const statusBadge = badge('OK', 'ok');
  const input = textInput(
    formatFormula(value),
    (raw) => {
      try {
        const parsed = parseFormula(raw);
        statusBadge.className = 'dev-badge dev-badge-ok';
        statusBadge.textContent = 'OK';
        onChange(parsed);
      } catch {
        statusBadge.className = 'dev-badge dev-badge-error';
        statusBadge.textContent = 'Błąd';
      }
    },
    { mono: true, placeholder },
  );
  return el('div', { className: 'dev-row' }, el('div', { style: { flex: '1' } }, input), statusBadge);
}

/**
 * Wielokrotnego użytku edytor tablicy `EffectTemplate[]` (dla `onRaiseShield`, `AbilityBlueprint.effects`, `StatusBlueprint.onTickEffects`).
 */
export function renderEffectTemplateListEditor(
  title: string,
  effects: readonly EffectTemplate[],
  ctx: StudioContext,
  onChange: (next: readonly EffectTemplate[]) => void,
): HTMLElement {
  const listEl = el('div', { className: 'dev-field-row' });

  if (effects.length === 0) {
    listEl.appendChild(el('div', { className: 'dev-field-hint', text: 'Brak zdefiniowanych efektów.' }));
  } else {
    effects.forEach((eff, idx) => {
      const updateEff = (nextEff: EffectTemplate) => {
        const copy = [...effects];
        copy[idx] = nextEff;
        onChange(copy);
      };

      const item = el('div', { className: 'dev-hook-item' });
      item.appendChild(
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row', style: { flex: '1' } },
            selectInput(eff.type, EFFECT_TYPE_OPTIONS, (nextType) => {
              updateEff(createDefaultEffectTemplate(nextType, ctx));
            }),
            'target' in eff
              ? selectInput(eff.target, TARGET_SELECTORS, (target) =>
                  updateEff({ ...eff, target } as EffectTemplate),
                )
              : null,
          ),
          btn(
            'Usuń',
            () => onChange(effects.filter((_, i) => i !== idx)),
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );

      if ('amount' in eff) {
        item.appendChild(
          fieldRow(
            'Wartość / Ilość (Formula)',
            formulaTextControl(eff.amount, (amount) => updateEff({ ...eff, amount } as EffectTemplate)),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'deal_damage') {
        item.appendChild(
          fieldRow(
            'Typ obrażeń',
            selectInput(eff.damageType, DAMAGE_TYPE_OPTIONS, (damageType) =>
              updateEff({ ...eff, damageType }),
            ),
            { inline: true },
          ),
        );
        item.appendChild(
          el(
            'div',
            { className: 'dev-row' },
            checkboxInput(Boolean(eff.ignoreArmor), 'Ignoruje pancerz (ignoreArmor)', (ignoreArmor) =>
              updateEff({ ...eff, ignoreArmor }),
            ),
            checkboxInput(Boolean(eff.isCounter), 'Kontratak (isCounter)', (isCounter) =>
              updateEff({ ...eff, isCounter }),
            ),
          ),
        );
      }

      if (eff.type === 'apply_status') {
        item.appendChild(
          fieldRow(
            'Status (statusId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'statuses',
              value: eff.statusId,
              allowEmpty: false,
              onChange: (nextId) => {
                if (nextId) updateEff({ ...eff, statusId: nextId as StatusId });
              },
            }),
          ),
        );
        item.appendChild(
          fieldRow(
            'Czas trwania (tury)',
            formulaTextControl(eff.durationTurns, (durationTurns) => updateEff({ ...eff, durationTurns })),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Ładunki (stacks)',
            formulaTextControl(eff.stacks ?? 1, (stacks) => updateEff({ ...eff, stacks })),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Źródło (sourceTarget)',
            selectInput(eff.sourceTarget ?? 'self', TARGET_SELECTORS, (sourceTarget) =>
              updateEff({ ...eff, sourceTarget }),
            ),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'remove_status') {
        item.appendChild(
          fieldRow(
            'Status (statusId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'statuses',
              value: eff.statusId,
              allowEmpty: false,
              onChange: (nextId) => {
                if (nextId) updateEff({ ...eff, statusId: nextId as StatusId });
              },
            }),
          ),
        );
        item.appendChild(
          fieldRow(
            'Usuń ładunków',
            formulaTextControl(eff.stacksToRemove ?? 1, (stacksToRemove) =>
              updateEff({ ...eff, stacksToRemove }),
            ),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'dispel_statuses') {
        item.appendChild(
          fieldRow(
            'Polaryzacja',
            selectInput(eff.polarity, POLARITY_OPTIONS, (polarity) =>
              updateEff({ ...eff, polarity }),
            ),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Maks. liczba (maxCount)',
            formulaTextControl(eff.maxCount, (maxCount) => updateEff({ ...eff, maxCount })),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'push_entity') {
        item.appendChild(
          fieldRow(
            'Od celu (fromTarget)',
            selectInput(eff.fromTarget, TARGET_SELECTORS, (fromTarget) =>
              updateEff({ ...eff, fromTarget }),
            ),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Dystans (pola)',
            formulaTextControl(eff.distance, (distance) => updateEff({ ...eff, distance })),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Obrażenia od kolizji',
            formulaTextControl(eff.collisionDamage ?? 0, (collisionDamage) =>
              updateEff({ ...eff, collisionDamage }),
            ),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'modify_cooldown') {
        item.appendChild(
          fieldRow(
            'Zdolność (lub "all")',
            textInput(
              eff.abilityId,
              (val) => updateEff({ ...eff, abilityId: (val.trim() || 'all') as AbilityId | 'all' }),
              { mono: true },
            ),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Zmiana CD (deltaTurns)',
            formulaTextControl(eff.deltaTurns, (deltaTurns) => updateEff({ ...eff, deltaTurns })),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'bonus_harvest_yield') {
        item.appendChild(
          fieldRow(
            'Dodatkowa ilość',
            formulaTextControl(eff.bonusQuantity, (bonusQuantity) =>
              updateEff({ ...eff, bonusQuantity }),
            ),
            { inline: true },
          ),
        );
      }

      if (eff.type === 'log_message') {
        item.appendChild(
          fieldRow(
            'Komunikat',
            textInput(eff.text, (text) => updateEff({ ...eff, text })),
            { inline: true },
          ),
        );
        item.appendChild(
          fieldRow(
            'Kategoria',
            selectInput(
              eff.category,
              [
                { value: 'combat', label: 'combat' },
                { value: 'status', label: 'status' },
                { value: 'ability', label: 'ability' },
                { value: 'feat', label: 'feat' },
              ],
              (category) => updateEff({ ...eff, category }),
            ),
            { inline: true },
          ),
        );
      }

      listEl.appendChild(item);
    });
  }

  return sectionCard(
    `${title} (${effects.length})`,
    btn(
      '+ Dodaj efekt',
      () => onChange([...effects, createDefaultEffectTemplate('heal_hp', ctx)]),
      { size: 'sm', variant: 'primary' },
    ),
    listEl,
  );
}

function readNum(rec: Record<string, unknown>, key: string, fallback: number): number {
  const val = rec[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function readOptNum(rec: Record<string, unknown>, key: string): number | undefined {
  const val = rec[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function readTier(rec: Record<string, unknown>): 1 | 2 | 3 | 4 | 5 {
  const t = readNum(rec, 'tier', 1);
  if (t <= 1) return 1;
  if (t >= 5) return 5;
  return Math.round(t) as 1 | 2 | 3 | 4 | 5;
}

function readWeaponBlueprint(entry: ContentEntryJson): WeaponBlueprint {
  const rec = entry as Record<string, unknown>;
  const rawScaling = isPlainRecord(rec.scaling) ? rec.scaling : {};
  const scaling: Partial<Record<StatKey, number>> = {};
  for (const s of STAT_KEYS) {
    const val = rawScaling[s.key];
    if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
      scaling[s.key] = val;
    }
  }

  return {
    id: entry.id as WeaponId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    attackCategory: (rec.attackCategory as AttackCategory) ?? 'melee',
    damageType: (rec.damageType as DamageType) ?? 'physical',
    handedness: (rec.handedness as WeaponHandedness) ?? 'one_handed',
    apCost: rec.apCost === 2 ? 2 : 1,
    manaCost: readNum(rec, 'manaCost', 0),
    baseDamageMin: readNum(rec, 'baseDamageMin', 4),
    baseDamageMax: readNum(rec, 'baseDamageMax', 7),
    scaling,
    minRange: readNum(rec, 'minRange', 1),
    maxRange: readNum(rec, 'maxRange', 1),
    requiresLineOfSight: Boolean(rec.requiresLineOfSight),
    ...(readOptNum(rec, 'baseAccuracy') !== undefined ? { baseAccuracy: readOptNum(rec, 'baseAccuracy') } : {}),
    ...(readOptNum(rec, 'optimalRange') !== undefined ? { optimalRange: readOptNum(rec, 'optimalRange') } : {}),
    ...(readOptNum(rec, 'rangeFalloffPerTile') !== undefined
      ? { rangeFalloffPerTile: readOptNum(rec, 'rangeFalloffPerTile') }
      : {}),
    ...(rec.ignoresHalfCover !== undefined ? { ignoresHalfCover: Boolean(rec.ignoresHalfCover) } : {}),
    ...(rec.ignoresUnitCover !== undefined ? { ignoresUnitCover: Boolean(rec.ignoresUnitCover) } : {}),
    ...(rec.bypassCoverCheck !== undefined ? { bypassCoverCheck: Boolean(rec.bypassCoverCheck) } : {}),
    ...(readOptNum(rec, 'armorPenetrationRatio') !== undefined
      ? { armorPenetrationRatio: readOptNum(rec, 'armorPenetrationRatio') }
      : {}),
    ...(readOptNum(rec, 'critChanceBonus') !== undefined
      ? { critChanceBonus: readOptNum(rec, 'critChanceBonus') }
      : {}),
    ...(readOptNum(rec, 'critMultiplierBonus') !== undefined
      ? { critMultiplierBonus: readOptNum(rec, 'critMultiplierBonus') }
      : {}),
    enhancementScaling: readNum(rec, 'enhancementScaling', 2),
    ...(rec.passiveScope === 'active_only' || rec.passiveScope === 'equipped_any_slot'
      ? { passiveScope: rec.passiveScope }
      : {}),
    ...(typeof rec.grantedAbilityId === 'string' ? { grantedAbilityId: rec.grantedAbilityId as AbilityId } : {}),
    ...(typeof rec.domainId === 'string' ? { domainId: rec.domainId as DomainId } : {}),
    tier: readTier(rec),
    minHeroLevel: readNum(rec, 'minHeroLevel', 1),
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `weapons` (`WeaponBlueprint`).
 */
export const WeaponEditor: DevEditorModule<'weapons'> = {
  registryKey: 'weapons',
  title: 'Bronie',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^weapon:/, '');
    const bp: WeaponBlueprint = {
      id: id as WeaponId,
      name: 'Nowa Broń',
      description: 'Opis broni i jej efektów bojowych.',
      attackCategory: 'melee',
      damageType: 'physical',
      handedness: 'one_handed',
      apCost: 1,
      manaCost: 0,
      baseDamageMin: 5,
      baseDamageMax: 8,
      scaling: { strength: 0.85 },
      minRange: 1,
      maxRange: 1,
      requiresLineOfSight: false,
      bypassCoverCheck: true,
      rangeFalloffPerTile: 0,
      enhancementScaling: 2,
      tier: 1,
      minHeroLevel: 1,
      iconKey: `weapon_${slug}`,
      tags: ['melee'],
      visual: {
        shape: 'diamond',
        primaryColor: 0x94a3b8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 2).toUpperCase() || 'Wp',
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readWeaponBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość broni',
        badge(bp.id, 'accent'),
        fieldRow('Nazwa (name)', textInput(bp.name, (name) => update({ name }, `${bp.id}.name`)), { inline: true }),
        fieldRow(
          'Opis (description)',
          textareaInput(bp.description, (description) => update({ description }, `${bp.id}.description`), {
            rows: 2,
          }),
        ),
        fieldRow(
          'Klucz ikony (iconKey)',
          textInput(bp.iconKey, (iconKey) => update({ iconKey }, `${bp.id}.iconKey`), { mono: true }),
          { inline: true },
        ),
        fieldRow('Tagi (tags)', ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags }))),
      ),
    );

    container.appendChild(
      sectionCard(
        'Klasyfikacja, koszty i zakres pasywki',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Kategoria ataku',
            selectInput(bp.attackCategory, ATTACK_CATEGORIES, (attackCategory) => update({ attackCategory })),
          ),
          fieldRow(
            'Typ obrażeń',
            selectInput(bp.damageType, DAMAGE_TYPE_OPTIONS, (damageType) => update({ damageType })),
          ),
          fieldRow(
            'Chwyt',
            selectInput(bp.handedness, HANDEDNESS_OPTIONS, (handedness) => update({ handedness })),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Koszt AP',
            selectInput(
              String(bp.apCost) as '1' | '2',
              [
                { value: '1', label: '1 AP' },
                { value: '2', label: '2 AP' },
              ],
              (val) => update({ apCost: Number(val) as ActionPointCost }),
            ),
          ),
          fieldRow(
            'Koszt Many',
            numberInput(bp.manaCost, (manaCost) => update({ manaCost: Math.max(0, Math.round(manaCost)) }, `${bp.id}.mana`), {
              min: 0,
            }),
          ),
          fieldRow(
            'Zasięg pasywki (passiveScope)',
            selectInput(
              bp.passiveScope ?? 'active_only',
              [
                { value: 'active_only', label: 'Tylko aktywny slot (active_only)' },
                { value: 'equipped_any_slot', label: 'Dowolny slot (equipped_any_slot)' },
              ],
              (passiveScope) => update({ passiveScope }),
            ),
          ),
        ),
      ),
    );

    const scalingGrid = el('div', { className: 'dev-grid-3' });
    for (const st of STAT_KEYS) {
      scalingGrid.appendChild(
        fieldRow(
          st.label,
          numberInput(
            bp.scaling[st.key] ?? 0,
            (val) => {
              const nextScaling: Partial<Record<StatKey, number>> = { ...bp.scaling };
              if (val === 0) {
                delete nextScaling[st.key];
              } else {
                nextScaling[st.key] = val;
              }
              update({ scaling: nextScaling }, `${bp.id}.scaling.${st.key}`);
            },
            { min: 0, max: 5, step: 0.05 },
          ),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Obrażenia, skalowanie i krytyki',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Min obrażenia',
            numberInput(bp.baseDamageMin, (v) => update({ baseDamageMin: Math.max(0, Math.round(v)) }, `${bp.id}.dmgMin`), {
              min: 0,
            }),
          ),
          fieldRow(
            'Max obrażenia',
            numberInput(bp.baseDamageMax, (v) => update({ baseDamageMax: Math.max(0, Math.round(v)) }, `${bp.id}.dmgMax`), {
              min: 0,
            }),
          ),
          fieldRow(
            'Skalowanie ulepszenia (+/lv)',
            numberInput(bp.enhancementScaling, (enhancementScaling) => update({ enhancementScaling }, `${bp.id}.enh`), {
              min: 0,
              step: 0.5,
            }),
          ),
        ),
        fieldRow('Wagi skalowania od statystyk (scaling)', scalingGrid),
        fieldRow(
          'Przebicie pancerza (armorPenetrationRatio)',
          optionalNumberControl(bp.armorPenetrationRatio, 0.25, (v, ck) => update({ armorPenetrationRatio: v }, ck), {
            min: 0,
            max: 1,
            step: 0.05,
            coalesceKey: `${bp.id}.apRatio`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Bonus szansy krytyka (critChanceBonus)',
          optionalNumberControl(bp.critChanceBonus, 0.08, (v, ck) => update({ critChanceBonus: v }, ck), {
            min: -0.5,
            max: 1,
            step: 0.01,
            coalesceKey: `${bp.id}.critC`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Bonus mnożnika kryta (critMultiplierBonus)',
          optionalNumberControl(bp.critMultiplierBonus, 0.25, (v, ck) => update({ critMultiplierBonus: v }, ck), {
            min: 0,
            max: 3,
            step: 0.05,
            coalesceKey: `${bp.id}.critM`,
          }),
          { inline: true },
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Zasięg, celność i osłony (Cover / LOS)',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Min zasięg (minRange)',
            numberInput(bp.minRange, (v) => update({ minRange: Math.max(1, Math.round(v)) }, `${bp.id}.minR`), { min: 1 }),
          ),
          fieldRow(
            'Max zasięg (maxRange)',
            numberInput(bp.maxRange, (v) => update({ maxRange: Math.max(1, Math.round(v)) }, `${bp.id}.maxR`), { min: 1 }),
          ),
        ),
        checkboxInput(bp.requiresLineOfSight, 'Wymaga linii widoczności (requiresLineOfSight)', (requiresLineOfSight) =>
          update({ requiresLineOfSight }),
        ),
        fieldRow(
          'Celność bazowa (baseAccuracy)',
          optionalNumberControl(bp.baseAccuracy, 0.95, (v, ck) => update({ baseAccuracy: v }, ck), {
            min: 0.1,
            max: 1.5,
            step: 0.01,
            coalesceKey: `${bp.id}.acc`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Optymalny zasięg (optimalRange)',
          optionalNumberControl(bp.optimalRange, 3.5, (v, ck) => update({ optimalRange: v }, ck), {
            min: 0,
            max: 12,
            step: 0.5,
            coalesceKey: `${bp.id}.optR`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Spadek celności / pole (rangeFalloffPerTile)',
          optionalNumberControl(bp.rangeFalloffPerTile, 0.05, (v, ck) => update({ rangeFalloffPerTile: v }, ck), {
            min: 0,
            max: 0.5,
            step: 0.01,
            coalesceKey: `${bp.id}.falloff`,
          }),
          { inline: true },
        ),
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(Boolean(bp.ignoresHalfCover), 'Ignoruje półosłonę (ignoresHalfCover)', (v) =>
            update({ ignoresHalfCover: v ? true : undefined }),
          ),
          checkboxInput(Boolean(bp.ignoresUnitCover), 'Ignoruje osłonę jednostek (ignoresUnitCover)', (v) =>
            update({ ignoresUnitCover: v ? true : undefined }),
          ),
          checkboxInput(Boolean(bp.bypassCoverCheck), 'Omija sprawdzanie osłon (bypassCoverCheck)', (v) =>
            update({ bypassCoverCheck: v ? true : undefined }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Progresja, domena i zdolność z broni',
        null,
        fieldRow(
          'Nadawana zdolność (grantedAbilityId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'abilities',
            value: bp.grantedAbilityId,
            allowEmpty: true,
            onChange: (grantedAbilityId) => update({ grantedAbilityId }),
          }),
        ),
        fieldRow(
          'Domena (domainId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'domains',
            value: bp.domainId,
            allowEmpty: true,
            onChange: (domainId) => update({ domainId }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Tier (1..5)',
            selectInput(String(bp.tier) as '1' | '2' | '3' | '4' | '5', TIER_OPTIONS, (v) =>
              update({ tier: Number(v) as 1 | 2 | 3 | 4 | 5 }),
            ),
          ),
          fieldRow(
            'Min. poziom bohatera (minHeroLevel)',
            numberInput(bp.minHeroLevel, (v) => update({ minHeroLevel: Math.max(1, Math.min(20, Math.round(v))) }, `${bp.id}.minLv`), {
              min: 1,
              max: 20,
            }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Wygląd (VisualSpec)',
        null,
        ctx.renderVisualSpecEditor(bp.visual, (visual, coalesceKey) => update({ visual }, coalesceKey)),
      ),
    );

    container.appendChild(
      sectionCard(
        'Hooki bojowe broni (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },
};

function readArmorBlueprint(entry: ContentEntryJson): ArmorBlueprint {
  const rec = entry as Record<string, unknown>;
  return {
    id: entry.id as ArmorId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    weightClass: (rec.weightClass as ArmorWeightClass) ?? 'medium',
    armorRating: readNum(rec, 'armorRating', 3),
    armorPerEnhancement: readNum(rec, 'armorPerEnhancement', 1),
    maxHpBonus: readNum(rec, 'maxHpBonus', 0),
    maxManaBonus: readNum(rec, 'maxManaBonus', 0),
    movementPenalty: readNum(rec, 'movementPenalty', 0),
    evasionModifier: readNum(rec, 'evasionModifier', 0),
    ...(typeof rec.domainId === 'string' ? { domainId: rec.domainId as DomainId } : {}),
    tier: readTier(rec),
    minHeroLevel: readNum(rec, 'minHeroLevel', 1),
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `armors` (`ArmorBlueprint`).
 */
export const ArmorEditor: DevEditorModule<'armors'> = {
  registryKey: 'armors',
  title: 'Pancerze',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^armor:/, '');
    const bp: ArmorBlueprint = {
      id: id as ArmorId,
      name: 'Nowy Pancerz',
      description: 'Opis pancerza i jego premii ochronnych.',
      weightClass: 'medium',
      armorRating: 4,
      armorPerEnhancement: 1,
      maxHpBonus: 8,
      maxManaBonus: 0,
      movementPenalty: 0,
      evasionModifier: 0,
      tier: 1,
      minHeroLevel: 1,
      iconKey: `armor_${slug}`,
      tags: ['medium'],
      visual: {
        shape: 'square',
        primaryColor: 0x64748b,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 2).toUpperCase() || 'Ar',
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readArmorBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość pancerza',
        badge(bp.id, 'accent'),
        fieldRow('Nazwa (name)', textInput(bp.name, (name) => update({ name }, `${bp.id}.name`)), { inline: true }),
        fieldRow(
          'Opis (description)',
          textareaInput(bp.description, (description) => update({ description }, `${bp.id}.description`), {
            rows: 2,
          }),
        ),
        fieldRow(
          'Klucz ikony (iconKey)',
          textInput(bp.iconKey, (iconKey) => update({ iconKey }, `${bp.id}.iconKey`), { mono: true }),
          { inline: true },
        ),
        fieldRow('Tagi (tags)', ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags }))),
      ),
    );

    container.appendChild(
      sectionCard(
        'Parametry ochronne i modyfikatory',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Klasa wagowa (weightClass)',
            selectInput(bp.weightClass, ARMOR_WEIGHT_OPTIONS, (weightClass) => update({ weightClass })),
          ),
          fieldRow(
            'Pancerz bazowy (armorRating)',
            numberInput(bp.armorRating, (armorRating) => update({ armorRating }, `${bp.id}.ar`), { step: 1 }),
          ),
          fieldRow(
            'Pancerz / ulepszenie',
            numberInput(bp.armorPerEnhancement, (armorPerEnhancement) => update({ armorPerEnhancement }, `${bp.id}.arEnh`), {
              step: 0.5,
            }),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Bonus Max PŻ (maxHpBonus)',
            numberInput(bp.maxHpBonus, (maxHpBonus) => update({ maxHpBonus }, `${bp.id}.hp`), { step: 1 }),
          ),
          fieldRow(
            'Bonus Max Many (maxManaBonus)',
            numberInput(bp.maxManaBonus, (maxManaBonus) => update({ maxManaBonus }, `${bp.id}.mana`), { step: 1 }),
          ),
          fieldRow(
            'Kara ruchu (movementPenalty)',
            numberInput(bp.movementPenalty, (movementPenalty) => update({ movementPenalty }, `${bp.id}.mp`), { step: 1 }),
          ),
          fieldRow(
            'Modyfikator uniku (evasionModifier)',
            numberInput(bp.evasionModifier, (evasionModifier) => update({ evasionModifier }, `${bp.id}.ev`), {
              step: 0.01,
            }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Progresja i domena',
        null,
        fieldRow(
          'Domena (domainId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'domains',
            value: bp.domainId,
            allowEmpty: true,
            onChange: (domainId) => update({ domainId }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Tier (1..5)',
            selectInput(String(bp.tier) as '1' | '2' | '3' | '4' | '5', TIER_OPTIONS, (v) =>
              update({ tier: Number(v) as 1 | 2 | 3 | 4 | 5 }),
            ),
          ),
          fieldRow(
            'Min. poziom bohatera',
            numberInput(bp.minHeroLevel, (v) => update({ minHeroLevel: Math.max(1, Math.min(20, Math.round(v))) }, `${bp.id}.minLv`), {
              min: 1,
              max: 20,
            }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Wygląd (VisualSpec)',
        null,
        ctx.renderVisualSpecEditor(bp.visual, (visual, coalesceKey) => update({ visual }, coalesceKey)),
      ),
    );

    container.appendChild(
      sectionCard(
        'Hooki bojowe pancerza (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },
};

function readShieldBlueprint(entry: ContentEntryJson): ShieldBlueprint {
  const rec = entry as Record<string, unknown>;
  const onRaiseShield = Array.isArray(rec.onRaiseShield)
    ? (rec.onRaiseShield as HookRuleBlueprint[])
    : [];

  return {
    id: entry.id as ShieldId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    armorRating: readNum(rec, 'armorRating', 2),
    armorPerEnhancement: readNum(rec, 'armorPerEnhancement', 1),
    blockChance: readNum(rec, 'blockChance', 0.2),
    blockChancePerEnhancement: readNum(rec, 'blockChancePerEnhancement', 0.02),
    blockDamageReduction: readNum(rec, 'blockDamageReduction', 0.45),
    raiseShieldBonusBlock: readNum(rec, 'raiseShieldBonusBlock', 0.2),
    raiseShieldBonusArmor: readNum(rec, 'raiseShieldBonusArmor', 3),
    ...(typeof rec.domainId === 'string' ? { domainId: rec.domainId as DomainId } : {}),
    tier: readTier(rec),
    minHeroLevel: readNum(rec, 'minHeroLevel', 1),
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
    ...(onRaiseShield.length > 0 ? { onRaiseShield } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `shields` (`ShieldBlueprint`) z obsługą `onRaiseShield`.
 */
export const ShieldEditor: DevEditorModule<'shields'> = {
  registryKey: 'shields',
  title: 'Tarcze',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^shield:/, '');
    const bp: ShieldBlueprint = {
      id: id as ShieldId,
      name: 'Nowa Tarcza',
      description: 'Opis tarczy, parametrów bloku i efektów podniesienia tarczy.',
      armorRating: 3,
      armorPerEnhancement: 1,
      blockChance: 0.2,
      blockChancePerEnhancement: 0.02,
      blockDamageReduction: 0.45,
      raiseShieldBonusBlock: 0.2,
      raiseShieldBonusArmor: 3,
      tier: 1,
      minHeroLevel: 1,
      iconKey: `shield_${slug}`,
      tags: ['shield'],
      visual: {
        shape: 'circle',
        primaryColor: 0x38bdf8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 2).toUpperCase() || 'Sh',
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readShieldBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość tarczy',
        badge(bp.id, 'accent'),
        fieldRow('Nazwa (name)', textInput(bp.name, (name) => update({ name }, `${bp.id}.name`)), { inline: true }),
        fieldRow(
          'Opis (description)',
          textareaInput(bp.description, (description) => update({ description }, `${bp.id}.description`), {
            rows: 2,
          }),
        ),
        fieldRow(
          'Klucz ikony (iconKey)',
          textInput(bp.iconKey, (iconKey) => update({ iconKey }, `${bp.id}.iconKey`), { mono: true }),
          { inline: true },
        ),
        fieldRow('Tagi (tags)', ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags }))),
      ),
    );

    container.appendChild(
      sectionCard(
        'Parametry bloku, pancerza i akcji Podnieś Tarczę',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Pancerz bazowy (armorRating)',
            numberInput(bp.armorRating, (armorRating) => update({ armorRating }, `${bp.id}.ar`), { step: 1 }),
          ),
          fieldRow(
            'Pancerz / ulepszenie',
            numberInput(bp.armorPerEnhancement, (armorPerEnhancement) => update({ armorPerEnhancement }, `${bp.id}.arEnh`), {
              step: 0.5,
            }),
          ),
          fieldRow(
            'Szansa bloku (blockChance)',
            numberInput(bp.blockChance, (blockChance) => update({ blockChance }, `${bp.id}.bc`), {
              min: 0,
              max: 1,
              step: 0.01,
            }),
          ),
          fieldRow(
            'Blok / ulepszenie',
            numberInput(bp.blockChancePerEnhancement, (blockChancePerEnhancement) => update({ blockChancePerEnhancement }, `${bp.id}.bcEnh`), {
              min: 0,
              max: 1,
              step: 0.01,
            }),
          ),
          fieldRow(
            'Redukcja obrażeń przy bloku',
            numberInput(bp.blockDamageReduction, (blockDamageReduction) => update({ blockDamageReduction }, `${bp.id}.bdr`), {
              min: 0,
              max: 1,
              step: 0.05,
            }),
          ),
          fieldRow(
            'Bonus bloku "Obrona" (raiseShieldBonusBlock)',
            numberInput(bp.raiseShieldBonusBlock, (raiseShieldBonusBlock) => update({ raiseShieldBonusBlock }, `${bp.id}.rsb`), {
              min: 0,
              max: 1,
              step: 0.01,
            }),
          ),
          fieldRow(
            'Bonus pancerza "Obrona" (raiseShieldBonusArmor)',
            numberInput(bp.raiseShieldBonusArmor, (raiseShieldBonusArmor) => update({ raiseShieldBonusArmor }, `${bp.id}.rsa`), {
              step: 1,
            }),
          ),
        ),
      ),
    );

    container.appendChild(
      sectionCard(
        'Progresja i domena',
        null,
        fieldRow(
          'Domena (domainId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'domains',
            value: bp.domainId,
            allowEmpty: true,
            onChange: (domainId) => update({ domainId }),
          }),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Tier (1..5)',
            selectInput(String(bp.tier) as '1' | '2' | '3' | '4' | '5', TIER_OPTIONS, (v) =>
              update({ tier: Number(v) as 1 | 2 | 3 | 4 | 5 }),
            ),
          ),
          fieldRow(
            'Min. poziom bohatera',
            numberInput(bp.minHeroLevel, (v) => update({ minHeroLevel: Math.max(1, Math.min(20, Math.round(v))) }, `${bp.id}.minLv`), {
              min: 1,
              max: 20,
            }),
          ),
        ),
      ),
    );

    // Edytor reguł onRaiseShield
    const raiseRules = bp.onRaiseShield ?? [];
    const raiseList = el('div', { className: 'dev-field-row' });
    if (raiseRules.length === 0) {
      raiseList.appendChild(
        el('div', {
          className: 'dev-field-hint',
          text: 'Brak dodatkowych reguł onRaiseShield przy użyciu akcji Podnieś Tarczę.',
        }),
      );
    } else {
      raiseRules.forEach((rule, rIdx) => {
        const updateRule = (patchRule: Partial<HookRuleBlueprint>) => {
          const next = [...raiseRules];
          next[rIdx] = { ...rule, ...patchRule };
          update({ onRaiseShield: next });
        };

        raiseList.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              badge(`Reguła onRaiseShield #${rIdx + 1}`, 'accent'),
              btn(
                'Usuń regułę',
                () => {
                  const remaining = raiseRules.filter((_, i) => i !== rIdx);
                  update({ onRaiseShield: remaining.length > 0 ? remaining : undefined });
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
            checkboxInput(Boolean(rule.when), 'Warunek aktywacji (when)', (hasWhen) => {
              updateRule({ when: hasWhen ? { kind: 'always', value: true } : undefined });
            }),
            rule.when
              ? ctx.renderConditionEditor(rule.when, (when) => updateRule({ when }))
              : null,
            renderEffectTemplateListEditor(
              'Efekty po podniesieniu tarczy',
              rule.effects ?? [],
              ctx,
              (effects) => updateRule({ effects }),
            ),
          ),
        );
      });
    }

    container.appendChild(
      sectionCard(
        `Reguły akcji Podnieś Tarczę (onRaiseShield: ${raiseRules.length})`,
        btn(
          '+ Dodaj regułę onRaiseShield',
          () => update({ onRaiseShield: [...raiseRules, { effects: [] }] }),
          { size: 'sm', variant: 'primary' },
        ),
        raiseList,
      ),
    );

    container.appendChild(
      sectionCard(
        'Wygląd (VisualSpec)',
        null,
        ctx.renderVisualSpecEditor(bp.visual, (visual, coalesceKey) => update({ visual }, coalesceKey)),
      ),
    );

    container.appendChild(
      sectionCard(
        'Hooki bojowe tarczy (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },
};
