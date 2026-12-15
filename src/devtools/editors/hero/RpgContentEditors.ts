import type {
  CombatHookBlueprint,
  EffectTemplate,
} from '../../../game/core/blueprints/dsl/combatHooks';
import type { FormulaValue } from '../../../game/core/blueprints/dsl/formula';
import type {
  AbilityAppliedStatusBlueprint,
  AbilityBlueprint,
  AbilityTargetingBlueprint,
  DreamItemBlueprint,
  FeatBlueprint,
  StatusBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type {
  FeatRequirements,
  StatusStackPolicy,
  StatusTiming,
} from '../../../game/core/registry/definitions';
import type {
  AbilityApCost,
  AbilityId,
  AbilityVfxKind,
  AbilityVfxSpec,
  BaseStats,
  BookLevel,
  DamageType,
  DomainId,
  DreamItemCategory,
  DreamItemId,
  DreamItemRarity,
  FeatId,
  HeroClassId,
  StatKey,
  StatusId,
  StatusPolarity,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import { ALL_ABILITY_VFX_KINDS } from '../../canvas/vfxPreviewCanvas';
import {
  badge,
  btn,
  checkboxInput,
  colorNumberInput,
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
import {
  DAMAGE_TYPE_OPTIONS,
  optionalNumberControl,
  patchEntryWithOptionals,
  renderEffectTemplateListEditor,
} from './EquipmentEditors';

const ITEM_CATEGORY_OPTIONS: readonly SelectOption<DreamItemCategory>[] = [
  { value: 'ore', label: 'Ruda (ore)' },
  { value: 'herb', label: 'Zioło (herb)' },
  { value: 'wood', label: 'Drewno (wood)' },
  { value: 'essence', label: 'Esencja (essence)' },
  { value: 'trophy', label: 'Trofeum (trophy)' },
  { value: 'relic', label: 'Relikt (relic)' },
];

const ITEM_RARITY_OPTIONS: readonly SelectOption<DreamItemRarity>[] = [
  { value: 'common', label: 'Zwykły (common)' },
  { value: 'uncommon', label: 'Niezwykły (uncommon)' },
  { value: 'rare', label: 'Rzadki (rare)' },
];

const FEAT_SOURCE_OPTIONS: readonly SelectOption<'general' | 'class' | 'domain'>[] = [
  { value: 'general', label: 'Ogólny (general)' },
  { value: 'class', label: 'Klasowy (class)' },
  { value: 'domain', label: 'Domenowy (domain)' },
];

const ABILITY_SOURCE_OPTIONS: readonly SelectOption<'class' | 'domain' | 'weapon'>[] = [
  { value: 'class', label: 'Klasowa (class)' },
  { value: 'domain', label: 'Domenowa (domain)' },
  { value: 'weapon', label: 'Z broni (weapon)' },
];

const TARGETING_KIND_OPTIONS: readonly SelectOption<AbilityTargetingBlueprint['kind']>[] = [
  { value: 'self', label: 'Na siebie (self)' },
  { value: 'single_enemy', label: 'Pojedynczy wróg (single_enemy)' },
  { value: 'single_tile', label: 'Pojedyncze pole (single_tile)' },
  { value: 'aoe_radius', label: 'Obszar w promieniu (aoe_radius)' },
  { value: 'line', label: 'Linia (line)' },
  { value: 'cone', label: 'Stożek (cone)' },
];

const VFX_KIND_OPTIONS: readonly SelectOption<AbilityVfxKind>[] = ALL_ABILITY_VFX_KINDS.map((kind) => ({
  value: kind,
  label: kind,
}));

const STATUS_POLARITY_OPTIONS: readonly SelectOption<StatusPolarity>[] = [
  { value: 'buff', label: 'Wzmocnienie (buff)' },
  { value: 'debuff', label: 'Osłabienie (debuff)' },
  { value: 'neutral', label: 'Neutralny (neutral)' },
];

const STACK_POLICY_OPTIONS: readonly SelectOption<StatusStackPolicy>[] = [
  { value: 'refresh', label: 'Odśwież czas (refresh)' },
  { value: 'stack_intensity', label: 'Kumuluj ładunki (stack_intensity)' },
  { value: 'stack_duration', label: 'Kumuluj czas (stack_duration)' },
  { value: 'independent', label: 'Niezależne instancje (independent)' },
];

const TICK_TIMING_OPTIONS: readonly SelectOption<StatusTiming>[] = [
  { value: 'none', label: 'Brak ticka (none)' },
  { value: 'turn_start', label: 'Początek tury (turn_start)' },
  { value: 'turn_end', label: 'Koniec tury (turn_end)' },
];

const DECREMENT_TIMING_OPTIONS: readonly SelectOption<'turn_start' | 'turn_end'>[] = [
  { value: 'turn_end', label: 'Koniec tury (turn_end)' },
  { value: 'turn_start', label: 'Początek tury (turn_start)' },
];

const STAT_KEYS: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'speed', label: 'SPD' },
  { key: 'reflex', label: 'REF' },
  { key: 'strength', label: 'STR' },
  { key: 'agility', label: 'AGI' },
  { key: 'intelligence', label: 'INT' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(rec: Record<string, unknown>, key: string, fallback: number): number {
  const val = rec[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function readOptNum(rec: Record<string, unknown>, key: string): number | undefined {
  const val = rec[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function readDomainAffinity(raw: unknown): Partial<Record<DomainId, number>> {
  if (!isPlainRecord(raw)) return {};
  const out: Partial<Record<DomainId, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k as DomainId] = v;
    }
  }
  return out;
}

function renderDomainAffinityBuilder(
  title: string,
  affinity: Partial<Record<DomainId, number>>,
  ctx: StudioContext,
  onChange: (next: Partial<Record<DomainId, number>>, coalesceKey?: string) => void,
  coalescePrefix: string,
): HTMLElement {
  const domainEntries = ctx.store.getState().draftPack.registries.domains;
  const domainNameMap = new Map(domainEntries.map((d) => [d.id, d.name]));
  const rows = Object.entries(affinity) as [DomainId, number][];

  const listEl = el('div', { className: 'dev-field-row' });
  if (rows.length === 0) {
    listEl.appendChild(el('div', { className: 'dev-field-hint', text: 'Brak przypisanych wag domen.' }));
  } else {
    for (const [domId, weight] of rows) {
      const label = domainNameMap.get(domId) ? `${domainNameMap.get(domId)} (${domId})` : `⚠ ${domId}`;
      listEl.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          el('span', { className: 'dev-field-label', text: label, style: { flex: '1' } }),
          el(
            'div',
            { style: { width: '100px' } },
            numberInput(
              weight,
              (nextVal) => onChange({ ...affinity, [domId]: nextVal }, `${coalescePrefix}.${domId}`),
              { step: 1 },
            ),
          ),
          btn(
            'Usuń',
            () => {
              const copy: Partial<Record<DomainId, number>> = { ...affinity };
              delete copy[domId];
              onChange(copy);
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    }
  }

  const unusedDomains = domainEntries.filter((d) => affinity[d.id as DomainId] === undefined);
  const addSelect = document.createElement('select');
  addSelect.className = 'dev-select';
  const placeholderOpt = document.createElement('option');
  placeholderOpt.value = '';
  placeholderOpt.textContent =
    unusedDomains.length > 0 ? '+ Dodaj domenę do affinity...' : 'Wszystkie domeny zostały dodane';
  addSelect.appendChild(placeholderOpt);
  for (const dom of unusedDomains) {
    const opt = document.createElement('option');
    opt.value = dom.id;
    opt.textContent = `${dom.name} (${dom.id})`;
    addSelect.appendChild(opt);
  }
  addSelect.addEventListener('change', () => {
    if (!addSelect.value) return;
    onChange({ ...affinity, [addSelect.value as DomainId]: 5 });
  });

  return sectionCard(title, null, listEl, addSelect);
}

// ============================================================================
// 1. DreamItemEditor (items)
// ============================================================================
function readDreamItemBlueprint(entry: ContentEntryJson): DreamItemBlueprint {
  const rec = entry as Record<string, unknown>;
  return {
    id: entry.id as DreamItemId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    category: (rec.category as DreamItemCategory) ?? 'ore',
    rarity: (rec.rarity as DreamItemRarity) ?? 'common',
    dreamScoreValue: readNum(rec, 'dreamScoreValue', 10),
    domainAffinity: readDomainAffinity(rec.domainAffinity),
    tradeValue: readNum(rec, 'tradeValue', 8),
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `items` (`DreamItemBlueprint`) z weryfikacją niezmiennika K-14.
 */
export const DreamItemEditor: DevEditorModule<'items'> = {
  registryKey: 'items',
  title: 'Zasoby Snu',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^item:/, '');
    const bp: DreamItemBlueprint = {
      id: id as DreamItemId,
      name: 'Nowy Zasób Snu',
      description: 'Surowiec lub artefakt zdobywany w głębinach snu.',
      iconKey: `item_${slug}`,
      category: 'ore',
      rarity: 'common',
      dreamScoreValue: 10,
      domainAffinity: {},
      tradeValue: 8,
      tags: ['ore'],
      visual: {
        shape: 'ore',
        primaryColor: 0x94a3b8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 2).toUpperCase() || 'It',
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readDreamItemBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość zasobu snu',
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

    const dreamSynth = ctx.store.getState().draftBalance.dreamSynthesis as
      | { readonly scoring?: { readonly dreamEssenceScoreRate?: number } }
      | undefined;
    const rate =
      typeof dreamSynth?.scoring?.dreamEssenceScoreRate === 'number' &&
      Number.isFinite(dreamSynth.scoring.dreamEssenceScoreRate)
        ? dreamSynth.scoring.dreamEssenceScoreRate
        : 0.75;
    const essenceEquivalent = bp.tradeValue * rate;
    const k14Ok = essenceEquivalent <= bp.dreamScoreValue;
    const minValidScore = Math.ceil(essenceEquivalent);

    container.appendChild(
      sectionCard(
        'Ekonomia i punktacja snu (Strażnik K-14)',
        badge(k14Ok ? 'K-14 OK' : 'NARUSZENIE K-14!', k14Ok ? 'ok' : 'error'),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Kategoria (category)',
            selectInput(bp.category, ITEM_CATEGORY_OPTIONS, (category) => update({ category })),
          ),
          fieldRow(
            'Rzadkość (rarity)',
            selectInput(bp.rarity, ITEM_RARITY_OPTIONS, (rarity) => update({ rarity })),
          ),
          fieldRow(
            'Wartość punktowa snu (dreamScoreValue)',
            numberInput(bp.dreamScoreValue, (dreamScoreValue) => update({ dreamScoreValue }, `${bp.id}.score`), {
              min: 0,
              step: 1,
            }),
          ),
          fieldRow(
            'Wartość handlowa w Esencji (tradeValue)',
            numberInput(bp.tradeValue, (tradeValue) => update({ tradeValue }, `${bp.id}.trade`), {
              min: 0,
              step: 1,
            }),
          ),
        ),
        el(
          'div',
          {
            className: 'dev-hook-item',
            style: {
              borderColor: k14Ok ? 'rgba(52, 211, 153, 0.4)' : 'var(--dev-crimson)',
            },
          },
          el('div', {
            className: 'dev-field-hint',
            text: `Niezmiennik K-14: tradeValue (${bp.tradeValue}) × dreamEssenceScoreRate (${rate}) = ${essenceEquivalent.toFixed(2)} ≤ dreamScoreValue (${bp.dreamScoreValue})`,
          }),
          !k14Ok
            ? el(
                'div',
                { className: 'dev-row-between' },
                el('span', {
                  style: { color: 'var(--dev-crimson)', fontSize: '11.5px' },
                  text: `Sprzedaż przedmiotu za Esencję Snu dawałaby więcej punktów niż zatrzymanie go! Wymagane dreamScoreValue ≥ ${minValidScore}.`,
                }),
                btn(
                  `Napraw (ustaw ${minValidScore})`,
                  () => update({ dreamScoreValue: minValidScore }),
                  { size: 'sm', variant: 'gold' },
                ),
              )
            : null,
        ),
      ),
    );

    container.appendChild(
      renderDomainAffinityBuilder(
        'Powinowactwo domenowe (domainAffinity)',
        bp.domainAffinity,
        ctx,
        (domainAffinity, ck) => update({ domainAffinity }, ck),
        `${bp.id}.aff`,
      ),
    );

    container.appendChild(
      sectionCard(
        'Wygląd (VisualSpec)',
        null,
        ctx.renderVisualSpecEditor(bp.visual, (visual, coalesceKey) => update({ visual }, coalesceKey)),
      ),
    );
  },
};

// ============================================================================
// 2. FeatEditor (feats)
// ============================================================================
function readFeatRequirements(raw: unknown): FeatRequirements | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const minStatsRaw = isPlainRecord(raw.minStats) ? raw.minStats : undefined;
  const minStats: Partial<BaseStats> = {};
  if (minStatsRaw) {
    for (const st of STAT_KEYS) {
      const val = minStatsRaw[st.key];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        minStats[st.key] = val;
      }
    }
  }
  const req: FeatRequirements = {
    ...(typeof raw.minLevel === 'number' && Number.isFinite(raw.minLevel) ? { minLevel: raw.minLevel } : {}),
    ...(Array.isArray(raw.requiredClassIds)
      ? { requiredClassIds: raw.requiredClassIds.filter((x): x is HeroClassId => typeof x === 'string') }
      : {}),
    ...(typeof raw.requiredDomainId === 'string' ? { requiredDomainId: raw.requiredDomainId as DomainId } : {}),
    ...(typeof raw.minDomainLevel === 'number' && Number.isFinite(raw.minDomainLevel)
      ? { minDomainLevel: raw.minDomainLevel as BookLevel }
      : {}),
    ...(Object.keys(minStats).length > 0 ? { minStats } : {}),
    ...(Array.isArray(raw.requiredFeatIds)
      ? { requiredFeatIds: raw.requiredFeatIds.filter((x): x is FeatId => typeof x === 'string') }
      : {}),
  };
  return Object.keys(req).length > 0 ? req : undefined;
}

function readFeatBlueprint(entry: ContentEntryJson): FeatBlueprint {
  const rec = entry as Record<string, unknown>;
  const requirements = readFeatRequirements(rec.requirements);
  return {
    id: entry.id as FeatId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    source: (rec.source as 'general' | 'class' | 'domain') ?? 'general',
    ...(requirements ? { requirements } : {}),
    ...(typeof rec.customHandlerId === 'string' ? { customHandlerId: rec.customHandlerId } : {}),
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `feats` (`FeatBlueprint`).
 */
export const FeatEditor: DevEditorModule<'feats'> = {
  registryKey: 'feats',
  title: 'Featy',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^feat:/, '');
    const bp: FeatBlueprint = {
      id: id as FeatId,
      name: 'Nowy Feat',
      description: 'Opis pasywnego lub warunkowego efektu featu.',
      iconKey: `feat_${slug}`,
      source: 'general',
      tags: [],
      visual: {
        shape: 'diamond',
        primaryColor: 0xf59e0b,
        accentColor: 0xfef3c7,
        glyph: slug.slice(0, 1).toUpperCase() || 'F',
      },
      hooks: {},
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readFeatBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i źródło featu',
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
        fieldRow(
          'Źródło (source)',
          selectInput(bp.source, FEAT_SOURCE_OPTIONS, (source) => update({ source })),
          { inline: true },
        ),
        fieldRow(
          'customHandlerId (opcjonalne)',
          textInput(
            bp.customHandlerId ?? '',
            (raw) => {
              const clean = raw.trim();
              update({ customHandlerId: clean.length > 0 ? clean : undefined }, `${bp.id}.handler`);
            },
            { mono: true, placeholder: 'opcjonalny klucz customRequirement w handlers.feats' },
          ),
          { inline: true },
        ),
        fieldRow('Tagi (tags)', ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags }))),
      ),
    );

    const req: FeatRequirements = bp.requirements ?? {};
    const updateReq = (patchReq: Partial<Record<keyof FeatRequirements, unknown>>, ck?: string) => {
      const merged: Record<string, unknown> = { ...req };
      for (const [k, v] of Object.entries(patchReq)) {
        if (v === undefined || (Array.isArray(v) && v.length === 0)) {
          delete merged[k];
        } else {
          merged[k] = v;
        }
      }
      update({ requirements: Object.keys(merged).length > 0 ? merged : undefined }, ck);
    };

    const minStatsGrid = el('div', { className: 'dev-grid-3' });
    for (const st of STAT_KEYS) {
      minStatsGrid.appendChild(
        fieldRow(
          `Min ${st.label}`,
          numberInput(
            req.minStats?.[st.key] ?? 0,
            (val) => {
              const nextMin: Partial<BaseStats> = { ...(req.minStats ?? {}) };
              const cleanVal = Math.max(0, Math.round(val));
              if (cleanVal <= 0) {
                delete nextMin[st.key];
              } else {
                nextMin[st.key] = cleanVal;
              }
              updateReq(
                { minStats: Object.keys(nextMin).length > 0 ? nextMin : undefined },
                `${bp.id}.req.stat.${st.key}`,
              );
            },
            { min: 0, max: 30, step: 1 },
          ),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Wymagania odblokowania (requirements)',
        null,
        fieldRow(
          'Min. poziom bohatera (minLevel)',
          optionalNumberControl(req.minLevel, 3, (val, ck) =>
            updateReq({ minLevel: val !== undefined ? Math.max(1, Math.min(20, Math.round(val))) : undefined }, ck),
          { min: 1, max: 20, step: 1, coalesceKey: `${bp.id}.req.minLv` },
          ),
          { inline: true },
        ),
        fieldRow(
          'Wymagane klasy (requiredClassIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'classes',
            value: req.requiredClassIds ?? [],
            onChange: (ids) => updateReq({ requiredClassIds: ids as HeroClassId[] }),
          }),
        ),
        fieldRow(
          'Wymagana domena (requiredDomainId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'domains',
            value: req.requiredDomainId,
            allowEmpty: true,
            onChange: (requiredDomainId) => updateReq({ requiredDomainId }),
          }),
        ),
        fieldRow(
          'Min. poziom domeny (minDomainLevel)',
          optionalNumberControl(req.minDomainLevel, 1, (val, ck) =>
            updateReq({ minDomainLevel: val !== undefined ? Math.max(1, Math.min(20, Math.round(val))) : undefined }, ck),
          { min: 1, max: 20, step: 1, coalesceKey: `${bp.id}.req.minDomLv` },
          ),
          { inline: true },
        ),
        fieldRow('Min. statystyki bazowe (minStats, 0 = brak wymogu)', minStatsGrid),
        fieldRow(
          'Wymagane inne featy (requiredFeatIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'feats',
            value: req.requiredFeatIds ?? [],
            onChange: (ids) => updateReq({ requiredFeatIds: ids.filter((x) => x !== bp.id) as FeatId[] }),
          }),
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
        'Hooki bojowe featu (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },
};

// ============================================================================
// 3. AbilityEditor (abilities)
// ============================================================================
function createDefaultTargeting(kind: AbilityTargetingBlueprint['kind']): AbilityTargetingBlueprint {
  switch (kind) {
    case 'self':
      return { kind: 'self' };
    case 'single_enemy':
      return { kind: 'single_enemy', minRange: 1, maxRange: 3, requiresLos: true };
    case 'single_tile':
      return {
        kind: 'single_tile',
        minRange: 1,
        maxRange: 4,
        requiresLos: true,
        requireEmpty: false,
        requireWalkable: false,
      };
    case 'aoe_radius':
      return {
        kind: 'aoe_radius',
        minRange: 0,
        maxRange: 3,
        radius: 1,
        requiresLos: true,
        includeSelf: false,
      };
    case 'line':
      return { kind: 'line', range: 4, stopAtWall: true };
    case 'cone':
      return { kind: 'cone', range: 2, spread: 'wide' };
  }
}

function readAbilityBlueprint(entry: ContentEntryJson): AbilityBlueprint {
  const rec = entry as Record<string, unknown>;
  const targetingRaw = isPlainRecord(rec.targeting) ? rec.targeting : { kind: 'self' };
  const kind = (targetingRaw.kind as AbilityTargetingBlueprint['kind']) ?? 'self';
  let targeting: AbilityTargetingBlueprint;
  switch (kind) {
    case 'self':
      targeting = { kind: 'self' };
      break;
    case 'single_enemy':
      targeting = {
        kind: 'single_enemy',
        minRange: readNum(targetingRaw, 'minRange', 1),
        maxRange: readNum(targetingRaw, 'maxRange', 3),
        requiresLos: Boolean(targetingRaw.requiresLos),
      };
      break;
    case 'single_tile':
      targeting = {
        kind: 'single_tile',
        minRange: readNum(targetingRaw, 'minRange', 1),
        maxRange: readNum(targetingRaw, 'maxRange', 4),
        requiresLos: Boolean(targetingRaw.requiresLos),
        requireEmpty: Boolean(targetingRaw.requireEmpty),
        requireWalkable: Boolean(targetingRaw.requireWalkable),
      };
      break;
    case 'aoe_radius':
      targeting = {
        kind: 'aoe_radius',
        minRange: readNum(targetingRaw, 'minRange', 0),
        maxRange: readNum(targetingRaw, 'maxRange', 3),
        radius: readNum(targetingRaw, 'radius', 1),
        requiresLos: Boolean(targetingRaw.requiresLos),
        includeSelf: Boolean(targetingRaw.includeSelf),
      };
      break;
    case 'line':
      targeting = {
        kind: 'line',
        range: readNum(targetingRaw, 'range', 4),
        stopAtWall: targetingRaw.stopAtWall !== false,
      };
      break;
    case 'cone':
      targeting = {
        kind: 'cone',
        range: readNum(targetingRaw, 'range', 2),
        spread: targetingRaw.spread === 'narrow' ? 'narrow' : 'wide',
      };
      break;
    default:
      targeting = { kind: 'self' };
      break;
  }

  const vfxRaw = isPlainRecord(rec.vfx) ? rec.vfx : undefined;
  const vfx: AbilityVfxSpec | undefined =
    vfxRaw && typeof vfxRaw.kind === 'string' && typeof vfxRaw.color === 'number'
      ? {
          kind: vfxRaw.kind as AbilityVfxKind,
          color: vfxRaw.color,
          ...(typeof vfxRaw.secondaryColor === 'number'
            ? { secondaryColor: vfxRaw.secondaryColor }
            : {}),
        }
      : undefined;

  const appliedStatuses: AbilityAppliedStatusBlueprint[] = Array.isArray(rec.appliedStatuses)
    ? (rec.appliedStatuses as AbilityAppliedStatusBlueprint[])
    : [];

  return {
    id: entry.id as AbilityId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    source: (rec.source as 'class' | 'domain' | 'weapon') ?? 'class',
    ...(typeof rec.domainId === 'string' ? { domainId: rec.domainId as DomainId } : {}),
    apCost: rec.apCost === 0 || rec.apCost === 2 ? rec.apCost : 1,
    manaCost: readNum(rec, 'manaCost', 6),
    cooldownTurns: readNum(rec, 'cooldownTurns', 2),
    targeting,
    ...(readOptNum(rec, 'baseAccuracy') !== undefined ? { baseAccuracy: readOptNum(rec, 'baseAccuracy') } : {}),
    ...(readOptNum(rec, 'optimalRange') !== undefined ? { optimalRange: readOptNum(rec, 'optimalRange') } : {}),
    ...(readOptNum(rec, 'rangeFalloffPerTile') !== undefined
      ? { rangeFalloffPerTile: readOptNum(rec, 'rangeFalloffPerTile') }
      : {}),
    ...(rec.ignoresHalfCover !== undefined ? { ignoresHalfCover: Boolean(rec.ignoresHalfCover) } : {}),
    ...(rec.ignoresUnitCover !== undefined ? { ignoresUnitCover: Boolean(rec.ignoresUnitCover) } : {}),
    ...(rec.bypassCoverCheck !== undefined ? { bypassCoverCheck: Boolean(rec.bypassCoverCheck) } : {}),
    ...(rec.unavoidable !== undefined ? { unavoidable: Boolean(rec.unavoidable) } : {}),
    ...(vfx ? { vfx } : {}),
    ...(rec.damageFormula !== undefined ? { damageFormula: rec.damageFormula as FormulaValue } : {}),
    ...(typeof rec.damageType === 'string' ? { damageType: rec.damageType as DamageType } : {}),
    ...(rec.healFormula !== undefined ? { healFormula: rec.healFormula as FormulaValue } : {}),
    ...(appliedStatuses.length > 0 ? { appliedStatuses } : {}),
    ...(typeof rec.dispelPolarity === 'string' ? { dispelPolarity: rec.dispelPolarity as StatusPolarity } : {}),
    ...(readOptNum(rec, 'dispelMaxCount') !== undefined ? { dispelMaxCount: readOptNum(rec, 'dispelMaxCount') } : {}),
    ...(readOptNum(rec, 'grantAp') !== undefined ? { grantAp: readOptNum(rec, 'grantAp') } : {}),
    ...(isPlainRecord(rec.domainAffinity) ? { domainAffinity: readDomainAffinity(rec.domainAffinity) } : {}),
    ...(readOptNum(rec, 'telemetryScore') !== undefined ? { telemetryScore: readOptNum(rec, 'telemetryScore') } : {}),
    ...(Array.isArray(rec.effects) ? { effects: rec.effects as EffectTemplate[] } : {}),
    ...(typeof rec.customHandlerId === 'string' ? { customHandlerId: rec.customHandlerId } : {}),
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
  };
}

/**
 * Dedykowany edytor rejestru `abilities` (`AbilityBlueprint`) z kreatorem targetingu, formuł i podglądem VFX.
 */
export const AbilityEditor: DevEditorModule<'abilities'> = {
  registryKey: 'abilities',
  title: 'Zdolności',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^ability:/, '');
    const bp: AbilityBlueprint = {
      id: id as AbilityId,
      name: 'Nowa Zdolność',
      description: 'Opis działania zdolności bojowej.',
      iconKey: `ability_${slug}`,
      source: 'class',
      apCost: 1,
      manaCost: 6,
      cooldownTurns: 2,
      targeting: { kind: 'single_enemy', minRange: 1, maxRange: 3, requiresLos: true },
      baseAccuracy: 0.92,
      vfx: { kind: 'projectile', color: 0x38bdf8, secondaryColor: 0xf8fafc },
      damageFormula: 10,
      damageType: 'arcane',
      telemetryScore: 8,
      tags: ['class'],
      visual: {
        shape: 'diamond',
        primaryColor: 0x38bdf8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 1).toUpperCase() || 'A',
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readAbilityBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Tożsamość & koszty
    container.appendChild(
      sectionCard(
        'Tożsamość, źródło i koszty zdolności',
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
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Źródło (source)',
            selectInput(bp.source, ABILITY_SOURCE_OPTIONS, (source) => update({ source })),
          ),
          fieldRow(
            'Koszt AP (apCost)',
            selectInput(
              String(bp.apCost) as '0' | '1' | '2',
              [
                { value: '0', label: '0 AP (Darmowa)' },
                { value: '1', label: '1 AP' },
                { value: '2', label: '2 AP' },
              ],
              (val) => update({ apCost: Number(val) as AbilityApCost }),
            ),
          ),
          fieldRow(
            'Koszt Many (manaCost)',
            numberInput(bp.manaCost, (manaCost) => update({ manaCost: Math.max(0, Math.round(manaCost)) }, `${bp.id}.mana`), {
              min: 0,
            }),
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Czas odnowienia (cooldownTurns)',
            numberInput(bp.cooldownTurns, (cooldownTurns) => update({ cooldownTurns: Math.max(0, Math.round(cooldownTurns)) }, `${bp.id}.cd`), {
              min: 0,
            }),
          ),
          fieldRow(
            'Punktacja telemetrii (telemetryScore)',
            optionalNumberControl(bp.telemetryScore, 8, (telemetryScore, ck) => update({ telemetryScore }, ck), {
              min: 0,
              step: 1,
              coalesceKey: `${bp.id}.tel`,
            }),
          ),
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
        fieldRow('Tagi (tags)', ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags }))),
      ),
    );

    // 2. Targeting (dyskryminowana unia 6 wariantów)
    const t = bp.targeting;
    const targetingCard = sectionCard(
      'Celowanie (targeting)',
      badge(t.kind, 'accent'),
      fieldRow(
        'Tryb celowania (kind)',
        selectInput(t.kind, TARGETING_KIND_OPTIONS, (nextKind) =>
          update({ targeting: createDefaultTargeting(nextKind) }),
        ),
        { inline: true },
      ),
    );

    if (t.kind === 'single_enemy') {
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow('Min zasięg', numberInput(t.minRange, (minRange) => update({ targeting: { ...t, minRange } }, `${bp.id}.tMin`), { min: 0 })),
          fieldRow('Max zasięg', numberInput(t.maxRange, (maxRange) => update({ targeting: { ...t, maxRange } }, `${bp.id}.tMax`), { min: 1 })),
        ),
      );
      targetingCard.appendChild(
        checkboxInput(t.requiresLos, 'Wymaga linii widoczności (requiresLos)', (requiresLos) =>
          update({ targeting: { ...t, requiresLos } }),
        ),
      );
    } else if (t.kind === 'single_tile') {
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow('Min zasięg', numberInput(t.minRange, (minRange) => update({ targeting: { ...t, minRange } }, `${bp.id}.tMin`), { min: 0 })),
          fieldRow('Max zasięg', numberInput(t.maxRange, (maxRange) => update({ targeting: { ...t, maxRange } }, `${bp.id}.tMax`), { min: 1 })),
        ),
      );
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(t.requiresLos, 'Wymaga LOS', (requiresLos) => update({ targeting: { ...t, requiresLos } })),
          checkboxInput(Boolean(t.requireEmpty), 'Pole musi być puste (requireEmpty)', (requireEmpty) =>
            update({ targeting: { ...t, requireEmpty } }),
          ),
          checkboxInput(Boolean(t.requireWalkable), 'Pole musi być przechodnie (requireWalkable)', (requireWalkable) =>
            update({ targeting: { ...t, requireWalkable } }),
          ),
        ),
      );
    } else if (t.kind === 'aoe_radius') {
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('Min zasięg', numberInput(t.minRange, (minRange) => update({ targeting: { ...t, minRange } }, `${bp.id}.tMin`), { min: 0 })),
          fieldRow('Max zasięg', numberInput(t.maxRange, (maxRange) => update({ targeting: { ...t, maxRange } }, `${bp.id}.tMax`), { min: 0 })),
          fieldRow('Promień (radius)', numberInput(t.radius, (radius) => update({ targeting: { ...t, radius } }, `${bp.id}.tRad`), { min: 1 })),
        ),
      );
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          checkboxInput(t.requiresLos, 'Wymaga LOS', (requiresLos) => update({ targeting: { ...t, requiresLos } })),
          checkboxInput(Boolean(t.includeSelf), 'Obejmuje rzucającego (includeSelf)', (includeSelf) =>
            update({ targeting: { ...t, includeSelf } }),
          ),
        ),
      );
    } else if (t.kind === 'line') {
      targetingCard.appendChild(
        fieldRow('Długość linii (range)', numberInput(t.range, (range) => update({ targeting: { ...t, range } }, `${bp.id}.tRng`), { min: 1 }), { inline: true }),
      );
      targetingCard.appendChild(
        checkboxInput(t.stopAtWall, 'Zatrzymaj na pełnej ścianie (stopAtWall)', (stopAtWall) =>
          update({ targeting: { ...t, stopAtWall } }),
        ),
      );
    } else if (t.kind === 'cone') {
      targetingCard.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow('Zasięg stożka (range)', numberInput(t.range, (range) => update({ targeting: { ...t, range } }, `${bp.id}.tRng`), { min: 1 })),
          fieldRow(
            'Szerokość stożka (spread)',
            selectInput(
              t.spread,
              [
                { value: 'narrow', label: 'Wąski (narrow)' },
                { value: 'wide', label: 'Szeroki (wide)' },
              ],
              (spread) => update({ targeting: { ...t, spread } }),
            ),
          ),
        ),
      );
    }
    container.appendChild(targetingCard);

    // 3. Celność, osłony i uniki
    container.appendChild(
      sectionCard(
        'Celność i flagi osłon (Cover / LOS)',
        null,
        fieldRow(
          'Celność bazowa (baseAccuracy)',
          optionalNumberControl(bp.baseAccuracy, 0.92, (baseAccuracy, ck) => update({ baseAccuracy }, ck), {
            min: 0.1,
            max: 1.5,
            step: 0.01,
            coalesceKey: `${bp.id}.acc`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Optymalny zasięg (optimalRange)',
          optionalNumberControl(bp.optimalRange, 3, (optimalRange, ck) => update({ optimalRange }, ck), {
            min: 0,
            max: 12,
            step: 0.5,
            coalesceKey: `${bp.id}.optR`,
          }),
          { inline: true },
        ),
        fieldRow(
          'Spadek celności / pole (rangeFalloffPerTile)',
          optionalNumberControl(bp.rangeFalloffPerTile, 0.05, (rangeFalloffPerTile, ck) => update({ rangeFalloffPerTile }, ck), {
            min: 0,
            max: 0.5,
            step: 0.01,
            coalesceKey: `${bp.id}.fall`,
          }),
          { inline: true },
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          checkboxInput(Boolean(bp.ignoresHalfCover), 'Ignoruje półosłonę (ignoresHalfCover)', (v) =>
            update({ ignoresHalfCover: v ? true : undefined }),
          ),
          checkboxInput(Boolean(bp.ignoresUnitCover), 'Ignoruje osłonę jednostek (ignoresUnitCover)', (v) =>
            update({ ignoresUnitCover: v ? true : undefined }),
          ),
          checkboxInput(Boolean(bp.bypassCoverCheck), 'Omija sprawdzanie osłon (bypassCoverCheck)', (v) =>
            update({ bypassCoverCheck: v ? true : undefined }),
          ),
          checkboxInput(Boolean(bp.unavoidable), 'Nieunikniona (unavoidable)', (v) =>
            update({ unavoidable: v ? true : undefined }),
          ),
        ),
      ),
    );

    // 4. VFX + żywy podgląd
    const hasVfx = Boolean(bp.vfx);
    const vfxCard = sectionCard(
      'Efekty wizualne zdolności (VFX) z podglądem na żywo',
      checkboxInput(hasVfx, 'Aktywny VFX', (enabled) => {
        if (enabled) {
          update({
            vfx: {
              kind: 'projectile',
              color: bp.visual?.primaryColor ?? 0x38bdf8,
              secondaryColor: bp.visual?.accentColor ?? 0xf8fafc,
            } satisfies AbilityVfxSpec,
          });
        } else {
          update({ vfx: undefined });
        }
      }),
    );

    if (bp.vfx) {
      const vfxSpec = bp.vfx;
      const previewWidget = ctx.renderVfxPreview(vfxSpec);
      const updateVfx = (patchVfx: Partial<AbilityVfxSpec>, coalesceKey?: string) => {
        const nextVfx: AbilityVfxSpec = { ...vfxSpec, ...patchVfx };
        previewWidget.setSpec(nextVfx);
        update({ vfx: nextVfx }, coalesceKey);
      };

      vfxCard.appendChild(previewWidget.element);
      vfxCard.appendChild(
        fieldRow(
          'Rodzaj efektu (kind)',
          selectInput(vfxSpec.kind, VFX_KIND_OPTIONS, (kind) => updateVfx({ kind })),
          { inline: true },
        ),
      );
      vfxCard.appendChild(
        fieldRow(
          'Kolor główny (color)',
          colorNumberInput(vfxSpec.color, (color) => updateVfx({ color }, `${bp.id}.vfx.c1`)),
          { inline: true },
        ),
      );
      vfxCard.appendChild(
        fieldRow(
          'Kolor dodatkowy (secondaryColor)',
          colorNumberInput(vfxSpec.secondaryColor ?? 0xf8fafc, (secondaryColor) =>
            updateVfx({ secondaryColor }, `${bp.id}.vfx.c2`),
          ),
          { inline: true },
        ),
      );
    }
    container.appendChild(vfxCard);

    // 5. Obrażenia, leczenie, rozproszenie i AP
    const dmgTypeChoices: readonly SelectOption<string>[] = [
      { value: '', label: '— domyślny (physical) —' },
      ...DAMAGE_TYPE_OPTIONS,
    ];
    const dispelChoices: readonly SelectOption<string>[] = [
      { value: '', label: '— brak —' },
      ...STATUS_POLARITY_OPTIONS,
    ];

    const formulasCard = sectionCard(
      'Formuły obrażeń, leczenia, rozpraszania i AP',
      null,
      fieldRow(
        'Typ obrażeń (damageType)',
        selectInput(bp.damageType ?? '', dmgTypeChoices, (val) =>
          update({ damageType: val ? (val as DamageType) : undefined }),
        ),
        { inline: true },
      ),
      checkboxInput(bp.damageFormula !== undefined, 'Aktywna formuła obrażeń (damageFormula)', (on) =>
        update({ damageFormula: on ? 10 : undefined }),
      ),
      bp.damageFormula !== undefined
        ? ctx.renderFormulaEditor('Formuła obrażeń (damageFormula)', bp.damageFormula, (damageFormula, ck) =>
            update({ damageFormula }, ck),
          )
        : null,
      checkboxInput(bp.healFormula !== undefined, 'Aktywna formuła leczenia (healFormula)', (on) =>
        update({ healFormula: on ? 10 : undefined }),
      ),
      bp.healFormula !== undefined
        ? ctx.renderFormulaEditor('Formuła leczenia (healFormula)', bp.healFormula, (healFormula, ck) =>
            update({ healFormula }, ck),
          )
        : null,
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Rozpraszanie statusów (dispelPolarity)',
          selectInput(bp.dispelPolarity ?? '', dispelChoices, (val) =>
            update({ dispelPolarity: val ? (val as StatusPolarity) : undefined }),
          ),
        ),
        fieldRow(
          'Maks. rozproszonych (dispelMaxCount)',
          optionalNumberControl(bp.dispelMaxCount, 1, (dispelMaxCount, ck) => update({ dispelMaxCount }, ck), {
            min: 1,
            step: 1,
            coalesceKey: `${bp.id}.dispelMax`,
          }),
        ),
      ),
      fieldRow(
        'Dodatkowe AP dla rzucającego (grantAp)',
        optionalNumberControl(bp.grantAp, 1, (grantAp, ck) => update({ grantAp }, ck), {
          min: -2,
          max: 4,
          step: 1,
          coalesceKey: `${bp.id}.grantAp`,
        }),
        { inline: true },
      ),
    );
    container.appendChild(formulasCard);

    // 6. Nakładane statusy (appliedStatuses)
    const appliedList = bp.appliedStatuses ?? [];
    const appliedEl = el('div', { className: 'dev-field-row' });
    if (appliedList.length === 0) {
      appliedEl.appendChild(el('div', { className: 'dev-field-hint', text: 'Zdolność nie nakłada statusów.' }));
    } else {
      appliedList.forEach((st, idx) => {
        const updateSt = (patchSt: Partial<AbilityAppliedStatusBlueprint>, ck?: string) => {
          const copy = [...appliedList];
          copy[idx] = { ...st, ...patchSt };
          update({ appliedStatuses: copy }, ck);
        };

        appliedEl.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              badge(`Status #${idx + 1}`, 'accent'),
              btn(
                'Usuń',
                () => {
                  const rest = appliedList.filter((_, i) => i !== idx);
                  update({ appliedStatuses: rest.length > 0 ? rest : undefined });
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
            fieldRow(
              'Status (statusId)',
              ctx.renderIdPicker({
                mode: 'single',
                registryKey: 'statuses',
                value: st.statusId,
                allowEmpty: false,
                onChange: (nextId) => {
                  if (nextId) updateSt({ statusId: nextId as StatusId });
                },
              }),
            ),
            fieldRow(
              'Cel statusu (target)',
              selectInput(
                st.target ?? 'target',
                [
                  { value: 'target', label: 'Cel ataku (target)' },
                  { value: 'self', label: 'Rzucający (self)' },
                ],
                (target) => updateSt({ target }),
              ),
              { inline: true },
            ),
            ctx.renderFormulaEditor('Czas trwania (durationTurns)', st.durationTurns, (durationTurns, ck) =>
              updateSt({ durationTurns }, ck),
            ),
            checkboxInput(st.stacks !== undefined, 'Własna liczba ładunków (stacks)', (hasStacks) => {
              const copy = [...appliedList];
              if (hasStacks) {
                copy[idx] = { ...st, stacks: 1 };
              } else {
                const { stacks: _removed, ...rest } = st;
                copy[idx] = rest;
              }
              update({ appliedStatuses: copy });
            }),
            st.stacks !== undefined
              ? ctx.renderFormulaEditor('Liczba ładunków (stacks)', st.stacks, (stacks, ck) =>
                  updateSt({ stacks }, ck),
                )
              : null,
          ),
        );
      });
    }

    const firstStatusId =
      (ctx.store.getState().draftPack.registries.statuses[0]?.id as StatusId | undefined) ??
      ('status:bleeding' as StatusId);

    container.appendChild(
      sectionCard(
        `Nakładane statusy (appliedStatuses: ${appliedList.length})`,
        btn(
          '+ Dodaj status',
          () =>
            update({
              appliedStatuses: [
                ...appliedList,
                { statusId: firstStatusId, durationTurns: 2, stacks: 1, target: 'target' },
              ],
            }),
          { size: 'sm', variant: 'primary' },
        ),
        appliedEl,
      ),
    );

    // 7. Powinowactwo domen, dodatkowe efekty i customHandlerId
    container.appendChild(
      renderDomainAffinityBuilder(
        'Powinowactwo domenowe (domainAffinity)',
        bp.domainAffinity ?? {},
        ctx,
        (domainAffinity, ck) =>
          update(
            { domainAffinity: Object.keys(domainAffinity).length > 0 ? domainAffinity : undefined },
            ck,
          ),
        `${bp.id}.aff`,
      ),
    );

    container.appendChild(
      renderEffectTemplateListEditor('Dodatkowe efekty zdolności (effects)', bp.effects ?? [], ctx, (effects) =>
        update({ effects: effects.length > 0 ? effects : undefined }),
      ),
    );

    container.appendChild(
      sectionCard(
        'Natywny Handler TypeScript (customHandlerId)',
        null,
        fieldRow(
          'customHandlerId',
          textInput(
            bp.customHandlerId ?? '',
            (raw) => {
              const clean = raw.trim();
              update({ customHandlerId: clean.length > 0 ? clean : undefined }, `${bp.id}.handler`);
            },
            { mono: true, placeholder: 'np. ability:shadow_step' },
          ),
          { inline: true },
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
  },
};

// ============================================================================
// 4. StatusEditor (statuses)
// ============================================================================
function readStatusBlueprint(entry: ContentEntryJson): StatusBlueprint {
  const rec = entry as Record<string, unknown>;
  return {
    id: entry.id as StatusId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    color: typeof rec.color === 'string' ? rec.color : '#38bdf8',
    polarity: (rec.polarity as StatusPolarity) ?? 'buff',
    stackPolicy: (rec.stackPolicy as StatusStackPolicy) ?? 'refresh',
    maxStacks: readNum(rec, 'maxStacks', 1),
    tickTiming: (rec.tickTiming as StatusTiming) ?? 'none',
    decrementTiming: rec.decrementTiming === 'turn_start' ? 'turn_start' : 'turn_end',
    ...(rec.persistsBetweenArenas !== undefined
      ? { persistsBetweenArenas: Boolean(rec.persistsBetweenArenas) }
      : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
    ...(Array.isArray(rec.onTickEffects) ? { onTickEffects: rec.onTickEffects as EffectTemplate[] } : {}),
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
    ...(entry.visual ? { visual: entry.visual } : {}),
  };
}

function cssColorStringControl(
  value: string,
  onChange: (nextHex: string, coalesceKey?: string) => void,
  coalesceKey: string,
): HTMLElement {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : '#38bdf8';
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = normalized;
  picker.style.width = '34px';
  picker.style.height = '28px';
  picker.style.border = '1px solid var(--dev-border)';
  picker.style.borderRadius = '4px';
  picker.style.background = 'transparent';
  picker.style.cursor = 'pointer';

  const txt = textInput(
    value,
    (raw) => {
      if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
        picker.value = raw.trim();
        onChange(raw.trim(), coalesceKey);
      }
    },
    { mono: true },
  );
  txt.style.width = '100px';

  picker.addEventListener('input', () => {
    txt.value = picker.value;
    onChange(picker.value, coalesceKey);
  });

  return el('div', { className: 'dev-row' }, picker, txt);
}

/**
 * Dedykowany edytor rejestru `statuses` (`StatusBlueprint`).
 */
export const StatusEditor: DevEditorModule<'statuses'> = {
  registryKey: 'statuses',
  title: 'Statusy',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^status:/, '');
    const bp: StatusBlueprint = {
      id: id as StatusId,
      name: 'Nowy Status',
      description: 'Opis efektu statusu w czasie tury lub na statystyki.',
      iconKey: `status_${slug}`,
      color: '#38bdf8',
      polarity: 'buff',
      stackPolicy: 'refresh',
      maxStacks: 1,
      tickTiming: 'none',
      decrementTiming: 'turn_end',
      persistsBetweenArenas: false,
      visual: {
        shape: 'circle',
        primaryColor: 0x38bdf8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 1).toUpperCase() || 'S',
      },
      hooks: {},
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange): void {
    const bp = readStatusBlueprint(entry);
    const update = (patch: Record<string, unknown>, coalesceKey?: string) => {
      onChange(patchEntryWithOptionals(entry, patch), coalesceKey ? { coalesceKey } : undefined);
    };

    container.appendChild(
      sectionCard(
        'Tożsamość statusu',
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
        'Mechanika i cykl życia statusu',
        badge(bp.polarity, bp.polarity === 'buff' ? 'ok' : bp.polarity === 'debuff' ? 'error' : 'default'),
        fieldRow(
          'Kolor ikony/plakietki (color)',
          cssColorStringControl(bp.color, (color, ck) => update({ color }, ck), `${bp.id}.color`),
          { inline: true },
        ),
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Polaryzacja (polarity)',
            selectInput(bp.polarity, STATUS_POLARITY_OPTIONS, (polarity) => update({ polarity })),
          ),
          fieldRow(
            'Polityka kumulacji (stackPolicy)',
            selectInput(bp.stackPolicy, STACK_POLICY_OPTIONS, (stackPolicy) => update({ stackPolicy })),
          ),
          fieldRow(
            'Maks. ładunków (maxStacks)',
            numberInput(bp.maxStacks, (maxStacks) => update({ maxStacks: Math.max(1, Math.round(maxStacks)) }, `${bp.id}.stacks`), {
              min: 1,
              max: 99,
            }),
          ),
          fieldRow(
            'Moment ticka (tickTiming)',
            selectInput(bp.tickTiming, TICK_TIMING_OPTIONS, (tickTiming) => update({ tickTiming })),
          ),
          fieldRow(
            'Moment spadku tur (decrementTiming)',
            selectInput(bp.decrementTiming, DECREMENT_TIMING_OPTIONS, (decrementTiming) =>
              update({ decrementTiming }),
            ),
          ),
        ),
        checkboxInput(
          Boolean(bp.persistsBetweenArenas),
          'Przechodzi między arenami (persistsBetweenArenas)',
          (persistsBetweenArenas) => update({ persistsBetweenArenas }),
        ),
      ),
    );

    container.appendChild(
      renderEffectTemplateListEditor(
        'Efekty wykonywane przy ticku (onTickEffects)',
        bp.onTickEffects ?? [],
        ctx,
        (onTickEffects) => update({ onTickEffects: onTickEffects.length > 0 ? onTickEffects : undefined }),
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
        'Hooki bojowe statusu (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },
};
