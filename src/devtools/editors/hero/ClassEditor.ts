import type { CombatHookBlueprint } from '../../../game/core/blueprints/dsl/combatHooks';
import type { HeroClassBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import type {
  AbilityId,
  ArmorWeightClass,
  BaseStats,
  DomainId,
  FeatId,
  HeroClassId,
  StatKey,
  VisualSpec,
} from '../../../game/core/shared/types';
import {
  CHARACTER_TEXTURE_SIZE,
  drawCharacterToSurface,
} from '../../../game/visual/characterSpriteDrawer';
import type { ContentEntryJson } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  textInput,
  textareaInput,
} from '../../components/devDomHelpers';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

const STAT_META: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'speed', label: 'Szybkość (SPD)' },
  { key: 'reflex', label: 'Refleks (REF)' },
  { key: 'strength', label: 'Siła (STR)' },
  { key: 'agility', label: 'Zręczność (AGI)' },
  { key: 'intelligence', label: 'Intelekt (INT)' },
];

const ARMOR_WEIGHT_OPTIONS: readonly { readonly value: ArmorWeightClass; readonly label: string }[] = [
  { value: 'robe', label: 'Szaty (robe)' },
  { value: 'light', label: 'Lekki (light)' },
  { value: 'medium', label: 'Średni (medium)' },
  { value: 'heavy', label: 'Ciężki (heavy)' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStats(raw: unknown, fallback: number): BaseStats {
  const rec = isPlainRecord(raw) ? raw : {};
  const num = (k: StatKey): number => {
    const v = rec[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };
  return {
    speed: num('speed'),
    reflex: num('reflex'),
    strength: num('strength'),
    agility: num('agility'),
    intelligence: num('intelligence'),
  };
}

function readStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

function readMilestones(
  raw: unknown,
): { readonly minLevel: number; readonly abilityId: AbilityId }[] {
  if (!Array.isArray(raw)) return [];
  const out: { readonly minLevel: number; readonly abilityId: AbilityId }[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const minLevel = typeof item.minLevel === 'number' && Number.isFinite(item.minLevel) ? item.minLevel : 1;
    const abilityId = typeof item.abilityId === 'string' ? (item.abilityId as AbilityId) : null;
    if (abilityId) {
      out.push({ minLevel, abilityId });
    }
  }
  return out;
}

function readClassBlueprint(entry: ContentEntryJson): HeroClassBlueprint {
  const rec = entry as Record<string, unknown>;
  return {
    id: entry.id as HeroClassId,
    name: typeof entry.name === 'string' ? entry.name : '',
    description: typeof rec.description === 'string' ? rec.description : '',
    iconKey: typeof rec.iconKey === 'string' ? rec.iconKey : '',
    startingStats: readStats(rec.startingStats, 6),
    statGrowthWeights: readStats(rec.statGrowthWeights, 2),
    affinityDomains: readStringArray(rec.affinityDomains) as DomainId[],
    preferredWeaponTags: readStringArray(rec.preferredWeaponTags),
    preferredArmorWeights: readStringArray(rec.preferredArmorWeights) as ArmorWeightClass[],
    prefersShield: Boolean(rec.prefersShield),
    startingAbilityIds: readStringArray(rec.startingAbilityIds) as AbilityId[],
    abilityMilestones: readMilestones(rec.abilityMilestones),
    classFeatPoolIds: readStringArray(rec.classFeatPoolIds) as FeatId[],
    passiveName: typeof rec.passiveName === 'string' ? rec.passiveName : '',
    passiveDescription: typeof rec.passiveDescription === 'string' ? rec.passiveDescription : '',
    tags: readStringArray(entry.tags),
    ...(entry.visual ? { visual: entry.visual } : {}),
    ...(isPlainRecord(rec.hooks) ? { hooks: rec.hooks as CombatHookBlueprint } : {}),
  };
}

/**
 * Renderuje sylwetkę postaci 64×64 na Canvas 2D za pomocą `createCanvas2dDrawSurface` + `drawCharacterToSurface`.
 */
export function renderCharacterCanvas(
  visual: VisualSpec | undefined,
  displaySize = 96,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = displaySize;
  canvas.height = displaySize;
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) return canvas;

  const effectiveSpec: VisualSpec = visual ?? {
    shape: 'square',
    primaryColor: 0x38bdf8,
    accentColor: 0xf8fafc,
  };

  ctx2d.save();
  const scale = displaySize / CHARACTER_TEXTURE_SIZE;
  ctx2d.scale(scale, scale);
  const surface = createCanvas2dDrawSurface(ctx2d);
  drawCharacterToSurface(surface, effectiveSpec, CHARACTER_TEXTURE_SIZE);
  ctx2d.restore();
  return canvas;
}

/**
 * Dedykowany edytor rejestru `classes` (`HeroClassBlueprint`).
 */
export const ClassEditor: DevEditorModule<'classes'> = {
  registryKey: 'classes',
  title: 'Klasy Bohatera',

  createDefaultEntry(id: string): ContentEntryJson {
    const slug = id.replace(/^class:/, '');
    const blueprint: HeroClassBlueprint = {
      id: id as HeroClassId,
      name: 'Nowa Klasa Bohatera',
      description: 'Opis stylu gry i roli klasy na arenie.',
      iconKey: `class_${slug}`,
      visual: {
        shape: 'square',
        primaryColor: 0x38bdf8,
        accentColor: 0xf8fafc,
        glyph: slug.slice(0, 1).toUpperCase() || 'H',
        character: {
          bodyStyle: 'armored',
          headgear: 'knight_helm',
          weaponArchetype: 'sword_shield',
          secondaryColor: 0x334155,
          weaponColor: 0xe2e8f0,
          eyeColor: 0xfef08a,
          isBoss: false,
        },
      },
      startingStats: { speed: 6, reflex: 6, strength: 6, agility: 6, intelligence: 6 },
      statGrowthWeights: { speed: 2, reflex: 2, strength: 2, agility: 2, intelligence: 2 },
      affinityDomains: [],
      preferredWeaponTags: ['martial'],
      preferredArmorWeights: ['medium'],
      prefersShield: false,
      startingAbilityIds: [],
      abilityMilestones: [],
      classFeatPoolIds: [],
      passiveName: 'Pasywna Zdolność Klasy',
      passiveDescription: 'Opis pasywnego efektu klasy.',
      tags: [],
      hooks: {},
    };
    return blueprint as unknown as ContentEntryJson;
  },

  renderForm(
    container: HTMLElement,
    entry: ContentEntryJson,
    ctx: StudioContext,
    onChange: (next: ContentEntryJson, opts?: { readonly coalesceKey?: string }) => void,
  ): void {
    const bp = readClassBlueprint(entry);
    const update = (patch: Partial<HeroClassBlueprint>, coalesceKey?: string) => {
      onChange({ ...entry, ...patch } as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Tożsamość i opis
    container.appendChild(
      sectionCard(
        'Tożsamość i opis klasy',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          textInput(bp.name, (name) => update({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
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
          'Tagi (tags)',
          ctx.renderTagEditor(bp.tags ?? [], (tags) => update({ tags })),
        ),
      ),
    );

    // 2. Statystyki startowe & Wagi przyrostu
    const totalStartStats = STAT_META.reduce((acc, s) => acc + bp.startingStats[s.key], 0);
    const totalGrowth = STAT_META.reduce((acc, s) => acc + Math.max(0, bp.statGrowthWeights[s.key]), 0);
    const statsRows = STAT_META.map(({ key, label }) => {
      const share = totalGrowth > 0 ? Math.round((Math.max(0, bp.statGrowthWeights[key]) / totalGrowth) * 100) : 20;
      return el(
        'tr',
        undefined,
        el('td', { text: label }),
        el(
          'td',
          undefined,
          numberInput(
            bp.startingStats[key],
            (val) =>
              update(
                { startingStats: { ...bp.startingStats, [key]: Math.max(1, Math.round(val)) } },
                `${bp.id}.start.${key}`,
              ),
            { min: 1, max: 30, step: 1 },
          ),
        ),
        el(
          'td',
          undefined,
          numberInput(
            bp.statGrowthWeights[key],
            (val) =>
              update(
                { statGrowthWeights: { ...bp.statGrowthWeights, [key]: Math.max(0, val) } },
                `${bp.id}.growth.${key}`,
              ),
            { min: 0, max: 20, step: 0.5 },
          ),
        ),
        el('td', { text: `${share}%`, style: { textAlign: 'right', color: 'var(--dev-text-muted)' } }),
      );
    });

    container.appendChild(
      sectionCard(
        'Statystyki startowe i wagi przyrostu na poziom',
        el(
          'div',
          { className: 'dev-row' },
          badge(`Suma start: ${totalStartStats}`, 'accent'),
          badge(`Suma wag: ${totalGrowth.toFixed(1)}`, 'default'),
        ),
        el(
          'div',
          { className: 'dev-table-wrap' },
          el(
            'table',
            { className: 'dev-table' },
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'Statystyka' }),
                el('th', { text: 'Start (lv. 1)' }),
                el('th', { text: 'Waga przyrostu' }),
                el('th', { text: 'Udział %', style: { textAlign: 'right' } }),
              ),
            ),
            el('tbody', undefined, ...statsRows),
          ),
        ),
      ),
    );

    // 3. Domeny i preferencje ekwipunku
    const armorWeightsRow = el('div', { className: 'dev-row' });
    for (const opt of ARMOR_WEIGHT_OPTIONS) {
      armorWeightsRow.appendChild(
        checkboxInput(bp.preferredArmorWeights.includes(opt.value), opt.label, (checked) => {
          const nextWeights = checked
            ? [...new Set([...bp.preferredArmorWeights, opt.value])]
            : bp.preferredArmorWeights.filter((w) => w !== opt.value);
          update({ preferredArmorWeights: nextWeights });
        }),
      );
    }

    container.appendChild(
      sectionCard(
        'Domeny pokrewne i preferencje ekwipunku',
        null,
        fieldRow(
          'Domeny pokrewne (affinityDomains)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'domains',
            value: bp.affinityDomains,
            onChange: (ids) => update({ affinityDomains: ids as DomainId[] }),
          }),
        ),
        fieldRow(
          'Preferowane tagi broni (preferredWeaponTags)',
          ctx.renderTagEditor(bp.preferredWeaponTags, (preferredWeaponTags) =>
            update({ preferredWeaponTags }),
          ),
        ),
        fieldRow('Preferowane pancerze (preferredArmorWeights)', armorWeightsRow),
        checkboxInput(bp.prefersShield, 'Preferuje tarczę (prefersShield)', (prefersShield) =>
          update({ prefersShield }),
        ),
      ),
    );

    // 4. Zdolności, kamienie milowe i pula featów
    const milestonesList = el('div', { className: 'dev-field-row' });
    if (bp.abilityMilestones.length === 0) {
      milestonesList.appendChild(
        el('div', { className: 'dev-field-hint', text: 'Brak progów odblokowania zdolności na poziomach.' }),
      );
    } else {
      bp.abilityMilestones.forEach((ms, idx) => {
        const updateMs = (patch: Partial<{ minLevel: number; abilityId: AbilityId }>, ck?: string) => {
          const nextList = [...bp.abilityMilestones];
          nextList[idx] = { ...ms, ...patch };
          update({ abilityMilestones: nextList }, ck);
        };
        milestonesList.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              el(
                'div',
                { className: 'dev-row' },
                el('span', { className: 'dev-field-label', text: 'Od poziomu:' }),
                numberInput(
                  ms.minLevel,
                  (val) => updateMs({ minLevel: Math.max(1, Math.min(20, Math.round(val))) }, `${bp.id}.ms.${idx}`),
                  { min: 1, max: 20, step: 1 },
                ),
              ),
              btn(
                'Usuń próg',
                () => update({ abilityMilestones: bp.abilityMilestones.filter((_, i) => i !== idx) }),
                { size: 'sm', variant: 'danger' },
              ),
            ),
            fieldRow(
              'Zdolność (abilityId)',
              ctx.renderIdPicker({
                mode: 'single',
                registryKey: 'abilities',
                value: ms.abilityId,
                allowEmpty: false,
                onChange: (nextId) => {
                  if (nextId) updateMs({ abilityId: nextId as AbilityId });
                },
              }),
            ),
          ),
        );
      });
    }

    const firstAbilityId =
      (ctx.store.getState().draftPack.registries.abilities[0]?.id as AbilityId | undefined) ??
      ('ability:battle_focus' as AbilityId);

    container.appendChild(
      sectionCard(
        'Zdolności i pula featów klasy',
        null,
        fieldRow(
          'Zdolności startowe (startingAbilityIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'abilities',
            value: bp.startingAbilityIds,
            onChange: (ids) => update({ startingAbilityIds: ids as AbilityId[] }),
          }),
        ),
        el(
          'div',
          { className: 'dev-field-row' },
          el(
            'div',
            { className: 'dev-row-between' },
            el('span', { className: 'dev-field-label', text: `Progi zdolności na poziomach (${bp.abilityMilestones.length})` }),
            btn(
              '+ Dodaj próg poziomu',
              () =>
                update({
                  abilityMilestones: [...bp.abilityMilestones, { minLevel: 5, abilityId: firstAbilityId }],
                }),
              { size: 'sm', variant: 'primary' },
            ),
          ),
          milestonesList,
        ),
        fieldRow(
          'Pula featów klasy (classFeatPoolIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'feats',
            value: bp.classFeatPoolIds,
            onChange: (ids) => update({ classFeatPoolIds: ids as FeatId[] }),
          }),
        ),
      ),
    );

    // 5. Pasywka opisowa
    container.appendChild(
      sectionCard(
        'Zdolność pasywna (tekst)',
        null,
        fieldRow(
          'Nazwa pasywki (passiveName)',
          textInput(bp.passiveName, (passiveName) => update({ passiveName }, `${bp.id}.passiveName`)),
          { inline: true },
        ),
        fieldRow(
          'Opis pasywki (passiveDescription)',
          textareaInput(
            bp.passiveDescription,
            (passiveDescription) => update({ passiveDescription }, `${bp.id}.passiveDescription`),
            { rows: 2 },
          ),
        ),
      ),
    );

    // 6. Wygląd (VisualSpec + żywy podgląd Canvas 2D postaci)
    const charStage = el(
      'div',
      { className: 'dev-canvas-stage', style: { gap: '12px' } },
      renderCharacterCanvas(bp.visual, 64),
      renderCharacterCanvas(bp.visual, 112),
    );

    container.appendChild(
      sectionCard(
        'Wygląd i podgląd postaci (Canvas 2D)',
        badge(bp.visual?.character ? 'CharacterVisualSpec' : 'Fallback sylwetki', 'accent'),
        fieldRow('Podgląd spritu postaci (64×64 / 112×112)', charStage),
        ctx.renderVisualSpecEditor(bp.visual, (visual, coalesceKey) =>
          update({ visual }, coalesceKey),
        ),
      ),
    );

    // 7. Hooki bojowe
    container.appendChild(
      sectionCard(
        'Hooki bojowe klasy (CombatHookBlueprint)',
        null,
        ctx.renderCombatHookEditor(bp.id, bp.hooks, (hooks) => update({ hooks })),
      ),
    );
  },

  renderPreview(container: HTMLElement, entry: ContentEntryJson): void {
    const bp = readClassBlueprint(entry);
    const totalStart = STAT_META.reduce((acc, s) => acc + bp.startingStats[s.key], 0);
    container.appendChild(
      sectionCard(
        `Podgląd klasy: ${bp.name}`,
        badge(bp.prefersShield ? 'Z tarczą' : 'Bez tarczy', bp.prefersShield ? 'ok' : 'default'),
        el('div', { className: 'dev-canvas-stage' }, renderCharacterCanvas(bp.visual, 112)),
        el('div', {
          className: 'dev-field-hint',
          text: `Start: SPD ${bp.startingStats.speed} / REF ${bp.startingStats.reflex} / STR ${bp.startingStats.strength} / AGI ${bp.startingStats.agility} / INT ${bp.startingStats.intelligence} (Σ ${totalStart})`,
        }),
        el('div', {
          className: 'dev-field-hint',
          text: `Pasywka: ${bp.passiveName || '—'} — ${bp.passiveDescription || 'brak opisu'}`,
        }),
      ),
    );
  },
};
