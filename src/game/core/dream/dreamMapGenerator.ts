import {
  DEFAULT_BALANCE_CONFIG,
  type DreamMapBalanceConfig,
} from '../balance/balanceConfig';
import type { GameRegistries } from '../registry/GameRegistries';
import { SeededRng } from '../rng';
import { InvalidActionError } from '../shared/errors';
import type {
  ArenaNodeId,
  BossId,
  DomainId,
  DreamMapNode,
  DreamMapState,
  DreamNodeType,
} from '../shared/types';

export interface GenerateDreamMapInput {
  readonly mapSeed: number;
  readonly dreamDifficultyLevel: number;
  readonly preferredDomainWeights?: Partial<Record<DomainId, number>>;
  readonly totalLayers?: number;
  readonly registries: GameRegistries;
  readonly balance?: DreamMapBalanceConfig;
}

function pickWeightedDomain(
  rng: SeededRng,
  allDomains: readonly DomainId[],
  preferredWeights?: Partial<Record<DomainId, number>>,
): DomainId {
  if (allDomains.length === 0) {
    throw new InvalidActionError('EMPTY_DOMAIN_REGISTRY', 'Brak domen wiedzy w rejestrach gry.');
  }
  const entries = allDomains.map((id) => ({
    item: id,
    weight: Math.max(0.25, preferredWeights?.[id] ?? 1.0),
  }));
  return rng.pickWeighted(entries);
}

function collectPreviewInteractableTags(
  domainId: DomainId,
  registries: GameRegistries,
): string[] {
  const tags: string[] = [];
  for (const inter of registries.interactables.getAll()) {
    if (inter.domainAffinities.includes(domainId) && inter.tags?.[0]) {
      tags.push(inter.tags[0]);
    }
  }
  return [...new Set(tags)];
}

/**
 * Generuje deterministyczną warstwową mapę snu (DAG bez ślepych zaułków, zakończoną Bossem)
 * z opcjonalną parametryzacją balansu `DreamMapBalanceConfig`.
 */
export function generateDreamMap(
  input: GenerateDreamMapInput,
  balanceOverride?: DreamMapBalanceConfig,
): DreamMapState {
  const cfg = balanceOverride ?? input.balance ?? DEFAULT_BALANCE_CONFIG.dreamMap;
  const rng = new SeededRng(input.mapSeed);
  const allDomainIds = registriesOrThrowDomains(input.registries);
  const bossDefs = input.registries.bosses.getAll();
  if (bossDefs.length === 0) {
    throw new InvalidActionError('EMPTY_BOSS_REGISTRY', 'Brak zdefiniowanych bossów w rejestrach gry.');
  }

  const minLayers = Math.max(3, cfg.minLayers);
  const maxLayers = Math.max(minLayers, cfg.maxLayers);
  const stepDivisor = Math.max(1, cfg.difficultyLevelsPerExtraLayer);
  const computedLayers =
    cfg.baseLayers + Math.floor(Math.max(0, input.dreamDifficultyLevel - 1) / stepDivisor);
  const totalLayers = Math.max(
    minLayers,
    Math.min(maxLayers, input.totalLayers ?? Math.min(maxLayers, computedLayers)),
  );

  const primaryBiomeDomainId = pickWeightedDomain(
    rng,
    allDomainIds,
    input.preferredDomainWeights,
  );

  const bossCandidates = bossDefs.map((b) => ({
    item: b.id,
    weight:
      (b.domainAffinities.includes(primaryBiomeDomainId)
        ? cfg.bossMatchingDomainWeight
        : cfg.bossOtherDomainWeight) *
      (b.minDifficulty <= input.dreamDifficultyLevel
        ? cfg.bossAffordableDifficultyWeight
        : cfg.bossHighDifficultyWeight),
  }));
  const targetBossId: BossId = rng.pickWeighted(
    bossCandidates.some((c) => c.weight > 0)
      ? bossCandidates
      : bossDefs.map((b) => ({ item: b.id, weight: 1 })),
  );

  // Planowanie typów węzłów warstwa po warstwie
  const layerTypes: DreamNodeType[][] = [];
  let hasResourceGrove = false;

  for (let layer = 0; layer < totalLayers; layer += 1) {
    if (layer === 0) {
      const types: DreamNodeType[] = ['combat_arena', 'resource_grove'];
      hasResourceGrove = true;
      layerTypes.push(types);
    } else if (layer === totalLayers - 1) {
      layerTypes.push(['boss_arena']);
    } else if (layer === totalLayers - 2) {
      const preBoss: DreamNodeType[] = ['vendor_camp', 'elite_arena'];
      if (rng.chance(0.5)) {
        preBoss.reverse();
      }
      layerTypes.push(preBoss);
    } else {
      const minW = Math.max(1, cfg.midLayerWidthMin);
      const maxW = Math.max(minW, cfg.midLayerWidthMax);
      const count = rng.nextInt(minW, maxW);
      const row: DreamNodeType[] = [];
      for (let slot = 0; slot < count; slot += 1) {
        if (!hasResourceGrove) {
          row.push('resource_grove');
          hasResourceGrove = true;
          continue;
        }
        const pool: Array<{ readonly item: DreamNodeType; readonly weight: number }> = [
          { item: 'combat_arena', weight: Math.max(0, cfg.midLayerNodeWeights.combat_arena) },
          { item: 'resource_grove', weight: Math.max(0, cfg.midLayerNodeWeights.resource_grove) },
        ];
        if (layer >= cfg.eliteMinLayer) {
          pool.push({
            item: 'elite_arena',
            weight: Math.max(0, cfg.midLayerNodeWeights.elite_arena),
          });
        }
        if (layer === Math.floor(totalLayers / 2) && !row.includes('vendor_camp')) {
          pool.push({
            item: 'vendor_camp',
            weight: Math.max(0, cfg.midLayerNodeWeights.vendor_camp),
          });
        }
        const safePool = pool.some((p) => p.weight > 0)
          ? pool
          : [{ item: 'combat_arena' as DreamNodeType, weight: 1 }];
        row.push(rng.pickWeighted(safePool));
      }
      layerTypes.push(row);
    }
  }

  // Budowanie węzłów + łączenie krawędzi DAG między sąsiednimi warstwami
  const layerNodeIds: ArenaNodeId[][] = layerTypes.map((row, layerIdx) =>
    row.map((_, slotIdx) => `node_L${layerIdx}_${slotIdx}` as ArenaNodeId),
  );

  const adjacency = new Map<ArenaNodeId, Set<ArenaNodeId>>();
  for (const row of layerNodeIds) {
    for (const id of row) {
      adjacency.set(id, new Set<ArenaNodeId>());
    }
  }

  for (let layer = 0; layer < totalLayers - 1; layer += 1) {
    const currRow = layerNodeIds[layer] ?? [];
    const nextRow = layerNodeIds[layer + 1] ?? [];
    const m = currRow.length;
    const n = nextRow.length;
    if (m === 0 || n === 0) continue;

    const coveredNext = new Set<number>();

    for (let i = 0; i < m; i += 1) {
      const mapped = Math.min(n - 1, Math.floor((i * n) / m));
      const fromId = currRow[i];
      const toId = nextRow[mapped];
      if (fromId && toId) {
        adjacency.get(fromId)?.add(toId);
        coveredNext.add(mapped);
      }
      if (n > 1 && rng.chance(cfg.extraBranchChance)) {
        const altIdx = mapped + 1 < n ? mapped + 1 : mapped - 1;
        const altId = nextRow[altIdx];
        if (fromId && altId) {
          adjacency.get(fromId)?.add(altId);
          coveredNext.add(altIdx);
        }
      }
    }

    for (let j = 0; j < n; j += 1) {
      if (coveredNext.has(j)) continue;
      const parentIdx = Math.min(m - 1, Math.floor((j * m) / n));
      const parentId = currRow[parentIdx];
      const targetId = nextRow[j];
      if (parentId && targetId) {
        adjacency.get(parentId)?.add(targetId);
      }
    }
  }

  const vendorIds = input.registries.vendors.ids();
  const nodesById: Record<ArenaNodeId, DreamMapNode> = {};

  for (let layer = 0; layer < totalLayers; layer += 1) {
    const rowTypes = layerTypes[layer] ?? [];
    const rowIds = layerNodeIds[layer] ?? [];

    for (let slot = 0; slot < rowTypes.length; slot += 1) {
      const nodeId = rowIds[slot];
      const nodeType = rowTypes[slot];
      if (!nodeId || !nodeType) continue;

      const nodeRng = rng.fork(layer * 100 + slot + 1);
      const otherDomains = allDomainIds.filter((d) => d !== primaryBiomeDomainId);
      const themeDomainId =
        nodeType === 'boss_arena' ||
        otherDomains.length === 0 ||
        nodeRng.chance(cfg.primaryBiomeNodeChance)
          ? primaryBiomeDomainId
          : nodeRng.pick(otherDomains);
      const secondaryDomainId =
        otherDomains.length > 0 && themeDomainId === primaryBiomeDomainId
          ? nodeRng.pick(otherDomains)
          : primaryBiomeDomainId !== themeDomainId
            ? primaryBiomeDomainId
            : undefined;

      const stepSize = Math.max(1, cfg.difficultyCurve.layerStepSize);
      const layerGain = Math.floor(layer / stepSize) * cfg.difficultyCurve.layerGainPerStep;
      const typeOffset = cfg.difficultyCurve.nodeTypeOffset[nodeType] ?? 0;
      const nodeDifficulty = Math.max(1, input.dreamDifficultyLevel + layerGain + typeOffset);

      const nextNodeIds = [...(adjacency.get(nodeId) ?? [])].sort();

      const previewRange = cfg.previewEnemyCountRanges[nodeType];
      const previewEnemyCount =
        previewRange.min === previewRange.max
          ? previewRange.min
          : nodeRng.nextInt(previewRange.min, previewRange.max);

      const previewInteractableTags =
        nodeType === 'vendor_camp'
          ? undefined
          : collectPreviewInteractableTags(themeDomainId, input.registries);

      nodesById[nodeId] = {
        id: nodeId,
        layer,
        slotIndex: slot,
        type: nodeType,
        seed: (nodeRng.nextInt(1, 0x7fffffff) ^ ((layer + 1) * 7919 + slot * 313)) >>> 0,
        difficultyLevel: nodeDifficulty,
        themeDomainId,
        secondaryDomainId,
        vendorIds: nodeType === 'vendor_camp' ? vendorIds : undefined,
        bossId: nodeType === 'boss_arena' ? targetBossId : undefined,
        nextNodeIds,
        status: layer === 0 ? 'available' : 'locked',
        previewEnemyCount,
        previewInteractableTags,
      };
    }
  }

  const startNodeIds = [...(layerNodeIds[0] ?? [])];
  const bossLayer = layerNodeIds[totalLayers - 1];
  const bossNodeId = bossLayer?.[0];
  if (!bossNodeId) {
    throw new InvalidActionError('BOSS_NODE_MISSING', 'Nie udało się utworzyć węzła bossa.');
  }

  return {
    mapSeed: input.mapSeed,
    dreamDifficultyLevel: input.dreamDifficultyLevel,
    primaryBiomeDomainId,
    targetBossId,
    totalLayers,
    nodesById,
    layerNodeIds,
    startNodeIds,
    bossNodeId,
    visitedNodeIds: [],
  };
}

function registriesOrThrowDomains(registries: GameRegistries): readonly DomainId[] {
  const ids = registries.domains.ids();
  if (ids.length === 0) {
    throw new InvalidActionError('EMPTY_DOMAIN_REGISTRY', 'Rejestr domen jest pusty.');
  }
  return ids;
}

/**
 * Zwraca listę węzłów możliwych aktualnie do wybrania przez gracza.
 */
export function getAvailableDreamNodes(map: DreamMapState): DreamMapNode[] {
  const result: DreamMapNode[] = [];
  for (const row of map.layerNodeIds) {
    for (const id of row) {
      const node = map.nodesById[id];
      if (node && node.status === 'available') {
        result.push(node);
      }
    }
  }
  return result;
}

/**
 * Oznacza wybrany węzeł jako aktywny, a alternatywy z tej samej warstwy jako pominięte ('skipped').
 */
export function enterDreamMapNode(map: DreamMapState, nodeId: ArenaNodeId): DreamMapState {
  const target = map.nodesById[nodeId];
  if (!target) {
    throw new InvalidActionError('NODE_NOT_FOUND', `Nieznany węzeł mapy snu: ${nodeId}.`);
  }
  if (target.status !== 'available') {
    throw new InvalidActionError('NODE_NOT_AVAILABLE', `Węzeł "${nodeId}" ma status "${target.status}" i nie może zostać wybrany.`);
  }

  const nextNodesById: Record<ArenaNodeId, DreamMapNode> = { ...map.nodesById };
  const layerIds = map.layerNodeIds[target.layer] ?? [];

  for (const siblingId of layerIds) {
    const sibling = nextNodesById[siblingId];
    if (!sibling) continue;
    if (siblingId === nodeId) {
      nextNodesById[siblingId] = { ...sibling, status: 'active' };
    } else if (sibling.status === 'available') {
      nextNodesById[siblingId] = { ...sibling, status: 'skipped' };
    }
  }

  return {
    ...map,
    nodesById: nextNodesById,
    visitedNodeIds: map.visitedNodeIds.includes(nodeId)
      ? map.visitedNodeIds
      : [...map.visitedNodeIds, nodeId],
  };
}

/**
 * Oznacza aktywny węzeł jako ukończony ('cleared') i odblokowuje jego potomków ('locked' -> 'available').
 */
export function completeDreamMapNode(map: DreamMapState, nodeId: ArenaNodeId): DreamMapState {
  const target = map.nodesById[nodeId];
  if (!target) {
    throw new InvalidActionError('NODE_NOT_FOUND', `Nieznany węzeł mapy snu: ${nodeId}.`);
  }
  if (target.status !== 'active' && target.status !== 'available') {
    throw new InvalidActionError('NODE_NOT_ACTIVE', `Nie można ukończyć węzła "${nodeId}" w stanie "${target.status}".`);
  }

  const nextNodesById: Record<ArenaNodeId, DreamMapNode> = {
    ...map.nodesById,
    [nodeId]: { ...target, status: 'cleared' },
  };

  for (const childId of target.nextNodeIds) {
    const child = nextNodesById[childId];
    if (child && child.status === 'locked') {
      nextNodesById[childId] = { ...child, status: 'available' };
    }
  }

  return {
    ...map,
    nodesById: nextNodesById,
  };
}

/**
 * Zwraca zbiór wszystkich węzłów osiągalnych w DAG z węzłów startowych.
 */
export function collectReachableDreamNodeIds(map: DreamMapState): Set<ArenaNodeId> {
  const visited = new Set<ArenaNodeId>();
  const queue: ArenaNodeId[] = [...map.startNodeIds];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || visited.has(cur)) continue;
    visited.add(cur);
    const node = map.nodesById[cur];
    if (!node) continue;
    for (const nextId of node.nextNodeIds) {
      if (!visited.has(nextId)) {
        queue.push(nextId);
      }
    }
  }
  return visited;
}
