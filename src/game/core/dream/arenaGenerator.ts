import {
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  type ArenaGenBalanceConfig,
  type ArenaNodeType,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { ArenaPresetBlueprint } from '../blueprints/contentPackTypes';
import type { SpawnEnemySpec } from '../combat/enemyFactory';
import {
  createGridMap,
  getNeighbors4,
  getTile,
  inBounds,
  isWalkable,
  manhattanDistance,
  posKey,
  setTile,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
  type TileKind,
} from '../grid';
import type { InteractableDefinition } from '../registry/definitions';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import { InvalidActionError } from '../shared/errors';
import type {
  ArenaInteractableState,
  ArenaNodeId,
  DreamMapNode,
  DreamNodeType,
  EntityInstanceId,
} from '../shared/types';
import {
  buildPatrolWaypoints,
  computeWalkableBfs,
  instantiateArenaFromPreset,
  parseGridKeyToPos,
  type ArenaGenerationResult,
} from './arenaPresets';

export { computeWalkableBfs };
export type { ArenaGenerationResult };

export interface GenerateArenaInput {
  readonly node: DreamMapNode;
  readonly registries: GameRegistries;
  readonly nextEntityId: () => EntityInstanceId;
  readonly nextInteractableId: () => string;
  readonly balance?: GameBalanceConfig;
  readonly presets?: readonly ArenaPresetBlueprint[];
}

export interface GeneratedArenaSpec {
  readonly arenaNodeId: ArenaNodeId;
  readonly grid: GridMap;
  readonly heroStartPos: GridPos;
  readonly exitPortalPos: GridPos;
  readonly enemies: readonly SpawnEnemySpec[];
  readonly interactables: readonly ArenaInteractableState[];
  readonly difficultyLevel: number;
}

function assertArenaNodeType(type: DreamNodeType): ArenaNodeType {
  if (type === 'vendor_camp') {
    throw new InvalidActionError(
      'VENDOR_NODE_NOT_ARENA',
      'Węzeł obozu NPC nie generuje siatki areny.',
    );
  }
  return type;
}

function getArenaDimensions(
  type: ArenaNodeType,
  arenaCfg: ArenaGenBalanceConfig,
): { readonly width: number; readonly height: number } {
  return arenaCfg.dimensionsByNodeType[type];
}

function carveCorridor(
  grid: GridMap,
  from: GridPos,
  to: GridPos,
  rng: SeededRng,
  exitPortalPos: GridPos,
  horizontalBias: number,
): void {
  let x = from.x;
  let y = from.y;
  const setFloorSafe = (px: number, py: number) => {
    if (!inBounds(grid, px, py)) return;
    if (px === 0 || py === 0 || px === grid.width - 1 || py === grid.height - 1) return;
    setTile(grid, px, py, px === exitPortalPos.x && py === exitPortalPos.y ? 'exit_portal' : 'floor');
  };

  setFloorSafe(x, y);
  while (x !== to.x || y !== to.y) {
    const moveHorizontalFirst =
      x !== to.x && (y === to.y || rng.chance(horizontalBias));
    if (moveHorizontalFirst) {
      x += Math.sign(to.x - x);
    } else if (y !== to.y) {
      y += Math.sign(to.y - y);
    }
    setFloorSafe(x, y);
  }
}

function validateInteractablePlacement(
  grid: GridMap,
  heroStartPos: GridPos,
  exitPortalPos: GridPos,
  enemyPositions: readonly GridPos[],
  placedInteractables: readonly { readonly pos: GridPos; readonly blocksMovement: boolean }[],
  candidatePos: GridPos,
  candidateBlocks: boolean,
  tileTable: TerrainTileTable,
): boolean {
  const blocked = new Set<string>();
  for (const prev of placedInteractables) {
    if (prev.blocksMovement) {
      blocked.add(posKey(prev.pos));
    }
  }
  if (candidateBlocks) {
    blocked.add(posKey(candidatePos));
  }

  const postBfs = computeWalkableBfs(grid, heroStartPos, blocked, tileTable);
  if (!postBfs.has(posKey(exitPortalPos))) {
    return false;
  }

  for (const ePos of enemyPositions) {
    if (!postBfs.has(posKey(ePos))) {
      return false;
    }
  }

  const allInteractables = [
    ...placedInteractables,
    { pos: candidatePos, blocksMovement: candidateBlocks },
  ];
  for (const item of allInteractables) {
    if (!item.blocksMovement) {
      if (!postBfs.has(posKey(item.pos))) return false;
    } else {
      const hasAdjacentReachable = getNeighbors4(grid, item.pos).some((n) => postBfs.has(posKey(n)));
      if (!hasAdjacentReachable) return false;
    }
  }

  return true;
}

/**
 * Generuje deterministyczną arenę bojową lub gaj zasobów z gwarancją pełnej spójności BFS i 2-poziomowych osłon.
 * Obsługuje parametryzację balansu (`GameBalanceConfig`) oraz opcjonalne presety (`ArenaPresetBlueprint[]`).
 */
export function generateArena(
  input: GenerateArenaInput,
  balanceOverride?: GameBalanceConfig,
  presetsOverride?: readonly ArenaPresetBlueprint[],
): GeneratedArenaSpec {
  const { node, registries } = input;
  const nodeType = assertArenaNodeType(node.type);
  const balance = balanceOverride ?? input.balance ?? DEFAULT_BALANCE_CONFIG;
  const arenaCfg = balance.arenaGen;
  const tileTable = compileTerrainTable(balance.terrain);
  const presets = presetsOverride ?? input.presets;
  const rng = new SeededRng(node.seed);

  if (presets && presets.length > 0) {
    if (node.presetId) {
      const explicitPreset = presets.find((p) => p.id === node.presetId);
      if (explicitPreset) {
        return instantiateArenaFromPreset(explicitPreset, registries, rng, {
          arenaNodeId: node.id,
          difficultyLevel: node.difficultyLevel,
          nextUid: input.nextInteractableId,
          nextEntityId: input.nextEntityId,
          nextInteractableId: input.nextInteractableId,
          balance,
        });
      }
    }

    const presetChance = arenaCfg.presetSelectionChanceByNodeType[nodeType] ?? 0;
    if (presetChance > 0) {
      const byNodeType = presets.filter((p) => p.nodeType === nodeType);
      const bossPreferred =
        nodeType === 'boss_arena' && node.bossId
          ? byNodeType.filter((p) =>
              p.enemies?.some((e) => e.definitionKind === 'boss' && e.definitionId === node.bossId),
            )
          : [];
      const candidatePresets = bossPreferred.length > 0 ? bossPreferred : byNodeType;
      if (candidatePresets.length > 0 && rng.chance(presetChance)) {
        const chosenPreset = rng.pick(candidatePresets);
        return instantiateArenaFromPreset(chosenPreset, registries, rng, {
          arenaNodeId: node.id,
          difficultyLevel: node.difficultyLevel,
          nextUid: input.nextInteractableId,
          nextEntityId: input.nextEntityId,
          nextInteractableId: input.nextInteractableId,
          balance,
        });
      }
    }
  }

  const { width, height } = getArenaDimensions(nodeType, arenaCfg);
  const grid = createGridMap(width, height, 'floor');

  // 1. Mury graniczne dookoła areny
  for (let x = 0; x < width; x += 1) {
    setTile(grid, x, 0, 'wall');
    setTile(grid, x, height - 1, 'wall');
  }
  for (let y = 0; y < height; y += 1) {
    setTile(grid, 0, y, 'wall');
    setTile(grid, width - 1, y, 'wall');
  }

  const heroStartPos: GridPos = { x: 1, y: Math.floor(height / 2) };
  const exitPortalPos: GridPos = { x: width - 2, y: Math.floor(height / 2) };

  // 2. Wnętrze na bazie wag biomu domeny z limitem zablokowanych pól
  const domainDef = registries.domains.tryGet(node.themeDomainId);
  const rawWeights = domainDef?.biomeTerrainWeights;
  const fallbackWeights = arenaCfg.fallbackBiomeTerrainWeights;
  const rawTerrainEntries: Array<{ readonly item: TileKind; readonly weight: number }> = (
    ['floor', 'brush', 'low_cover', 'wall', 'water', 'hazard'] as const
  ).map((kind) => ({
    item: kind,
    weight: Math.max(0, rawWeights?.[kind] ?? fallbackWeights[kind]),
  }));
  const terrainEntries = rawTerrainEntries.some((e) => e.weight > 0)
    ? rawTerrainEntries
    : [{ item: 'floor' as TileKind, weight: 1 }];

  const interiorCount = (width - 2) * (height - 2);
  const maxBlockedTiles = Math.floor(interiorCount * arenaCfg.maxBlockedTileRatio);
  const maxHazardTiles = Math.floor(interiorCount * arenaCfg.maxHazardTileRatio);
  let placedBlocked = 0;
  let placedHazards = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const p: GridPos = { x, y };
      if (
        manhattanDistance(p, heroStartPos) <= arenaCfg.heroStartSafeRadius ||
        manhattanDistance(p, exitPortalPos) <= arenaCfg.exitPortalSafeRadius
      ) {
        setTile(grid, x, y, 'floor');
        continue;
      }

      let picked = rng.pickWeighted(terrainEntries);
      if (!tileTable[picked].walkable) {
        if (placedBlocked >= maxBlockedTiles) {
          picked = 'floor';
        } else {
          placedBlocked += 1;
        }
      } else if (picked === 'hazard') {
        if (placedHazards >= maxHazardTiles) {
          picked = 'floor';
        } else {
          placedHazards += 1;
        }
      }
      setTile(grid, x, y, picked);
    }
  }
  setTile(grid, exitPortalPos.x, exitPortalPos.y, 'exit_portal');

  // 3. Walidacja i naprawa spójności BFS
  let bfs = computeWalkableBfs(grid, heroStartPos, undefined, tileTable);
  if (!bfs.has(posKey(exitPortalPos))) {
    carveCorridor(
      grid,
      heroStartPos,
      exitPortalPos,
      rng,
      exitPortalPos,
      arenaCfg.corridorHorizontalBias,
    );
    bfs = computeWalkableBfs(grid, heroStartPos, undefined, tileTable);
  }

  if (bfs.size < Math.floor(interiorCount * arenaCfg.minReachableInteriorRatio)) {
    const midY = heroStartPos.y;
    const halfH = Math.max(0, arenaCfg.repairStripHalfHeight);
    for (let x = 1; x < width - 1; x += 1) {
      for (let dy = -halfH; dy <= halfH; dy += 1) {
        const py = midY + dy;
        if (py >= 1 && py < height - 1) {
          setTile(
            grid,
            x,
            py,
            x === exitPortalPos.x && py === exitPortalPos.y ? 'exit_portal' : 'floor',
          );
        }
      }
    }
    bfs = computeWalkableBfs(grid, heroStartPos, undefined, tileTable);
  }

  // Wypełnij odizolowane kieszenie ścianą, aby nie było niedostępnych wysepek przechodnich
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (isWalkable(grid, x, y, tileTable) && !bfs.has(`${x},${y}`)) {
        setTile(grid, x, y, 'wall');
      }
    }
  }

  // 4. Spawn przeciwników / bossa na polach osiągalnych BFS
  const occupiedKeys = new Set<string>([posKey(heroStartPos), posKey(exitPortalPos)]);
  const reachablePositions = [...bfs].map(parseGridKeyToPos);

  const pickSpawnTile = (minHeroDist: number, preferRightSide = false): GridPos | null => {
    const primary = reachablePositions.filter((p) => {
      const k = posKey(p);
      if (occupiedKeys.has(k)) return false;
      if (manhattanDistance(p, heroStartPos) < minHeroDist) return false;
      if (preferRightSide && p.x < Math.floor(width * arenaCfg.bossArena.bossPreferRightSideXRatio)) {
        return false;
      }
      return getTile(grid, p.x, p.y) !== 'hazard';
    });
    if (primary.length > 0) return rng.pick(primary);

    const relaxed = reachablePositions.filter((p) => {
      const k = posKey(p);
      return (
        !occupiedKeys.has(k) &&
        manhattanDistance(p, heroStartPos) >= arenaCfg.minHeroSpawnDistanceFallback
      );
    });
    return relaxed.length > 0 ? rng.pick(relaxed) : null;
  };

  const enemies: SpawnEnemySpec[] = [];

  if (nodeType === 'boss_arena') {
    const bossId = node.bossId ?? registries.bosses.ids()[0];
    if (bossId) {
      const bossPos =
        pickSpawnTile(arenaCfg.bossArena.bossMinHeroDist, true) ??
        pickSpawnTile(arenaCfg.minHeroSpawnDistanceFallback, false);
      if (bossPos) {
        occupiedKeys.add(posKey(bossPos));
        enemies.push({
          entityId: input.nextEntityId(),
          definitionKind: 'boss',
          definitionId: bossId,
          pos: bossPos,
          level: node.difficultyLevel,
          facing: 'W',
        });
      }
    }
    if (node.difficultyLevel >= arenaCfg.bossArena.escortMinDifficulty && registries.enemies.size > 0) {
      const allEn = registries.enemies.getAll();
      for (let i = 0; i < arenaCfg.bossArena.escortCount; i += 1) {
        const escortDef = rng.pickWeighted(
          allEn.map((e) => ({
            item: e,
            weight: e.domainAffinities.includes(node.themeDomainId)
              ? arenaCfg.domainAffinitySpawnWeight
              : arenaCfg.nonAffinitySpawnWeight,
          })),
        );
        const escortPos = pickSpawnTile(arenaCfg.bossArena.escortMinHeroDist, true);
        if (escortPos) {
          occupiedKeys.add(posKey(escortPos));
          const escortAi = registries.aiBehaviors.tryGet(escortDef.aiBehaviorId);
          enemies.push({
            entityId: input.nextEntityId(),
            definitionKind: 'enemy',
            definitionId: escortDef.id,
            pos: escortPos,
            level: Math.max(1, node.difficultyLevel + arenaCfg.bossArena.escortLevelDelta),
            facing: 'W',
            patrolWaypoints:
              escortAi?.usesPatrolWaypoints === true
                ? buildPatrolWaypoints(
                    grid,
                    escortPos,
                    bfs,
                    rng,
                    arenaCfg.patrolDistanceMin,
                    arenaCfg.patrolDistanceMax,
                  )
                : undefined,
          });
        }
      }
    }
  } else if (registries.enemies.size > 0) {
    const allEnemies = registries.enemies.getAll();
    const eligible = allEnemies.filter((e) => e.minDifficulty <= node.difficultyLevel);
    const pool = eligible.length > 0 ? eligible : allEnemies;

    const budgetCfg = arenaCfg.encounterBudgets[nodeType];
    let budget = Math.max(
      budgetCfg.minBudget,
      budgetCfg.baseBudget + node.difficultyLevel * budgetCfg.perDifficulty,
    );

    const maxEnemies = budgetCfg.maxEnemies;
    while (
      enemies.length < maxEnemies &&
      (enemies.length === 0 || budget >= arenaCfg.minEnemyBudgetRemainder)
    ) {
      const affordable = pool.filter((e) => e.threatCost <= budget);
      const pickPool = enemies.length === 0 && affordable.length === 0 ? pool : affordable;
      if (pickPool.length === 0) break;

      const chosen = rng.pickWeighted(
        pickPool.map((e) => ({
          item: e,
          weight:
            e.domainAffinities.includes(node.themeDomainId) ||
            (node.secondaryDomainId ? e.domainAffinities.includes(node.secondaryDomainId) : false)
              ? arenaCfg.domainAffinitySpawnWeight
              : arenaCfg.nonAffinitySpawnWeight,
        })),
      );
      const spawnPos = pickSpawnTile(arenaCfg.minHeroSpawnDistancePrimary, false);
      if (!spawnPos) break;

      occupiedKeys.add(posKey(spawnPos));
      const aiDef = registries.aiBehaviors.tryGet(chosen.aiBehaviorId);
      enemies.push({
        entityId: input.nextEntityId(),
        definitionKind: 'enemy',
        definitionId: chosen.id,
        pos: spawnPos,
        level: node.difficultyLevel,
        facing: 'W',
        patrolWaypoints:
          aiDef?.usesPatrolWaypoints === true
            ? buildPatrolWaypoints(
                grid,
                spawnPos,
                bfs,
                rng,
                arenaCfg.patrolDistanceMin,
                arenaCfg.patrolDistanceMax,
              )
            : undefined,
      });
      budget -= Math.max(1, chosen.threatCost);
    }
  }

  // 5. Spawn obiektów interaktywnych z gwarancją zachowania pełnego BFS dla blokad ruchu
  const interactables: ArenaInteractableState[] = [];
  if (registries.interactables.size > 0) {
    const interRange = arenaCfg.interactableCountRangeByNodeType[nodeType];
    const targetCount = rng.nextInt(interRange.min, interRange.max);

    const allInters = registries.interactables.getAll();
    const weightedInters = allInters.map((inter) => ({
      item: inter,
      weight:
        Math.max(0.1, inter.spawnWeight) *
        (inter.domainAffinities.includes(node.themeDomainId)
          ? arenaCfg.interactableDomainAffinityWeight
          : 1),
    }));

    const candidateSpots = rng.shuffle(
      reachablePositions.filter((p) => {
        if (occupiedKeys.has(posKey(p))) return false;
        if (manhattanDistance(p, heroStartPos) < arenaCfg.interactableMinHeroDist) return false;
        const t = getTile(grid, p.x, p.y);
        return t === 'floor' || t === 'brush';
      }),
    );

    const placedMeta: { readonly pos: GridPos; readonly blocksMovement: boolean }[] = [];
    const enemyPositions = enemies.map((e) => e.pos);

    const pickValidInterForSpot = (
      def: InteractableDefinition,
      spot: GridPos,
    ): boolean =>
      validateInteractablePlacement(
        grid,
        heroStartPos,
        exitPortalPos,
        enemyPositions,
        placedMeta,
        spot,
        def.blocksMovement,
        tileTable,
      );

    let spotIdx = 0;
    let attempts = 0;
    while (
      interactables.length < targetCount &&
      spotIdx < candidateSpots.length &&
      attempts < candidateSpots.length * 2
    ) {
      attempts += 1;
      const spot = candidateSpots[spotIdx];
      spotIdx += 1;
      if (!spot) break;

      let chosenDef = rng.pickWeighted(weightedInters);
      if (!pickValidInterForSpot(chosenDef, spot)) {
        const nonBlocking = allInters.filter((d) => !d.blocksMovement);
        const fallback = nonBlocking.find((d) => pickValidInterForSpot(d, spot));
        if (!fallback) continue;
        chosenDef = fallback;
      }

      occupiedKeys.add(posKey(spot));
      placedMeta.push({ pos: spot, blocksMovement: chosenDef.blocksMovement });
      interactables.push({
        instanceId: input.nextInteractableId(),
        interactableId: chosenDef.id,
        pos: spot,
        usesRemaining: chosenDef.maxUses,
        stateFlags: {},
      });
    }
  }

  return {
    arenaNodeId: node.id,
    grid,
    heroStartPos,
    exitPortalPos,
    enemies,
    interactables,
    difficultyLevel: node.difficultyLevel,
  };
}
