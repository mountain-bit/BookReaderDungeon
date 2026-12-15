import {
  DEFAULT_BALANCE_CONFIG,
  type DreamMapBalanceConfig,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import {
  compileContentPack,
  mergeBalanceConfig,
} from '../../../game/core/blueprints/compiler';
import { createEmptyContentPack } from '../../../game/core/blueprints/contentPackTypes';
import {
  collectReachableDreamNodeIds,
  generateDreamMap,
} from '../../../game/core/dream/dreamMapGenerator';
import type { GameRegistries } from '../../../game/core/registry/GameRegistries';
import type {
  ArenaNodeId,
  DomainId,
  DreamMapNode,
  DreamMapState,
  DreamNodeType,
} from '../../../game/core/shared/types';
import { toCoreContentPack, type GameBalanceConfig } from '../../api/types';
import {
  badge,
  btn,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { BalanceEditorSection, StudioContext } from '../../studio/moduleRegistry';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ALL_DREAM_NODE_TYPES: readonly DreamNodeType[] = [
  'combat_arena',
  'resource_grove',
  'elite_arena',
  'vendor_camp',
  'boss_arena',
];

const MID_LAYER_NODE_TYPES: readonly Exclude<DreamNodeType, 'boss_arena'>[] = [
  'combat_arena',
  'resource_grove',
  'elite_arena',
  'vendor_camp',
];

const NODE_TYPE_META: Readonly<
  Record<
    DreamNodeType,
    { readonly label: string; readonly shortLabel: string; readonly fill: string; readonly stroke: string }
  >
> = {
  combat_arena: {
    label: 'Arena walki',
    shortLabel: 'Walka',
    fill: 'rgba(248, 113, 113, 0.2)',
    stroke: '#f87171',
  },
  resource_grove: {
    label: 'Gaj zasobów',
    shortLabel: 'Gaj',
    fill: 'rgba(52, 211, 153, 0.2)',
    stroke: '#34d399',
  },
  elite_arena: {
    label: 'Elitarna arena',
    shortLabel: 'Elita',
    fill: 'rgba(251, 191, 36, 0.22)',
    stroke: '#fbbf24',
  },
  vendor_camp: {
    label: 'Obóz handlarzy',
    shortLabel: 'Obóz',
    fill: 'rgba(56, 189, 248, 0.22)',
    stroke: '#38bdf8',
  },
  boss_arena: {
    label: 'Arena bossa',
    shortLabel: 'BOSS',
    fill: 'rgba(167, 139, 250, 0.26)',
    stroke: '#a78bfa',
  },
};

interface DreamMapPreviewState {
  mapSeed: number;
  difficulty: number;
  preferredDomainId: string;
  selectedNodeId: ArenaNodeId | null;
}

const mapPreviewState: DreamMapPreviewState = {
  mapSeed: 90125,
  difficulty: 2,
  preferredDomainId: '',
  selectedNodeId: null,
};

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function normalizeDreamMapConfig(raw: unknown): DreamMapBalanceConfig {
  const def = DEFAULT_BALANCE_CONFIG.dreamMap;
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<DreamMapBalanceConfig>;

  return {
    ...def,
    ...obj,
    midLayerNodeWeights: {
      ...def.midLayerNodeWeights,
      ...(obj.midLayerNodeWeights ?? {}),
    },
    difficultyCurve: {
      ...def.difficultyCurve,
      ...(obj.difficultyCurve ?? {}),
      nodeTypeOffset: {
        ...def.difficultyCurve.nodeTypeOffset,
        ...(obj.difficultyCurve?.nodeTypeOffset ?? {}),
      },
    },
    previewEnemyCountRanges: {
      ...def.previewEnemyCountRanges,
      ...(obj.previewEnemyCountRanges ?? {}),
    },
  };
}

function buildPreviewRegistries(
  ctx: StudioContext,
  mergedBalance: CoreGameBalanceConfig,
): { readonly registries: GameRegistries; readonly usedFallback: boolean } {
  const corePack = toCoreContentPack(ctx.store.getState().draftPack);
  const compiled = compileContentPack(corePack, { balance: mergedBalance });
  if (compiled.registries.domains.size > 0 && compiled.registries.bosses.size > 0) {
    return { registries: compiled.registries, usedFallback: false };
  }

  const basePack = createEmptyContentPack();
  const fallbackDomains =
    corePack.domains.length > 0
      ? corePack.domains
      : [
          {
            id: 'domain:preview_arcana' as DomainId,
            name: 'Arkana (Podgląd)',
            description: 'Tymczasowa domena podglądu DAG.',
            colorHex: '#38bdf8',
            iconKey: 'icon_arcana',
            statWeights: { intelligence: 1 },
            preferredClassTags: [],
            preferredWeaponTags: [],
            preferredArmorTags: [],
            preferredShieldTags: [],
            preferredFeatTags: [],
            unlockTiers: [],
            actionCategoryWeights: {},
            preferredSourceTags: [],
            titleTemplate: {
              domainGenitive: 'Arkanów',
              motifsGenitive: ['Run'],
              motifsLocative: ['Runach'],
              secondarySuffixes: [''],
            },
          },
        ];

  const fallbackAi =
    corePack.aiBehaviors.length > 0
      ? corePack.aiBehaviors
      : [
          {
            id: 'ai:preview_boss' as const,
            name: 'Preview AI',
            description: 'Tymczasowe AI podglądu.',
            defaultParams: {},
            steps: [{ action: 'wait' as const }],
          },
        ];

  const fallbackBosses =
    corePack.bosses.length > 0
      ? corePack.bosses
      : [
          {
            id: 'boss:preview_guardian' as const,
            name: 'Strażnik Podglądu',
            description: 'Tymczasowy boss podglądu DAG.',
            textureKey: 'boss_preview',
            weaponLabel: 'Promień',
            baseStats: { speed: 4, reflex: 4, strength: 6, agility: 4, intelligence: 6 },
            baseHp: 80,
            baseArmor: 2,
            baseEvasion: 0.05,
            attackCategory: 'magic' as const,
            damageType: 'arcane' as const,
            attackRange: 3,
            requiresLos: true,
            damageMin: 8,
            damageMax: 12,
            aiBehaviorId: fallbackAi[0]!.id,
            abilityIds: [],
            xpReward: 100,
            scoreValue: 100,
            domainAffinities: [fallbackDomains[0]!.id],
            domainAffinity: { [fallbackDomains[0]!.id]: 1 },
            threatCost: 10,
            minDifficulty: 1,
            lootTable: [],
            essenceMin: 10,
            essenceMax: 20,
            phases: [],
            clearsMinionsOnDeath: true,
            guaranteedDomainPoints: {},
            guaranteedLoot: [],
            bossScoreValue: 100,
          },
        ];

  const fallbackPack = {
    ...basePack,
    ...corePack,
    domains: fallbackDomains,
    aiBehaviors: fallbackAi,
    bosses: fallbackBosses,
  };
  return {
    registries: compileContentPack(fallbackPack, { balance: mergedBalance }).registries,
    usedFallback: true,
  };
}

function renderDreamMapSvg(
  svgHost: HTMLElement,
  detailsHost: HTMLElement,
  map: DreamMapState,
  registries: GameRegistries,
): void {
  clearChildren(svgHost);
  svgHost.className = 'dev-svg-chart-wrap';

  const layerCount = Math.max(1, map.totalLayers);
  const maxRows = Math.max(1, ...map.layerNodeIds.map((row) => row.length));

  const nodeW = 114;
  const nodeH = 62;
  const colGap = 42;
  const rowGap = 22;
  const padX = 24;
  const padY = 34;

  const width = Math.max(680, padX * 2 + layerCount * nodeW + Math.max(0, layerCount - 1) * colGap);
  const height = Math.max(290, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);

  const positions = new Map<ArenaNodeId, { readonly x: number; readonly y: number }>();
  for (let layer = 0; layer < map.layerNodeIds.length; layer += 1) {
    const row = map.layerNodeIds[layer] ?? [];
    const totalColH = row.length * nodeH + Math.max(0, row.length - 1) * rowGap;
    const startY = (height - totalColH) / 2;
    const x = padX + layer * (nodeW + colGap);

    row.forEach((nodeId, slotIdx) => {
      positions.set(nodeId, {
        x,
        y: startY + slotIdx * (nodeH + rowGap),
      });
    });
  }

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'dev-svg-chart',
  });

  // Nagłówki warstw
  for (let layer = 0; layer < layerCount; layer += 1) {
    const x = padX + layer * (nodeW + colGap) + nodeW / 2;
    const lbl = svgEl('text', {
      x,
      y: 18,
      'text-anchor': 'middle',
      fill: '#94a3b8',
      'font-size': 11,
      'font-weight': 700,
    });
    lbl.textContent = layer === layerCount - 1 ? `W${layer + 1} (Boss)` : `Warstwa ${layer + 1}`;
    svg.appendChild(lbl);
  }

  // Jeśli brak zaznaczonego węzła lub nie istnieje w nowej mapie, wybierz startowy
  if (!mapPreviewState.selectedNodeId || !map.nodesById[mapPreviewState.selectedNodeId]) {
    mapPreviewState.selectedNodeId = map.startNodeIds[0] ?? map.bossNodeId;
  }

  const activeId = mapPreviewState.selectedNodeId;

  const renderNodeDetails = (node: DreamMapNode | undefined) => {
    clearChildren(detailsHost);
    if (!node) return;
    const domDef = registries.domains.tryGet(node.themeDomainId);
    const secDomDef = node.secondaryDomainId ? registries.domains.tryGet(node.secondaryDomainId) : undefined;
    const meta = NODE_TYPE_META[node.type];
    detailsHost.appendChild(
      el(
        'div',
        { className: 'dev-card' },
        el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            badge(meta.label, 'accent'),
            el('strong', { text: node.id, style: { fontFamily: 'var(--dev-font-mono)' } }),
          ),
          el(
            'div',
            { className: 'dev-row' },
            badge(`Warstwa ${node.layer + 1}`, 'default'),
            badge(`Trudność: ${node.difficultyLevel}`, 'warn'),
            badge(`Seed: ${node.seed}`, 'default'),
          ),
        ),
        el(
          'div',
          { className: 'dev-row' },
          badge(`Domena: ${domDef?.name ?? node.themeDomainId}`, 'ok'),
          secDomDef ? badge(`Poboczna: ${secDomDef.name}`, 'default') : null,
          node.bossId ? badge(`Boss: ${registries.bosses.tryGet(node.bossId)?.name ?? node.bossId}`, 'error') : null,
          node.previewEnemyCount !== undefined ? badge(`Wrogowie (podgląd): ${node.previewEnemyCount}`, 'default') : null,
          node.nextNodeIds.length > 0
            ? badge(`Połączenia → ${node.nextNodeIds.join(', ')}`, 'default')
            : badge('Węzeł końcowy (Boss)', 'accent'),
        ),
      ),
    );
  };

  // Krawędzie DAG (Krzywe Beziera)
  const edgesGroup = svgEl('g');
  for (const node of Object.values(map.nodesById)) {
    const fromPos = positions.get(node.id);
    if (!fromPos) continue;
    const x1 = fromPos.x + nodeW;
    const y1 = fromPos.y + nodeH / 2;

    for (const nextId of node.nextNodeIds) {
      const toPos = positions.get(nextId);
      if (!toPos) continue;
      const x2 = toPos.x;
      const y2 = toPos.y + nodeH / 2;
      const cxOffset = (x2 - x1) * 0.5;
      const isHighlighted = activeId === node.id || activeId === nextId;

      const path = svgEl('path', {
        d: `M ${x1} ${y1} C ${x1 + cxOffset} ${y1}, ${x2 - cxOffset} ${y2}, ${x2} ${y2}`,
        fill: 'none',
        stroke: isHighlighted ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)',
        'stroke-width': isHighlighted ? 2.6 : 1.5,
      });
      edgesGroup.appendChild(path);
    }
  }
  svg.appendChild(edgesGroup);

  // Węzły DAG
  for (const node of Object.values(map.nodesById)) {
    const pos = positions.get(node.id);
    if (!pos) continue;
    const meta = NODE_TYPE_META[node.type];
    const domDef = registries.domains.tryGet(node.themeDomainId);
    const domainColor = domDef?.colorHex ?? '#94a3b8';
    const domainLabel = domDef?.name ?? node.themeDomainId.replace(/^domain:/, '');
    const isSelected = activeId === node.id;

    const g = svgEl('g', {
      style: 'cursor: pointer;',
    });

    const rect = svgEl('rect', {
      x: pos.x,
      y: pos.y,
      width: nodeW,
      height: nodeH,
      rx: 8,
      fill: meta.fill,
      stroke: isSelected ? '#f8fafc' : meta.stroke,
      'stroke-width': isSelected ? 2.5 : 1.5,
    });
    g.appendChild(rect);

    // Pasek koloru domeny po lewej stronie karty węzła
    g.appendChild(
      svgEl('rect', {
        x: pos.x + 2,
        y: pos.y + 6,
        width: 4,
        height: nodeH - 12,
        rx: 2,
        fill: domainColor,
      }),
    );

    const typeTxt = svgEl('text', {
      x: pos.x + 12,
      y: pos.y + 18,
      fill: '#f1f5f9',
      'font-size': 11,
      'font-weight': 700,
    });
    typeTxt.textContent = meta.shortLabel;
    g.appendChild(typeTxt);

    const diffTxt = svgEl('text', {
      x: pos.x + nodeW - 8,
      y: pos.y + 18,
      'text-anchor': 'end',
      fill: '#fbbf24',
      'font-size': 10.5,
      'font-weight': 700,
    });
    diffTxt.textContent = `Poz.${node.difficultyLevel}`;
    g.appendChild(diffTxt);

    const domTxt = svgEl('text', {
      x: pos.x + 12,
      y: pos.y + 36,
      fill: '#cbd5e1',
      'font-size': 10,
    });
    domTxt.textContent = domainLabel.length > 13 ? `${domainLabel.slice(0, 12)}…` : domainLabel;
    g.appendChild(domTxt);

    const footerTxt = svgEl('text', {
      x: pos.x + 12,
      y: pos.y + 52,
      fill: '#94a3b8',
      'font-size': 9.5,
    });
    footerTxt.textContent =
      node.type === 'vendor_camp'
        ? `Handlarze: ${node.vendorIds?.length ?? 0}`
        : `Wrogowie: ${node.previewEnemyCount ?? 0}`;
    g.appendChild(footerTxt);

    const title = svgEl('title');
    title.textContent = `${node.id} (${meta.label}) • ${domainLabel} • Trudność ${node.difficultyLevel}`;
    g.appendChild(title);

    g.addEventListener('click', () => {
      mapPreviewState.selectedNodeId = node.id;
      renderDreamMapSvg(svgHost, detailsHost, map, registries);
    });

    svg.appendChild(g);
  }

  svgHost.appendChild(svg);
  renderNodeDetails(activeId ? map.nodesById[activeId] : undefined);
}

/**
 * Edytor sekcji balansu `balance.dreamMap` z interaktywnym podglądem warstwowym DAG w SVG.
 */
export const DreamMapBalanceSection: BalanceEditorSection = {
  sectionId: 'dreamMap',
  title: 'Mapa Snu (DAG)',
  description: 'Liczba warstw, szerokości, wagi węzłów, rozkład biomów i interaktywny podgląd grafu DAG.',

  renderSection(container, balance, ctx, onChange): void {
    const cfg = normalizeDreamMapConfig(balance.dreamMap);

    const emitCfg = (next: DreamMapBalanceConfig, coalesceKey?: string) => {
      const nextBalance: GameBalanceConfig = {
        ...balance,
        dreamMap: next as unknown as Record<string, unknown>,
      };
      onChange(nextBalance, coalesceKey ? { coalesceKey } : undefined);
    };

    // 1. Warstwy, szerokości i rozgałęzienia
    container.appendChild(
      sectionCard(
        'Struktura Warstw i Rozgałęzień (DAG)',
        null,
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('minLayers', numberInput(cfg.minLayers, (v) => emitCfg({ ...cfg, minLayers: Math.max(3, Math.round(v)) }, 'dreamMap.minL'), { min: 3, max: 15, step: 1 })),
          fieldRow('maxLayers', numberInput(cfg.maxLayers, (v) => emitCfg({ ...cfg, maxLayers: Math.max(3, Math.round(v)) }, 'dreamMap.maxL'), { min: 3, max: 15, step: 1 })),
          fieldRow('baseLayers', numberInput(cfg.baseLayers, (v) => emitCfg({ ...cfg, baseLayers: Math.max(3, Math.round(v)) }, 'dreamMap.baseL'), { min: 3, max: 15, step: 1 })),
          fieldRow('difficultyLevelsPerExtraLayer', numberInput(cfg.difficultyLevelsPerExtraLayer, (v) => emitCfg({ ...cfg, difficultyLevelsPerExtraLayer: Math.max(1, Math.round(v)) }, 'dreamMap.lvlPerL'), { min: 1, step: 1 })),
          fieldRow('midLayerWidthMin', numberInput(cfg.midLayerWidthMin, (v) => emitCfg({ ...cfg, midLayerWidthMin: Math.max(1, Math.round(v)) }, 'dreamMap.midWMin'), { min: 1, max: 8, step: 1 })),
          fieldRow('midLayerWidthMax', numberInput(cfg.midLayerWidthMax, (v) => emitCfg({ ...cfg, midLayerWidthMax: Math.max(1, Math.round(v)) }, 'dreamMap.midWMax'), { min: 1, max: 8, step: 1 })),
          fieldRow('eliteMinLayer (indeks warstwy)', numberInput(cfg.eliteMinLayer, (v) => emitCfg({ ...cfg, eliteMinLayer: Math.max(0, Math.round(v)) }, 'dreamMap.eliteL'), { min: 0, max: 12, step: 1 })),
          fieldRow('extraBranchChance (0..1)', numberInput(cfg.extraBranchChance, (v) => emitCfg({ ...cfg, extraBranchChance: Math.max(0, Math.min(1, v)) }, 'dreamMap.branch'), { min: 0, max: 1, step: 0.05 })),
          fieldRow('primaryBiomeNodeChance (0..1)', numberInput(cfg.primaryBiomeNodeChance, (v) => emitCfg({ ...cfg, primaryBiomeNodeChance: Math.max(0, Math.min(1, v)) }, 'dreamMap.biomeC'), { min: 0, max: 1, step: 0.05 })),
        ),
      ),
    );

    // 2. Wagi typów węzłów warstw pośrednich + wagi wyboru bossa
    const totalWeight =
      Math.max(0, cfg.midLayerNodeWeights.combat_arena) +
      Math.max(0, cfg.midLayerNodeWeights.resource_grove) +
      Math.max(0, cfg.midLayerNodeWeights.elite_arena) +
      Math.max(0, cfg.midLayerNodeWeights.vendor_camp);

    const weightsGrid = el('div', { className: 'dev-grid-2' });
    for (const nt of MID_LAYER_NODE_TYPES) {
      const w = cfg.midLayerNodeWeights[nt];
      const pct = totalWeight > 0 ? ((Math.max(0, w) / totalWeight) * 100).toFixed(1) : '0.0';
      weightsGrid.appendChild(
        fieldRow(
          `${NODE_TYPE_META[nt].label} (${nt}) • ${pct}%`,
          numberInput(
            w,
            (val) =>
              emitCfg(
                {
                  ...cfg,
                  midLayerNodeWeights: {
                    ...cfg.midLayerNodeWeights,
                    [nt]: Math.max(0, val),
                  },
                },
                `dreamMap.w.${nt}`,
              ),
            { min: 0, step: 1 },
          ),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        'Wagi Typów Węzłów Warstw Pośrednich i Doboru Bossa',
        badge(`Suma wag: ${totalWeight}`, 'accent'),
        weightsGrid,
        el(
          'div',
          { className: 'dev-grid-2', style: { marginTop: '6px' } },
          fieldRow('bossMatchingDomainWeight', numberInput(cfg.bossMatchingDomainWeight, (v) => emitCfg({ ...cfg, bossMatchingDomainWeight: Math.max(0, v) }, 'dreamMap.bossMatch'), { min: 0, step: 0.5 })),
          fieldRow('bossOtherDomainWeight', numberInput(cfg.bossOtherDomainWeight, (v) => emitCfg({ ...cfg, bossOtherDomainWeight: Math.max(0, v) }, 'dreamMap.bossOther'), { min: 0, step: 0.5 })),
          fieldRow('bossAffordableDifficultyWeight', numberInput(cfg.bossAffordableDifficultyWeight, (v) => emitCfg({ ...cfg, bossAffordableDifficultyWeight: Math.max(0, v) }, 'dreamMap.bossAff'), { min: 0, step: 0.1 })),
          fieldRow('bossHighDifficultyWeight', numberInput(cfg.bossHighDifficultyWeight, (v) => emitCfg({ ...cfg, bossHighDifficultyWeight: Math.max(0, v) }, 'dreamMap.bossHigh'), { min: 0, step: 0.1 })),
        ),
      ),
    );

    // 3. Krzywa trudności warstw i podglądowe zakresy wrogów
    const nodeCfgTable = el('table', { className: 'dev-table' });
    nodeCfgTable.appendChild(
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Typ węzła' }),
          el('th', { text: 'Offset trudności' }),
          el('th', { text: 'Podgląd wrogów min' }),
          el('th', { text: 'Podgląd wrogów max' }),
        ),
      ),
    );
    const nodeCfgBody = el('tbody');
    for (const nt of ALL_DREAM_NODE_TYPES) {
      const offset = cfg.difficultyCurve.nodeTypeOffset[nt] ?? 0;
      const range = cfg.previewEnemyCountRanges[nt];
      nodeCfgBody.appendChild(
        el(
          'tr',
          undefined,
          el('td', { text: `${NODE_TYPE_META[nt].label} (${nt})`, style: { fontWeight: '600' } }),
          el(
            'td',
            undefined,
            numberInput(
              offset,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    difficultyCurve: {
                      ...cfg.difficultyCurve,
                      nodeTypeOffset: { ...cfg.difficultyCurve.nodeTypeOffset, [nt]: Math.round(val) },
                    },
                  },
                  `dreamMap.off.${nt}`,
                ),
              { step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              range.min,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    previewEnemyCountRanges: {
                      ...cfg.previewEnemyCountRanges,
                      [nt]: { ...range, min: Math.max(0, Math.round(val)) },
                    },
                  },
                  `dreamMap.pMin.${nt}`,
                ),
              { min: 0, step: 1 },
            ),
          ),
          el(
            'td',
            undefined,
            numberInput(
              range.max,
              (val) =>
                emitCfg(
                  {
                    ...cfg,
                    previewEnemyCountRanges: {
                      ...cfg.previewEnemyCountRanges,
                      [nt]: { ...range, max: Math.max(0, Math.round(val)) },
                    },
                  },
                  `dreamMap.pMax.${nt}`,
                ),
              { min: 0, step: 1 },
            ),
          ),
        ),
      );
    }
    nodeCfgTable.appendChild(nodeCfgBody);

    container.appendChild(
      sectionCard(
        'Krzywa Trudności Warstw i Podgląd Wrogów',
        null,
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow('layerStepSize', numberInput(cfg.difficultyCurve.layerStepSize, (v) => emitCfg({ ...cfg, difficultyCurve: { ...cfg.difficultyCurve, layerStepSize: Math.max(1, Math.round(v)) } }, 'dreamMap.stepSize'), { min: 1, step: 1 })),
          fieldRow('layerGainPerStep', numberInput(cfg.difficultyCurve.layerGainPerStep, (v) => emitCfg({ ...cfg, difficultyCurve: { ...cfg.difficultyCurve, layerGainPerStep: Math.round(v) } }, 'dreamMap.stepGain'), { step: 1 })),
        ),
        el('div', { className: 'dev-table-wrap' }, nodeCfgTable),
      ),
    );

    // 4. Live Interactive Dream Map DAG SVG Preview
    const draftDomains = ctx.store.getState().draftPack.registries.domains;
    const domainFilterOpts: SelectOption<string>[] = [
      { value: '', label: '— równe wagi wszystkich domen —' },
      ...draftDomains.map((d) => ({ value: d.id, label: `Preferuj: ${d.name} (×4)` })),
    ];

    const summaryBadgesHost = el('div', { className: 'dev-row' });
    const svgHost = el('div');
    const detailsHost = el('div', { className: 'dev-field-row' });

    const runMapPreview = () => {
      clearChildren(summaryBadgesHost);
      clearChildren(svgHost);
      clearChildren(detailsHost);

      try {
        const mergedBalance = mergeBalanceConfig(
          DEFAULT_BALANCE_CONFIG,
          balance as unknown as Partial<CoreGameBalanceConfig>,
        );
        const { registries, usedFallback } = buildPreviewRegistries(ctx, mergedBalance);

        const preferredDomainWeights: Partial<Record<DomainId, number>> | undefined =
          mapPreviewState.preferredDomainId && registries.domains.has(mapPreviewState.preferredDomainId as DomainId)
            ? { [mapPreviewState.preferredDomainId as DomainId]: 4 }
            : undefined;

        const map = generateDreamMap(
          {
            mapSeed: mapPreviewState.mapSeed,
            dreamDifficultyLevel: mapPreviewState.difficulty,
            preferredDomainWeights,
            registries,
          },
          cfg,
        );

        const reachableIds = collectReachableDreamNodeIds(map);
        const totalNodes = Object.keys(map.nodesById).length;
        const primaryDomName = registries.domains.tryGet(map.primaryBiomeDomainId)?.name ?? map.primaryBiomeDomainId;
        const targetBossName = registries.bosses.tryGet(map.targetBossId)?.name ?? map.targetBossId;

        if (usedFallback) {
          summaryBadgesHost.appendChild(
            badge('Zastępczy rejestr podglądu (dodaj domeny i bossów do paczki)', 'warn'),
          );
        }
        summaryBadgesHost.append(
          badge(`Warstwy: ${map.totalLayers}`, 'accent'),
          badge(`Węzły: ${totalNodes} (osiągalne: ${reachableIds.size})`, reachableIds.size === totalNodes ? 'ok' : 'error'),
          badge(`Główny biom: ${primaryDomName}`, 'ok'),
          badge(`Boss: ${targetBossName}`, 'error'),
        );

        renderDreamMapSvg(svgHost, detailsHost, map, registries);
      } catch (err) {
        summaryBadgesHost.appendChild(
          badge(err instanceof Error ? err.message : 'Błąd generatora mapy DAG.', 'error'),
        );
      }
    };

    const seedInput = numberInput(
      mapPreviewState.mapSeed,
      (v) => {
        mapPreviewState.mapSeed = Math.max(1, Math.trunc(v) || 1);
        runMapPreview();
      },
      { min: 1, step: 1 },
    );

    const randSeedBtn = btn(
      'Losuj seed',
      () => {
        const nextSeed = Math.floor(Math.random() * 0x7fffffff) + 1;
        mapPreviewState.mapSeed = nextSeed;
        seedInput.value = String(nextSeed);
        runMapPreview();
      },
      { size: 'sm', variant: 'gold' },
    );

    const previewControls = el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow('Seed mapy (mapSeed)', el('div', { className: 'dev-row' }, el('div', { style: { flex: '1' } }, seedInput), randSeedBtn)),
      fieldRow(
        'Trudność snu (difficulty)',
        numberInput(
          mapPreviewState.difficulty,
          (v) => {
            mapPreviewState.difficulty = Math.max(1, Math.round(v));
            runMapPreview();
          },
          { min: 1, max: 25, step: 1 },
        ),
      ),
      fieldRow(
        'Preferencja biomu',
        selectInput(mapPreviewState.preferredDomainId, domainFilterOpts, (val) => {
          mapPreviewState.preferredDomainId = val;
          runMapPreview();
        }),
      ),
    );

    // Legenda kolorów węzłów
    const legendRow = el('div', { className: 'dev-row' });
    for (const nt of ALL_DREAM_NODE_TYPES) {
      const m = NODE_TYPE_META[nt];
      const dot = el('span', {
        style: {
          display: 'inline-block',
          width: '10px',
          height: '10px',
          borderRadius: '3px',
          backgroundColor: m.stroke,
        },
      });
      legendRow.appendChild(el('span', { className: 'dev-badge' }, dot, m.label));
    }

    runMapPreview();

    container.appendChild(
      sectionCard(
        'Interaktywny Podgląd Mapy Snu DAG (generateDreamMap)',
        badge('Live SVG', 'accent'),
        previewControls,
        summaryBadgesHost,
        legendRow,
        svgHost,
        detailsHost,
      ),
    );
  },
};
