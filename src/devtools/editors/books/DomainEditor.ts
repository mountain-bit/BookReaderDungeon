import { DEFAULT_CUSTOM_HANDLERS } from '../../../game/content/customHandlers';
import { DEFAULT_BALANCE_CONFIG } from '../../../game/core/balance/balanceConfig';
import { generateBookTitle, type BookRegistriesView } from '../../../game/core/books/bookFactory';
import type {
  DomainBlueprint,
  DomainUnlockTierBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type { TileKind } from '../../../game/core/grid';
import { createEmptyGameRegistries, freezeGameRegistries } from '../../../game/core/registry/GameRegistries';
import type {
  BookTitleTemplate,
  DerivedStatKey,
  DomainDefinition,
} from '../../../game/core/registry/definitions';
import { SeededRng } from '../../../game/core/rng';
import {
  clampBookLevel,
  toRomanLevel,
  type AbilityId,
  type BookDomainTrait,
  type BookLevel,
  type DomainId,
  type DreamActionCategory,
  type FeatId,
  type StatKey,
  type VisualSpec,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  sectionCard,
  textInput,
} from '../../components/devDomHelpers';
import { renderVisualSpecPreviewCanvas } from '../../components/VisualSpecEditor';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';

const BASE_STAT_META: readonly { readonly key: StatKey; readonly label: string }[] = [
  { key: 'strength', label: 'Siła (strength)' },
  { key: 'agility', label: 'Zwinność (agility)' },
  { key: 'intelligence', label: 'Intelekt (intelligence)' },
  { key: 'reflex', label: 'Refleks (reflex)' },
  { key: 'speed', label: 'Szybkość (speed)' },
];

const ACTION_CATEGORY_META: readonly { readonly key: DreamActionCategory; readonly label: string }[] = [
  { key: 'combat_kill', label: 'Zabójstwo wroga (combat_kill)' },
  { key: 'boss_kill', label: 'Pokonanie bossa (boss_kill)' },
  { key: 'interactable_harvest', label: 'Zbiór z obiektu (interactable_harvest)' },
  { key: 'ability_cast', label: 'Użycie zdolności (ability_cast)' },
  { key: 'vendor_trade', label: 'Handel u NPC (vendor_trade)' },
  { key: 'arena_cleared', label: 'Oczyszczenie areny (arena_cleared)' },
  { key: 'status_applied', label: 'Nałożenie statusu (status_applied)' },
];

const BIOME_TERRAIN_META: readonly { readonly key: TileKind; readonly label: string }[] = [
  { key: 'floor', label: 'Podłoga (floor)' },
  { key: 'low_cover', label: 'Niska osłona (low_cover)' },
  { key: 'wall', label: 'Ściana (wall)' },
  { key: 'water', label: 'Woda (water)' },
  { key: 'brush', label: 'Zarośla (brush)' },
  { key: 'hazard', label: 'Zagrożenie (hazard)' },
  { key: 'exit_portal', label: 'Portal wyjścia (exit_portal)' },
];

type UnlockDerivedKey = keyof NonNullable<DomainUnlockTierBlueprint['derivedBonuses']>;

const UNLOCK_DERIVED_META: readonly {
  readonly key: UnlockDerivedKey;
  readonly label: string;
  readonly step: number;
}[] = [
  { key: 'maxHp', label: 'Maks. PŻ (maxHp)', step: 1 },
  { key: 'maxMana', label: 'Maks. Mana (maxMana)', step: 1 },
  { key: 'movementPoints', label: 'Ruch / 1 AP (movementPoints)', step: 1 },
  { key: 'armorRating', label: 'Pancerz (armorRating)', step: 1 },
  { key: 'spellPower', label: 'Moc Zaklęć (spellPower)', step: 1 },
  { key: 'manaRegenPerTurn', label: 'Regen Many / turę', step: 1 },
  { key: 'evasionChance', label: 'Unik (evasionChance)', step: 0.01 },
  { key: 'critChance', label: 'Szansa Kryta (critChance)', step: 0.01 },
  { key: 'critMultiplier', label: 'Mnożnik Kryta (critMultiplier)', step: 0.05 },
];

const TITLE_TIER_KEYS: readonly (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];

let previewSeedCounter = 42;

function committedTextInput(
  value: string,
  onCommit: (next: string) => void,
  options: {
    readonly placeholder?: string;
    readonly mono?: boolean;
    readonly disabled?: boolean;
  } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = options.mono ? 'dev-input dev-input-mono' : 'dev-input';
  input.value = value;
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.disabled) input.disabled = true;

  let committed = value;
  const commitIfChanged = () => {
    if (input.value !== committed) {
      committed = input.value;
      onCommit(committed);
    }
  };
  input.addEventListener('change', commitIfChanged);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitIfChanged();
    }
  });
  return input;
}

function committedTextareaInput(
  value: string,
  onCommit: (next: string) => void,
  options: { readonly placeholder?: string; readonly rows?: number } = {},
): HTMLTextAreaElement {
  const area = document.createElement('textarea');
  area.className = 'dev-textarea';
  area.value = value;
  if (options.placeholder) area.placeholder = options.placeholder;
  if (options.rows) area.rows = options.rows;

  let committed = value;
  area.addEventListener('change', () => {
    if (area.value !== committed) {
      committed = area.value;
      onCommit(committed);
    }
  });
  return area;
}

function committedNumberInput(
  value: number,
  onCommit: (next: number) => void,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
  } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = Number.isFinite(value) ? String(value) : '0';
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);

  let committed = Number.isFinite(value) ? value : 0;
  const commitIfChanged = () => {
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed)) {
      input.value = String(committed);
      return;
    }
    let next = parsed;
    if (options.min !== undefined) next = Math.max(options.min, next);
    if (options.max !== undefined) next = Math.min(options.max, next);
    if (next !== committed) {
      committed = next;
      onCommit(next);
    } else {
      input.value = String(committed);
    }
  };

  input.addEventListener('change', commitIfChanged);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitIfChanged();
    }
  });
  return input;
}

function normalizeCssHex(raw: string): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed}`;
  }
  return '#38bdf8';
}

function renderCssColorPicker(
  value: string,
  onCommit: (nextHex: string) => void,
): HTMLElement {
  const safeHex = normalizeCssHex(value);
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = safeHex;
  picker.style.width = '34px';
  picker.style.height = '28px';
  picker.style.border = '1px solid var(--dev-border)';
  picker.style.borderRadius = '4px';
  picker.style.background = 'transparent';
  picker.style.cursor = 'pointer';

  const hexInput = committedTextInput(
    value || safeHex,
    (next) => {
      const normalized = normalizeCssHex(next);
      picker.value = normalized;
      onCommit(normalized);
    },
    { mono: true, placeholder: '#38bdf8' },
  );
  hexInput.style.width = '104px';

  picker.addEventListener('input', () => {
    hexInput.value = picker.value;
  });
  picker.addEventListener('change', () => {
    onCommit(picker.value);
  });

  return el('div', { className: 'dev-row' }, picker, hexInput);
}

function renderStringListEditor(
  items: readonly string[],
  placeholder: string,
  onChange: (nextItems: readonly string[]) => void,
): HTMLElement {
  const root = el('div', { className: 'dev-field-row' });
  const chips = el('div', { className: 'dev-chip-list' });

  if (items.length === 0) {
    chips.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak wpisów.' }));
  } else {
    items.forEach((item, index) => {
      const removeBtn = el('button', {
        className: 'dev-chip-remove',
        text: '×',
        title: `Usuń "${item}"`,
        onClick: () => onChange(items.filter((_, idx) => idx !== index)),
      });
      removeBtn.type = 'button';
      chips.appendChild(el('span', { className: 'dev-chip' }, item, removeBtn));
    });
  }

  let draft = '';
  const input = textInput(
    '',
    (val) => {
      draft = val;
    },
    { placeholder },
  );

  const commitAdd = () => {
    const clean = draft.trim();
    if (!clean) return;
    if (!items.includes(clean)) {
      onChange([...items, clean]);
    }
    draft = '';
    input.value = '';
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitAdd();
    }
  });

  root.append(
    chips,
    el(
      'div',
      { className: 'dev-row' },
      el('div', { style: { flex: '1' } }, input),
      btn('+ Dodaj', commitAdd, { size: 'sm', variant: 'primary' }),
    ),
  );
  return root;
}

function asStringArray(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string');
}

function asDomainBlueprint(entry: ContentEntryJson): DomainBlueprint {
  const r = entry as Record<string, unknown>;
  const rawTitle = (r.titleTemplate ?? {}) as Record<string, unknown>;
  const rawCustomPatterns = rawTitle.customPatternsByTier as
    | Partial<Record<1 | 2 | 3 | 4 | 5, readonly string[]>>
    | undefined;

  const titleTemplate: BookTitleTemplate = {
    domainGenitive:
      typeof rawTitle.domainGenitive === 'string' ? rawTitle.domainGenitive : entry.name || 'Domeny',
    motifsGenitive: asStringArray(rawTitle.motifsGenitive),
    motifsLocative: asStringArray(rawTitle.motifsLocative),
    secondarySuffixes: asStringArray(rawTitle.secondarySuffixes),
    ...(rawCustomPatterns !== undefined ? { customPatternsByTier: rawCustomPatterns } : {}),
  };

  const rawTiers = Array.isArray(r.unlockTiers) ? r.unlockTiers : [];
  const unlockTiers: DomainUnlockTierBlueprint[] = rawTiers
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      minLevel: clampBookLevel(typeof t.minLevel === 'number' ? t.minLevel : 1),
      title: typeof t.title === 'string' ? t.title : 'Próg odblokowania',
      description: typeof t.description === 'string' ? t.description : '',
      ...(Array.isArray(t.abilityIds)
        ? { abilityIds: asStringArray(t.abilityIds) as readonly AbilityId[] }
        : {}),
      ...(Array.isArray(t.featIds)
        ? { featIds: asStringArray(t.featIds) as readonly FeatId[] }
        : {}),
      ...(t.flatStatBonuses && typeof t.flatStatBonuses === 'object'
        ? { flatStatBonuses: t.flatStatBonuses as Partial<Record<StatKey, number>> }
        : {}),
      ...(t.derivedBonuses && typeof t.derivedBonuses === 'object'
        ? {
            derivedBonuses: t.derivedBonuses as DomainUnlockTierBlueprint['derivedBonuses'],
          }
        : {}),
    }));

  return {
    id: entry.id as DomainId,
    name: entry.name ?? '',
    tags: asStringArray(entry.tags),
    ...(entry.visual !== undefined ? { visual: entry.visual } : {}),
    description: typeof r.description === 'string' ? r.description : '',
    colorHex: typeof r.colorHex === 'string' ? r.colorHex : '#38bdf8',
    iconKey: typeof r.iconKey === 'string' ? r.iconKey : 'domain_default',
    statWeights:
      r.statWeights && typeof r.statWeights === 'object'
        ? (r.statWeights as Partial<Record<StatKey, number>>)
        : {},
    preferredClassTags: asStringArray(r.preferredClassTags),
    preferredWeaponTags: asStringArray(r.preferredWeaponTags),
    preferredArmorTags: asStringArray(r.preferredArmorTags),
    preferredShieldTags: asStringArray(r.preferredShieldTags),
    preferredFeatTags: asStringArray(r.preferredFeatTags),
    unlockTiers,
    actionCategoryWeights:
      r.actionCategoryWeights && typeof r.actionCategoryWeights === 'object'
        ? (r.actionCategoryWeights as Partial<Record<string, number>>)
        : {},
    preferredSourceTags: asStringArray(r.preferredSourceTags),
    ...(r.biomeTerrainWeights && typeof r.biomeTerrainWeights === 'object'
      ? { biomeTerrainWeights: r.biomeTerrainWeights as Partial<Record<TileKind, number>> }
      : {}),
    titleTemplate,
    ...(typeof r.customHandlerId === 'string' && r.customHandlerId.length > 0
      ? { customHandlerId: r.customHandlerId }
      : {}),
  };
}

function toDomainDefinition(bp: DomainBlueprint): DomainDefinition {
  return {
    id: bp.id,
    name: bp.name,
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    ...(bp.visual !== undefined ? { visual: bp.visual } : {}),
    description: bp.description,
    colorHex: bp.colorHex,
    iconKey: bp.iconKey,
    statWeights: { ...bp.statWeights },
    preferredClassTags: [...bp.preferredClassTags],
    preferredWeaponTags: [...bp.preferredWeaponTags],
    preferredArmorTags: [...bp.preferredArmorTags],
    preferredShieldTags: [...bp.preferredShieldTags],
    preferredFeatTags: [...bp.preferredFeatTags],
    unlockTiers: bp.unlockTiers.map((t) => ({ ...t })),
    actionCategoryWeights: { ...bp.actionCategoryWeights },
    preferredSourceTags: [...bp.preferredSourceTags],
    ...(bp.biomeTerrainWeights !== undefined
      ? { biomeTerrainWeights: { ...bp.biomeTerrainWeights } }
      : {}),
    titleTemplate: {
      domainGenitive: bp.titleTemplate.domainGenitive || bp.name || 'Domeny',
      motifsGenitive: [...bp.titleTemplate.motifsGenitive],
      motifsLocative: [...bp.titleTemplate.motifsLocative],
      secondarySuffixes: [...bp.titleTemplate.secondarySuffixes],
      ...(bp.titleTemplate.customPatternsByTier !== undefined
        ? { customPatternsByTier: bp.titleTemplate.customPatternsByTier }
        : {}),
    },
  };
}

function buildPreviewRegistries(
  ctx: StudioContext,
  currentDomain: DomainBlueprint,
): BookRegistriesView {
  const regs = createEmptyGameRegistries();
  const seen = new Set<string>();
  const draftDomains = ctx.store.getState().draftPack.registries.domains ?? [];

  for (const raw of draftDomains) {
    const bp = raw.id === currentDomain.id ? currentDomain : asDomainBlueprint(raw);
    if (!bp.id.startsWith('domain:') || bp.id.length <= 'domain:'.length || seen.has(bp.id)) {
      continue;
    }
    seen.add(bp.id);
    regs.domains.register(toDomainDefinition(bp));
  }

  if (
    currentDomain.id.startsWith('domain:') &&
    currentDomain.id.length > 'domain:'.length &&
    !seen.has(currentDomain.id)
  ) {
    regs.domains.register(toDomainDefinition(currentDomain));
  }

  return freezeGameRegistries(regs);
}

/**
 * Dedykowany edytor modułu Domen Wiedzy (`domains.json`) dla Dev Content & Balance Studio.
 */
export const DomainEditor: DevEditorModule<'domains'> = {
  registryKey: 'domains',
  title: 'Domeny wiedzy',

  createDefaultEntry(id: string): ContentEntryJson {
    const bp: DomainBlueprint = {
      id: id as DomainId,
      name: 'Nowa Domena',
      description: 'Opis nowej domeny wiedzy.',
      colorHex: '#38bdf8',
      iconKey: 'domain_default',
      tags: [],
      visual: {
        shape: 'book',
        primaryColor: 0x38bdf8,
        glyph: 'Dom',
      },
      statWeights: {
        intelligence: 0.4,
        strength: 0.3,
        agility: 0.3,
      },
      preferredClassTags: [],
      preferredWeaponTags: [],
      preferredArmorTags: [],
      preferredShieldTags: [],
      preferredFeatTags: [],
      unlockTiers: [
        {
          minLevel: 1,
          title: 'Przebudzenie Wiedzy',
          description: '+6 maks. PŻ.',
          derivedBonuses: { maxHp: 6 },
        },
      ],
      actionCategoryWeights: {
        combat_kill: 1,
        interactable_harvest: 1,
      },
      preferredSourceTags: [],
      biomeTerrainWeights: {
        floor: 55,
        low_cover: 12,
        wall: 10,
        water: 6,
        brush: 12,
        hazard: 5,
        exit_portal: 0,
      },
      titleTemplate: {
        domainGenitive: 'Nowej Domeny',
        motifsGenitive: ['Wiedzy', 'Echa'],
        motifsLocative: ['Wiedzy', 'Śnie'],
        secondarySuffixes: ['i Wiedzy'],
      },
    };
    return bp as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange) {
    const domain = asDomainBlueprint(entry);

    const emit = (next: DomainBlueprint, coalesceKey?: string) => {
      onChange(next as unknown as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
    };

    const patchDomain = (patch: Partial<DomainBlueprint>, coalesceKey?: string) => {
      emit({ ...domain, ...patch }, coalesceKey);
    };

    // 1. Tożsamość i wygląd podstawowy
    const handlerId = domain.customHandlerId ?? '';
    const handlerRegistered =
      handlerId.length > 0 && Boolean(DEFAULT_CUSTOM_HANDLERS.domains?.[handlerId]);

    container.appendChild(
      sectionCard(
        'Tożsamość i Metadane Domeny',
        el('div', { className: 'dev-row' }, [
          el('span', {
            style: {
              display: 'inline-block',
              width: '14px',
              height: '14px',
              borderRadius: '4px',
              backgroundColor: normalizeCssHex(domain.colorHex),
              border: '1px solid rgba(255,255,255,0.3)',
            },
          }),
          badge(domain.id, 'accent'),
        ][0]),
        fieldRow(
          'ID domeny (zmiana w panelu po prawej)',
          committedTextInput(domain.id, () => undefined, { mono: true, disabled: true }),
          { inline: true },
        ),
        fieldRow(
          'Nazwa (name)',
          committedTextInput(domain.name, (name) => patchDomain({ name }, `${domain.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis (description)',
          committedTextareaInput(
            domain.description,
            (description) => patchDomain({ description }, `${domain.id}.description`),
            { rows: 2 },
          ),
        ),
        fieldRow(
          'Kolor wiodący (colorHex)',
          renderCssColorPicker(domain.colorHex, (colorHex) =>
            patchDomain({ colorHex }, `${domain.id}.colorHex`),
          ),
          { inline: true },
        ),
        fieldRow(
          'Klucz ikony (iconKey)',
          committedTextInput(
            domain.iconKey,
            (iconKey) => patchDomain({ iconKey }, `${domain.id}.iconKey`),
            { mono: true },
          ),
          { inline: true },
        ),
        fieldRow(
          'Custom Handler ID (opcj.)',
          el(
            'div',
            { className: 'dev-row' },
            el(
              'div',
              { style: { flex: '1' } },
              committedTextInput(
                handlerId,
                (raw) => {
                  const clean = raw.trim();
                  if (clean.length > 0) {
                    patchDomain({ customHandlerId: clean });
                  } else {
                    const { customHandlerId: _removed, ...rest } = domain;
                    emit(rest);
                  }
                },
                { mono: true, placeholder: 'np. handler:echo_bonus (opcjonalnie)' },
              ),
            ),
            handlerId.length > 0
              ? badge(
                  handlerRegistered ? 'Zarejestrowany' : 'Brak w DEFAULT_CUSTOM_HANDLERS',
                  handlerRegistered ? 'ok' : 'warn',
                )
              : null,
          ),
          { inline: true },
        ),
        fieldRow(
          'Tagi (tags)',
          ctx.renderTagEditor(domain.tags ?? [], (tags) => patchDomain({ tags })),
        ),
      ),
    );

    // 2. VisualSpec
    const visualCard = sectionCard(
      'Wygląd Księgi i Ikony (VisualSpec)',
      checkboxInput(Boolean(domain.visual), 'Aktywny', (enabled) => {
        if (enabled) {
          patchDomain({
            visual: domain.visual ?? {
              shape: 'book',
              primaryColor: 0x38bdf8,
              glyph: domain.name.slice(0, 3) || 'Dom',
            },
          });
        } else {
          const { visual: _removed, ...rest } = domain;
          emit(rest);
        }
      }),
    );
    if (domain.visual) {
      visualCard.appendChild(
        ctx.renderVisualSpecEditor(domain.visual, (visual: VisualSpec, ck) =>
          patchDomain({ visual }, ck),
        ),
      );
    }
    container.appendChild(visualCard);

    // 3. Wagi statystyk bazowych (statWeights)
    const statWeightSum = BASE_STAT_META.reduce(
      (acc, m) => acc + (domain.statWeights[m.key] ?? 0),
      0,
    );
    const statWeightsCard = sectionCard(
      'Wagi Statystyk Bohatera (statWeights)',
      badge(`Suma wag: ${statWeightSum.toFixed(2)}`, Math.abs(statWeightSum - 1) <= 0.05 ? 'ok' : 'accent'),
    );

    for (const statMeta of BASE_STAT_META) {
      const currentVal = domain.statWeights[statMeta.key] ?? 0;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '1';
      slider.step = '0.05';
      slider.value = String(Math.max(0, Math.min(1, currentVal)));
      slider.style.flex = '1';

      const liveValBadge = badge(currentVal.toFixed(2), currentVal > 0 ? 'accent' : 'default');
      const numInput = committedNumberInput(
        currentVal,
        (nextVal) => {
          const nextWeights: Partial<Record<StatKey, number>> = { ...domain.statWeights };
          if (nextVal <= 0) {
            delete nextWeights[statMeta.key];
          } else {
            nextWeights[statMeta.key] = Number(nextVal.toFixed(3));
          }
          patchDomain({ statWeights: nextWeights }, `${domain.id}.statWeights.${statMeta.key}`);
        },
        { min: 0, max: 5, step: 0.05 },
      );
      numInput.style.width = '76px';

      slider.addEventListener('input', () => {
        const v = Number(slider.value);
        liveValBadge.textContent = v.toFixed(2);
        numInput.value = String(v);
      });
      slider.addEventListener('change', () => {
        const v = Number(slider.value);
        const nextWeights: Partial<Record<StatKey, number>> = { ...domain.statWeights };
        if (v <= 0) {
          delete nextWeights[statMeta.key];
        } else {
          nextWeights[statMeta.key] = Number(v.toFixed(3));
        }
        patchDomain({ statWeights: nextWeights }, `${domain.id}.statWeights.${statMeta.key}`);
      });

      statWeightsCard.appendChild(
        fieldRow(
          statMeta.label,
          el('div', { className: 'dev-row' }, slider, liveValBadge, numInput),
          { inline: true },
        ),
      );
    }
    container.appendChild(statWeightsCard);

    // 4. Preferowane tagi doboru klas, ekwipunku i źródeł
    container.appendChild(
      sectionCard(
        'Preferencje Doboru (Klasa, Ekwipunek, Featy, Źródła)',
        null,
        fieldRow(
          'Klasy (preferredClassTags)',
          ctx.renderTagEditor(domain.preferredClassTags, (preferredClassTags) =>
            patchDomain({ preferredClassTags }),
          ),
        ),
        fieldRow(
          'Bronie (preferredWeaponTags)',
          ctx.renderTagEditor(domain.preferredWeaponTags, (preferredWeaponTags) =>
            patchDomain({ preferredWeaponTags }),
          ),
        ),
        fieldRow(
          'Pancerze (preferredArmorTags)',
          ctx.renderTagEditor(domain.preferredArmorTags, (preferredArmorTags) =>
            patchDomain({ preferredArmorTags }),
          ),
        ),
        fieldRow(
          'Tarcze (preferredShieldTags)',
          ctx.renderTagEditor(domain.preferredShieldTags, (preferredShieldTags) =>
            patchDomain({ preferredShieldTags }),
          ),
        ),
        fieldRow(
          'Featy (preferredFeatTags)',
          ctx.renderTagEditor(domain.preferredFeatTags, (preferredFeatTags) =>
            patchDomain({ preferredFeatTags }),
          ),
        ),
        fieldRow(
          'Źródła telemetrii (preferredSourceTags)',
          ctx.renderTagEditor(domain.preferredSourceTags, (preferredSourceTags) =>
            patchDomain({ preferredSourceTags }),
          ),
        ),
      ),
    );

    // 5. Wagi kategorii akcji i biomu terenu
    const actionWeightsCard = sectionCard(
      'Wagi Akcji Telemetrii Snu (actionCategoryWeights)',
      el('span', { className: 'dev-field-hint', text: 'Domyślnie 1.0 dla nieustawionych kategorii' }),
    );
    const actionGrid = el('div', { className: 'dev-grid-2' });
    for (const cat of ACTION_CATEGORY_META) {
      const val = domain.actionCategoryWeights[cat.key] ?? 1.0;
      actionGrid.appendChild(
        fieldRow(
          cat.label,
          committedNumberInput(
            val,
            (nextVal) => {
              const nextWeights = { ...domain.actionCategoryWeights, [cat.key]: nextVal };
              patchDomain({ actionCategoryWeights: nextWeights }, `${domain.id}.action.${cat.key}`);
            },
            { min: 0, step: 0.1 },
          ),
        ),
      );
    }
    actionWeightsCard.appendChild(actionGrid);
    container.appendChild(actionWeightsCard);

    const currentTerrain = domain.biomeTerrainWeights ?? {};
    const terrainTotal = BIOME_TERRAIN_META.reduce(
      (sum, t) => sum + Math.max(0, currentTerrain[t.key] ?? 0),
      0,
    );
    const terrainCard = sectionCard(
      'Rozkład Kafelków Biomu (biomeTerrainWeights)',
      badge(`Suma wag: ${terrainTotal}`, terrainTotal > 0 ? 'ok' : 'warn'),
    );
    const terrainGrid = el('div', { className: 'dev-grid-2' });
    for (const tileMeta of BIOME_TERRAIN_META) {
      const weight = currentTerrain[tileMeta.key] ?? 0;
      const pct = terrainTotal > 0 ? ((Math.max(0, weight) / terrainTotal) * 100).toFixed(1) : '0.0';
      terrainGrid.appendChild(
        fieldRow(
          `${tileMeta.label} (${pct}%)`,
          committedNumberInput(
            weight,
            (nextVal) => {
              const nextBiome: Partial<Record<TileKind, number>> = {
                ...currentTerrain,
                [tileMeta.key]: Math.max(0, nextVal),
              };
              patchDomain({ biomeTerrainWeights: nextBiome }, `${domain.id}.terrain.${tileMeta.key}`);
            },
            { min: 0, step: 1 },
          ),
        ),
      );
    }
    terrainCard.appendChild(terrainGrid);
    container.appendChild(terrainCard);

    // 6. Szablon tytułów książek (titleTemplate)
    const tt = domain.titleTemplate;
    const updateTitleTemplate = (patch: Partial<BookTitleTemplate>, ck?: string) => {
      patchDomain({ titleTemplate: { ...tt, ...patch } }, ck);
    };

    const titleCard = sectionCard(
      'Szablony Tytułów Ksiąg (titleTemplate)',
      badge('Placeholdery: {domGen}, {motifGen}, {motifLoc}, {secSuf}, {R}', 'accent'),
      fieldRow(
        'Dopełniacz domeny (domainGenitive)',
        committedTextInput(
          tt.domainGenitive,
          (domainGenitive) => updateTitleTemplate({ domainGenitive }, `${domain.id}.domGen`),
          { placeholder: 'np. Biologii, Metalurgii, Arkanów' },
        ),
        { inline: true },
      ),
      fieldRow(
        'Motywy w dopełniaczu (motifsGenitive)',
        renderStringListEditor(
          tt.motifsGenitive,
          'Dodaj motyw w dopełniaczu (np. Mchu, Ziół)...',
          (motifsGenitive) => updateTitleTemplate({ motifsGenitive }),
        ),
      ),
      fieldRow(
        'Motywy w miejscowniku (motifsLocative)',
        renderStringListEditor(
          tt.motifsLocative,
          'Dodaj motyw w miejscowniku (np. Mchu, Ziołach)...',
          (motifsLocative) => updateTitleTemplate({ motifsLocative }),
        ),
      ),
      fieldRow(
        'Sufiksy drugiej cechy (secondarySuffixes)',
        renderStringListEditor(
          tt.secondarySuffixes,
          'Dodaj sufiks (np. i Cierni)...',
          (secondarySuffixes) => updateTitleTemplate({ secondarySuffixes }),
        ),
      ),
    );

    // Własne wzorce wg tierów (customPatternsByTier)
    const customTiersBox = el('div', { className: 'dev-field-row' });
    customTiersBox.appendChild(
      el('div', {
        className: 'dev-field-label',
        text: 'Niestandardowe wzorce tytułów per Tier (opcjonalnie nadpisują defaultTitlePatterns)',
      }),
    );

    const existingCustom = tt.customPatternsByTier ?? {};
    for (const tierKey of TITLE_TIER_KEYS) {
      const patterns = existingCustom[tierKey];
      const hasOverride = patterns !== undefined;
      const tierWrap = el('div', { className: 'dev-hook-item' });

      const headerRow = el(
        'div',
        { className: 'dev-row-between' },
        checkboxInput(hasOverride, `Tier ${tierKey} — własne wzorce`, (enabled) => {
          const nextMap: Partial<Record<1 | 2 | 3 | 4 | 5, readonly string[]>> = {
            ...existingCustom,
          };
          if (enabled) {
            nextMap[tierKey] = [
              ...(DEFAULT_BALANCE_CONFIG.books.titles.defaultTitlePatterns[tierKey] ?? []),
            ];
          } else {
            delete nextMap[tierKey];
          }
          const hasAny = Object.keys(nextMap).length > 0;
          if (hasAny) {
            updateTitleTemplate({ customPatternsByTier: nextMap });
          } else {
            const { customPatternsByTier: _removed, ...restTt } = tt;
            patchDomain({ titleTemplate: restTt });
          }
        }),
        hasOverride ? badge(`${patterns.length} wzorców`, 'accent') : badge('Domyślne z balansu', 'default'),
      );
      tierWrap.appendChild(headerRow);

      if (hasOverride) {
        tierWrap.appendChild(
          renderStringListEditor(
            patterns,
            'Np. Kodeks {domGen}{secSuf} {R}',
            (nextPatterns) => {
              updateTitleTemplate({
                customPatternsByTier: {
                  ...existingCustom,
                  [tierKey]: nextPatterns,
                },
              });
            },
          ),
        );
      }

      customTiersBox.appendChild(tierWrap);
    }

    titleCard.appendChild(customTiersBox);
    container.appendChild(titleCard);

    // 7. Interaktywny edytor progów odblokowań (unlockTiers)
    const tiersCard = sectionCard(
      `Progi Odblokowania Wiedzy Domenowej (${domain.unlockTiers.length})`,
      el(
        'div',
        { className: 'dev-row' },
        btn(
          'Sortuj wg minLevel',
          () => {
            const sorted = [...domain.unlockTiers].sort((a, b) => a.minLevel - b.minLevel);
            patchDomain({ unlockTiers: sorted });
          },
          { size: 'sm', disabled: domain.unlockTiers.length < 2 },
        ),
        btn(
          '+ Dodaj próg',
          () => {
            const maxExisting = domain.unlockTiers.reduce(
              (m, t) => Math.max(m, t.minLevel),
              0,
            );
            const nextLevel = clampBookLevel(Math.min(20, maxExisting + 2 || 1));
            const nextTier: DomainUnlockTierBlueprint = {
              minLevel: nextLevel,
              title: `Nowy Próg (${toRomanLevel(nextLevel)})`,
              description: 'Opis bonusu odblokowania.',
            };
            patchDomain({ unlockTiers: [...domain.unlockTiers, nextTier] });
          },
          { size: 'sm', variant: 'primary' },
        ),
      ),
    );

    if (domain.unlockTiers.length === 0) {
      tiersCard.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Brak zdefiniowanych progów odblokowania dla tej domeny.',
        }),
      );
    } else {
      domain.unlockTiers.forEach((tier, tierIdx) => {
        const updateTier = (
          updater: (prev: DomainUnlockTierBlueprint) => DomainUnlockTierBlueprint,
          ck?: string,
        ) => {
          const nextTiers = domain.unlockTiers.map((t, i) => (i === tierIdx ? updater(t) : t));
          patchDomain({ unlockTiers: nextTiers }, ck);
        };

        const tierBox = el('div', { className: 'dev-hook-item' });
        tierBox.appendChild(
          el(
            'div',
            { className: 'dev-row-between' },
            el(
              'div',
              { className: 'dev-row' },
              badge(`Poz. ${tier.minLevel} (${toRomanLevel(tier.minLevel)})`, 'accent'),
              el('strong', { text: tier.title || '(bez tytułu)' }),
            ),
            btn(
              'Usuń próg',
              () => {
                patchDomain({
                  unlockTiers: domain.unlockTiers.filter((_, i) => i !== tierIdx),
                });
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
        );

        tierBox.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Minimalny poziom (1..20)',
              committedNumberInput(
                tier.minLevel,
                (rawLvl) =>
                  updateTier(
                    (prev) => ({ ...prev, minLevel: clampBookLevel(rawLvl) }),
                    `${domain.id}.tier.${tierIdx}.minLevel`,
                  ),
                { min: 1, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'Tytuł progu (title)',
              committedTextInput(
                tier.title,
                (title) =>
                  updateTier((prev) => ({ ...prev, title }), `${domain.id}.tier.${tierIdx}.title`),
              ),
            ),
          ),
        );

        tierBox.appendChild(
          fieldRow(
            'Opis efektu (description)',
            committedTextInput(
              tier.description,
              (description) =>
                updateTier(
                  (prev) => ({ ...prev, description }),
                  `${domain.id}.tier.${tierIdx}.desc`,
                ),
            ),
          ),
        );

        tierBox.appendChild(
          fieldRow(
            'Odblokowywane Zdolności (abilityIds)',
            ctx.renderIdPicker({
              mode: 'multi',
              registryKey: 'abilities',
              value: tier.abilityIds ?? [],
              onChange: (ids) =>
                updateTier((prev) => {
                  if (ids.length === 0) {
                    const { abilityIds: _removed, ...rest } = prev;
                    return rest;
                  }
                  return { ...prev, abilityIds: ids as readonly AbilityId[] };
                }),
            }),
          ),
        );

        tierBox.appendChild(
          fieldRow(
            'Przyznawane Featy (featIds)',
            ctx.renderIdPicker({
              mode: 'multi',
              registryKey: 'feats',
              value: tier.featIds ?? [],
              onChange: (ids) =>
                updateTier((prev) => {
                  if (ids.length === 0) {
                    const { featIds: _removed, ...rest } = prev;
                    return rest;
                  }
                  return { ...prev, featIds: ids as readonly FeatId[] };
                }),
            }),
          ),
        );

        // Flat stat bonuses
        const flatGrid = el('div', { className: 'dev-grid-3' });
        const currentFlat = tier.flatStatBonuses ?? {};
        for (const sm of BASE_STAT_META) {
          flatGrid.appendChild(
            fieldRow(
              `+${sm.key}`,
              committedNumberInput(
                currentFlat[sm.key] ?? 0,
                (val) => {
                  updateTier((prev) => {
                    const nextFlat: Partial<Record<StatKey, number>> = {
                      ...(prev.flatStatBonuses ?? {}),
                    };
                    if (val === 0) {
                      delete nextFlat[sm.key];
                    } else {
                      nextFlat[sm.key] = val;
                    }
                    if (Object.keys(nextFlat).length === 0) {
                      const { flatStatBonuses: _removed, ...rest } = prev;
                      return rest;
                    }
                    return { ...prev, flatStatBonuses: nextFlat };
                  }, `${domain.id}.tier.${tierIdx}.flat.${sm.key}`);
                },
                { step: 1 },
              ),
            ),
          );
        }
        tierBox.appendChild(fieldRow('Stałe bonusy bazowych statystyk (flatStatBonuses)', flatGrid));

        // Derived stat bonuses
        const derivedGrid = el('div', { className: 'dev-grid-3' });
        const currentDerived = tier.derivedBonuses ?? {};
        for (const dm of UNLOCK_DERIVED_META) {
          derivedGrid.appendChild(
            fieldRow(
              dm.label,
              committedNumberInput(
                currentDerived[dm.key] ?? 0,
                (val) => {
                  updateTier((prev) => {
                    const nextDerived: Partial<Record<UnlockDerivedKey, number>> = {
                      ...(prev.derivedBonuses ?? {}),
                    };
                    if (val === 0) {
                      delete nextDerived[dm.key];
                    } else {
                      nextDerived[dm.key] = val;
                    }
                    if (Object.keys(nextDerived).length === 0) {
                      const { derivedBonuses: _removed, ...rest } = prev;
                      return rest;
                    }
                    return {
                      ...prev,
                      derivedBonuses: nextDerived as Partial<Record<DerivedStatKey, number>>,
                    };
                  }, `${domain.id}.tier.${tierIdx}.derived.${dm.key}`);
                },
                { step: dm.step },
              ),
            ),
          );
        }
        tierBox.appendChild(fieldRow('Bonusy pochodnych statystyk (derivedBonuses)', derivedGrid));

        tiersCard.appendChild(tierBox);
      });
    }

    container.appendChild(tiersCard);
  },

  renderPreview(container, entry, ctx) {
    const domain = asDomainBlueprint(entry);
    const balance = ctx.store.getState().draftBalance;
    const booksBalance =
      balance.books && typeof balance.books === 'object'
        ? { ...DEFAULT_BALANCE_CONFIG.books, ...(balance.books as Partial<typeof DEFAULT_BALANCE_CONFIG.books>) }
        : DEFAULT_BALANCE_CONFIG.books;

    if (domain.visual) {
      const canvas = renderVisualSpecPreviewCanvas(domain.visual, 88);
      container.appendChild(
        sectionCard(
          `Podgląd Domeny: ${domain.name}`,
          badge(domain.colorHex, 'accent'),
          el('div', { className: 'dev-canvas-stage' }, canvas),
        ),
      );
    }

    const previewRegs = buildPreviewRegistries(ctx, domain);
    const allOtherDomainId = previewRegs.domains
      .ids()
      .find((id) => id !== domain.id);

    const titlesListEl = el('div', { className: 'dev-field-row' });
    const renderSampleTitles = () => {
      clearChildren(titlesListEl);
      const sampleLevels: readonly BookLevel[] = [1, 5, 12, 18];
      const rng = new SeededRng(previewSeedCounter);

      for (const lvl of sampleLevels) {
        const traits: BookDomainTrait[] = [{ domainId: domain.id, level: lvl }];
        if (lvl >= 12 && allOtherDomainId) {
          traits.push({
            domainId: allOtherDomainId,
            level: clampBookLevel(Math.max(1, Math.round(lvl * 0.6))),
          });
        }
        const title = generateBookTitle(lvl, traits, previewRegs, rng, booksBalance);
        titlesListEl.appendChild(
          el(
            'div',
            { className: 'dev-row-between', style: { padding: '4px 0', borderBottom: '1px solid var(--dev-border)' } },
            badge(toRomanLevel(lvl), 'accent'),
            el('span', { text: title, style: { flex: '1', fontSize: '12px' } }),
          ),
        );
      }
    };

    renderSampleTitles();

    container.appendChild(
      sectionCard(
        'Przykładowe Tytuły Ksiąg (I, V, XII, XVIII)',
        btn(
          'Losuj',
          () => {
            previewSeedCounter += 1;
            renderSampleTitles();
          },
          { size: 'sm', variant: 'ghost' },
        ),
        titlesListEl,
      ),
    );

    const sortedTiers = [...domain.unlockTiers].sort((a, b) => a.minLevel - b.minLevel);
    const tiersList = el('div', { className: 'dev-field-row' });
    if (sortedTiers.length === 0) {
      tiersList.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak progów odblokowania.' }));
    } else {
      for (const tier of sortedTiers) {
        const bonusBits: string[] = [];
        if (tier.abilityIds && tier.abilityIds.length > 0) {
          bonusBits.push(`Zdolności: ${tier.abilityIds.join(', ')}`);
        }
        if (tier.featIds && tier.featIds.length > 0) {
          bonusBits.push(`Featy: ${tier.featIds.join(', ')}`);
        }
        if (tier.flatStatBonuses) {
          for (const [k, v] of Object.entries(tier.flatStatBonuses)) {
            if (v !== undefined && v !== 0) bonusBits.push(`${k} ${v > 0 ? '+' : ''}${v}`);
          }
        }
        if (tier.derivedBonuses) {
          for (const [k, v] of Object.entries(tier.derivedBonuses)) {
            if (v !== undefined && v !== 0) bonusBits.push(`${k} ${v > 0 ? '+' : ''}${v}`);
          }
        }

        tiersList.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              badge(`Poz. ${toRomanLevel(tier.minLevel)} (${tier.minLevel})`, 'ok'),
              el('strong', { text: tier.title, style: { flex: '1', fontSize: '12px' } }),
            ),
            el('div', { className: 'dev-field-hint', text: tier.description }),
            bonusBits.length > 0
              ? el('div', { className: 'dev-field-hint', text: bonusBits.join(' • ') })
              : null,
          ),
        );
      }
    }

    container.appendChild(
      sectionCard(`Podsumowanie Progów (${sortedTiers.length})`, null, tiersList),
    );
  },
};
