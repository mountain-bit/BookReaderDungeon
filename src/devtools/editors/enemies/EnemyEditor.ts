import type { GameBalanceConfig as CoreGameBalanceConfig } from '../../../game/core/balance/balanceConfig';
import type { EnemyScalingConfig } from '../../../game/core/balance/balanceCombatWorldTypes';
import { evaluateNumericCurve } from '../../../game/core/balance/curves';
import type {
  AiBehaviorBlueprint,
  EnemyBlueprint,
  EnemyBlueprintBase,
  EnemyWeaponProfileBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type { CombatHookBlueprint } from '../../../game/core/blueprints/dsl/combatHooks';
import type { LootDropEntry } from '../../../game/core/registry/definitions';
import type {
  AbilityId,
  AiBehaviorId,
  AttackCategory,
  BaseStats,
  BossId,
  DamageType,
  DomainId,
  DreamItemId,
  EnemyId,
  StatKey,
  VisualSpec,
} from '../../../game/core/shared/types';
import {
  CHARACTER_TEXTURE_SIZE,
  drawCharacterToSurface,
} from '../../../game/visual/characterSpriteDrawer';
import type { ContentEntryJson, GameBalanceConfig } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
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
  textareaInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

export const ATTACK_CATEGORY_OPTIONS: readonly SelectOption<AttackCategory>[] = [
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
  { value: 'true', label: 'Nieuchronne (true)' },
];

export const STAT_KEYS_META: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'speed', label: 'Szybkość (speed)' },
  { key: 'reflex', label: 'Refleks (reflex)' },
  { key: 'strength', label: 'Siła (strength)' },
  { key: 'agility', label: 'Zręczność (agility)' },
  { key: 'intelligence', label: 'Inteligencja (intelligence)' },
];

const DEFAULT_BASE_STATS: BaseStats = {
  speed: 8,
  reflex: 8,
  strength: 8,
  agility: 8,
  intelligence: 6,
};

const DEFAULT_ENEMY_VISUAL: VisualSpec = {
  shape: 'square',
  primaryColor: 0x334155,
  accentColor: 0x38bdf8,
  character: {
    bodyStyle: 'agile',
    headgear: 'hood',
    weaponArchetype: 'sword_shield',
    secondaryColor: 0x1e293b,
    weaponColor: 0xe2e8f0,
    eyeColor: 0xfacc15,
    isBoss: false,
  },
};

const enemyUiStateById = new Map<string, { elitePreview: boolean }>();

function getEnemyUiState(entryId: string): { elitePreview: boolean } {
  let st = enemyUiStateById.get(entryId);
  if (!st) {
    st = { elitePreview: false };
    enemyUiStateById.set(entryId, st);
  }
  return st;
}

/**
 * Usuwa klucz z płytkiej kopii obiektu, zapewniając czysty JSON bez wartości `undefined`.
 */
export function omitRecordKey<T extends object>(
  obj: T,
  key: keyof T | string,
): T {
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k !== key && v !== undefined) {
      next[k] = v;
    }
  }
  return next as T;
}

/**
 * Zwraca obiekt z ustawionym kluczem (gdy wartość !== undefined) lub usuniętym kluczem.
 */
export function withOptionalField<T extends object, K extends keyof T>(
  obj: T,
  key: K,
  value: T[K] | undefined,
): T {
  if (value === undefined) {
    return omitRecordKey(obj, key as string);
  }
  return { ...obj, [key]: value };
}

function asEnemyBase<TId extends EnemyId | BossId>(
  entry: ContentEntryJson,
): EnemyBlueprintBase<TId> {
  return entry as unknown as EnemyBlueprintBase<TId>;
}

/**
 * Renderuje podgląd sylwetki 64×64 na Canvas 2D przy użyciu `createCanvas2dDrawSurface` i `drawCharacterToSurface`.
 */
export function renderCharacterSpriteCanvas(
  visual: VisualSpec | undefined,
  displaySize = 112,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = displaySize;
  canvas.height = displaySize;
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d || !visual) {
    return canvas;
  }
  ctx2d.save();
  ctx2d.scale(displaySize / CHARACTER_TEXTURE_SIZE, displaySize / CHARACTER_TEXTURE_SIZE);
  const surface = createCanvas2dDrawSurface(ctx2d);
  drawCharacterToSurface(surface, visual, CHARACTER_TEXTURE_SIZE);
  ctx2d.restore();
  return canvas;
}

/**
 * Renderuje edytor opcjonalnego pola liczbowego z przyciskiem czyszczenia.
 */
export function renderOptionalNumberControl(
  value: number | undefined,
  onChange: (next: number | undefined) => void,
  options: {
    readonly placeholder?: string;
    readonly defaultOnEnable?: number;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly inheritedHint?: string;
  } = {},
): HTMLElement {
  const row = el('div', { className: 'dev-row' });
  if (value === undefined) {
    const addBtn = btn(
      `+ Ustaw (${options.placeholder ?? String(options.defaultOnEnable ?? 0)})`,
      () => onChange(options.defaultOnEnable ?? 0),
      { size: 'sm', variant: 'ghost' },
    );
    row.appendChild(addBtn);
    if (options.inheritedHint) {
      row.appendChild(badge(options.inheritedHint, 'accent'));
    }
    return row;
  }

  const num = numberInput(value, (next) => onChange(next), {
    min: options.min,
    max: options.max,
    step: options.step,
  });
  num.style.flex = '1';
  const clearBtn = btn('×', () => onChange(undefined), {
    size: 'sm',
    variant: 'danger',
    title: 'Wyczyść opcjonalną wartość',
  });
  row.append(num, clearBtn);
  if (options.inheritedHint) {
    row.appendChild(badge(options.inheritedHint, 'accent'));
  }
  return row;
}

/**
 * Renderuje dynamiczny edytor mapy `Record<DomainId, number>` (np. `domainAffinity` lub `guaranteedDomainPoints`).
 */
export function renderDomainNumberMapEditor(
  value: Partial<Record<DomainId, number>>,
  ctx: StudioContext,
  onChange: (next: Partial<Record<DomainId, number>>) => void,
  options: {
    readonly emptyText?: string;
    readonly syncFromDomains?: readonly DomainId[];
  } = {},
): HTMLElement {
  const domains = ctx.store.getState().draftPack.registries.domains;
  const domainMap = new Map(domains.map((d) => [d.id, d]));
  const root = el('div', { className: 'dev-field-row' });

  const entries = Object.entries(value).filter(
    (pair): pair is [DomainId, number] => typeof pair[1] === 'number',
  );

  if (entries.length === 0) {
    root.appendChild(
      el('div', {
        className: 'dev-field-hint',
        text: options.emptyText ?? 'Brak przypisanych wag domenowych.',
      }),
    );
  } else {
    for (const [domId, weight] of entries) {
      const domEntry = domainMap.get(domId);
      const row = el(
        'div',
        { className: 'dev-row' },
        el('span', {
          className: domEntry ? 'dev-chip' : 'dev-badge dev-badge-error',
          text: domEntry ? `${domEntry.name} (${domId})` : `⚠ ${domId}`,
          style: { minWidth: '185px' },
        }),
        el(
          'div',
          { style: { width: '110px' } },
          numberInput(
            weight,
            (nextWeight) => {
              onChange({ ...value, [domId]: nextWeight });
            },
            { min: 0, step: 1 },
          ),
        ),
        btn(
          'Usuń',
          () => {
            onChange(omitRecordKey(value as Record<string, number>, domId));
          },
          { size: 'sm', variant: 'danger' },
        ),
      );
      root.appendChild(row);
    }
  }

  const availableDomains = domains.filter((d) => value[d.id as DomainId] === undefined);
  const addRow = el('div', { className: 'dev-row' });
  if (availableDomains.length > 0) {
    const sel = document.createElement('select');
    sel.className = 'dev-select';
    sel.style.flex = '1';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '+ Dodaj domenę...';
    sel.appendChild(placeholder);
    for (const d of availableDomains) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = `${d.name} (${d.id})`;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      if (!sel.value) return;
      onChange({ ...value, [sel.value as DomainId]: 5 });
    });
    addRow.appendChild(sel);
  }

  if (options.syncFromDomains && options.syncFromDomains.length > 0) {
    addRow.appendChild(
      btn(
        'Synchronizuj z domainAffinities',
        () => {
          const next: Partial<Record<DomainId, number>> = { ...value };
          for (const domId of options.syncFromDomains ?? []) {
            if (next[domId] === undefined) {
              next[domId] = 5;
            }
          }
          onChange(next);
        },
        { size: 'sm', variant: 'ghost' },
      ),
    );
  }

  if (addRow.childNodes.length > 0) {
    root.appendChild(addRow);
  }
  return root;
}

/**
 * Dynamiczny edytor nadpisań `aiParams` dopasowany do `paramSchema` i `defaultParams` wybranego zachowania AI.
 */
export function renderAiParamsOverrideEditor(
  aiBehaviorId: string,
  params: Readonly<Record<string, number>> | undefined,
  ctx: StudioContext,
  onChange: (nextParams: Readonly<Record<string, number>> | undefined, coalesceKey?: string) => void,
  coalescePrefix = 'aiParams',
): HTMLElement {
  const aiBehaviors = ctx.store.getState().draftPack.registries.aiBehaviors as unknown as readonly AiBehaviorBlueprint[];
  const aiDef = aiBehaviors.find((b) => b.id === aiBehaviorId);
  const schemaFields = aiDef?.paramSchema ?? [];
  const defaultParams = aiDef?.defaultParams ?? {};
  const currentParams: Record<string, number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (typeof v === 'number') {
      currentParams[k] = v;
    }
  }

  const root = el('div', { className: 'dev-field-row' });
  const schemaKeys = new Set<string>();

  if (aiDef) {
    root.appendChild(
      el(
        'div',
        { className: 'dev-row' },
        badge(`Schemat AI: ${aiDef.name}`, 'accent'),
        el('span', {
          className: 'dev-field-hint',
          text:
            schemaFields.length > 0
              ? `${schemaFields.length} parametrów w paramSchema`
              : 'Brak paramSchema — użyj własnych kluczy lub defaultParams.',
        }),
      ),
    );
  }

  const updateKey = (key: string, val: number) => {
    onChange({ ...currentParams, [key]: val }, `${coalescePrefix}.${key}`);
  };

  const clearKey = (key: string) => {
    const next = omitRecordKey(currentParams, key);
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };

  for (const field of schemaFields) {
    schemaKeys.add(field.key);
    const hasOverride = currentParams[field.key] !== undefined;
    const defaultVal = defaultParams[field.key];
    const displayVal = currentParams[field.key] ?? defaultVal ?? field.min ?? 0;

    const min = field.min ?? 0;
    const max = field.max ?? Math.max(20, displayVal * 2 || 20);
    const step = field.step ?? 1;

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(Math.min(max, Math.max(min, displayVal)));
    slider.style.flex = '1';
    slider.addEventListener('input', () => {
      const parsed = Number(slider.value);
      if (Number.isFinite(parsed)) {
        updateKey(field.key, parsed);
      }
    });

    const num = numberInput(displayVal, (v) => updateKey(field.key, v), {
      min: field.min,
      max: field.max,
      step: field.step,
    });
    num.style.width = '78px';

    const row = el(
      'div',
      { className: 'dev-hook-item' },
      el(
        'div',
        { className: 'dev-row-between' },
        el(
          'div',
          { className: 'dev-row' },
          el('strong', { text: field.label || field.key }),
          el('code', { className: 'dev-entry-row-id', text: field.key }),
        ),
        el(
          'div',
          { className: 'dev-row' },
          hasOverride
            ? badge('Nadpisane', 'warn')
            : badge(`Domyślne: ${defaultVal ?? '—'}`, 'default'),
          hasOverride
            ? btn('Reset', () => clearKey(field.key), { size: 'sm', variant: 'ghost' })
            : null,
        ),
      ),
      el('div', { className: 'dev-row' }, slider, num),
      field.description
        ? el('div', { className: 'dev-field-hint', text: field.description })
        : null,
    );
    root.appendChild(row);
  }

  // Dodatkowe klucze z defaultParams nieobecne w paramSchema
  for (const [k, defVal] of Object.entries(defaultParams)) {
    if (schemaKeys.has(k)) continue;
    schemaKeys.add(k);
    const hasOverride = currentParams[k] !== undefined;
    const displayVal = currentParams[k] ?? defVal;
    const num = numberInput(displayVal, (v) => updateKey(k, v), { step: 0.1 });
    num.style.width = '90px';

    root.appendChild(
      el(
        'div',
        { className: 'dev-row-between' },
        el('div', { className: 'dev-row' }, el('code', { text: k }), badge(`domyślne: ${defVal}`, 'default')),
        el(
          'div',
          { className: 'dev-row' },
          num,
          hasOverride ? btn('Reset', () => clearKey(k), { size: 'sm', variant: 'ghost' }) : null,
        ),
      ),
    );
  }

  // Własne klucze zdefiniowane bezpośrednio na wpisie
  for (const [k, val] of Object.entries(currentParams)) {
    if (schemaKeys.has(k)) continue;
    const num = numberInput(val, (v) => updateKey(k, v), { step: 0.1 });
    num.style.width = '90px';
    root.appendChild(
      el(
        'div',
        { className: 'dev-row-between' },
        el('div', { className: 'dev-row' }, el('code', { text: k }), badge('Własny klucz', 'accent')),
        el(
          'div',
          { className: 'dev-row' },
          num,
          btn('×', () => clearKey(k), { size: 'sm', variant: 'danger' }),
        ),
      ),
    );
  }

  // Dodaj własny klucz AI param
  let newKey = '';
  let newVal = 1;
  const keyInput = textInput('', (v) => {
    newKey = v;
  }, { mono: true, placeholder: 'np. customWeight' });
  keyInput.style.flex = '1';
  const valInput = numberInput(newVal, (v) => {
    newVal = v;
  }, { step: 0.1 });
  valInput.style.width = '88px';

  root.appendChild(
    el(
      'div',
      { className: 'dev-row' },
      keyInput,
      valInput,
      btn(
        '+ Dodaj parametr AI',
        () => {
          const clean = newKey.trim();
          if (!clean) return;
          updateKey(clean, newVal);
        },
        { size: 'sm', variant: 'primary' },
      ),
    ),
  );

  return root;
}

/**
 * Zwraca efektywny profil broni (jeśli wybrano istniejący `weaponProfileId`).
 */
export function findEnemyWeaponProfile(
  weaponProfileId: string | undefined,
  ctx: StudioContext,
): EnemyWeaponProfileBlueprint | undefined {
  if (!weaponProfileId) return undefined;
  const profiles = ctx.store.getState().draftPack.libraries
    .enemyWeaponProfiles as unknown as readonly EnemyWeaponProfileBlueprint[];
  return profiles.find((p) => p.id === weaponProfileId);
}

function getEnemiesScalingSection(balance: GameBalanceConfig): EnemyScalingConfig {
  return balance.enemies as unknown as EnemyScalingConfig;
}

/**
 * Wylicza podgląd skalowania statystyk przeciwnika lub bossa na poziomach `1..maxLevel`.
 */
export function computeScaledEnemyPreviewRows(
  entry: EnemyBlueprintBase<EnemyId | BossId>,
  ctx: StudioContext,
  options: {
    readonly isBoss: boolean;
    readonly isElite?: boolean;
    readonly maxLevel?: number;
  },
): readonly {
  readonly level: number;
  readonly hp: number;
  readonly damageMin: number;
  readonly damageMax: number;
  readonly armor: number;
  readonly evasion: number;
  readonly xp: number;
  readonly essenceMin: number;
  readonly essenceMax: number;
}[] {
  const maxLevel = Math.max(1, options.maxLevel ?? 15);
  const state = ctx.store.getState();
  const balance = state.draftBalance as unknown as CoreGameBalanceConfig;
  const profile = findEnemyWeaponProfile(entry.weaponProfileId, ctx);
  const rawDmgMin = profile ? profile.damageMin : entry.damageMin;
  const rawDmgMax = profile ? profile.damageMax : entry.damageMax;

  const scaling = options.isBoss ? balance.bosses : balance.enemies;
  const enemyCfg = getEnemiesScalingSection(state.draftBalance);
  const elite = !options.isBoss && Boolean(options.isElite);
  const hpMult = elite ? enemyCfg.eliteModifiers.hpMultiplier : 1;
  const dmgMult = elite ? enemyCfg.eliteModifiers.damageMultiplier : 1;
  const armorBonus = elite ? enemyCfg.eliteModifiers.armorBonus : 0;
  const xpMult = elite ? enemyCfg.eliteModifiers.xpMultiplier : 1;
  const essMult = elite ? enemyCfg.eliteModifiers.essenceMultiplier : 1;

  const rows = [];
  for (let lvl = 1; lvl <= maxLevel; lvl += 1) {
    const hpScale = evaluateNumericCurve(scaling.hpCurve, lvl);
    const dmgScale = evaluateNumericCurve(scaling.damageCurve, lvl);
    const xpScale = evaluateNumericCurve(scaling.xpCurve, lvl);
    const essScale = evaluateNumericCurve(scaling.essenceCurve, lvl);

    const hp = Math.max(1, Math.round(entry.baseHp * hpScale * hpMult));
    const dmgMin = Math.max(1, Math.round(rawDmgMin * dmgScale * dmgMult));
    const dmgMax = Math.max(dmgMin, Math.round(rawDmgMax * dmgScale * dmgMult));
    const armor =
      entry.baseArmor +
      Math.floor(Math.max(0, lvl - 1) * scaling.armorPerLevel) +
      armorBonus;
    const evasion = Math.min(
      enemyCfg.caps.maxEvasion,
      entry.baseEvasion + Math.max(0, lvl - 1) * scaling.evasionPerLevel,
    );
    const xp = Math.max(0, Math.round(entry.xpReward * xpScale * xpMult));
    const essenceMin =
      entry.essenceMax <= 0
        ? 0
        : Math.max(0, Math.round(Math.min(entry.essenceMin, entry.essenceMax) * essScale * essMult));
    const essenceMax =
      entry.essenceMax <= 0 ? 0 : Math.max(essenceMin, Math.round(entry.essenceMax * essScale * essMult));

    rows.push({
      level: lvl,
      hp,
      damageMin: dmgMin,
      damageMax: dmgMax,
      armor,
      evasion,
      xp,
      essenceMin,
      essenceMax,
    });
  }
  return rows;
}

/**
 * Renderuje kartę tabeli podglądu skalowania dla poziomów 1..15 (z przełącznikiem Elity dla wrogów).
 */
export function renderEnemyLevelScalingCard(
  entry: EnemyBlueprintBase<EnemyId | BossId>,
  ctx: StudioContext,
  isBoss: boolean,
): HTMLElement {
  const uiState = getEnemyUiState(entry.id);
  const wrap = el('div', { className: 'dev-field-row' });

  const drawTable = () => {
    clearChildren(wrap);
    const rows = computeScaledEnemyPreviewRows(entry, ctx, {
      isBoss,
      isElite: !isBoss && uiState.elitePreview,
      maxLevel: 15,
    });
    const tableWrap = el('div', { className: 'dev-table-wrap' });
    const table = el('table', { className: 'dev-table' });
    const thead = el(
      'thead',
      undefined,
      el(
        'tr',
        undefined,
        el('th', { text: 'Poz.' }),
        el('th', { text: 'HP' }),
        el('th', { text: 'DMG' }),
        el('th', { text: 'Armor' }),
        el('th', { text: 'Evasion' }),
        el('th', { text: 'XP' }),
        el('th', { text: 'Esencja' }),
      ),
    );
    const tbody = el('tbody');
    for (const r of rows) {
      tbody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: String(r.level) }),
          el('td', { text: String(r.hp) }),
          el('td', { text: `${r.damageMin}–${r.damageMax}` }),
          el('td', { text: String(r.armor) }),
          el('td', { text: `${Math.round(r.evasion * 100)}%` }),
          el('td', { text: String(r.xp) }),
          el('td', { text: `${r.essenceMin}–${r.essenceMax}` }),
        ),
      );
    }
    table.append(thead, tbody);
    tableWrap.appendChild(table);
    wrap.appendChild(tableWrap);
  };

  drawTable();

  const headerActions = !isBoss
    ? checkboxInput(uiState.elitePreview, 'Podgląd Elitarny (Elite)', (checked) => {
        uiState.elitePreview = checked;
        drawTable();
      })
    : badge('Krzywa balance.bosses', 'accent');

  return sectionCard(
    'Podgląd skalowania Poziomy 1–15 (HP / DMG / XP)',
    headerActions,
    wrap,
  );
}

/**
 * Renderuje wszystkie wspólne sekcje formularza `EnemyBlueprintBase` (współdzielone przez `EnemyEditor` i `BossEditor`).
 */
export function renderEnemyBaseFormSections<TId extends EnemyId | BossId>(
  container: HTMLElement,
  rawEntry: ContentEntryJson,
  ctx: StudioContext,
  onChange: (next: ContentEntryJson, opts?: { readonly coalesceKey?: string }) => void,
  options: { readonly isBoss: boolean },
): void {
  const entry = asEnemyBase<TId>(rawEntry);

  const commit = (
    nextObj: EnemyBlueprintBase<TId>,
    coalesceKey?: string,
  ): void => {
    onChange(nextObj as unknown as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
  };

  const patch = (
    fields: Partial<EnemyBlueprintBase<TId>>,
    coalesceKey?: string,
  ): void => {
    commit({ ...entry, ...fields }, coalesceKey);
  };

  const patchOpt = <K extends keyof EnemyBlueprintBase<TId>>(
    key: K,
    value: EnemyBlueprintBase<TId>[K] | undefined,
    coalesceKey?: string,
  ): void => {
    commit(withOptionalField(entry, key, value), coalesceKey);
  };

  // 1. Tożsamość i opis
  container.appendChild(
    sectionCard(
      options.isBoss ? 'Tożsamość Bossa' : 'Tożsamość Przeciwnika',
      badge(entry.id, 'accent'),
      fieldRow(
        'ID wpisu (zmiana po prawej)',
        textInput(entry.id, () => undefined, { mono: true, disabled: true }),
        { inline: true },
      ),
      fieldRow(
        'Nazwa (name)',
        textInput(entry.name ?? '', (name) => patch({ name }, `${entry.id}.name`)),
        { inline: true },
      ),
      fieldRow(
        'Klucz tekstury (textureKey)',
        textInput(
          entry.textureKey ?? '',
          (textureKey) => patch({ textureKey }, `${entry.id}.textureKey`),
          { mono: true },
        ),
        { inline: true },
      ),
      fieldRow(
        'Opis',
        textareaInput(
          entry.description ?? '',
          (description) => patch({ description }, `${entry.id}.description`),
          { rows: 2 },
        ),
      ),
      fieldRow(
        'Tagi',
        ctx.renderTagEditor(entry.tags ?? [], (tags) => patch({ tags: [...tags] })),
      ),
    ),
  );

  // 2. System Broni Przeciwnika (weaponProfileId + pola inline)
  const weaponProfiles = ctx.store.getState().draftPack.libraries
    .enemyWeaponProfiles as unknown as readonly EnemyWeaponProfileBlueprint[];
  const activeProfile = weaponProfiles.find((p) => p.id === entry.weaponProfileId);

  const profileSelect = document.createElement('select');
  profileSelect.className = 'dev-select';
  profileSelect.style.flex = '1';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '— brak profilu (użyj wyłącznie pól inline) —';
  if (!entry.weaponProfileId) noneOpt.selected = true;
  profileSelect.appendChild(noneOpt);

  if (entry.weaponProfileId && !activeProfile) {
    const missingOpt = document.createElement('option');
    missingOpt.value = entry.weaponProfileId;
    missingOpt.textContent = `⚠ [Brakujący profil] ${entry.weaponProfileId}`;
    missingOpt.selected = true;
    profileSelect.appendChild(missingOpt);
  }

  for (const prof of weaponProfiles) {
    const opt = document.createElement('option');
    opt.value = prof.id;
    opt.textContent = `${prof.name} (${prof.id}) • ${prof.attackCategory} ${prof.damageMin}-${prof.damageMax}, r=${prof.attackRange}`;
    if (prof.id === entry.weaponProfileId) opt.selected = true;
    profileSelect.appendChild(opt);
  }

  profileSelect.addEventListener('change', () => {
    const val = profileSelect.value.trim();
    patchOpt('weaponProfileId', val.length > 0 ? val : undefined);
  });

  const applyProfileFields = () => {
    if (!activeProfile) return;
    let next: EnemyBlueprintBase<TId> = {
      ...entry,
      weaponLabel: activeProfile.weaponLabel,
      attackCategory: activeProfile.attackCategory,
      damageType: activeProfile.damageType,
      attackRange: activeProfile.attackRange,
      requiresLos: activeProfile.requiresLos,
      damageMin: activeProfile.damageMin,
      damageMax: activeProfile.damageMax,
    };
    const optionalKeys: readonly (keyof EnemyWeaponProfileBlueprint & keyof EnemyBlueprintBase<TId>)[] = [
      'baseAccuracy',
      'optimalRange',
      'rangeFalloffPerTile',
      'ignoresHalfCover',
      'ignoresUnitCover',
      'bypassCoverCheck',
      'unavoidable',
      'unblockable',
      'armorPenetrationRatio',
      'critChanceBonus',
      'critMultiplierBonus',
    ];
    for (const k of optionalKeys) {
      const val = activeProfile[k];
      next = withOptionalField(next, k, val as EnemyBlueprintBase<TId>[typeof k]);
    }
    commit(next);
    ctx.notify('success', `Skopiowano pola broni z profilu "${activeProfile.name}".`);
  };

  const inheritedHint = (fieldLabel: string, profileVal: unknown): string | undefined => {
    if (!activeProfile || profileVal === undefined) return undefined;
    return `Profil: ${String(profileVal)} (${fieldLabel})`;
  };

  const weaponBanner = activeProfile
    ? el(
        'div',
        { className: 'dev-hook-item' },
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            badge('Dziedziczy z profilu broni', 'ok'),
            el('strong', { text: `${activeProfile.name} (${activeProfile.id})` }),
          ),
          activeProfile.hooks
            ? badge('Profil zawiera hooki bojowe', 'accent')
            : null,
        ),
        el('div', {
          className: 'dev-field-hint',
          text: `Kompilator nadpisuje główne parametry broni wartościami profilu (${activeProfile.attackCategory}, ${activeProfile.damageType}, ${activeProfile.damageMin}–${activeProfile.damageMax} DMG, zasięg ${activeProfile.attackRange}, LOS: ${activeProfile.requiresLos ? 'tak' : 'nie'}) oraz łączy hooki profilu przed hookami wroga. Pola opcjonalne są brane wg wzoru profile?.pole ?? wpis.pole.`,
        }),
      )
    : entry.weaponProfileId
      ? el(
          'div',
          { className: 'dev-hook-item' },
          badge(`Brakujący profil "${entry.weaponProfileId}" w bibliotece enemyWeaponProfiles!`, 'error'),
        )
      : el('div', {
          className: 'dev-field-hint',
          text: 'Tryb inline — wszystkie poniższe pola broni działają bezpośrednio.',
        });

  const weaponCard = sectionCard(
    'System Broni Przeciwnika',
    el(
      'div',
      { className: 'dev-row' },
      btn(
        'Wypełnij pola z profilu broni',
        applyProfileFields,
        { size: 'sm', variant: 'gold', disabled: !activeProfile },
      ),
      btn(
        'Biblioteka Profili Broni ↗',
        () => ctx.navigateTo({ kind: 'library', key: 'enemyWeaponProfiles' }, null),
        { size: 'sm', variant: 'ghost' },
      ),
    ),
    fieldRow('Profil broni (weaponProfileId)', el('div', { className: 'dev-row' }, profileSelect), {
      inline: true,
    }),
    weaponBanner,
    fieldRow(
      'Etykieta broni (weaponLabel)',
      el(
        'div',
        { className: 'dev-row' },
        el(
          'div',
          { style: { flex: '1' } },
          textInput(entry.weaponLabel ?? '', (weaponLabel) =>
            patch({ weaponLabel }, `${entry.id}.weaponLabel`),
          ),
        ),
        activeProfile ? badge(`Profil: ${activeProfile.weaponLabel}`, 'accent') : null,
      ),
      { inline: true },
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'Kategoria (attackCategory)',
        selectInput(entry.attackCategory ?? 'melee', ATTACK_CATEGORY_OPTIONS, (attackCategory) =>
          patch({ attackCategory }),
        ),
        { hint: activeProfile ? `Profil: ${activeProfile.attackCategory}` : undefined },
      ),
      fieldRow(
        'Typ obrażeń (damageType)',
        selectInput(entry.damageType ?? 'physical', DAMAGE_TYPE_OPTIONS, (damageType) =>
          patch({ damageType }),
        ),
        { hint: activeProfile ? `Profil: ${activeProfile.damageType}` : undefined },
      ),
      fieldRow(
        'Zasięg (attackRange)',
        numberInput(entry.attackRange ?? 1, (attackRange) => patch({ attackRange }, `${entry.id}.attackRange`), {
          min: 1,
          step: 1,
        }),
        { hint: activeProfile ? `Profil: ${activeProfile.attackRange}` : undefined },
      ),
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'Obrażenia Min (damageMin)',
        numberInput(entry.damageMin ?? 1, (damageMin) => patch({ damageMin }, `${entry.id}.damageMin`), {
          min: 0,
          step: 1,
        }),
        { hint: activeProfile ? `Profil: ${activeProfile.damageMin}` : undefined },
      ),
      fieldRow(
        'Obrażenia Max (damageMax)',
        numberInput(entry.damageMax ?? 2, (damageMax) => patch({ damageMax }, `${entry.id}.damageMax`), {
          min: 0,
          step: 1,
        }),
        { hint: activeProfile ? `Profil: ${activeProfile.damageMax}` : undefined },
      ),
      fieldRow(
        'Wymaga LOS (requiresLos)',
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(Boolean(entry.requiresLos), 'Tak', (requiresLos) => patch({ requiresLos })),
          activeProfile ? badge(`Profil: ${activeProfile.requiresLos ? 'tak' : 'nie'}`, 'accent') : null,
        ),
      ),
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'Bazowa celność (baseAccuracy)',
        renderOptionalNumberControl(
          entry.baseAccuracy,
          (v) => patchOpt('baseAccuracy', v, `${entry.id}.baseAccuracy`),
          {
            defaultOnEnable: 0.9,
            min: 0,
            max: 1,
            step: 0.01,
            placeholder: '0.90',
            inheritedHint: inheritedHint('baseAccuracy', activeProfile?.baseAccuracy),
          },
        ),
      ),
      fieldRow(
        'Zasięg optymalny (optimalRange)',
        renderOptionalNumberControl(
          entry.optimalRange,
          (v) => patchOpt('optimalRange', v, `${entry.id}.optimalRange`),
          {
            defaultOnEnable: 3,
            min: 0,
            step: 0.5,
            placeholder: '3',
            inheritedHint: inheritedHint('optimalRange', activeProfile?.optimalRange),
          },
        ),
      ),
      fieldRow(
        'Spadek / pole (rangeFalloffPerTile)',
        renderOptionalNumberControl(
          entry.rangeFalloffPerTile,
          (v) => patchOpt('rangeFalloffPerTile', v, `${entry.id}.rangeFalloffPerTile`),
          {
            defaultOnEnable: 0.05,
            min: 0,
            max: 1,
            step: 0.01,
            placeholder: '0.05',
            inheritedHint: inheritedHint('falloff', activeProfile?.rangeFalloffPerTile),
          },
        ),
      ),
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'Penetracja pancerza (0..1)',
        renderOptionalNumberControl(
          entry.armorPenetrationRatio,
          (v) => patchOpt('armorPenetrationRatio', v, `${entry.id}.armorPenetrationRatio`),
          {
            defaultOnEnable: 0.25,
            min: 0,
            max: 1,
            step: 0.05,
            placeholder: '0.25',
            inheritedHint: inheritedHint('armorPen', activeProfile?.armorPenetrationRatio),
          },
        ),
      ),
      fieldRow(
        'Bonus szansy kryta',
        renderOptionalNumberControl(
          entry.critChanceBonus,
          (v) => patchOpt('critChanceBonus', v, `${entry.id}.critChanceBonus`),
          {
            defaultOnEnable: 0.1,
            min: -1,
            max: 1,
            step: 0.01,
            placeholder: '0.10',
            inheritedHint: inheritedHint('critChance', activeProfile?.critChanceBonus),
          },
        ),
      ),
      fieldRow(
        'Bonus mnożnika kryta',
        renderOptionalNumberControl(
          entry.critMultiplierBonus,
          (v) => patchOpt('critMultiplierBonus', v, `${entry.id}.critMultiplierBonus`),
          {
            defaultOnEnable: 0.25,
            min: 0,
            max: 5,
            step: 0.05,
            placeholder: '0.25',
            inheritedHint: inheritedHint('critMult', activeProfile?.critMultiplierBonus),
          },
        ),
      ),
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      checkboxInput(
        Boolean(entry.ignoresHalfCover),
        `ignoresHalfCover${activeProfile?.ignoresHalfCover ? ' (Profil: TAK)' : ''}`,
        (v) => patchOpt('ignoresHalfCover', v ? true : undefined),
      ),
      checkboxInput(
        Boolean(entry.ignoresUnitCover),
        `ignoresUnitCover${activeProfile?.ignoresUnitCover ? ' (Profil: TAK)' : ''}`,
        (v) => patchOpt('ignoresUnitCover', v ? true : undefined),
      ),
      checkboxInput(
        Boolean(entry.bypassCoverCheck),
        `bypassCoverCheck${activeProfile?.bypassCoverCheck ? ' (Profil: TAK)' : ''}`,
        (v) => patchOpt('bypassCoverCheck', v ? true : undefined),
      ),
      checkboxInput(
        Boolean(entry.unavoidable),
        `unavoidable${activeProfile?.unavoidable ? ' (Profil: TAK)' : ''}`,
        (v) => patchOpt('unavoidable', v ? true : undefined),
      ),
      checkboxInput(
        Boolean(entry.unblockable),
        `unblockable${activeProfile?.unblockable ? ' (Profil: TAK)' : ''}`,
        (v) => patchOpt('unblockable', v ? true : undefined),
      ),
    ),
  );
  container.appendChild(weaponCard);

  // 3. Statystyki bazowe i skalowanie
  const baseStats = entry.baseStats ?? DEFAULT_BASE_STATS;
  const statsGrid = el('div', { className: 'dev-grid-3' });
  for (const sMeta of STAT_KEYS_META) {
    statsGrid.appendChild(
      fieldRow(
        sMeta.label,
        numberInput(
          baseStats[sMeta.key] ?? 1,
          (val) =>
            patch(
              { baseStats: { ...baseStats, [sMeta.key]: val } },
              `${entry.id}.baseStats.${sMeta.key}`,
            ),
          { min: 1, step: 1 },
        ),
      ),
    );
  }

  container.appendChild(
    sectionCard(
      'Statystyki Bazowe, Nagrody & Budżet',
      null,
      statsGrid,
      el(
        'div',
        { className: 'dev-grid-3' },
        fieldRow(
          'Bazowe HP (baseHp)',
          numberInput(entry.baseHp ?? 25, (baseHp) => patch({ baseHp }, `${entry.id}.baseHp`), {
            min: 1,
            step: 1,
          }),
        ),
        fieldRow(
          'Bazowy Pancerz (baseArmor)',
          numberInput(entry.baseArmor ?? 2, (baseArmor) => patch({ baseArmor }, `${entry.id}.baseArmor`), {
            min: 0,
            step: 1,
          }),
        ),
        fieldRow(
          'Bazowy Unik (baseEvasion)',
          numberInput(entry.baseEvasion ?? 0.05, (baseEvasion) => patch({ baseEvasion }, `${entry.id}.baseEvasion`), {
            min: 0,
            max: 1,
            step: 0.01,
          }),
        ),
      ),
      el(
        'div',
        { className: 'dev-grid-3' },
        fieldRow(
          'Nagroda XP (xpReward)',
          numberInput(entry.xpReward ?? 20, (xpReward) => patch({ xpReward }, `${entry.id}.xpReward`), {
            min: 0,
            step: 1,
          }),
        ),
        fieldRow(
          'Punkty snu (scoreValue)',
          numberInput(entry.scoreValue ?? 18, (scoreValue) => patch({ scoreValue }, `${entry.id}.scoreValue`), {
            min: 0,
            step: 1,
          }),
        ),
        fieldRow(
          'Koszt zagrożenia (threatCost)',
          numberInput(entry.threatCost ?? 2, (threatCost) => patch({ threatCost }, `${entry.id}.threatCost`), {
            min: 0,
            step: 1,
          }),
        ),
        fieldRow(
          'Min. Trudność (minDifficulty)',
          numberInput(
            entry.minDifficulty ?? 1,
            (minDifficulty) => patch({ minDifficulty }, `${entry.id}.minDifficulty`),
            { min: 1, step: 1 },
          ),
        ),
        fieldRow(
          'Esencja Min (essenceMin)',
          numberInput(entry.essenceMin ?? 2, (essenceMin) => patch({ essenceMin }, `${entry.id}.essenceMin`), {
            min: 0,
            step: 1,
          }),
        ),
        fieldRow(
          'Esencja Max (essenceMax)',
          numberInput(entry.essenceMax ?? 5, (essenceMax) => patch({ essenceMax }, `${entry.id}.essenceMax`), {
            min: 0,
            step: 1,
          }),
        ),
      ),
      checkboxInput(
        Boolean(entry.ignoreTerrainCost),
        'Ignoruje koszt ruchu terenu (ignoreTerrainCost)',
        (v) => patchOpt('ignoreTerrainCost', v ? true : undefined),
      ),
    ),
  );

  // 4. Domeny i Tabela Łupów
  const lootTable = entry.lootTable ?? [];
  const lootListEl = el('div', { className: 'dev-field-row' });
  if (lootTable.length === 0) {
    lootListEl.appendChild(el('div', { className: 'dev-field-hint', text: 'Brak wpisów w tabeli łupu (lootTable).' }));
  } else {
    lootTable.forEach((drop, idx) => {
      const updateDrop = (patchDrop: Partial<LootDropEntry>, ck?: string) => {
        const next = [...lootTable];
        next[idx] = { ...drop, ...patchDrop };
        patch({ lootTable: next }, ck);
      };
      lootListEl.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Drop #${idx + 1}`, 'accent'),
            btn(
              'Usuń',
              () => patch({ lootTable: lootTable.filter((_, i) => i !== idx) }),
              { size: 'sm', variant: 'danger' },
            ),
          ),
          fieldRow(
            'Przedmiot (itemId)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'items',
              value: drop.itemId,
              allowEmpty: false,
              onChange: (nextId) => {
                if (nextId) updateDrop({ itemId: nextId as DreamItemId });
              },
            }),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'minQty',
              numberInput(drop.minQty, (minQty) => updateDrop({ minQty }, `${entry.id}.loot.${idx}.min`), {
                min: 1,
                step: 1,
              }),
            ),
            fieldRow(
              'maxQty',
              numberInput(drop.maxQty, (maxQty) => updateDrop({ maxQty }, `${entry.id}.loot.${idx}.max`), {
                min: 1,
                step: 1,
              }),
            ),
            fieldRow(
              'Szansa (0..1)',
              numberInput(drop.chance, (chance) => updateDrop({ chance }, `${entry.id}.loot.${idx}.chance`), {
                min: 0,
                max: 1,
                step: 0.05,
              }),
            ),
          ),
        ),
      );
    });
  }

  const firstItemId = (ctx.store.getState().draftPack.registries.items[0]?.id ?? 'item:dream_timber') as DreamItemId;
  container.appendChild(
    sectionCard(
      'Domeny & Tabela Łupów (lootTable)',
      btn(
        '+ Dodaj łup',
        () =>
          patch({
            lootTable: [
              ...lootTable,
              { itemId: firstItemId, minQty: 1, maxQty: 1, chance: 0.4 },
            ],
          }),
        { size: 'sm', variant: 'primary' },
      ),
      fieldRow(
        'Powiązania domenowe (domainAffinities)',
        ctx.renderIdPicker({
          mode: 'multi',
          registryKey: 'domains',
          value: entry.domainAffinities ?? [],
          onChange: (nextIds) => patch({ domainAffinities: nextIds as DomainId[] }),
        }),
      ),
      fieldRow(
        'Wagi telemetrii domen (domainAffinity)',
        renderDomainNumberMapEditor(entry.domainAffinity ?? {}, ctx, (nextAffinity) =>
          patch({ domainAffinity: nextAffinity }),
        {
          syncFromDomains: entry.domainAffinities ?? [],
        }),
      ),
      fieldRow('Tabela łupów (lootTable)', lootListEl),
    ),
  );

  // 5. AI & Zdolności
  container.appendChild(
    sectionCard(
      'Zachowanie AI i Zdolności',
      null,
      fieldRow(
        'Zachowanie AI (aiBehaviorId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'aiBehaviors',
          value: entry.aiBehaviorId,
          allowEmpty: false,
          onChange: (nextAi) => {
            if (nextAi) patch({ aiBehaviorId: nextAi as AiBehaviorId });
          },
        }),
      ),
      fieldRow(
        'Parametry AI (aiParams overrides)',
        renderAiParamsOverrideEditor(
          entry.aiBehaviorId ?? '',
          entry.aiParams,
          ctx,
          (nextParams, ck) => patchOpt('aiParams', nextParams, ck),
          `${entry.id}.aiParams`,
        ),
      ),
      fieldRow(
        'Zdolności (abilityIds)',
        ctx.renderIdPicker({
          mode: 'multi',
          registryKey: 'abilities',
          value: entry.abilityIds ?? [],
          onChange: (nextAbilities) => patch({ abilityIds: nextAbilities as AbilityId[] }),
        }),
      ),
    ),
  );

  // 6. Wygląd + Canvas 2D Charakteru
  const charCanvasStage = el(
    'div',
    { className: 'dev-canvas-stage', style: { gap: '12px' } },
    renderCharacterSpriteCanvas(entry.visual, 64),
    renderCharacterSpriteCanvas(entry.visual, 128),
  );
  const missingCharBanner = !entry.visual?.character
    ? el(
        'div',
        { className: 'dev-row-between' },
        badge('Wymagany CharacterVisualSpec (visual.character)!', 'error'),
        btn(
          'Dodaj domyślny CharacterVisualSpec',
          () =>
            patch({
              visual: {
                ...(entry.visual ?? DEFAULT_ENEMY_VISUAL),
                character: {
                  ...(DEFAULT_ENEMY_VISUAL.character!),
                  isBoss: options.isBoss,
                },
              },
            }),
          { size: 'sm', variant: 'primary' },
        ),
      )
    : null;

  container.appendChild(
    sectionCard(
      'Wygląd & Podgląd Sylwetki (Canvas 2D)',
      entry.visual?.character
        ? badge(`${entry.visual.character.bodyStyle} • ${entry.visual.character.weaponArchetype}`, 'ok')
        : badge('Brak character!', 'error'),
      charCanvasStage,
      missingCharBanner,
      ctx.renderVisualSpecEditor(entry.visual, (nextVisual, ck) =>
        patch({ visual: nextVisual }, ck),
      ),
    ),
  );

  // 7. CombatHookBlueprint
  container.appendChild(
    sectionCard(
      'Hooki Bojowe (hooks)',
      null,
      ctx.renderCombatHookEditor(entry.id, entry.hooks as CombatHookBlueprint | undefined, (nextHooks) => {
        const hasAny = Object.keys(nextHooks).length > 0;
        patchOpt('hooks', hasAny ? nextHooks : undefined);
      }),
    ),
  );
}

/**
 * Specjalizowany edytor rejestru `enemies` (`EnemyBlueprint`):
 * system profilu broni / pól inline, statystyki, dynamiczne `aiParams`, `lootTable`,
 * wizualizacje Canvas 2D oraz tabela skalowania Poziomy 1–15.
 */
export const EnemyEditor: DevEditorModule<'enemies'> = {
  registryKey: 'enemies',
  title: 'Edytor Przeciwników',

  createDefaultEntry(id: string): ContentEntryJson {
    const blueprint: EnemyBlueprint = {
      id: id as EnemyId,
      name: 'Nowy Przeciwnik',
      description: 'Opis nowego przeciwnika.',
      textureKey: id.replace(/^enemy:/, 'enemy_'),
      weaponLabel: 'Żelazne Ostrze',
      visual: {
        shape: 'square',
        primaryColor: 0x334155,
        accentColor: 0x38bdf8,
        character: {
          bodyStyle: 'agile',
          headgear: 'hood',
          weaponArchetype: 'sword_shield',
          secondaryColor: 0x1e293b,
          weaponColor: 0xe2e8f0,
          eyeColor: 0xfacc15,
        },
      },
      baseStats: { speed: 8, reflex: 8, strength: 8, agility: 8, intelligence: 5 },
      baseHp: 28,
      baseArmor: 2,
      baseEvasion: 0.06,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      bypassCoverCheck: true,
      damageMin: 5,
      damageMax: 8,
      aiBehaviorId: 'ai:melee_charger',
      abilityIds: [],
      xpReward: 22,
      scoreValue: 18,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 2,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 3,
      essenceMax: 6,
    };
    return blueprint as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange) {
    renderEnemyBaseFormSections<EnemyId>(container, entry, ctx, onChange, { isBoss: false });
    const enemyBp = asEnemyBase<EnemyId>(entry);
    container.appendChild(renderEnemyLevelScalingCard(enemyBp, ctx, false));
  },

  renderPreview(container, entry, ctx) {
    const bp = asEnemyBase<EnemyId>(entry);
    const profile = findEnemyWeaponProfile(bp.weaponProfileId, ctx);
    const effDmgMin = profile ? profile.damageMin : bp.damageMin;
    const effDmgMax = profile ? profile.damageMax : bp.damageMax;
    const effRange = profile ? profile.attackRange : bp.attackRange;
    const effCategory = profile ? profile.attackCategory : bp.attackCategory;
    const effDmgType = profile ? profile.damageType : bp.damageType;

    const previewRows = computeScaledEnemyPreviewRows(bp, ctx, { isBoss: false, maxLevel: 15 });
    const sampleLevels = [1, 5, 10, 15];
    const compactTable = el('table', { className: 'dev-table' });
    compactTable.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Poz.' }),
          el('th', { text: 'HP' }),
          el('th', { text: 'DMG' }),
          el('th', { text: 'XP' }),
        ),
      ),
    );
    const tbody = el('tbody');
    for (const lvl of sampleLevels) {
      const row = previewRows[lvl - 1];
      if (!row) continue;
      tbody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: String(row.level) }),
          el('td', { text: String(row.hp) }),
          el('td', { text: `${row.damageMin}–${row.damageMax}` }),
          el('td', { text: String(row.xp) }),
        ),
      );
    }
    compactTable.appendChild(tbody);

    container.appendChild(
      sectionCard(
        `Podgląd: ${bp.name}`,
        badge(`Zagrożenie ${bp.threatCost}`, 'accent'),
        el('div', { className: 'dev-canvas-stage' }, renderCharacterSpriteCanvas(bp.visual, 112)),
        el(
          'div',
          { className: 'dev-row' },
          badge(`${effCategory} • ${effDmgType}`, 'default'),
          badge(`DMG ${effDmgMin}–${effDmgMax}`, 'ok'),
          badge(`Zasięg ${effRange}`, 'default'),
        ),
        profile ? badge(`Profil: ${profile.name}`, 'accent') : badge('Broń inline', 'default'),
        el('div', { className: 'dev-table-wrap' }, compactTable),
      ),
    );
  },
};
