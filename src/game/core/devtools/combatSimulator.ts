import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import {
  buildArenaCoverView,
  buildCombatBoardView,
} from '../combat/combatHelpers';
import { initArenaCombat, stepArenaCombat } from '../combat/combatEngine';
import {
  calculateEnemyCombatStats,
  createEnemyInstance,
  getScaledEnemyDamageRange,
} from '../combat/enemyFactory';
import { computeHeroReachableMoveMap } from '../combat/movementEconomy';
import { evaluateVisibilityAndCover } from '../coverLos';
import { getTilesInPattern } from '../pathfinding';
import {
  createGridMap,
  manhattanDistance,
  posEquals,
  posKey,
  type GridMap,
  type GridPos,
} from '../grid';
import { validateAbilityUse } from '../hero/abilityRunner';
import {
  getEffectiveWeaponApCost,
  getSwitchWeaponApCost,
  getWeaponDefinitionOrUnarmed,
  getWeaponInSlot,
  isShieldActive,
} from '../hero/equipment';
import { collectHeroHookProviders } from '../hero/modifiers';
import {
  calculateDerivedStats,
  calculateHeroStats,
  xpToNextLevel,
} from '../hero/statCalculator';
import type { GameRegistries } from '../registry/GameRegistries';
import type {
  AbilityDefinition,
  CombatActorSnapshot,
  CombatBoardView,
  WeaponDefinition,
} from '../registry/definitions';
import { SeededRng } from '../rng';
import type {
  AbilityId,
  ArenaNodeId,
  ArenaRuntimeState,
  ArmorId,
  BaseStats,
  BookLevel,
  BossId,
  CombatCommand,
  DomainId,
  EnemyId,
  EnemyInstanceState,
  EntityInstanceId,
  FeatId,
  HeroClassId,
  HeroState,
  ResourceBag,
  ShieldId,
  WeaponId,
  WeaponInstance,
  WeaponSlotIndex,
} from '../shared/types';

export interface SimulationHeroBuildSpec {
  readonly name?: string;
  readonly classId: HeroClassId;
  readonly level?: number;
  readonly domainLevels?: Partial<Record<DomainId, BookLevel>>;
  readonly weaponIds?: readonly WeaponId[];
  readonly armorId?: ArmorId;
  readonly shieldId?: ShieldId;
  readonly featIds?: readonly FeatId[];
  readonly abilityIds?: readonly AbilityId[];
  readonly extraStats?: Partial<BaseStats>;
  readonly weaponEnhancementLevel?: number;
  readonly armorEnhancementLevel?: number;
}

export interface EncounterEnemyPlacement {
  readonly definitionKind: 'enemy' | 'boss';
  readonly definitionId: EnemyId | BossId;
  readonly pos?: GridPos;
  readonly level?: number;
  readonly isElite?: boolean;
}

export type SimulatorBotMode = 'balanced' | 'aggressive' | 'cautious';

export interface SimulateEncounterInput {
  readonly hero?: HeroState;
  readonly heroBuild?: SimulationHeroBuildSpec;
  readonly enemies: readonly EncounterEnemyPlacement[];
  readonly difficultyLevel?: number;
  readonly runs?: number;
  readonly baseSeed?: number;
  readonly maxTurns?: number;
  readonly arenaWidth?: number;
  readonly arenaHeight?: number;
  readonly grid?: GridMap;
  readonly heroStartPos?: GridPos;
  readonly botMode?: SimulatorBotMode;
}

export interface SimulateEncounterResult {
  readonly runs: number;
  readonly wins: number;
  readonly losses: number;
  readonly timeouts: number;
  readonly winRate: number;
  readonly avgTurnsToWin: number;
  readonly avgTurnsAllRuns: number;
  readonly avgDamageDealt: number;
  readonly avgDamageTaken: number;
  readonly avgHeroHpRemainingRatio: number;
  readonly avgFinalHeroHpRatio: number;
  readonly bossPhaseReachedCounts: Readonly<Record<number, number>>;
}

export interface SimulateBossScalingInput {
  readonly bossId: BossId;
  readonly difficultyLevels: readonly number[];
  readonly hero?: HeroState;
  readonly heroBuild?: SimulationHeroBuildSpec;
  readonly heroLevelScalesWithDifficulty?: boolean;
  readonly runsPerLevel?: number;
  readonly baseSeed?: number;
  readonly maxTurns?: number;
  readonly botMode?: SimulatorBotMode;
  readonly arenaWidth?: number;
  readonly arenaHeight?: number;
}

export interface BossScalingCurvePoint {
  readonly difficultyLevel: number;
  readonly heroLevel: number;
  readonly bossHp: number;
  readonly bossDamageMin: number;
  readonly bossDamageMax: number;
  readonly bossArmor: number;
  readonly winRate: number;
  readonly avgTurnsToWin: number;
  readonly avgDamageDealt: number;
  readonly avgDamageTaken: number;
  readonly avgHeroHpRemainingRatio: number;
}

export interface SimulateBossScalingResult {
  readonly bossId: BossId;
  readonly points: readonly BossScalingCurvePoint[];
}

function buildHeroFromSpec(
  spec: SimulationHeroBuildSpec,
  registries: GameRegistries,
  balance: GameBalanceConfig,
): HeroState {
  const heroClass = registries.classes.get(spec.classId);
  const level = Math.max(1, spec.level ?? 1);
  const lvlDelta = level - 1;
  const growthWeights = heroClass.statGrowthWeights;
  const totalWeight =
    Math.max(
      1,
      growthWeights.speed +
        growthWeights.reflex +
        growthWeights.strength +
        growthWeights.agility +
        growthWeights.intelligence,
    );
  const statPointsPerLevel = balance.hero.progression.levelUpStatPoints;
  const bonusPoints = lvlDelta * statPointsPerLevel;

  const extra = spec.extraStats ?? {};
  const scaleStat = (key: keyof BaseStats): number =>
    heroClass.startingStats[key] +
    Math.round((bonusPoints * growthWeights[key]) / totalWeight) +
    (extra[key] ?? 0);

  const baseStats: BaseStats = {
    speed: Math.max(1, scaleStat('speed')),
    reflex: Math.max(1, scaleStat('reflex')),
    strength: Math.max(1, scaleStat('strength')),
    agility: Math.max(1, scaleStat('agility')),
    intelligence: Math.max(1, scaleStat('intelligence')),
  };

  const weaponEnh = spec.weaponEnhancementLevel ?? 0;
  const armorEnh = spec.armorEnhancementLevel ?? 0;
  const weapon0: WeaponInstance | null = spec.weaponIds?.[0]
    ? {
        instanceId: 'inst:item:sim_w0',
        weaponId: spec.weaponIds[0],
        enhancementLevel: weaponEnh,
      }
    : null;
  const weapon1: WeaponInstance | null = spec.weaponIds?.[1]
    ? {
        instanceId: 'inst:item:sim_w1',
        weaponId: spec.weaponIds[1],
        enhancementLevel: weaponEnh,
      }
    : null;

  const abilitySet = new Set<AbilityId>([...heroClass.startingAbilityIds]);
  for (const milestone of heroClass.abilityMilestones) {
    if (level >= milestone.minLevel) {
      abilitySet.add(milestone.abilityId);
    }
  }
  for (const customAb of spec.abilityIds ?? []) {
    abilitySet.add(customAb);
  }

  const domainLevels = spec.domainLevels ?? {};
  for (const [domIdStr, domLvl] of Object.entries(domainLevels)) {
    const domDef = registries.domains.tryGet(domIdStr as DomainId);
    if (!domDef || !domLvl) continue;
    for (const tier of domDef.unlockTiers) {
      if (domLvl >= tier.minLevel) {
        for (const abId of tier.abilityIds ?? []) {
          abilitySet.add(abId);
        }
      }
    }
  }

  const draftHero: HeroState = {
    entityId: 'inst:entity:sim_hero' as EntityInstanceId,
    name: spec.name ?? `Symulant (${heroClass.name})`,
    classId: heroClass.id,
    level,
    xp: 0,
    xpToNextLevel: xpToNextLevel(level, balance.hero),
    baseStats,
    domainLevels,
    currentHp: 100,
    currentMana: 50,
    loadout: {
      weapons: [weapon0, weapon1, null],
      activeWeaponSlot: 0,
      armor: spec.armorId
        ? {
            instanceId: 'inst:item:sim_armor',
            armorId: spec.armorId,
            enhancementLevel: armorEnh,
          }
        : null,
      shield: spec.shieldId
        ? {
            instanceId: 'inst:item:sim_shield',
            shieldId: spec.shieldId,
            enhancementLevel: armorEnh,
          }
        : null,
    },
    featIds: [...(spec.featIds ?? [])],
    abilityIds: [...abilitySet],
    abilityCooldowns: {},
    statuses: [],
  };

  const derived = calculateDerivedStats(draftHero, registries, {}, balance.hero);
  return {
    ...draftHero,
    currentHp: derived.maxHp,
    currentMana: derived.maxMana,
  };
}

function resolveHeroForSimulation(
  input: { readonly hero?: HeroState; readonly heroBuild?: SimulationHeroBuildSpec },
  registries: GameRegistries,
  balance: GameBalanceConfig,
): HeroState {
  if (input.hero) {
    return {
      ...input.hero,
      abilityCooldowns: { ...input.hero.abilityCooldowns },
      statuses: input.hero.statuses.map((s) => ({ ...s })),
    };
  }
  if (input.heroBuild) {
    return buildHeroFromSpec(input.heroBuild, registries, balance);
  }
  const firstClass = registries.classes.getAll()[0];
  if (!firstClass) {
    throw new Error('Brak zarejestrowanych klas bohatera dla combatSimulator.');
  }
  return buildHeroFromSpec({ classId: firstClass.id, level: 1 }, registries, balance);
}

function estimateWeaponExpectedDamage(
  hero: HeroState,
  weaponDef: WeaponDefinition,
  weaponInst: WeaponInstance | null,
  registries: GameRegistries,
  balance: GameBalanceConfig,
): number {
  const stats = calculateHeroStats(hero, registries, {}, balance.hero);
  const avgBase = (weaponDef.baseDamageMin + weaponDef.baseDamageMax) / 2;
  let scalingSum = 0;
  for (const [statKey, weight] of Object.entries(weaponDef.scaling)) {
    if (weight === undefined) continue;
    scalingSum += stats.effectiveBaseStats[statKey as keyof BaseStats] * weight;
  }
  const enhBonus = (weaponInst?.enhancementLevel ?? 0) * weaponDef.enhancementScaling;
  return Math.max(1, avgBase + scalingSum + enhBonus);
}

function buildTelegraphDangerSet(
  arena: ArenaRuntimeState,
  maxTurnsAhead: number,
): Set<string> {
  const keys = new Set<string>();
  for (const t of arena.activeTelegraphs) {
    if (t.triggersOnTurn <= arena.turn + maxTurnsAhead) {
      for (const p of t.tiles) {
        keys.add(posKey(p));
      }
    }
  }
  return keys;
}

function pickBestHeroAbilityCommand(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
  balance: GameBalanceConfig,
  botMode: SimulatorBotMode,
): CombatCommand | null {
  const heroStats = calculateHeroStats(hero, registries, {}, balance.hero);
  const board: CombatBoardView = buildCombatBoardView(arena, hero, registries);
  const coverView = buildArenaCoverView(arena, registries);
  const livingEnemies = arena.enemies.filter((e) => e.currentHp > 0);
  const hpRatio = heroStats.derived.maxHp > 0 ? hero.currentHp / heroStats.derived.maxHp : 1;

  const casterSnap: CombatActorSnapshot = board.hero;
  let bestCommand: { readonly command: CombatCommand; readonly score: number } | null = null;

  for (const abId of hero.abilityIds) {
    const ability: AbilityDefinition | undefined = registries.abilities.tryGet(abId);
    if (!ability) continue;
    if (arena.heroRemainingAp < ability.apCost) continue;
    if (hero.currentMana < ability.manaCost) continue;

    const tags = new Set(ability.tags ?? []);
    const isSelfDefenseOrHeal =
      ability.targeting.kind === 'self' || tags.has('heal') || tags.has('defense');
    const isBuff = tags.has('buff');

    if (isBuff && ability.targeting.kind === 'self') {
      const check = validateAbilityUse(
        {
          caster: casterSnap,
          targetPos: arena.heroPos,
          board,
          remainingAp: arena.heroRemainingAp,
          registries,
          coverView,
        },
        ability,
        hero.abilityIds,
        hero.abilityCooldowns,
      );
      if (check.ok) {
        const buffScore = ability.apCost === 0 ? 120 : 28;
        if (!bestCommand || buffScore > bestCommand.score) {
          bestCommand = {
            command: { type: 'use_ability', abilityId: abId, targetPos: arena.heroPos },
            score: buffScore,
          };
        }
      }
      continue;
    }

    if (isSelfDefenseOrHeal) {
      const targetPos = arena.heroPos;
      const healThreshold = botMode === 'cautious' ? 0.85 : botMode === 'aggressive' ? 0.55 : 0.72;
      if (hpRatio > healThreshold) continue;
      const check = validateAbilityUse(
        {
          caster: casterSnap,
          targetPos,
          board,
          remainingAp: arena.heroRemainingAp,
          registries,
          coverView,
        },
        ability,
        hero.abilityIds,
        hero.abilityCooldowns,
      );
      if (check.ok) {
        const score = (1 - hpRatio) * 100 + (ability.apCost === 0 ? 30 : 15);
        if (!bestCommand || score > bestCommand.score) {
          bestCommand = {
            command: { type: 'use_ability', abilityId: abId, targetPos },
            score,
          };
        }
      }
      continue;
    }

    if (tags.has('mobility')) {
      continue;
    }

    if (ability.targeting.kind === 'aoe_radius' && ability.targeting.maxRange === 0) {
      const nearbyCount = livingEnemies.filter(
        (e) =>
          manhattanDistance(arena.heroPos, e.pos) <=
          (ability.targeting.kind === 'aoe_radius' ? ability.targeting.radius : 1),
      ).length;
      if (nearbyCount === 0) continue;
      const check = validateAbilityUse(
        {
          caster: casterSnap,
          targetPos: arena.heroPos,
          board,
          remainingAp: arena.heroRemainingAp,
          registries,
          coverView,
        },
        ability,
        hero.abilityIds,
        hero.abilityCooldowns,
      );
      if (check.ok) {
        const score = 35 * nearbyCount / Math.max(1, ability.apCost);
        if (!bestCommand || score > bestCommand.score) {
          bestCommand = {
            command: { type: 'use_ability', abilityId: abId, targetPos: arena.heroPos },
            score,
          };
        }
      }
      continue;
    }

    for (const enemy of livingEnemies) {
      if (ability.targeting.kind === 'line') {
        const lineTiles = getTilesInPattern(
          arena.grid,
          arena.heroPos,
          enemy.pos,
          { shape: 'line', length: ability.targeting.range, stopAtWall: ability.targeting.stopAtWall },
          coverView,
        );
        if (!lineTiles.some((p) => posEquals(p, enemy.pos))) continue;
      } else if (ability.targeting.kind === 'cone') {
        const coneTiles = getTilesInPattern(
          arena.grid,
          arena.heroPos,
          enemy.pos,
          { shape: 'cone', length: ability.targeting.range, spread: ability.targeting.spread },
          coverView,
        );
        if (!coneTiles.some((p) => posEquals(p, enemy.pos))) continue;
      }

      const check = validateAbilityUse(
        {
          caster: casterSnap,
          targetPos: enemy.pos,
          board,
          remainingAp: arena.heroRemainingAp,
          registries,
          coverView,
        },
        ability,
        hero.abilityIds,
        hero.abilityCooldowns,
      );
      if (!check.ok) continue;

      const isAoe =
        ability.targeting.kind === 'aoe_radius' ||
        ability.targeting.kind === 'cone' ||
        ability.targeting.kind === 'line';
      const extraTargets = isAoe
        ? livingEnemies.filter((other) => manhattanDistance(other.pos, enemy.pos) <= 1).length - 1
        : 0;
      const killBonus = enemy.currentHp <= 18 ? 14 : 0;
      const score = (34 + extraTargets * 20 + killBonus) / Math.max(0.5, ability.apCost);
      if (!bestCommand || score > bestCommand.score) {
        bestCommand = {
          command: { type: 'use_ability', abilityId: abId, targetPos: enemy.pos },
          score,
        };
      }
    }
  }

  return bestCommand ? bestCommand.command : null;
}

function pickBestHeroWeaponAttackCommand(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
  balance: GameBalanceConfig,
): { readonly command: CombatCommand; readonly expectedScore: number } | null {
  const livingEnemies = arena.enemies.filter((e) => e.currentHp > 0);
  if (livingEnemies.length === 0) return null;

  const activeProviders = collectHeroHookProviders(hero, registries, {
    includeShield: isShieldActive(hero, registries),
  });

  let best: { readonly command: CombatCommand; readonly expectedScore: number } | null = null;
  const slots: readonly WeaponSlotIndex[] = [0, 1];

  for (const slot of slots) {
    const weaponInst = getWeaponInSlot(hero, slot);
    if (slot === 1 && !weaponInst) continue;

    const weaponDef = getWeaponDefinitionOrUnarmed(weaponInst, registries, balance.hero);
    const needSwitch = slot !== hero.loadout.activeWeaponSlot;
    const switchApCost = needSwitch
      ? getSwitchWeaponApCost(
          hero,
          slot,
          arena.weaponSwitchedThisTurn,
          registries,
          activeProviders,
          balance.hero,
        )
      : 0;
    const simulatedHero: HeroState = needSwitch
      ? { ...hero, loadout: { ...hero.loadout, activeWeaponSlot: slot } }
      : hero;
    const attackApCost = getEffectiveWeaponApCost(
      simulatedHero,
      weaponInst,
      weaponDef,
      registries,
      undefined,
    );

    if (arena.heroRemainingAp < switchApCost + attackApCost) continue;
    if (weaponDef.manaCost > 0 && hero.currentMana < weaponDef.manaCost) continue;

    const expectedDmg = estimateWeaponExpectedDamage(
      simulatedHero,
      weaponDef,
      weaponInst,
      registries,
      balance,
    );

    for (const enemy of livingEnemies) {
      const coverView = buildArenaCoverView(
        arena,
        registries,
        new Set([posKey(arena.heroPos), posKey(enemy.pos)]),
      );
      const enemyDerived = calculateEnemyCombatStats(enemy, registries, balance).derived;
      const vis = evaluateVisibilityAndCover(
        coverView,
        arena.heroPos,
        enemy.pos,
        {
          minRange: weaponDef.minRange,
          maxRange: weaponDef.maxRange,
          requiresLineOfSight: weaponDef.requiresLineOfSight,
          baseAccuracy: weaponDef.baseAccuracy ?? 0.95,
          defenderEvasion: enemyDerived.evasionChance,
          optimalRange: weaponDef.optimalRange,
          rangeFalloffPerTile: weaponDef.rangeFalloffPerTile ?? 0.05,
          ignoresHalfCover: weaponDef.ignoresHalfCover ?? false,
          ignoresUnitCover: weaponDef.ignoresUnitCover ?? false,
          bypassCoverCheck: weaponDef.bypassCoverCheck ?? false,
        },
        balance.combat,
      );
      if (!vis.canShoot) continue;

      const apTotal = Math.max(1, switchApCost + attackApCost);
      const killBonus = expectedDmg * vis.computedHitChance >= enemy.currentHp ? 15 : 0;
      const bossPriority = enemy.definitionKind === 'boss' ? 4 : 0;
      const score =
        (expectedDmg * vis.computedHitChance) / apTotal +
        killBonus +
        bossPriority -
        enemy.currentHp * 0.01;

      if (!best || score > best.expectedScore) {
        best = {
          command: { type: 'attack_weapon', slot, targetPos: enemy.pos },
          expectedScore: score,
        };
      }
    }
  }

  return best;
}

function chooseHeroBotCommand(
  arena: ArenaRuntimeState,
  hero: HeroState,
  registries: GameRegistries,
  balance: GameBalanceConfig,
  botMode: SimulatorBotMode,
): CombatCommand {
  const livingEnemies = arena.enemies
    .filter((e) => e.currentHp > 0)
    .sort((a, b) => a.currentHp - b.currentHp || a.entityId.localeCompare(b.entityId));

  if (livingEnemies.length === 0) {
    return { type: 'end_turn' };
  }

  const urgentDanger = buildTelegraphDangerSet(arena, 1);
  const allDanger = buildTelegraphDangerSet(arena, 2);
  const reachable = computeHeroReachableMoveMap(arena, hero, registries);

  // 1. Wyjście z aktywnego telegrafu detonującego w nadchodzącej turze
  if (urgentDanger.has(posKey(arena.heroPos)) && reachable.size > 0) {
    let bestEscape: { readonly pos: GridPos; readonly score: number } | null = null;
    const primaryTarget = livingEnemies[0]!;
    for (const tile of reachable.values()) {
      const key = posKey(tile.node.pos);
      if (urgentDanger.has(key)) continue;
      const safeFromAll = allDanger.has(key) ? -8 : 0;
      const distPenalty = manhattanDistance(tile.node.pos, primaryTarget.pos) * 0.4;
      const apPenalty = tile.apCost * 10;
      const score = safeFromAll - apPenalty - distPenalty;
      if (!bestEscape || score > bestEscape.score) {
        bestEscape = { pos: tile.node.pos, score };
      }
    }
    if (bestEscape) {
      return { type: 'move', targetPos: bestEscape.pos };
    }
  }

  // 2. Zdolności (0 AP buffy, leczenie gdy potrzebne, silne skille ofensywne)
  const abilityCmd = pickBestHeroAbilityCommand(arena, hero, registries, balance, botMode);
  const attackChoice = pickBestHeroWeaponAttackCommand(arena, hero, registries, balance);

  if (abilityCmd) {
    if (!attackChoice || arena.heroRemainingAp >= 2 || botMode !== 'aggressive') {
      return abilityCmd;
    }
  }

  // 3. Bezpośredni atak najlepszą dostępną bronią (z opcjonalnym 0-AP/1-AP switchem)
  if (attackChoice) {
    return attackChoice.command;
  }

  // 4. Ruch w stronę zasięgu broni lub na bezpieczne pole ostrzału
  if (reachable.size > 0) {
    const activeWeapon = getWeaponInSlot(hero, hero.loadout.activeWeaponSlot) ?? getWeaponInSlot(hero, 1);
    const activeDef = getWeaponDefinitionOrUnarmed(activeWeapon, registries, balance.hero);
    const desiredRange = Math.max(1, activeDef.optimalRange ?? activeDef.maxRange);
    const primaryEnemy = livingEnemies[0]!;
    const currentDist = manhattanDistance(arena.heroPos, primaryEnemy.pos);

    let bestMove: { readonly pos: GridPos; readonly score: number } | null = null;
    for (const tile of reachable.values()) {
      const pos = tile.node.pos;
      const key = posKey(pos);
      if (urgentDanger.has(key)) continue;

      const coverView = buildArenaCoverView(
        arena,
        registries,
        new Set([key, posKey(primaryEnemy.pos)]),
      );
      const vis = evaluateVisibilityAndCover(
        coverView,
        pos,
        primaryEnemy.pos,
        {
          minRange: activeDef.minRange,
          maxRange: activeDef.maxRange,
          requiresLineOfSight: activeDef.requiresLineOfSight,
          baseAccuracy: activeDef.baseAccuracy ?? 0.95,
          optimalRange: activeDef.optimalRange,
          rangeFalloffPerTile: activeDef.rangeFalloffPerTile ?? 0.05,
          ignoresHalfCover: activeDef.ignoresHalfCover ?? false,
          ignoresUnitCover: activeDef.ignoresUnitCover ?? false,
          bypassCoverCheck: activeDef.bypassCoverCheck ?? false,
        },
        balance.combat,
      );

      const remainApAfter = arena.heroRemainingAp - tile.apCost;
      const canAttackAfterMove = vis.canShoot && remainApAfter >= activeDef.apCost;
      const dist = manhattanDistance(pos, primaryEnemy.pos);
      const distProgress = (currentDist - dist) * 3;
      const idealPenalty = canAttackAfterMove ? Math.abs(dist - desiredRange) * 0.5 : 0;
      const telegraphPenalty = allDanger.has(key) ? -12 : 0;
      const score =
        (canAttackAfterMove ? 60 : 0) +
        (vis.canShoot ? 20 : 0) +
        distProgress -
        idealPenalty -
        tile.apCost * 6 +
        telegraphPenalty;

      if (!bestMove || score > bestMove.score) {
        bestMove = { pos, score };
      }
    }

    if (bestMove && (bestMove.score > 1 || currentDist > activeDef.maxRange)) {
      return { type: 'move', targetPos: bestMove.pos };
    }
  }

  // 5. Obrona (cautious lub końcówka AP przy bliskim wrogu)
  if (
    arena.heroRemainingAp >= 1 &&
    !arena.heroDefending &&
    (botMode === 'cautious' ||
      livingEnemies.some((e) => manhattanDistance(e.pos, arena.heroPos) <= 2))
  ) {
    return { type: 'defend' };
  }

  return { type: 'end_turn' };
}

function buildEnemySpawnsForSim(
  input: SimulateEncounterInput,
  grid: GridMap,
  heroStartPos: GridPos,
): {
  entityId: EntityInstanceId;
  definitionKind: 'enemy' | 'boss';
  definitionId: EnemyId | BossId;
  pos: GridPos;
  level: number;
  isElite?: boolean;
}[] {
  const defaultX = Math.max(0, Math.min(grid.width - 2, heroStartPos.x + 5));
  const centerY = Math.floor(grid.height / 2);

  return input.enemies.map((e, idx) => {
    const offsetY = idx === 0 ? 0 : idx % 2 === 1 ? Math.ceil(idx / 2) : -Math.ceil(idx / 2);
    const defaultPos: GridPos = {
      x: defaultX,
      y: Math.max(0, Math.min(grid.height - 1, centerY + offsetY)),
    };
    return {
      entityId: `inst:entity:sim_e_${idx + 1}` as EntityInstanceId,
      definitionKind: e.definitionKind,
      definitionId: e.definitionId,
      pos: e.pos ?? defaultPos,
      level: e.level ?? input.difficultyLevel ?? 1,
      ...(e.isElite !== undefined ? { isElite: e.isElite } : {}),
    };
  });
}

function simulateSingleEncounterRun(
  input: SimulateEncounterInput,
  baseHero: HeroState,
  registries: GameRegistries,
  balance: GameBalanceConfig,
  seed: number,
): {
  readonly outcome: 'win' | 'loss' | 'timeout';
  readonly turns: number;
  readonly damageDealt: number;
  readonly damageTaken: number;
  readonly heroHpRemainingRatio: number;
  readonly phasesReached: ReadonlySet<number>;
} {
  const width = Math.max(6, input.arenaWidth ?? 11);
  const height = Math.max(5, input.arenaHeight ?? 9);
  const grid = input.grid ?? createGridMap(width, height, 'floor');
  const heroStartPos = input.heroStartPos ?? { x: 2, y: Math.floor(grid.height / 2) };
  const difficultyLevel = input.difficultyLevel ?? 1;
  const maxTurns = Math.max(1, input.maxTurns ?? 40);
  const botMode = input.botMode ?? 'balanced';

  const rng = new SeededRng(seed);
  let seq = 1;
  const nextEntityId = () => `inst:entity:sim_${seq++}` as EntityInstanceId;
  const nextUid = () => `uid_sim_${seq++}`;
  const nextTelemetrySeq = () => seq++;

  const spawns = buildEnemySpawnsForSim(input, grid, heroStartPos);
  const initRes = initArenaCombat({
    arenaNodeId: 'arena:combat_simulator' as ArenaNodeId,
    grid,
    hero: baseHero,
    heroStartPos,
    enemies: spawns,
    interactables: [],
    exitPortalPos: { x: grid.width - 1, y: Math.floor(grid.height / 2) },
    registries,
    rng,
    difficultyLevel,
    nextEntityId,
    nextUid,
    nextTelemetrySeq,
    balance,
  });

  let arena = initRes.arena;
  let hero = initRes.hero;
  let resources: ResourceBag = { items: {}, dreamEssence: 0 };
  let damageDealt = 0;
  let damageTaken = 0;
  const phasesReached = new Set<number>();

  let safetySteps = 0;
  const maxTotalSteps = maxTurns * 16;

  while (
    arena.activePhase !== 'arena_cleared' &&
    arena.activePhase !== 'hero_defeated' &&
    arena.turn <= maxTurns &&
    safetySteps < maxTotalSteps
  ) {
    safetySteps += 1;
    if (arena.activePhase !== 'player_turn') break;

    const command = chooseHeroBotCommand(arena, hero, registries, balance, botMode);
    const stepRes = stepArenaCombat({
      arena,
      hero,
      resources,
      command,
      registries,
      rng,
      nextEntityId,
      nextUid,
      nextTelemetrySeq,
      difficultyLevel,
      balance,
    });

    arena = stepRes.arena;
    hero = stepRes.hero;
    resources = stepRes.resources;

    for (const evt of stepRes.events) {
      if (evt.type === 'AttackResolved' && evt.hit) {
        if (evt.attackerId === hero.entityId) {
          damageDealt += evt.damage;
        } else if (evt.targetId === hero.entityId) {
          damageTaken += evt.damage;
        }
      } else if (evt.type === 'DamageDealt' && !evt.fromAttackResolved) {
        if (evt.targetId === hero.entityId) {
          damageTaken += evt.amount;
        } else {
          damageDealt += evt.amount;
        }
      } else if (evt.type === 'BossPhaseChanged') {
        phasesReached.add(evt.phaseIndex);
      }
    }
  }

  const maxHp = Math.max(1, calculateHeroStats(hero, registries, {}, balance.hero).derived.maxHp);
  const heroHpRemainingRatio = Math.max(0, Math.min(1, hero.currentHp / maxHp));
  const outcome: 'win' | 'loss' | 'timeout' =
    arena.activePhase === 'arena_cleared'
      ? 'win'
      : arena.activePhase === 'hero_defeated' || hero.currentHp <= 0
        ? 'loss'
        : 'timeout';

  return {
    outcome,
    turns: arena.turn,
    damageDealt,
    damageTaken,
    heroHpRemainingRatio,
    phasesReached,
  };
}

/**
 * Uruchamia deterministyczną serię symulacji taktycznej walki headless (TTK, win rate, średnie obrażenia i fazy bossów).
 */
export function simulateEncounter(
  input: SimulateEncounterInput,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): SimulateEncounterResult {
  const runs = Math.max(1, Math.floor(input.runs ?? 10));
  const baseSeed = input.baseSeed ?? 1000;
  const baseHero = resolveHeroForSimulation(input, registries, balance);

  let wins = 0;
  let losses = 0;
  let timeouts = 0;
  let totalTurnsAll = 0;
  let totalTurnsWin = 0;
  let totalDamageDealt = 0;
  let totalDamageTaken = 0;
  let totalHpRatioWin = 0;
  let totalHpRatioAll = 0;
  const bossPhaseReachedCounts: Record<number, number> = {};

  for (let i = 0; i < runs; i += 1) {
    const run = simulateSingleEncounterRun(input, baseHero, registries, balance, baseSeed + i * 97);
    totalTurnsAll += run.turns;
    totalDamageDealt += run.damageDealt;
    totalDamageTaken += run.damageTaken;
    totalHpRatioAll += run.heroHpRemainingRatio;

    if (run.outcome === 'win') {
      wins += 1;
      totalTurnsWin += run.turns;
      totalHpRatioWin += run.heroHpRemainingRatio;
    } else if (run.outcome === 'loss') {
      losses += 1;
    } else {
      timeouts += 1;
    }

    for (const phaseIdx of run.phasesReached) {
      bossPhaseReachedCounts[phaseIdx] = (bossPhaseReachedCounts[phaseIdx] ?? 0) + 1;
    }
  }

  return {
    runs,
    wins,
    losses,
    timeouts,
    winRate: wins / runs,
    avgTurnsToWin: wins > 0 ? totalTurnsWin / wins : 0,
    avgTurnsAllRuns: totalTurnsAll / runs,
    avgDamageDealt: totalDamageDealt / runs,
    avgDamageTaken: totalDamageTaken / runs,
    avgHeroHpRemainingRatio: wins > 0 ? totalHpRatioWin / wins : 0,
    avgFinalHeroHpRatio: totalHpRatioAll / runs,
    bossPhaseReachedCounts,
  };
}

/**
 * Symuluje krzywą trudności i TTK bossa w funkcji poziomu trudności (`difficultyLevels`).
 */
export function simulateBossScalingCurve(
  input: SimulateBossScalingInput,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): SimulateBossScalingResult {
  const runsPerLevel = Math.max(1, Math.floor(input.runsPerLevel ?? 6));
  const baseSeed = input.baseSeed ?? 5000;
  const bossDef = registries.bosses.get(input.bossId);
  const points: BossScalingCurvePoint[] = [];

  for (let idx = 0; idx < input.difficultyLevels.length; idx += 1) {
    const difficultyLevel = input.difficultyLevels[idx]!;
    let levelHero = input.hero;
    let levelHeroBuild = input.heroBuild;

    if (!levelHero && levelHeroBuild && input.heroLevelScalesWithDifficulty) {
      const scaledHeroLevel = Math.max(1, (levelHeroBuild.level ?? 1) + (difficultyLevel - 1));
      levelHeroBuild = {
        ...levelHeroBuild,
        level: scaledHeroLevel,
        weaponEnhancementLevel:
          levelHeroBuild.weaponEnhancementLevel ?? Math.max(0, difficultyLevel - 1),
        armorEnhancementLevel:
          levelHeroBuild.armorEnhancementLevel ?? Math.max(0, difficultyLevel - 1),
      };
    } else if (!levelHero && !levelHeroBuild) {
      const firstClass = registries.classes.getAll()[0];
      if (!firstClass) {
        throw new Error('Brak klas bohatera dla simulateBossScalingCurve.');
      }
      levelHeroBuild = {
        classId: firstClass.id,
        level: input.heroLevelScalesWithDifficulty ? Math.max(1, difficultyLevel) : 1,
      };
    }

    const previewHero = resolveHeroForSimulation(
      { hero: levelHero, heroBuild: levelHeroBuild },
      registries,
      balance,
    );

    const previewBossInst: EnemyInstanceState = createEnemyInstance(
      {
        entityId: 'inst:entity:sim_boss_preview' as EntityInstanceId,
        definitionKind: 'boss',
        definitionId: input.bossId,
        pos: { x: 7, y: 4 },
        level: difficultyLevel,
      },
      registries,
      difficultyLevel,
      balance,
    );
    const bossStats = calculateEnemyCombatStats(previewBossInst, registries, balance);
    const dmgRange = getScaledEnemyDamageRange(bossDef, previewBossInst, 1, balance);

    const sim = simulateEncounter(
      {
        hero: levelHero,
        heroBuild: levelHeroBuild,
        enemies: [
          {
            definitionKind: 'boss',
            definitionId: input.bossId,
            level: difficultyLevel,
          },
        ],
        difficultyLevel,
        runs: runsPerLevel,
        baseSeed: baseSeed + idx * 1000,
        maxTurns: input.maxTurns ?? 45,
        botMode: input.botMode ?? 'balanced',
        arenaWidth: input.arenaWidth,
        arenaHeight: input.arenaHeight,
      },
      registries,
      balance,
    );

    points.push({
      difficultyLevel,
      heroLevel: previewHero.level,
      bossHp: previewBossInst.maxHp,
      bossDamageMin: dmgRange.min,
      bossDamageMax: dmgRange.max,
      bossArmor: bossStats.derived.armorRating,
      winRate: sim.winRate,
      avgTurnsToWin: sim.avgTurnsToWin,
      avgDamageDealt: sim.avgDamageDealt,
      avgDamageTaken: sim.avgDamageTaken,
      avgHeroHpRemainingRatio: sim.avgHeroHpRemainingRatio,
    });
  }

  return {
    bossId: input.bossId,
    points,
  };
}
