import {
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import type { ArenaPresetBlueprint } from '../blueprints/contentPackTypes';
import {
  getEnemyOrBossDefinition,
  type SpawnEnemySpec,
} from '../combat/enemyFactory';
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
import type { GameRegistries } from '../registry/GameRegistries';
import type { SeededRng } from '../rng';
import type {
  ArenaInteractableState,
  ArenaNodeId,
  BossId,
  EnemyId,
  EntityInstanceId,
} from '../shared/types';

export interface ArenaGenerationResult {
  readonly arenaNodeId: ArenaNodeId;
  readonly grid: GridMap;
  readonly heroStartPos: GridPos;
  readonly exitPortalPos: GridPos;
  readonly enemies: readonly SpawnEnemySpec[];
  readonly interactables: readonly ArenaInteractableState[];
  readonly difficultyLevel: number;
}

export interface InstantiateArenaPresetOptions {
  readonly difficultyLevel: number;
  readonly nextUid: () => string;
  readonly balance?: GameBalanceConfig;
  readonly arenaNodeId?: ArenaNodeId;
  readonly nextEntityId?: () => EntityInstanceId;
  readonly nextInteractableId?: () => string;
}

function clampGridPos(grid: GridMap, pos: GridPos): GridPos {
  return {
    x: Math.max(0, Math.min(grid.width - 1, Math.floor(pos.x))),
    y: Math.max(0, Math.min(grid.height - 1, Math.floor(pos.y))),
  };
}

export function parseGridKeyToPos(key: string): GridPos {
  const [rawX, rawY] = key.split(',');
  return { x: Number(rawX), y: Number(rawY) };
}

/**
 * Przeprowadza przeszukiwanie wszerz (BFS) pól przechodnich z pozycji startowej z pominięciem `blockedKeys`.
 */
export function computeWalkableBfs(
  grid: GridMap,
  start: GridPos,
  blockedKeys?: ReadonlySet<string>,
  tileTable?: TerrainTileTable,
): Set<string> {
  const visited = new Set<string>();
  const startKey = posKey(start);
  if (
    !inBounds(grid, start.x, start.y) ||
    !isWalkable(grid, start.x, start.y, tileTable) ||
    blockedKeys?.has(startKey)
  ) {
    return visited;
  }

  visited.add(startKey);
  const queue: GridPos[] = [{ x: start.x, y: start.y }];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    for (const next of getNeighbors4(grid, cur)) {
      const k = posKey(next);
      if (visited.has(k) || blockedKeys?.has(k)) continue;
      if (!isWalkable(grid, next.x, next.y, tileTable)) continue;
      visited.add(k);
      queue.push(next);
    }
  }

  return visited;
}

/**
 * Wyznacza deterministyczne punkty patrolu w zasięgu BFS wokół pozycji początkowej przeciwnika.
 */
export function buildPatrolWaypoints(
  grid: GridMap,
  origin: GridPos,
  reachableKeys: ReadonlySet<string>,
  rng: SeededRng,
  minDist = 2,
  maxDist = 4,
): GridPos[] {
  const candidates = [...reachableKeys]
    .map(parseGridKeyToPos)
    .filter((p) => {
      const d = manhattanDistance(origin, p);
      return d >= minDist && d <= maxDist && getTile(grid, p.x, p.y) !== 'hazard';
    });
  if (candidates.length === 0) {
    return [{ x: origin.x, y: origin.y }];
  }
  const second = rng.pick(candidates);
  return [{ x: origin.x, y: origin.y }, second];
}

/**
 * Materializuje statyczny blueprint presetu areny (`ArenaPresetBlueprint`)
 * do gotowej specyfikacji startowej areny `ArenaGenerationResult`.
 */
export function instantiateArenaFromPreset(
  preset: ArenaPresetBlueprint,
  registries: GameRegistries,
  rng: SeededRng,
  options: InstantiateArenaPresetOptions,
): ArenaGenerationResult {
  const balance = options.balance ?? DEFAULT_BALANCE_CONFIG;
  const tileTable = compileTerrainTable(balance.terrain);
  const width = Math.max(1, Math.floor(preset.width));
  const height = Math.max(1, Math.floor(preset.height));
  const grid = createGridMap(width, height, 'floor');

  const copyCount = Math.min(grid.tiles.length, preset.tiles.length);
  for (let i = 0; i < copyCount; i += 1) {
    const tile = preset.tiles[i];
    if (tile) {
      grid.tiles[i] = tile as TileKind;
    }
  }

  const heroStartPos = clampGridPos(grid, preset.heroStartPos);
  const exitPortalPos = clampGridPos(grid, preset.exitPortalPos);
  if (!isWalkable(grid, heroStartPos.x, heroStartPos.y, tileTable)) {
    setTile(grid, heroStartPos.x, heroStartPos.y, 'floor');
  }
  if (getTile(grid, exitPortalPos.x, exitPortalPos.y) !== 'exit_portal') {
    setTile(grid, exitPortalPos.x, exitPortalPos.y, 'exit_portal');
  }

  const bfs = computeWalkableBfs(grid, heroStartPos, undefined, tileTable);
  const difficultyLevel = Math.max(1, Math.floor(options.difficultyLevel));
  const allocEntityId = (): EntityInstanceId =>
    options.nextEntityId ? options.nextEntityId() : (options.nextUid() as EntityInstanceId);
  const allocInterId = (): string =>
    options.nextInteractableId ? options.nextInteractableId() : options.nextUid();

  const enemies: SpawnEnemySpec[] = [];
  for (const spec of preset.enemies ?? []) {
    if (!inBounds(grid, spec.pos.x, spec.pos.y)) continue;
    if (!isWalkable(grid, spec.pos.x, spec.pos.y, tileTable)) continue;

    const foundDef =
      spec.definitionKind === 'boss'
        ? registries.bosses.tryGet(spec.definitionId as BossId)
        : registries.enemies.tryGet(spec.definitionId as EnemyId);
    if (!foundDef) continue;

    const def = getEnemyOrBossDefinition(spec.definitionKind, spec.definitionId, registries);
    const aiDef = registries.aiBehaviors.tryGet(def.aiBehaviorId);
    const patrolWaypoints =
      aiDef?.usesPatrolWaypoints === true
        ? buildPatrolWaypoints(
            grid,
            spec.pos,
            bfs,
            rng,
            balance.arenaGen.patrolDistanceMin,
            balance.arenaGen.patrolDistanceMax,
          )
        : undefined;

    enemies.push({
      entityId: allocEntityId(),
      definitionKind: spec.definitionKind,
      definitionId: def.id,
      pos: { x: spec.pos.x, y: spec.pos.y },
      level: difficultyLevel,
      facing: spec.pos.x < heroStartPos.x ? 'E' : 'W',
      ...(patrolWaypoints !== undefined ? { patrolWaypoints } : {}),
    });
  }

  const interactables: ArenaInteractableState[] = [];
  for (const inter of preset.interactables ?? []) {
    if (!inBounds(grid, inter.pos.x, inter.pos.y)) continue;
    const def = registries.interactables.tryGet(inter.interactableId);
    if (!def) continue;

    interactables.push({
      instanceId: allocInterId(),
      interactableId: def.id,
      pos: { x: inter.pos.x, y: inter.pos.y },
      usesRemaining: def.maxUses,
      stateFlags: {},
    });
  }

  return {
    arenaNodeId: options.arenaNodeId ?? (preset.id as ArenaNodeId),
    grid,
    heroStartPos,
    exitPortalPos,
    enemies,
    interactables,
    difficultyLevel,
  };
}
