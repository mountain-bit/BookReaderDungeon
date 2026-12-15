import { DEFAULT_BALANCE_CONFIG, type HeroBalanceConfig } from '../balance/balanceConfig';
import { evaluateNumericCurve } from '../balance/curves';
import type { SeededRng } from '../rng';
import type {
  DerivedStatKey,
  FeatDefinition,
  HeroClassDefinition,
  HeroRegistries,
  StatModifier,
  WeaponDefinition,
} from '../registry/definitions';
import type {
  BaseStats,
  DerivedCombatStats,
  HeroState,
  StatKey,
  WeaponInstance,
} from '../shared/types';
import { getEffectiveBlockReduction, isShieldActive } from './equipment';
import {
  collectHeroHookProviders,
  hasHeroFlag,
  type BoundHookProvider,
} from './modifiers';

const BASE_STAT_KEYS: readonly StatKey[] = [
  'speed',
  'reflex',
  'strength',
  'agility',
  'intelligence',
];

const DERIVED_STAT_KEYS: readonly DerivedStatKey[] = [
  'maxHp',
  'maxMana',
  'movementPoints',
  'actionPointsPerTurn',
  'meleeAttackBonus',
  'rangedAttackBonus',
  'spellPower',
  'armorRating',
  'evasionChance',
  'critChance',
  'critMultiplier',
  'blockChance',
  'blockDamageReduction',
  'manaRegenPerTurn',
];

const FLOAT_DERIVED_KEYS: ReadonlySet<DerivedStatKey> = new Set([
  'evasionChance',
  'critChance',
  'critMultiplier',
  'blockChance',
  'blockDamageReduction',
]);

export interface StatCalcOptions {
  readonly extraProviders?: readonly BoundHookProvider[];
  readonly balance?: HeroBalanceConfig;
}

export interface CalculatedHeroStats {
  readonly effectiveBaseStats: BaseStats;
  readonly derived: DerivedCombatStats;
  readonly shieldActive: boolean;
  readonly blockDamageReduction: number;
  readonly activeProviders: readonly BoundHookProvider[];
  readonly appliedModifiers: readonly StatModifier[];
}

export interface HeroLevelPreviewRow {
  readonly level: number;
  readonly xpToNextLevel: number;
  readonly cumulativeXp: number;
  readonly expectedBaseStats: BaseStats;
  readonly expectedMaxHp: number;
  readonly expectedMaxMana: number;
  readonly expectedAp: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function applyModifierPipeline(
  rawValue: number,
  mods: readonly StatModifier[],
  isFloat: boolean,
  globalMin: number,
  globalMax: number,
): number {
  let flatSum = 0;
  let percentSum = 0;
  let minFloor: number | null = null;
  let maxCap: number | null = null;

  for (const mod of mods) {
    if (mod.op === 'flat') {
      flatSum += mod.value;
    } else if (mod.op === 'percent') {
      percentSum += mod.value;
    } else if (mod.op === 'min_floor') {
      minFloor = minFloor === null ? mod.value : Math.max(minFloor, mod.value);
    } else if (mod.op === 'max_cap') {
      maxCap = maxCap === null ? mod.value : Math.min(maxCap, mod.value);
    }
  }

  let value = (rawValue + flatSum) * (1 + percentSum);
  value = isFloat ? Math.round(value * 10000) / 10000 : Math.floor(value);

  if (minFloor !== null) {
    value = Math.max(value, minFloor);
  }
  if (maxCap !== null) {
    value = Math.min(value, maxCap);
  }
  return clamp(value, globalMin, globalMax);
}

function buildDerivedClamps(
  balance: HeroBalanceConfig,
): Readonly<Record<DerivedStatKey, readonly [number, number]>> {
  const dc = balance.statFormulas.derivedClamps;
  return {
    maxHp: [dc.maxHpMin, Number.POSITIVE_INFINITY],
    maxMana: [dc.maxManaMin, Number.POSITIVE_INFINITY],
    movementPoints: [dc.movementPoints.min, dc.movementPoints.max],
    actionPointsPerTurn: [dc.actionPointsPerTurn.min, dc.actionPointsPerTurn.max],
    meleeAttackBonus: [0, Number.POSITIVE_INFINITY],
    rangedAttackBonus: [0, Number.POSITIVE_INFINITY],
    spellPower: [0, Number.POSITIVE_INFINITY],
    armorRating: [0, Number.POSITIVE_INFINITY],
    evasionChance: [dc.evasionChance.min, dc.evasionChance.max],
    critChance: [dc.critChance.min, dc.critChance.max],
    critMultiplier: [dc.critMultiplier.min, dc.critMultiplier.max],
    blockChance: [dc.blockChance.min, dc.blockChance.max],
    blockDamageReduction: [dc.blockDamageReduction.min, dc.blockDamageReduction.max],
    manaRegenPerTurn: [0, Number.POSITIVE_INFINITY],
  };
}

/**
 * Czysty, deterministyczny kalkulator statystyk bohatera (BaseStats -> DerivedCombatStats).
 * Kolejność: BaseStats -> baza Derived -> kontrybucje ekwipunku -> modyfikatory Derived -> globalne clampy.
 */
export function calculateHeroStats(
  hero: HeroState,
  registries: HeroRegistries,
  opts: StatCalcOptions = {},
  balance: HeroBalanceConfig = opts.balance ?? DEFAULT_BALANCE_CONFIG.hero,
): CalculatedHeroStats {
  const sf = balance.statFormulas;
  const shieldActive = isShieldActive(hero, registries, opts.extraProviders);
  const activeProviders = collectHeroHookProviders(hero, registries, {
    extraProviders: opts.extraProviders,
    includeShield: shieldActive,
  });

  const allModifiers: StatModifier[] = [];

  // Zbieranie staticModifiers (z równomiernym skalowaniem ładunków statusów) + modifyBaseStats
  for (const bound of activeProviders) {
    if (bound.provider.staticModifiers) {
      const stacks = bound.sourceMeta?.stacks ?? 1;
      for (const mod of bound.provider.staticModifiers) {
        if (stacks > 1 && (mod.op === 'flat' || mod.op === 'percent')) {
          allModifiers.push({ ...mod, value: mod.value * stacks });
        } else {
          allModifiers.push(mod);
        }
      }
    }
    if (bound.provider.modifyBaseStats) {
      bound.provider.modifyBaseStats(
        { hero, registries, sourceMeta: bound.sourceMeta },
        (mod) => allModifiers.push(mod),
      );
    }
  }

  // Etap 1: Efektywne BaseStats
  const effectiveBase: Record<StatKey, number> = {
    speed: hero.baseStats.speed,
    reflex: hero.baseStats.reflex,
    strength: hero.baseStats.strength,
    agility: hero.baseStats.agility,
    intelligence: hero.baseStats.intelligence,
  };

  for (const key of BASE_STAT_KEYS) {
    const mods = allModifiers.filter((m) => m.target === key);
    effectiveBase[key] = applyModifierPipeline(
      hero.baseStats[key],
      mods,
      false,
      sf.minBaseStat,
      Number.POSITIVE_INFINITY,
    );
  }

  // Etap 2: Baza DerivedCombatStats z effectiveBase i hero.level
  const lvlOffset = Math.max(0, hero.level - 1);
  let apFromReflex = sf.baseActionPoints;
  for (const threshold of sf.apReflexThresholds) {
    if (effectiveBase.reflex >= threshold) {
      apFromReflex += 1;
    }
  }

  const blockDamageReduction = getEffectiveBlockReduction(
    hero,
    registries,
    opts.extraProviders,
    balance,
  );

  const rawDerived: Record<DerivedStatKey, number> = {
    maxHp: sf.hpBase + lvlOffset * sf.hpPerLevel + effectiveBase.strength * sf.hpPerStrength,
    maxMana: sf.manaBase + lvlOffset * sf.manaPerLevel + effectiveBase.intelligence * sf.manaPerIntelligence,
    movementPoints:
      sf.movementPointsBase +
      (sf.movementPointsSpeedDivisor > 0
        ? Math.floor(effectiveBase.speed / sf.movementPointsSpeedDivisor)
        : 0),
    actionPointsPerTurn: apFromReflex,
    meleeAttackBonus: Math.floor(effectiveBase.strength * sf.meleeAttackBonusPerStrength),
    rangedAttackBonus: Math.floor(effectiveBase.agility * sf.rangedAttackBonusPerAgility),
    spellPower: Math.floor(effectiveBase.intelligence * sf.spellPowerPerIntelligence),
    armorRating: 0,
    evasionChance:
      effectiveBase.agility * sf.evasionPerAgility + effectiveBase.speed * sf.evasionPerSpeed,
    critChance:
      sf.critChanceBase +
      effectiveBase.agility * sf.critChancePerAgility +
      effectiveBase.reflex * sf.critChancePerReflex,
    critMultiplier: sf.critMultiplierBase,
    blockChance: 0,
    blockDamageReduction,
    manaRegenPerTurn:
      sf.manaRegenBase +
      (sf.manaRegenIntelligenceDivisor > 0
        ? Math.floor(effectiveBase.intelligence / sf.manaRegenIntelligenceDivisor)
        : 0),
  };

  // Etap 3: Kontrybucje ekwipunku jako jawne StatModifier
  const ignoreHeavyPenalty = hasHeroFlag(activeProviders, 'ignoreHeavyArmorMovementPenalty');
  if (hero.loadout.armor) {
    const armorDef = registries.armors.tryGet(hero.loadout.armor.armorId);
    if (armorDef) {
      const enh = hero.loadout.armor.enhancementLevel;
      const armorVal = armorDef.armorRating + enh * armorDef.armorPerEnhancement;
      if (armorVal !== 0) {
        allModifiers.push({ sourceId: armorDef.id, target: 'armorRating', op: 'flat', value: armorVal });
      }
      if (armorDef.maxHpBonus !== 0) {
        allModifiers.push({ sourceId: armorDef.id, target: 'maxHp', op: 'flat', value: armorDef.maxHpBonus });
      }
      if (armorDef.maxManaBonus !== 0) {
        allModifiers.push({ sourceId: armorDef.id, target: 'maxMana', op: 'flat', value: armorDef.maxManaBonus });
      }
      if (armorDef.evasionModifier !== 0) {
        allModifiers.push({ sourceId: armorDef.id, target: 'evasionChance', op: 'flat', value: armorDef.evasionModifier });
      }
      if (armorDef.movementPenalty !== 0 && !ignoreHeavyPenalty) {
        allModifiers.push({ sourceId: armorDef.id, target: 'movementPoints', op: 'flat', value: armorDef.movementPenalty });
      }
    }
  }

  if (shieldActive && hero.loadout.shield) {
    const shieldDef = registries.shields.tryGet(hero.loadout.shield.shieldId);
    if (shieldDef) {
      const enh = hero.loadout.shield.enhancementLevel;
      const sArmor = shieldDef.armorRating + enh * shieldDef.armorPerEnhancement;
      const sBlock = shieldDef.blockChance + enh * shieldDef.blockChancePerEnhancement;
      if (sArmor !== 0) {
        allModifiers.push({ sourceId: shieldDef.id, target: 'armorRating', op: 'flat', value: sArmor });
      }
      if (sBlock !== 0) {
        allModifiers.push({ sourceId: shieldDef.id, target: 'blockChance', op: 'flat', value: sBlock });
      }
    }
  }

  // Etap 4: Dynamiczne modifyDerivedStats oraz aplikacja modyfikatorów pochodnych
  const rawDerivedSnapshot: DerivedCombatStats = { ...rawDerived };
  for (const bound of activeProviders) {
    if (bound.provider.modifyDerivedStats) {
      bound.provider.modifyDerivedStats(
        { hero, registries, sourceMeta: bound.sourceMeta, rawDerived: rawDerivedSnapshot },
        effectiveBase,
        (mod) => allModifiers.push(mod),
      );
    }
  }

  const clamps = buildDerivedClamps(balance);
  const finalDerived: Record<DerivedStatKey, number> = { ...rawDerived };
  for (const key of DERIVED_STAT_KEYS) {
    const mods = allModifiers.filter((m) => m.target === key);
    const [gMin, gMax] = clamps[key];
    finalDerived[key] = applyModifierPipeline(
      rawDerived[key],
      mods,
      FLOAT_DERIVED_KEYS.has(key),
      gMin,
      gMax,
    );
  }

  // Gdy tarcza nieaktywna, blockChance i blockDamageReduction zawsze 0
  if (!shieldActive) {
    finalDerived.blockChance = 0;
    finalDerived.blockDamageReduction = 0;
  }

  return {
    effectiveBaseStats: effectiveBase,
    derived: finalDerived,
    shieldActive,
    blockDamageReduction: finalDerived.blockDamageReduction,
    activeProviders,
    appliedModifiers: allModifiers,
  };
}

export function calculateDerivedStats(
  hero: HeroState,
  registries: HeroRegistries,
  opts: StatCalcOptions = {},
  balance: HeroBalanceConfig = opts.balance ?? DEFAULT_BALANCE_CONFIG.hero,
): DerivedCombatStats {
  return calculateHeroStats(hero, registries, opts, balance).derived;
}

export function calculateInitiativeScore(
  baseStats: BaseStats,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): number {
  const sf = balance.statFormulas;
  return baseStats.reflex * sf.initiativeReflexWeight + baseStats.speed * sf.initiativeSpeedWeight;
}

export function getNextApReflexThreshold(
  reflex: number,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): number | null {
  const sorted = [...balance.statFormulas.apReflexThresholds].sort((a, b) => a - b);
  for (const threshold of sorted) {
    if (reflex < threshold) {
      return threshold;
    }
  }
  return null;
}

/**
 * Oblicza bazowe obrażenia ataku bronią (przed modyfikatorami krytyka, bloku i pancerza — K-13).
 */
export function computeWeaponBaseDamage(
  weaponInst: WeaponInstance | null,
  weaponDef: WeaponDefinition,
  effectiveBase: BaseStats,
  derived: DerivedCombatStats,
  rng: SeededRng,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): number {
  const roll = rng.nextInt(weaponDef.baseDamageMin, weaponDef.baseDamageMax);
  let scalingSum = 0;
  for (const [statKey, coeff] of Object.entries(weaponDef.scaling)) {
    if (coeff !== undefined && coeff !== 0) {
      scalingSum += effectiveBase[statKey as StatKey] * coeff;
    }
  }

  const categoryBonus =
    weaponDef.attackCategory === 'melee'
      ? derived.meleeAttackBonus
      : weaponDef.attackCategory === 'ranged'
        ? derived.rangedAttackBonus
        : Math.floor(derived.spellPower * balance.statFormulas.weaponSpellPowerCoeff);

  const enhBonus = weaponInst
    ? Math.floor(weaponInst.enhancementLevel * weaponDef.enhancementScaling)
    : 0;

  return Math.max(1, roll + Math.floor(scalingSum) + categoryBonus + enhBonus);
}

export function xpToNextLevel(
  level: number,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): number {
  const safeLevel = Math.max(1, level);
  return Math.max(
    1,
    Math.round(evaluateNumericCurve(balance.progression.xpToNextLevelCurve, safeLevel)),
  );
}

/**
 * Czysty walidator wymagań featu (K-05: deklaratywne requirements + opcjonalne customRequirement).
 */
export function canHeroTakeFeat(
  hero: HeroState,
  feat: FeatDefinition,
  registries: HeroRegistries,
): boolean {
  if (hero.featIds.includes(feat.id)) {
    return false;
  }

  const req = feat.requirements;
  if (req) {
    if (req.minLevel !== undefined && hero.level < req.minLevel) {
      return false;
    }
    if (req.requiredClassIds && !req.requiredClassIds.includes(hero.classId)) {
      return false;
    }
    if (req.requiredDomainId !== undefined) {
      const heroDomLvl = hero.domainLevels[req.requiredDomainId] ?? 0;
      const neededLvl = req.minDomainLevel ?? 1;
      if (heroDomLvl < neededLvl) {
        return false;
      }
    }
    if (req.minStats) {
      for (const [statKey, minVal] of Object.entries(req.minStats)) {
        if (minVal !== undefined && hero.baseStats[statKey as StatKey] < minVal) {
          return false;
        }
      }
    }
    if (req.requiredFeatIds) {
      for (const reqFeatId of req.requiredFeatIds) {
        if (!hero.featIds.includes(reqFeatId)) {
          return false;
        }
      }
    }
  }

  if (feat.customRequirement && !feat.customRequirement(hero, registries)) {
    return false;
  }

  return true;
}

/**
 * Deterministycznie podnosi poziom bohatera o 1 (przyrost statystyk z wag klasy + abilityMilestones + opcjonalny feat).
 */
export function computeLevelUpStats(
  hero: HeroState,
  registries: HeroRegistries,
  rng: SeededRng,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
): HeroState {
  const prog = balance.progression;
  const classDef = registries.classes.get(hero.classId);
  const nextLevel = hero.level + 1;
  const nextStats: Record<StatKey, number> = { ...hero.baseStats };

  const weightedStats = BASE_STAT_KEYS.map((key) => ({
    item: key,
    weight: Math.max(prog.minGrowthWeight, classDef.statGrowthWeights[key]),
  }));

  const statPoints = Math.max(0, Math.round(prog.levelUpStatPoints));
  for (let i = 0; i < statPoints; i += 1) {
    const picked = rng.pickWeighted(weightedStats);
    nextStats[picked] += 1;
  }

  const nextAbilityIds = [...hero.abilityIds];
  for (const milestone of classDef.abilityMilestones) {
    if (milestone.minLevel <= nextLevel && !nextAbilityIds.includes(milestone.abilityId)) {
      nextAbilityIds.push(milestone.abilityId);
    }
  }

  let upgraded: HeroState = {
    ...hero,
    level: nextLevel,
    xpToNextLevel: xpToNextLevel(nextLevel, balance),
    baseStats: nextStats,
    abilityIds: nextAbilityIds,
  };

  if (
    prog.inRunFeatEveryNLevels !== null &&
    prog.inRunFeatEveryNLevels > 0 &&
    prog.inRunFeatSelectionMode === 'auto_random' &&
    nextLevel % prog.inRunFeatEveryNLevels === 0
  ) {
    const eligibleFeats = registries.feats.filter((feat) =>
      canHeroTakeFeat(upgraded, feat, registries),
    );
    if (eligibleFeats.length > 0) {
      const pickedFeat = rng.pick(eligibleFeats);
      upgraded = {
        ...upgraded,
        featIds: [...upgraded.featIds, pickedFeat.id],
      };
    }
  }

  const prevDerived = calculateDerivedStats(hero, registries, {}, balance);
  const nextDerived = calculateDerivedStats(upgraded, registries, {}, balance);
  const hpGain = Math.max(0, nextDerived.maxHp - prevDerived.maxHp);
  const manaGain = Math.max(0, nextDerived.maxMana - prevDerived.maxMana);

  return {
    ...upgraded,
    currentHp: Math.min(nextDerived.maxHp, upgraded.currentHp + hpGain),
    currentMana: Math.min(nextDerived.maxMana, upgraded.currentMana + manaGain),
  };
}

/**
 * Generuje deterministyczną tabelę podglądu progresji poziomów bohatera (przydatną w DevTools Balance Studio).
 */
export function previewHeroLevelTable(
  maxLevel: number,
  balance: HeroBalanceConfig = DEFAULT_BALANCE_CONFIG.hero,
  classDef?: HeroClassDefinition,
): readonly HeroLevelPreviewRow[] {
  const safeMax = Math.max(1, Math.min(50, Math.floor(maxLevel)));
  const sf = balance.statFormulas;
  const prog = balance.progression;

  const startStats: BaseStats = classDef?.startingStats ?? {
    speed: 6,
    reflex: 6,
    strength: 6,
    agility: 6,
    intelligence: 6,
  };
  const rawWeights: BaseStats = classDef?.statGrowthWeights ?? {
    speed: 1,
    reflex: 1,
    strength: 1,
    agility: 1,
    intelligence: 1,
  };

  const weightSum = BASE_STAT_KEYS.reduce(
    (acc, k) => acc + Math.max(prog.minGrowthWeight, rawWeights[k]),
    0,
  );

  const rows: HeroLevelPreviewRow[] = [];
  let cumulativeXp = 0;

  for (let level = 1; level <= safeMax; level += 1) {
    const xpNext = xpToNextLevel(level, balance);
    const totalPoints = Math.max(0, level - 1) * Math.max(0, Math.round(prog.levelUpStatPoints));

    const expectedBaseStats: Record<StatKey, number> = { ...startStats };
    if (totalPoints > 0 && weightSum > 0) {
      let distributed = 0;
      const remainders: { key: StatKey; frac: number }[] = [];
      for (const k of BASE_STAT_KEYS) {
        const w = Math.max(prog.minGrowthWeight, rawWeights[k]);
        const exact = (totalPoints * w) / weightSum;
        const whole = Math.floor(exact);
        expectedBaseStats[k] += whole;
        distributed += whole;
        remainders.push({ key: k, frac: exact - whole });
      }
      remainders.sort((a, b) => b.frac - a.frac);
      let remIdx = 0;
      while (distributed < totalPoints && remIdx < remainders.length) {
        const entry = remainders[remIdx];
        if (entry) {
          expectedBaseStats[entry.key] += 1;
          distributed += 1;
        }
        remIdx += 1;
      }
    }

    const lvlOffset = Math.max(0, level - 1);
    const expectedMaxHp = Math.max(
      sf.derivedClamps.maxHpMin,
      Math.floor(sf.hpBase + lvlOffset * sf.hpPerLevel + expectedBaseStats.strength * sf.hpPerStrength),
    );
    const expectedMaxMana = Math.max(
      sf.derivedClamps.maxManaMin,
      Math.floor(
        sf.manaBase + lvlOffset * sf.manaPerLevel + expectedBaseStats.intelligence * sf.manaPerIntelligence,
      ),
    );
    let expectedAp = sf.baseActionPoints;
    for (const threshold of sf.apReflexThresholds) {
      if (expectedBaseStats.reflex >= threshold) {
        expectedAp += 1;
      }
    }
    expectedAp = clamp(
      expectedAp,
      sf.derivedClamps.actionPointsPerTurn.min,
      sf.derivedClamps.actionPointsPerTurn.max,
    );

    rows.push({
      level,
      xpToNextLevel: xpNext,
      cumulativeXp,
      expectedBaseStats,
      expectedMaxHp,
      expectedMaxMana,
      expectedAp,
    });
    cumulativeXp += xpNext;
  }

  return rows;
}
