import type { GameBalanceConfig as CoreGameBalanceConfig } from '../../game/core/balance/balanceConfig';
import { compileContentPack } from '../../game/core/blueprints/compiler';
import type { HeroBuildPresetBlueprint } from '../../game/core/blueprints/contentPackTypes';
import {
  getActiveWeapon,
  getEffectiveWeaponApCost,
  getGrantedWeaponAbilityIds,
  getRaiseShieldBonus,
  getWeaponDefinitionOrUnarmed,
} from '../../game/core/hero/equipment';
import { hasHeroFlag } from '../../game/core/hero/modifiers';
import {
  calculateHeroStats,
  calculateInitiativeScore,
  canHeroTakeFeat,
  getNextApReflexThreshold,
  previewHeroLevelTable,
  xpToNextLevel,
} from '../../game/core/hero/statCalculator';
import type {
  GameRegistries,
  HeroClassDefinition,
  ProviderFlags,
} from '../../game/core/registry/definitions';
import {
  clampBookLevel,
  type AbilityId,
  type ArmorId,
  type ArmorInstance,
  type BaseStats,
  type BookLevel,
  type DomainId,
  type FeatId,
  type HeroClassId,
  type HeroState,
  type ShieldId,
  type ShieldInstance,
  type StatKey,
  type StatusId,
  type StatusInstance,
  type VisualSpec,
  type WeaponId,
  type WeaponInstance,
  type WeaponSlotIndex,
} from '../../game/core/shared/types';
import { toRomanLevel } from '../../game/core/shared/roman';
import {
  CHARACTER_TEXTURE_SIZE,
  drawCharacterToSurface,
} from '../../game/visual/characterSpriteDrawer';
import { DEFAULT_CUSTOM_HANDLERS } from '../../game/content/customHandlers';
import { toCoreContentPack } from '../api/types';
import { createCanvas2dDrawSurface } from '../canvas/canvas2dSurface';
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
  type SelectOption,
} from '../components/devDomHelpers';
import type { DevSimulatorModule, StudioContext } from '../studio/moduleRegistry';

interface WeaponSlotDraft {
  weaponId: WeaponId | '';
  enhancementLevel: number;
  bonusDomainId: DomainId | '';
}

interface StatusDraft {
  statusId: StatusId;
  stacks: number;
  remainingTurns: number;
}

interface SandboxBuildState {
  loadedPresetId: string;
  classId: HeroClassId | '';
  level: number;
  baseStats: BaseStats;
  hpRatioPct: number;
  manaRatioPct: number;
  domainLevels: Partial<Record<DomainId, BookLevel>>;
  weapons: [WeaponSlotDraft, WeaponSlotDraft, WeaponSlotDraft];
  activeWeaponSlot: WeaponSlotIndex;
  armorId: ArmorId | '';
  armorEnhancement: number;
  shieldId: ShieldId | '';
  shieldEnhancement: number;
  featIds: FeatId[];
  statuses: StatusDraft[];
}

const STAT_META: readonly { readonly key: StatKey; readonly label: string; readonly short: string }[] = [
  { key: 'speed', label: 'Szybkość', short: 'SPD' },
  { key: 'reflex', label: 'Refleks', short: 'REF' },
  { key: 'strength', label: 'Siła', short: 'STR' },
  { key: 'agility', label: 'Zręczność', short: 'AGI' },
  { key: 'intelligence', label: 'Intelekt', short: 'INT' },
];

const PROVIDER_FLAG_KEYS: readonly (keyof ProviderFlags)[] = [
  'allowShieldWithTwoHanded',
  'freeWeaponSwitch',
  'ignoreHeavyArmorMovementPenalty',
  'canBlockMagic',
  'preventsAction',
  'preventsMovement',
];

let sandboxState: SandboxBuildState | null = null;
let pendingPresetToLoad: string | null = null;

/**
 * Pozwala np. bibliotece presetów przekazać ID presetu do natychmiastowego wczytania w kalkulatorze.
 */
export function requestHeroCalculatorPreset(presetId: string): void {
  pendingPresetToLoad = presetId;
}

function computeExpectedStatsForClassLevel(
  level: number,
  balance: CoreGameBalanceConfig['hero'],
  classDef?: HeroClassDefinition,
): BaseStats {
  const rows = previewHeroLevelTable(level, balance, classDef);
  const last = rows[rows.length - 1];
  return (
    last?.expectedBaseStats ??
    classDef?.startingStats ?? {
      speed: 6,
      reflex: 6,
      strength: 6,
      agility: 6,
      intelligence: 6,
    }
  );
}

function createStateFromPreset(
  preset: HeroBuildPresetBlueprint,
  registries: GameRegistries,
  balance: CoreGameBalanceConfig['hero'],
): SandboxBuildState {
  const classDef = registries.classes.tryGet(preset.classId) ?? registries.classes.getAll()[0];
  const level = Math.max(1, Math.min(20, Math.round(preset.level || 1)));
  const weaponIds = preset.weaponIds ?? [];
  const slot = (idx: number): WeaponSlotDraft => {
    const wId = weaponIds[idx];
    return {
      weaponId: wId && registries.weapons.has(wId) ? wId : '',
      enhancementLevel: 0,
      bonusDomainId: '',
    };
  };

  return {
    loadedPresetId: preset.id,
    classId: classDef?.id ?? '',
    level,
    baseStats: computeExpectedStatsForClassLevel(level, balance, classDef),
    hpRatioPct: 100,
    manaRatioPct: 100,
    domainLevels: { ...(preset.domainLevels ?? {}) },
    weapons: [slot(0), slot(1), slot(2)],
    activeWeaponSlot: 0,
    armorId: preset.armorId && registries.armors.has(preset.armorId) ? preset.armorId : '',
    armorEnhancement: 0,
    shieldId: preset.shieldId && registries.shields.has(preset.shieldId) ? preset.shieldId : '',
    shieldEnhancement: 0,
    featIds: [...(preset.featIds ?? [])].filter((id) => registries.feats.has(id)),
    statuses: [],
  };
}

function createDefaultSandboxState(
  registries: GameRegistries,
  balance: CoreGameBalanceConfig['hero'],
  presets: readonly HeroBuildPresetBlueprint[],
): SandboxBuildState {
  const firstPreset = presets[0];
  if (firstPreset) {
    return createStateFromPreset(firstPreset, registries, balance);
  }
  const firstClass = registries.classes.getAll()[0];
  const firstWeapon = registries.weapons.getAll()[0];
  const firstArmor = registries.armors.getAll()[0];
  return {
    loadedPresetId: '',
    classId: firstClass?.id ?? '',
    level: 1,
    baseStats: computeExpectedStatsForClassLevel(1, balance, firstClass),
    hpRatioPct: 100,
    manaRatioPct: 100,
    domainLevels: {},
    weapons: [
      { weaponId: firstWeapon?.id ?? '', enhancementLevel: 0, bonusDomainId: '' },
      { weaponId: '', enhancementLevel: 0, bonusDomainId: '' },
      { weaponId: '', enhancementLevel: 0, bonusDomainId: '' },
    ],
    activeWeaponSlot: 0,
    armorId: firstArmor?.id ?? '',
    armorEnhancement: 0,
    shieldId: '',
    shieldEnhancement: 0,
    featIds: [],
    statuses: [],
  };
}

function sanitizeSandboxState(
  state: SandboxBuildState,
  registries: GameRegistries,
): SandboxBuildState {
  const fallbackClass = registries.classes.getAll()[0]?.id ?? '';
  const classId = state.classId && registries.classes.has(state.classId) ? state.classId : fallbackClass;

  const cleanSlot = (slot: WeaponSlotDraft): WeaponSlotDraft => ({
    weaponId: slot.weaponId && registries.weapons.has(slot.weaponId) ? slot.weaponId : '',
    enhancementLevel: Math.max(0, slot.enhancementLevel),
    bonusDomainId:
      slot.bonusDomainId && registries.domains.has(slot.bonusDomainId) ? slot.bonusDomainId : '',
  });

  const domainLevels: Partial<Record<DomainId, BookLevel>> = {};
  for (const [domId, lvl] of Object.entries(state.domainLevels)) {
    if (lvl !== undefined && lvl > 0 && registries.domains.has(domId)) {
      domainLevels[domId as DomainId] = clampBookLevel(lvl);
    }
  }

  return {
    ...state,
    classId,
    level: Math.max(1, Math.min(20, Math.round(state.level))),
    domainLevels,
    weapons: [
      cleanSlot(state.weapons[0]),
      cleanSlot(state.weapons[1]),
      cleanSlot(state.weapons[2]),
    ],
    armorId: state.armorId && registries.armors.has(state.armorId) ? state.armorId : '',
    shieldId: state.shieldId && registries.shields.has(state.shieldId) ? state.shieldId : '',
    featIds: state.featIds.filter((id) => registries.feats.has(id)),
    statuses: state.statuses.filter((st) => registries.statuses.has(st.statusId)),
  };
}

function buildHeroStateFromSandbox(
  state: SandboxBuildState,
  registries: GameRegistries,
  balance: CoreGameBalanceConfig['hero'],
  currentHpOverride?: number,
  currentManaOverride?: number,
): HeroState {
  const classDef = state.classId ? registries.classes.tryGet(state.classId) : undefined;
  const abilityIds: AbilityId[] = [];
  const pushAbility = (id: AbilityId) => {
    if (!abilityIds.includes(id) && registries.abilities.has(id)) {
      abilityIds.push(id);
    }
  };

  if (classDef) {
    for (const abId of classDef.startingAbilityIds) pushAbility(abId);
    for (const ms of classDef.abilityMilestones) {
      if (state.level >= ms.minLevel) pushAbility(ms.abilityId);
    }
  }

  for (const [domId, domLvl] of Object.entries(state.domainLevels)) {
    if (!domLvl) continue;
    const domDef = registries.domains.tryGet(domId as DomainId);
    if (!domDef) continue;
    for (const tier of domDef.unlockTiers) {
      if (domLvl >= tier.minLevel) {
        for (const abId of tier.abilityIds ?? []) pushAbility(abId);
      }
    }
  }

  const weaponInst = (slot: WeaponSlotDraft, idx: number): WeaponInstance | null => {
    if (!slot.weaponId) return null;
    return {
      instanceId: `sim:weapon:${idx}`,
      weaponId: slot.weaponId,
      enhancementLevel: slot.enhancementLevel,
      ...(slot.bonusDomainId ? { bonusDomainId: slot.bonusDomainId } : {}),
    };
  };

  const armor: ArmorInstance | null = state.armorId
    ? {
        instanceId: 'sim:armor',
        armorId: state.armorId,
        enhancementLevel: state.armorEnhancement,
      }
    : null;

  const shield: ShieldInstance | null = state.shieldId
    ? {
        instanceId: 'sim:shield',
        shieldId: state.shieldId,
        enhancementLevel: state.shieldEnhancement,
      }
    : null;

  const statuses: StatusInstance[] = state.statuses.map((st) => ({
    statusId: st.statusId,
    stacks: Math.max(1, st.stacks),
    remainingTurns: Math.max(1, st.remainingTurns),
  }));

  return {
    entityId: 'sim:hero',
    name: classDef?.name ?? 'Bohater (Sandbox)',
    classId: (classDef?.id ?? 'class:vanguard') as HeroClassId,
    level: state.level,
    xp: 0,
    xpToNextLevel: xpToNextLevel(state.level, balance),
    baseStats: { ...state.baseStats },
    domainLevels: { ...state.domainLevels },
    currentHp: currentHpOverride ?? 9999,
    currentMana: currentManaOverride ?? 9999,
    loadout: {
      weapons: [
        weaponInst(state.weapons[0], 0),
        weaponInst(state.weapons[1], 1),
        weaponInst(state.weapons[2], 2),
      ],
      activeWeaponSlot: state.activeWeaponSlot,
      armor,
      shield,
    },
    featIds: [...state.featIds],
    abilityIds,
    abilityCooldowns: {},
    statuses,
  };
}

function renderHeroCharacterCanvas(visual: VisualSpec | undefined, displaySize = 128): HTMLCanvasElement {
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
  ctx2d.scale(displaySize / CHARACTER_TEXTURE_SIZE, displaySize / CHARACTER_TEXTURE_SIZE);
  const surface = createCanvas2dDrawSurface(ctx2d);
  drawCharacterToSurface(surface, effectiveSpec, CHARACTER_TEXTURE_SIZE);
  ctx2d.restore();
  return canvas;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1).replace(/\.0$/, '')}%`;
}

function statTile(label: string, value: string, accentColor?: string): HTMLElement {
  return el(
    'div',
    {
      className: 'dev-hook-item',
      style: { padding: '8px 10px', gap: '2px' },
    },
    el('span', { className: 'dev-field-hint', text: label }),
    el('strong', {
      text: value,
      style: {
        fontSize: '15px',
        fontFamily: 'var(--dev-font-mono)',
        color: accentColor ?? 'var(--dev-text)',
      },
    }),
  );
}

/**
 * Symulator i kalkulator buildów bohatera (`simulatorId: 'hero_build_calculator'`).
 */
export const HeroBuildCalculator: DevSimulatorModule = {
  simulatorId: 'hero_build_calculator',
  title: 'Kalkulator Buildów Bohatera',
  description:
    'Sandbox przeliczający BaseStats, DerivedCombatStats, progi domen, ekwipunek (+ulepszenia), featy, statusy oraz audyt StatModifier.',

  renderSimulator(container: HTMLElement, ctx: StudioContext): void {
    const renderAll = () => {
      clearChildren(container);

      const storeState = ctx.store.getState();
      const corePack = toCoreContentPack(storeState.draftPack);
      const coreBalance = storeState.draftBalance as unknown as CoreGameBalanceConfig;
      const compiled = compileContentPack(corePack, {
        balance: coreBalance,
        handlers: DEFAULT_CUSTOM_HANDLERS,
      });

      const regs = compiled.registries;
      const heroBal = compiled.balance.hero;
      const maxEnh = heroBal.progression.maxEnhancementLevel;
      const presets = corePack.libraries.heroBuildPresets;

      if (pendingPresetToLoad) {
        const requested = presets.find((p) => p.id === pendingPresetToLoad);
        if (requested) {
          sandboxState = createStateFromPreset(requested, regs, heroBal);
        }
        pendingPresetToLoad = null;
      }

      if (!sandboxState) {
        sandboxState = createDefaultSandboxState(regs, heroBal, presets);
      }
      sandboxState = sanitizeSandboxState(sandboxState, regs);
      const cur = sandboxState;

      const allClasses = regs.classes.getAll();
      if (allClasses.length === 0) {
        container.appendChild(
          el('div', {
            className: 'dev-empty-state',
            text: 'Brak zdefiniowanych klas bohaterów w rejestrze "classes". Dodaj przynajmniej jedną klasę, aby uruchomić kalkulator.',
          }),
        );
        return;
      }

      const activeClassDef = (cur.classId ? regs.classes.tryGet(cur.classId) : undefined) ?? allClasses[0]!;

      // Dwuprzebiegowe obliczenie statystyk (pass 1 wylicza maxHp/maxMana dla poprawnej oceny warunków %HP/%Many)
      const pass1Hero = buildHeroStateFromSandbox(cur, regs, heroBal);
      const pass1Calc = calculateHeroStats(pass1Hero, regs, { balance: heroBal }, heroBal);
      const simCurrentHp = Math.max(
        1,
        Math.round((pass1Calc.derived.maxHp * cur.hpRatioPct) / 100),
      );
      const simCurrentMana = Math.max(
        0,
        Math.round((pass1Calc.derived.maxMana * cur.manaRatioPct) / 100),
      );
      const heroState = buildHeroStateFromSandbox(cur, regs, heroBal, simCurrentHp, simCurrentMana);
      const calc = calculateHeroStats(heroState, regs, { balance: heroBal }, heroBal);

      const initiative = calculateInitiativeScore(calc.effectiveBaseStats, heroBal);
      const nextApThresh = getNextApReflexThreshold(calc.effectiveBaseStats.reflex, heroBal);
      const raiseShield = getRaiseShieldBonus(
        heroState,
        regs,
        calc.derived.armorRating,
        undefined,
        heroBal,
      );

      const activeWeaponInst = getActiveWeapon(heroState);
      const activeWeaponDef = getWeaponDefinitionOrUnarmed(activeWeaponInst, regs, heroBal);
      const activeWeaponAp = getEffectiveWeaponApCost(heroState, activeWeaponInst, activeWeaponDef, regs);

      let weaponScalingSum = 0;
      for (const [sKey, coeff] of Object.entries(activeWeaponDef.scaling)) {
        if (coeff !== undefined && coeff !== 0) {
          weaponScalingSum += calc.effectiveBaseStats[sKey as StatKey] * coeff;
        }
      }
      const weaponCategoryBonus =
        activeWeaponDef.attackCategory === 'melee'
          ? calc.derived.meleeAttackBonus
          : activeWeaponDef.attackCategory === 'ranged'
            ? calc.derived.rangedAttackBonus
            : Math.floor(calc.derived.spellPower * heroBal.statFormulas.weaponSpellPowerCoeff);
      const weaponEnhBonus = activeWeaponInst
        ? Math.floor(activeWeaponInst.enhancementLevel * activeWeaponDef.enhancementScaling)
        : 0;
      const weaponMinDmg = Math.max(
        1,
        activeWeaponDef.baseDamageMin + Math.floor(weaponScalingSum) + weaponCategoryBonus + weaponEnhBonus,
      );
      const weaponMaxDmg = Math.max(
        1,
        activeWeaponDef.baseDamageMax + Math.floor(weaponScalingSum) + weaponCategoryBonus + weaponEnhBonus,
      );

      // Zbieranie odblokowanych zdolności (klasa + progi + domeny + broń)
      const unlockedAbilities: { readonly id: AbilityId; readonly name: string; readonly source: string }[] = [];
      const seenAb = new Set<AbilityId>();
      const addUnlockedAb = (id: AbilityId, source: string) => {
        if (seenAb.has(id)) return;
        const def = regs.abilities.tryGet(id);
        if (!def) return;
        seenAb.add(id);
        unlockedAbilities.push({ id, name: def.name, source });
      };
      for (const id of activeClassDef.startingAbilityIds) addUnlockedAb(id, 'Klasa (start)');
      for (const ms of activeClassDef.abilityMilestones) {
        if (cur.level >= ms.minLevel) addUnlockedAb(ms.abilityId, `Klasa (lv. ${ms.minLevel})`);
      }
      for (const [domId, domLvl] of Object.entries(cur.domainLevels)) {
        if (!domLvl) continue;
        const domDef = regs.domains.tryGet(domId as DomainId);
        if (!domDef) continue;
        for (const tier of domDef.unlockTiers) {
          if (domLvl >= tier.minLevel) {
            for (const abId of tier.abilityIds ?? []) {
              addUnlockedAb(abId, `${domDef.name} ${toRomanLevel(tier.minLevel)}`);
            }
          }
        }
      }
      for (const abId of getGrantedWeaponAbilityIds(heroState, regs)) {
        addUnlockedAb(abId, `Broń (${activeWeaponDef.name})`);
      }

      // 1. Pasek presetów i akcji zapisu
      const presetOptions: SelectOption<string>[] = [
        { value: '', label: '— Konfiguracja ręczna —' },
        ...presets.map((p) => ({ value: p.id, label: `${p.name} (${p.id})` })),
      ];

      container.appendChild(
        sectionCard(
          'Preset buildu & stan kompilacji paczki',
          el(
            'div',
            { className: 'dev-row' },
            badge(
              compiled.valid ? 'Kompilacja OK' : `${compiled.issues.filter((i) => i.severity === 'error').length} błędów`,
              compiled.valid ? 'ok' : 'error',
            ),
            btn(
              'Zapisz build jako nowy Preset',
              () => {
                const currentPresets = ctx.store.getState().draftPack.libraries.heroBuildPresets;
                let idx = currentPresets.length + 1;
                let newId = `hero_preset:custom_${idx}`;
                while (currentPresets.some((p) => p.id === newId)) {
                  idx += 1;
                  newId = `hero_preset:custom_${idx}`;
                }
                const weaponIds = cur.weapons
                  .map((w) => w.weaponId)
                  .filter((id): id is WeaponId => id !== '');
                const newPreset: HeroBuildPresetBlueprint = {
                  id: newId,
                  name: `${activeClassDef.name} Lv.${cur.level}`,
                  classId: activeClassDef.id,
                  level: cur.level,
                  ...(Object.keys(cur.domainLevels).length > 0 ? { domainLevels: { ...cur.domainLevels } } : {}),
                  ...(weaponIds.length > 0 ? { weaponIds } : {}),
                  ...(cur.armorId ? { armorId: cur.armorId } : {}),
                  ...(cur.shieldId ? { shieldId: cur.shieldId } : {}),
                  ...(cur.featIds.length > 0 ? { featIds: [...cur.featIds] } : {}),
                  ...(unlockedAbilities.length > 0
                    ? { abilityIds: unlockedAbilities.map((a) => a.id) }
                    : {}),
                };
                ctx.store.updateLibrary('heroBuildPresets', [
                  ...currentPresets,
                  newPreset as unknown as Record<string, unknown>,
                ]);
                sandboxState = { ...cur, loadedPresetId: newId };
                ctx.notify('success', `Zapisano preset "${newId}" w bibliotece HeroBuildPresets.`);
                renderAll();
              },
              { size: 'sm', variant: 'success' },
            ),
          ),
          el(
            'div',
            { className: 'dev-row' },
            el(
              'div',
              { style: { flex: '1' } },
              selectInput(cur.loadedPresetId, presetOptions, (nextId) => {
                if (!nextId) {
                  sandboxState = { ...cur, loadedPresetId: '' };
                  renderAll();
                  return;
                }
                const found = presets.find((p) => p.id === nextId);
                if (found) {
                  sandboxState = createStateFromPreset(found, regs, heroBal);
                  renderAll();
                }
              }),
            ),
            btn(
              'Przeładuj preset',
              () => {
                const found = presets.find((p) => p.id === cur.loadedPresetId);
                if (found) {
                  sandboxState = createStateFromPreset(found, regs, heroBal);
                  renderAll();
                }
              },
              { size: 'sm', disabled: !cur.loadedPresetId },
            ),
          ),
        ),
      );

      // 2. Podsumowanie wizualne + Statystyki końcowe
      const charPreview = el(
        'div',
        { className: 'dev-canvas-stage', style: { flexDirection: 'column', gap: '6px', padding: '12px' } },
        renderHeroCharacterCanvas(activeClassDef.visual, 128),
        el('strong', { text: activeClassDef.name }),
        el('div', {
          className: 'dev-row',
          style: { justifyContent: 'center' },
        },
          badge(`Poziom ${cur.level}`, 'accent'),
          cur.shieldId
            ? badge(
                calc.shieldActive ? 'Tarcza aktywna' : 'Tarcza zablokowana (2H)',
                calc.shieldActive ? 'ok' : 'warn',
              )
            : badge('Brak tarczy', 'default'),
        ),
        el('div', {
          className: 'dev-field-hint',
          text: `Inicjatywa: ${initiative.toFixed(1)} • Próg +1 AP: ${nextApThresh ?? 'MAX'} REF`,
        }),
      );

      const baseStatsRows = STAT_META.map(({ key, label }) => {
        const raw = cur.baseStats[key];
        const eff = calc.effectiveBaseStats[key];
        const delta = eff - raw;
        return el(
          'tr',
          undefined,
          el('td', { text: label }),
          el('td', { text: String(raw), style: { textAlign: 'right', fontFamily: 'var(--dev-font-mono)' } }),
          el('td', {
            text: String(eff),
            style: { textAlign: 'right', fontFamily: 'var(--dev-font-mono)', fontWeight: '700' },
          }),
          el('td', {
            text: delta === 0 ? '0' : delta > 0 ? `+${delta}` : String(delta),
            style: {
              textAlign: 'right',
              fontFamily: 'var(--dev-font-mono)',
              color:
                delta > 0 ? 'var(--dev-emerald)' : delta < 0 ? 'var(--dev-crimson)' : 'var(--dev-text-dim)',
            },
          }),
        );
      });

      const baseStatsTable = el(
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
              el('th', { text: 'Bazowa', style: { textAlign: 'right' } }),
              el('th', { text: 'Efektywna', style: { textAlign: 'right' } }),
              el('th', { text: 'Δ', style: { textAlign: 'right' } }),
            ),
          ),
          el('tbody', undefined, ...baseStatsRows),
        ),
      );

      const derivedGrid = el(
        'div',
        { className: 'dev-grid-3' },
        statTile('Max PŻ (maxHp)', `${simCurrentHp} / ${calc.derived.maxHp}`, 'var(--dev-emerald)'),
        statTile('Max Mana (maxMana)', `${simCurrentMana} / ${calc.derived.maxMana}`, 'var(--dev-arcane)'),
        statTile('Punkty Akcji (AP)', String(calc.derived.actionPointsPerTurn), 'var(--dev-gold-bright)'),
        statTile('Ruch / 1 AP (MP)', String(calc.derived.movementPoints), 'var(--dev-accent)'),
        statTile('Pancerz (armorRating)', String(calc.derived.armorRating)),
        statTile('Unik (evasion)', formatPct(calc.derived.evasionChance)),
        statTile('Szansa Kryta (crit)', formatPct(calc.derived.critChance)),
        statTile('Mnożnik Kryta', `${calc.derived.critMultiplier.toFixed(2)}×`),
        statTile('Szansa Bloku', formatPct(calc.derived.blockChance)),
        statTile('Redukcja Bloku', formatPct(calc.blockDamageReduction)),
        statTile('Premia Wręcz (melee)', `+${calc.derived.meleeAttackBonus}`),
        statTile('Premia Dystans (ranged)', `+${calc.derived.rangedAttackBonus}`),
        statTile('Moc Zaklęć (spellPower)', `+${calc.derived.spellPower}`, 'var(--dev-arcane)'),
        statTile('Regeneracja Many / tura', `+${calc.derived.manaRegenPerTurn}`),
        statTile(
          `Atak: ${activeWeaponDef.name}`,
          `${weaponMinDmg}–${weaponMaxDmg} (${activeWeaponAp} AP)`,
          'var(--dev-gold)',
        ),
      );

      container.appendChild(
        sectionCard(
          'Wynik symulacji postaci i statystyk bojowych',
          badge(`Obrona (+Pancerz/+Blok): +${raiseShield.bonusArmor} AR / +${formatPct(raiseShield.bonusBlockChance)}`, 'accent'),
          el(
            'div',
            { className: 'dev-grid-2', style: { alignItems: 'start' } },
            charPreview,
            baseStatsTable,
          ),
          derivedGrid,
        ),
      );

      // 3. Konfiguracja klasy, poziomu, bazowych statystyk i %HP/%Many
      const classOptions: SelectOption<string>[] = allClasses.map((c) => ({
        value: c.id,
        label: `${c.name} (${c.id})`,
      }));

      const manualStatsGrid = el('div', { className: 'dev-grid-3' });
      for (const st of STAT_META) {
        manualStatsGrid.appendChild(
          fieldRow(
            `${st.label} (${st.short})`,
            numberInput(
              cur.baseStats[st.key],
              (val) => {
                sandboxState = {
                  ...cur,
                  baseStats: { ...cur.baseStats, [st.key]: Math.max(1, Math.round(val)) },
                };
                renderAll();
              },
              { min: 1, max: 99, step: 1 },
            ),
          ),
        );
      }

      container.appendChild(
        sectionCard(
          '1. Klasa, Poziom (1–20), Statystyki Bazowe i Zasoby Bieżące',
          btn(
            'Przelicz statystyki z klasy i poziomu',
            () => {
              sandboxState = {
                ...cur,
                baseStats: computeExpectedStatsForClassLevel(cur.level, heroBal, activeClassDef),
              };
              renderAll();
            },
            { size: 'sm', variant: 'primary' },
          ),
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Klasa bohatera (classId)',
              selectInput(activeClassDef.id, classOptions, (nextClassId) => {
                const nextDef = regs.classes.tryGet(nextClassId as HeroClassId);
                sandboxState = {
                  ...cur,
                  classId: nextClassId as HeroClassId,
                  baseStats: computeExpectedStatsForClassLevel(cur.level, heroBal, nextDef),
                };
                renderAll();
              }),
            ),
            fieldRow(
              'Poziom bohatera (1–20)',
              numberInput(
                cur.level,
                (lvl) => {
                  const nextLevel = Math.max(1, Math.min(20, Math.round(lvl)));
                  sandboxState = {
                    ...cur,
                    level: nextLevel,
                    baseStats: computeExpectedStatsForClassLevel(nextLevel, heroBal, activeClassDef),
                  };
                  renderAll();
                },
                { min: 1, max: 20, step: 1 },
              ),
            ),
            fieldRow(
              'Aktualne PŻ % (dla warunków hpRatio)',
              numberInput(
                cur.hpRatioPct,
                (val) => {
                  sandboxState = { ...cur, hpRatioPct: Math.max(1, Math.min(100, Math.round(val))) };
                  renderAll();
                },
                { min: 1, max: 100, step: 5 },
              ),
            ),
            fieldRow(
              'Aktualna Mana % (dla warunków manaRatio)',
              numberInput(
                cur.manaRatioPct,
                (val) => {
                  sandboxState = { ...cur, manaRatioPct: Math.max(0, Math.min(100, Math.round(val))) };
                  renderAll();
                },
                { min: 0, max: 100, step: 5 },
              ),
            ),
          ),
          manualStatsGrid,
        ),
      );

      // 4. Domeny i Ekwipunek (3 sloty broni + Pancerz + Tarcza)
      const domainGrid = el('div', { className: 'dev-grid-3' });
      for (const dom of regs.domains.getAll()) {
        const curLvl = cur.domainLevels[dom.id] ?? 0;
        domainGrid.appendChild(
          fieldRow(
            `${dom.name} (0 = brak)`,
            numberInput(
              curLvl,
              (val) => {
                const clean = Math.max(0, Math.min(20, Math.round(val)));
                const nextDomains: Partial<Record<DomainId, BookLevel>> = { ...cur.domainLevels };
                if (clean === 0) {
                  delete nextDomains[dom.id];
                } else {
                  nextDomains[dom.id] = clampBookLevel(clean);
                }
                sandboxState = { ...cur, domainLevels: nextDomains };
                renderAll();
              },
              { min: 0, max: 20, step: 1 },
            ),
          ),
        );
      }
      container.appendChild(sectionCard('2. Poziomy Domen Książek (0–20)', null, domainGrid));

      const weaponOptions: SelectOption<string>[] = [
        { value: '', label: '— Puste (Gołe pięści) —' },
        ...regs.weapons.getAll().map((w) => ({
          value: w.id,
          label: `${w.name} (${w.handedness === 'two_handed' ? '2H' : '1H'}, ${w.apCost} AP)`,
        })),
      ];
      const armorOptions: SelectOption<string>[] = [
        { value: '', label: '— Brak pancerza —' },
        ...regs.armors.getAll().map((a) => ({ value: a.id, label: `${a.name} (${a.weightClass})` })),
      ];
      const shieldOptions: SelectOption<string>[] = [
        { value: '', label: '— Brak tarczy —' },
        ...regs.shields.getAll().map((s) => ({
          value: s.id,
          label: `${s.name} (${Math.round(s.blockChance * 100)}% bloku)`,
        })),
      ];

      const weaponsBox = el('div', { className: 'dev-field-row' });
      ([0, 1, 2] as const).forEach((slotIdx) => {
        const slot = cur.weapons[slotIdx];
        const isActive = cur.activeWeaponSlot === slotIdx;
        weaponsBox.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              el('strong', { text: `Slot broni #${slotIdx + 1}` }),
              btn(
                isActive ? 'Aktywny slot ✓' : 'Ustaw jako aktywny',
                () => {
                  sandboxState = { ...cur, activeWeaponSlot: slotIdx };
                  renderAll();
                },
                { size: 'sm', variant: isActive ? 'primary' : 'default', active: isActive },
              ),
            ),
            el(
              'div',
              { className: 'dev-grid-2' },
              fieldRow(
                'Broń',
                selectInput(slot.weaponId, weaponOptions, (val) => {
                  const nextWeapons: [WeaponSlotDraft, WeaponSlotDraft, WeaponSlotDraft] = [
                    cur.weapons[0],
                    cur.weapons[1],
                    cur.weapons[2],
                  ];
                  nextWeapons[slotIdx] = { ...slot, weaponId: val as WeaponId | '' };
                  sandboxState = { ...cur, weapons: nextWeapons };
                  renderAll();
                }),
              ),
              fieldRow(
                `Poziom ulepszenia (0–${maxEnh})`,
                numberInput(
                  slot.enhancementLevel,
                  (enh) => {
                    const nextWeapons: [WeaponSlotDraft, WeaponSlotDraft, WeaponSlotDraft] = [
                      cur.weapons[0],
                      cur.weapons[1],
                      cur.weapons[2],
                    ];
                    nextWeapons[slotIdx] = {
                      ...slot,
                      enhancementLevel: Math.max(0, Math.min(maxEnh, Math.round(enh))),
                    };
                    sandboxState = { ...cur, weapons: nextWeapons };
                    renderAll();
                  },
                  { min: 0, max: maxEnh, step: 1 },
                ),
              ),
            ),
          ),
        );
      });

      container.appendChild(
        sectionCard(
          '3. Ekwipunek (3 Sloty Broni, Pancerz, Tarcza + Ulepszenia)',
          null,
          weaponsBox,
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Pancerz (armorId)',
              selectInput(cur.armorId, armorOptions, (val) => {
                sandboxState = { ...cur, armorId: val as ArmorId | '' };
                renderAll();
              }),
            ),
            fieldRow(
              `Ulepszenie pancerza (0–${maxEnh})`,
              numberInput(
                cur.armorEnhancement,
                (val) => {
                  sandboxState = {
                    ...cur,
                    armorEnhancement: Math.max(0, Math.min(maxEnh, Math.round(val))),
                  };
                  renderAll();
                },
                { min: 0, max: maxEnh, step: 1 },
              ),
            ),
            fieldRow(
              'Tarcza (shieldId)',
              selectInput(cur.shieldId, shieldOptions, (val) => {
                sandboxState = { ...cur, shieldId: val as ShieldId | '' };
                renderAll();
              }),
            ),
            fieldRow(
              `Ulepszenie tarczy (0–${maxEnh})`,
              numberInput(
                cur.shieldEnhancement,
                (val) => {
                  sandboxState = {
                    ...cur,
                    shieldEnhancement: Math.max(0, Math.min(maxEnh, Math.round(val))),
                  };
                  renderAll();
                },
                { min: 0, max: maxEnh, step: 1 },
              ),
            ),
          ),
        ),
      );

      // 5. Featy i Statusy
      const featListEl = el('div', { className: 'dev-grid-2' });
      for (const feat of regs.feats.getAll()) {
        const checked = cur.featIds.includes(feat.id);
        const heroWithoutFeat: HeroState = checked
          ? { ...heroState, featIds: cur.featIds.filter((f) => f !== feat.id) }
          : heroState;
        const eligible = canHeroTakeFeat(heroWithoutFeat, feat, regs);

        featListEl.appendChild(
          el(
            'div',
            { className: 'dev-row-between', style: { padding: '4px 6px', border: '1px solid var(--dev-border)', borderRadius: '4px' } },
            checkboxInput(checked, feat.name, (on) => {
              sandboxState = {
                ...cur,
                featIds: on
                  ? [...new Set([...cur.featIds, feat.id])]
                  : cur.featIds.filter((id) => id !== feat.id),
              };
              renderAll();
            }),
            badge(eligible ? 'Spełnia wym.' : 'Brak wym.', eligible ? 'ok' : 'warn'),
          ),
        );
      }

      const statusListEl = el('div', { className: 'dev-field-row' });
      cur.statuses.forEach((stDraft, sIdx) => {
        const stDef = regs.statuses.tryGet(stDraft.statusId);
        const maxStacks = stDef?.maxStacks ?? 5;
        statusListEl.appendChild(
          el(
            'div',
            { className: 'dev-hook-item' },
            el(
              'div',
              { className: 'dev-row-between' },
              el('strong', { text: `${stDef?.name ?? stDraft.statusId} (${stDraft.statusId})` }),
              btn(
                'Usuń',
                () => {
                  sandboxState = {
                    ...cur,
                    statuses: cur.statuses.filter((_, i) => i !== sIdx),
                  };
                  renderAll();
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
            el(
              'div',
              { className: 'dev-grid-2' },
              fieldRow(
                `Ładunki (1–${maxStacks})`,
                numberInput(
                  stDraft.stacks,
                  (val) => {
                    const next = [...cur.statuses];
                    next[sIdx] = { ...stDraft, stacks: Math.max(1, Math.min(maxStacks, Math.round(val))) };
                    sandboxState = { ...cur, statuses: next };
                    renderAll();
                  },
                  { min: 1, max: maxStacks, step: 1 },
                ),
              ),
              fieldRow(
                'Pozostałe tury',
                numberInput(
                  stDraft.remainingTurns,
                  (val) => {
                    const next = [...cur.statuses];
                    next[sIdx] = { ...stDraft, remainingTurns: Math.max(1, Math.round(val)) };
                    sandboxState = { ...cur, statuses: next };
                    renderAll();
                  },
                  { min: 1, max: 99, step: 1 },
                ),
              ),
            ),
          ),
        );
      });

      const addStatusSelect = document.createElement('select');
      addStatusSelect.className = 'dev-select';
      const placeholderStatusOpt = document.createElement('option');
      placeholderStatusOpt.value = '';
      placeholderStatusOpt.textContent = '+ Dodaj aktywny status do symulacji...';
      addStatusSelect.appendChild(placeholderStatusOpt);
      for (const st of regs.statuses.getAll()) {
        const opt = document.createElement('option');
        opt.value = st.id;
        opt.textContent = `${st.name} (${st.polarity}, max ${st.maxStacks})`;
        addStatusSelect.appendChild(opt);
      }
      addStatusSelect.addEventListener('change', () => {
        if (!addStatusSelect.value) return;
        sandboxState = {
          ...cur,
          statuses: [
            ...cur.statuses,
            { statusId: addStatusSelect.value as StatusId, stacks: 1, remainingTurns: 2 },
          ],
        };
        renderAll();
      });

      container.appendChild(
        sectionCard('4. Featy i Statusy', null, fieldRow('Aktywne featy', featListEl), fieldRow('Aktywne statusy', el('div', { className: 'dev-field-row' }, statusListEl, addStatusSelect))),
      );

      // 6. Odblokowane zdolności i Audyt wszystkich StatModifier
      const abilitiesChips = el(
        'div',
        { className: 'dev-chip-list' },
        ...(unlockedAbilities.length > 0
          ? unlockedAbilities.map((ab) => badge(`${ab.name} — ${ab.source}`, 'accent', ab.id))
          : [el('span', { className: 'dev-field-hint', text: 'Brak odblokowanych zdolności.' })]),
      );

      const activeFlagBadges = PROVIDER_FLAG_KEYS.filter((fk) =>
        hasHeroFlag(calc.activeProviders, fk),
      ).map((fk) => badge(fk, 'ok'));

      const modRows = calc.appliedModifiers.map((m) =>
        el(
          'tr',
          undefined,
          el('td', { text: m.sourceId, style: { fontFamily: 'var(--dev-font-mono)' } }),
          el('td', { text: m.target, style: { fontFamily: 'var(--dev-font-mono)' } }),
          el('td', { text: m.op, style: { fontFamily: 'var(--dev-font-mono)' } }),
          el('td', {
            text: m.op === 'percent' ? `${(m.value * 100).toFixed(1).replace(/\.0$/, '')}%` : String(m.value),
            style: {
              textAlign: 'right',
              fontFamily: 'var(--dev-font-mono)',
              color: m.value >= 0 ? 'var(--dev-emerald)' : 'var(--dev-crimson)',
            },
          }),
        ),
      );

      container.appendChild(
        sectionCard(
          '5. Odblokowane zdolności i Audyt Modyfikatorów (StatModifier & ProviderFlags)',
          badge(`${calc.appliedModifiers.length} modyfikatorów`, 'accent'),
          fieldRow('Odblokowane zdolności', abilitiesChips),
          fieldRow(
            'Aktywne flagi (ProviderFlags)',
            el(
              'div',
              { className: 'dev-chip-list' },
              ...(activeFlagBadges.length > 0
                ? activeFlagBadges
                : [el('span', { className: 'dev-field-hint', text: 'Brak aktywnych flag specjalnych.' })]),
            ),
          ),
          fieldRow(
            'Aktywni providerzy hooków',
            el(
              'div',
              { className: 'dev-chip-list' },
              ...calc.activeProviders.map((p) => badge(p.sourceId, 'default')),
            ),
          ),
          calc.appliedModifiers.length > 0
            ? el(
                'div',
                { className: 'dev-table-wrap', style: { maxHeight: '280px', overflowY: 'auto' } },
                el(
                  'table',
                  { className: 'dev-table' },
                  el(
                    'thead',
                    undefined,
                    el(
                      'tr',
                      undefined,
                      el('th', { text: 'Źródło (sourceId)' }),
                      el('th', { text: 'Cel (target)' }),
                      el('th', { text: 'Operacja (op)' }),
                      el('th', { text: 'Wartość', style: { textAlign: 'right' } }),
                    ),
                  ),
                  el('tbody', undefined, ...modRows),
                ),
              )
            : el('div', { className: 'dev-field-hint', text: 'Brak zastosowanych modyfikatorów StatModifier.' }),
        ),
      );
    };

    renderAll();
  },
};
