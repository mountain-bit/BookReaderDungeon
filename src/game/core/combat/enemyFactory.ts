import { hasIdPrefix, ID_PREFIXES, type BossId, type EnemyId, type EntityInstanceId } from '../shared/ids';
import type { CardinalDir, GridPos } from '../grid';
import type {
  BaseStats,
  DerivedCombatStats,
  EnemyInstanceState,
  HeroState,
  StatKey,
} from '../shared/types';
import type {
  BossDefinition,
  BossPhaseDefinition,
  CombatActorSnapshot,
  DerivedStatKey,
  EnemyDefinition,
  EnemyDefinitionBase,
  StatModifier,
} from '../registry/definitions';
import type { GameRegistries } from '../registry/GameRegistries';
import { type BoundHookProvider } from '../hero/modifiers';
import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import { evaluateNumericCurve } from '../balance/curves';

export interface SpawnEnemySpec {
  readonly entityId: EntityInstanceId;
  readonly definitionKind: 'enemy' | 'boss';
  readonly definitionId: EnemyId | BossId;
  readonly pos: GridPos;
  readonly level?: number;
  readonly isElite?: boolean;
  readonly facing?: CardinalDir;
  readonly patrolWaypoints?: readonly GridPos[];
}

export interface EnemyDerivedStats {
  readonly effectiveBaseStats: BaseStats;
  readonly derived: DerivedCombatStats;
  readonly damageMultiplier: number;
  readonly activeBossPhase: BossPhaseDefinition | null;
  readonly effectiveAiBehaviorId: EnemyInstanceState['aiBehaviorId'];
  readonly effectiveAiParams: Readonly<Record<string, number>>;
  readonly unlockedAbilityIds: readonly EnemyDefinitionBase<EnemyId | BossId>['abilityIds'][number][];
  readonly providers: readonly BoundHookProvider[];
}

const BASE_STAT_KEYS: readonly StatKey[] = [
  'speed',
  'reflex',
  'strength',
  'agility',
  'intelligence',
];

const DERIVED_KEYS: readonly DerivedStatKey[] = [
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

const FLOAT_KEYS: ReadonlySet<DerivedStatKey> = new Set([
  'evasionChance',
  'critChance',
  'critMultiplier',
  'blockChance',
  'blockDamageReduction',
]);

function applyStatPipeline(
  rawValue: number,
  mods: readonly StatModifier[],
  isFloat: boolean,
  minVal: number,
  maxVal: number,
): number {
  let flat = 0;
  let pct = 0;
  let minFloor: number | null = null;
  let maxCap: number | null = null;

  for (const mod of mods) {
    if (mod.op === 'flat') flat += mod.value;
    else if (mod.op === 'percent') pct += mod.value;
    else if (mod.op === 'min_floor') {
      minFloor = minFloor === null ? mod.value : Math.max(minFloor, mod.value);
    } else if (mod.op === 'max_cap') {
      maxCap = maxCap === null ? mod.value : Math.min(maxCap, mod.value);
    }
  }

  let val = (rawValue + flat) * (1 + pct);
  val = isFloat ? Math.round(val * 10000) / 10000 : Math.floor(val);
  if (minFloor !== null) val = Math.max(val, minFloor);
  if (maxCap !== null) val = Math.min(val, maxCap);
  return Math.max(minVal, Math.min(maxVal, val));
}

/**
 * Zwraca definicję zwykłego przeciwnika lub bossa z rejestrów gry.
 */
export function getEnemyOrBossDefinition(
  definitionKind: 'enemy' | 'boss',
  definitionId: EnemyId | BossId,
  registries: GameRegistries,
): EnemyDefinition | BossDefinition {
  if (definitionKind === 'boss' || hasIdPrefix(definitionId, ID_PREFIXES.boss)) {
    return registries.bosses.get(definitionId as BossId);
  }
  return registries.enemies.get(definitionId as EnemyId);
}

/**
 * Zwraca definicję aktywnej fazy bossa (lub null dla zwykłych wrogów).
 */
export function getActiveBossPhase(
  enemy: EnemyInstanceState,
  registries: GameRegistries,
): BossPhaseDefinition | null {
  if (enemy.definitionKind !== 'boss') return null;
  const bossDef = registries.bosses.tryGet(enemy.definitionId as BossId);
  if (!bossDef || enemy.currentBossPhaseIndex === undefined) return null;
  return bossDef.phases.find((p) => p.phaseIndex === enemy.currentBossPhaseIndex) ?? null;
}

function createEnemyHeroProxy(enemy: EnemyInstanceState): HeroState {
  return {
    entityId: enemy.entityId,
    name: enemy.name,
    classId: 'class:enemy_proxy' as HeroState['classId'],
    level: enemy.level,
    xp: 0,
    xpToNextLevel: 0,
    baseStats: enemy.baseStats,
    domainLevels: {},
    currentHp: enemy.currentHp,
    currentMana: 999,
    loadout: {
      weapons: [null, null, null],
      activeWeaponSlot: 0,
      armor: null,
      shield: null,
    },
    featIds: [],
    abilityIds: [],
    abilityCooldowns: enemy.abilityCooldowns,
    statuses: enemy.statuses,
  };
}

function buildEnemyScaledStats(
  def: EnemyDefinitionBase<EnemyId | BossId>,
  level: number,
  isBoss: boolean,
  isElite: boolean,
  balance: GameBalanceConfig,
): {
  readonly scaledHp: number;
  readonly scaledBaseStats: BaseStats;
  readonly armorRating: number;
  readonly evasionChance: number;
} {
  const scalingCfg = isBoss ? balance.bosses : balance.enemies;
  const hpScale = evaluateNumericCurve(scalingCfg.hpCurve, level);
  const statBonus = Math.floor(Math.max(0, level - 1) * scalingCfg.statBonusPerLevel);
  const growth = balance.enemies.statGrowthMultipliers;

  const eliteHpMult = !isBoss && isElite ? balance.enemies.eliteModifiers.hpMultiplier : 1;
  const eliteArmorBonus = !isBoss && isElite ? balance.enemies.eliteModifiers.armorBonus : 0;

  const scaledHp = Math.max(1, Math.round(def.baseHp * hpScale * eliteHpMult));
  const scaledBaseStats: BaseStats = {
    speed: def.baseStats.speed + Math.floor(statBonus * growth.speed),
    reflex: def.baseStats.reflex + Math.floor(statBonus * growth.reflex),
    strength: def.baseStats.strength + Math.floor(statBonus * growth.strength),
    agility: def.baseStats.agility + Math.floor(statBonus * growth.agility),
    intelligence: def.baseStats.intelligence + Math.floor(statBonus * growth.intelligence),
  };

  return {
    scaledHp,
    scaledBaseStats,
    armorRating:
      def.baseArmor +
      Math.floor(Math.max(0, level - 1) * scalingCfg.armorPerLevel) +
      eliteArmorBonus,
    evasionChance: def.baseEvasion + Math.max(0, level - 1) * scalingCfg.evasionPerLevel,
  };
}

/**
 * Tworzy serializowalną instancję zwykłego przeciwnika przeskalowaną poziomem i konfiguracją balansu.
 */
export function spawnEnemyInstance(
  spec: SpawnEnemySpec,
  registries: GameRegistries,
  difficultyLevel = 1,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): EnemyInstanceState {
  const def = getEnemyOrBossDefinition('enemy', spec.definitionId, registries);
  const level = Math.max(1, spec.level ?? difficultyLevel);
  const isElite = Boolean(spec.isElite);
  const { scaledHp, scaledBaseStats, armorRating, evasionChance } = buildEnemyScaledStats(
    def,
    level,
    false,
    isElite,
    balance,
  );

  return {
    entityId: spec.entityId,
    definitionKind: 'enemy',
    definitionId: spec.definitionId,
    ...(isElite ? { isElite: true } : {}),
    name: def.name,
    pos: { x: spec.pos.x, y: spec.pos.y },
    facing: spec.facing ?? 'W',
    level,
    maxHp: scaledHp,
    currentHp: scaledHp,
    baseStats: scaledBaseStats,
    armorRating,
    evasionChance,
    statuses: [],
    abilityCooldowns: {},
    aiBehaviorId: def.aiBehaviorId,
    aiMemory: {
      mode: spec.patrolWaypoints && spec.patrolWaypoints.length > 0 ? 'patrol' : 'alert',
      patrolIndex: 0,
      patrolDirection: 1,
      turnsSinceLastAbility: 99,
      customFlags: {},
    },
    patrolWaypoints: spec.patrolWaypoints?.map((p) => ({ x: p.x, y: p.y })),
    intent: null,
  };
}

/**
 * Tworzy serializowalną instancję bossa wraz z fazą początkową, przeskalowaną konfiguracją balansu.
 */
export function spawnBossInstance(
  spec: SpawnEnemySpec,
  registries: GameRegistries,
  difficultyLevel = 1,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): EnemyInstanceState {
  const def = getEnemyOrBossDefinition('boss', spec.definitionId, registries) as BossDefinition;
  const level = Math.max(1, spec.level ?? difficultyLevel);
  const { scaledHp, scaledBaseStats, armorRating, evasionChance } = buildEnemyScaledStats(
    def,
    level,
    true,
    false,
    balance,
  );
  const initialPhase = def.phases.find((p) => p.phaseIndex === 0) ?? def.phases[0];

  return {
    entityId: spec.entityId,
    definitionKind: 'boss',
    definitionId: spec.definitionId,
    name: def.name,
    pos: { x: spec.pos.x, y: spec.pos.y },
    facing: spec.facing ?? 'W',
    level,
    maxHp: scaledHp,
    currentHp: scaledHp,
    baseStats: scaledBaseStats,
    armorRating,
    evasionChance,
    statuses: [],
    abilityCooldowns: {},
    aiBehaviorId: initialPhase?.aiBehaviorId ?? def.aiBehaviorId,
    aiMemory: {
      mode: spec.patrolWaypoints && spec.patrolWaypoints.length > 0 ? 'patrol' : 'alert',
      patrolIndex: 0,
      patrolDirection: 1,
      turnsSinceLastAbility: 99,
      customFlags: {},
    },
    patrolWaypoints: spec.patrolWaypoints?.map((p) => ({ x: p.x, y: p.y })),
    currentBossPhaseIndex: initialPhase?.phaseIndex ?? 0,
    triggeredBossPhaseIndices: initialPhase ? [initialPhase.phaseIndex] : [],
    intent: null,
  };
}

/**
 * Tworzy serializowalną instancję przeciwnika lub bossa przeskalowaną poziomem trudności.
 */
export function createEnemyInstance(
  spec: SpawnEnemySpec,
  registries: GameRegistries,
  difficultyLevel = 1,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): EnemyInstanceState {
  const isBoss = spec.definitionKind === 'boss' || hasIdPrefix(spec.definitionId, ID_PREFIXES.boss);
  return isBoss
    ? spawnBossInstance(spec, registries, difficultyLevel, balance)
    : spawnEnemyInstance(spec, registries, difficultyLevel, balance);
}

/**
 * Zbiera listę aktywnych providerów hooków dla wroga (definicja wroga + faza bossa + aktywne statusy).
 */
export function collectEnemyHookProviders(
  enemy: EnemyInstanceState,
  registries: GameRegistries,
): BoundHookProvider[] {
  const providers: BoundHookProvider[] = [];
  const def = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, registries);
  providers.push({ sourceId: def.id, priority: 0, provider: def });

  const activePhase = getActiveBossPhase(enemy, registries);
  if (activePhase?.phaseHooks) {
    providers.push({
      sourceId: `${def.id}:phase:${activePhase.phaseIndex}`,
      priority: 15,
      provider: activePhase.phaseHooks,
    });
  }

  for (const statusInst of enemy.statuses) {
    const statusDef = registries.statuses.tryGet(statusInst.statusId);
    if (statusDef) {
      providers.push({
        sourceId: statusDef.id,
        priority: 40,
        provider: statusDef,
        sourceMeta: {
          stacks: statusInst.stacks,
          remainingTurns: statusInst.remainingTurns,
        },
      });
    }
  }

  return providers;
}

/**
 * Oblicza bieżące statystyki bojowe przeciwnika z uwzględnieniem aktywnych statusów, hooków, elity i fazy bossa.
 */
export function calculateEnemyCombatStats(
  enemy: EnemyInstanceState,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): EnemyDerivedStats {
  const def = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, registries);
  const activePhase = getActiveBossPhase(enemy, registries);
  const providers = collectEnemyHookProviders(enemy, registries);
  const enemyProxy = createEnemyHeroProxy(enemy);
  const enemyCfg = balance.enemies;
  const caps = enemyCfg.caps;

  const allMods: StatModifier[] = [];
  for (const bound of providers) {
    if (bound.provider.staticModifiers) {
      for (const mod of bound.provider.staticModifiers) {
        if (bound.sourceMeta?.stacks && bound.sourceMeta.stacks > 1 && mod.op === 'flat') {
          allMods.push({ ...mod, value: mod.value * bound.sourceMeta.stacks });
        } else {
          allMods.push(mod);
        }
      }
    }
    if (bound.provider.modifyBaseStats) {
      bound.provider.modifyBaseStats(
        { hero: enemyProxy, registries, sourceMeta: bound.sourceMeta },
        (mod) => allMods.push(mod),
      );
    }
  }

  const effectiveBaseStats: Record<StatKey, number> = { ...enemy.baseStats };
  for (const key of BASE_STAT_KEYS) {
    const mods = allMods.filter((m) => m.target === key);
    effectiveBaseStats[key] = applyStatPipeline(
      enemy.baseStats[key],
      mods,
      false,
      caps.minStat,
      caps.maxStat,
    );
  }

  let apBonus = 0;
  for (const threshold of enemyCfg.apReflexThresholds) {
    if (effectiveBaseStats.reflex >= threshold) {
      apBonus += 1;
    }
  }

  const mpDivisor = Math.max(1, enemyCfg.mpSpeedDivisor);
  const rawDerived: Record<DerivedStatKey, number> = {
    maxHp: enemy.maxHp,
    maxMana: 999,
    movementPoints:
      enemyCfg.mpBase +
      Math.floor(effectiveBaseStats.speed / mpDivisor) +
      (activePhase?.statBonuses?.movementPoints ?? 0),
    actionPointsPerTurn: enemyCfg.apBase + apBonus,
    meleeAttackBonus: Math.floor(effectiveBaseStats.strength * enemyCfg.meleeAttackBonusPerStrength),
    rangedAttackBonus: Math.floor(effectiveBaseStats.agility * enemyCfg.rangedAttackBonusPerAgility),
    spellPower: Math.floor(effectiveBaseStats.intelligence * enemyCfg.spellPowerPerIntelligence),
    armorRating: enemy.armorRating + (activePhase?.statBonuses?.armorRating ?? 0),
    evasionChance: enemy.evasionChance + (activePhase?.statBonuses?.evasionChance ?? 0),
    critChance: enemyCfg.baseCritChance,
    critMultiplier: enemyCfg.baseCritMultiplier,
    blockChance: 0,
    blockDamageReduction: 0,
    manaRegenPerTurn: 0,
  };

  for (const bound of providers) {
    if (bound.provider.modifyDerivedStats) {
      bound.provider.modifyDerivedStats(
        {
          hero: enemyProxy,
          registries,
          sourceMeta: bound.sourceMeta,
          rawDerived,
        },
        effectiveBaseStats,
        (mod) => allMods.push(mod),
      );
    }
  }

  const bounds: Record<DerivedStatKey, readonly [number, number]> = {
    maxHp: [1, caps.maxHp],
    maxMana: [0, Math.max(9999, caps.maxHp)],
    movementPoints: [0, caps.maxMovementPoints],
    actionPointsPerTurn: [0, caps.maxActionPoints],
    meleeAttackBonus: [0, caps.maxStat],
    rangedAttackBonus: [0, caps.maxStat],
    spellPower: [0, caps.maxStat],
    armorRating: [0, caps.maxArmor],
    evasionChance: [0, caps.maxEvasion],
    critChance: [0, caps.maxCritChance],
    critMultiplier: [1.0, caps.maxCritMultiplier],
    blockChance: [0, caps.maxBlockChance],
    blockDamageReduction: [0, caps.maxBlockDamageReduction],
    manaRegenPerTurn: [0, caps.maxStat],
  };

  const derived: Record<DerivedStatKey, number> = { ...rawDerived };
  for (const key of DERIVED_KEYS) {
    const mods = allMods.filter((m) => m.target === key);
    const [minV, maxV] = bounds[key];
    derived[key] = applyStatPipeline(rawDerived[key], mods, FLOAT_KEYS.has(key), minV, maxV);
  }

  const effectiveAiBehaviorId = activePhase?.aiBehaviorId ?? enemy.aiBehaviorId;
  const aiDef = registries.aiBehaviors.tryGet(effectiveAiBehaviorId);
  const effectiveAiParams: Record<string, number> = {
    ...(aiDef?.defaultParams ?? {}),
    ...(def.aiParams ?? {}),
    ...(activePhase?.aiParamsOverride ?? {}),
  };

  const unlockedSet = new Set(def.abilityIds);
  if (activePhase?.unlockedAbilityIds) {
    for (const id of activePhase.unlockedAbilityIds) {
      unlockedSet.add(id);
    }
  }

  return {
    effectiveBaseStats,
    derived,
    damageMultiplier: activePhase?.damageMultiplier ?? 1.0,
    activeBossPhase: activePhase,
    effectiveAiBehaviorId,
    effectiveAiParams,
    unlockedAbilityIds: [...unlockedSet],
    providers,
  };
}

/** Alias dla `calculateEnemyCombatStats` zachowujący pełną kompatybilność. */
export const calculateEnemyDerivedStats = calculateEnemyCombatStats;

/**
 * Oblicza przeskalowany poziomem, statusem elity i fazą bossa przedział obrażeń podstawowego ataku przeciwnika.
 */
export function getScaledEnemyDamageRange(
  def: EnemyDefinitionBase<EnemyId | BossId>,
  enemy: EnemyInstanceState,
  damageMultiplier = 1.0,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): { readonly min: number; readonly max: number } {
  const isBoss = enemy.definitionKind === 'boss';
  const curve = isBoss ? balance.bosses.damageCurve : balance.enemies.damageCurve;
  const levelScale = evaluateNumericCurve(curve, Math.max(1, enemy.level));
  const eliteMult = !isBoss && enemy.isElite ? balance.enemies.eliteModifiers.damageMultiplier : 1.0;
  const min = Math.max(1, Math.round(def.damageMin * levelScale * damageMultiplier * eliteMult));
  const max = Math.max(min, Math.round(def.damageMax * levelScale * damageMultiplier * eliteMult));
  return { min, max };
}

/** Alias dla `getScaledEnemyDamageRange`. */
export const computeEnemyDamageRange = getScaledEnemyDamageRange;

/**
 * Zwraca premię do celności wroga wynikającą z poziomu trudności.
 */
export function getEnemyAccuracyBonus(
  enemy: EnemyInstanceState,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  return Math.max(0, enemy.level - 1) * balance.enemies.accuracyBonusPerLevel;
}

/**
 * Oblicza przeskalowaną nagrodę XP za pokonanie przeciwnika lub bossa.
 */
export function getScaledEnemyXpReward(
  def: EnemyDefinitionBase<EnemyId | BossId>,
  enemy: EnemyInstanceState,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const isBoss = enemy.definitionKind === 'boss';
  const curve = isBoss ? balance.bosses.xpCurve : balance.enemies.xpCurve;
  const scale = evaluateNumericCurve(curve, Math.max(1, enemy.level));
  const eliteMult = !isBoss && enemy.isElite ? balance.enemies.eliteModifiers.xpMultiplier : 1.0;
  return Math.max(0, Math.round(def.xpReward * scale * eliteMult));
}

/**
 * Oblicza przeskalowany przedział Esencji Snu za pokonanie przeciwnika lub bossa.
 */
export function getScaledEnemyEssenceRange(
  def: EnemyDefinitionBase<EnemyId | BossId>,
  enemy: EnemyInstanceState,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): { readonly min: number; readonly max: number } {
  if (def.essenceMax <= 0) {
    return { min: 0, max: 0 };
  }
  const isBoss = enemy.definitionKind === 'boss';
  const curve = isBoss ? balance.bosses.essenceCurve : balance.enemies.essenceCurve;
  const scale = evaluateNumericCurve(curve, Math.max(1, enemy.level));
  const eliteMult = !isBoss && enemy.isElite ? balance.enemies.eliteModifiers.essenceMultiplier : 1.0;
  const min = Math.max(0, Math.round(Math.min(def.essenceMin, def.essenceMax) * scale * eliteMult));
  const max = Math.max(min, Math.round(def.essenceMax * scale * eliteMult));
  return { min, max };
}

/**
 * Konwertuje stan przeciwnika do niemutowalnego CombatActorSnapshot używanego przez hooki i zdolności.
 */
export function enemyToActorSnapshot(
  enemy: EnemyInstanceState,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): CombatActorSnapshot {
  const stats = calculateEnemyCombatStats(enemy, registries, balance);
  return {
    entityId: enemy.entityId,
    isHero: false,
    pos: { x: enemy.pos.x, y: enemy.pos.y },
    level: enemy.level,
    maxHp: enemy.maxHp,
    currentHp: enemy.currentHp,
    maxMana: 999,
    currentMana: 999,
    baseStats: stats.effectiveBaseStats,
    derived: stats.derived,
    statuses: enemy.statuses,
  };
}

/**
 * Konwertuje stan bohatera i wyliczone statystyki do CombatActorSnapshot.
 */
export function heroToActorSnapshot(
  hero: HeroState,
  heroPos: GridPos,
  effectiveBaseStats: BaseStats,
  derived: DerivedCombatStats,
): CombatActorSnapshot {
  return {
    entityId: hero.entityId,
    isHero: true,
    pos: { x: heroPos.x, y: heroPos.y },
    level: hero.level,
    maxHp: derived.maxHp,
    currentHp: hero.currentHp,
    maxMana: derived.maxMana,
    currentMana: hero.currentMana,
    baseStats: effectiveBaseStats,
    derived,
    statuses: hero.statuses,
  };
}
