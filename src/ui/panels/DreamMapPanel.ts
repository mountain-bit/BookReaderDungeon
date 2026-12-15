import { calculateHeroStats } from '../../game/core/hero/statCalculator';
import {
  toRomanLevel,
  type ArenaNodeId,
  type DomainId,
  type DreamMapNode,
  type DreamNodeType,
  type SaveGameState,
} from '../../game/core/shared/types';
import type { GameRuntime } from '../../game/runtime';
import { badge, btn, clearChildren, el } from '../components/domHelpers';
import { createProgressBar } from '../components/StatBar';
import type { UiPanel } from './types';

const NODE_TYPE_LABELS: Readonly<Record<DreamNodeType, { readonly code: string; readonly name: string; readonly color: string }>> = {
  combat_arena: { code: 'W', name: 'Arena Walki', color: '#f87171' },
  resource_grove: { code: 'Z', name: 'Gaj Zasobów', color: '#34d399' },
  elite_arena: { code: 'E', name: 'Elitarna Arena', color: '#f59e0b' },
  vendor_camp: { code: 'K', name: 'Obóz Handlarzy', color: '#38bdf8' },
  boss_arena: { code: 'B', name: 'Arena Bossa', color: '#c084fc' },
};

export class DreamMapPanel implements UiPanel {
  readonly element: HTMLElement;
  private readonly runtime: GameRuntime;
  private readonly unsubscribers: Array<() => void> = [];

  private hoveredNodeId: ArenaNodeId | null = null;
  private lastState: SaveGameState | null = null;

  constructor(runtime: GameRuntime) {
    this.runtime = runtime;
    this.element = el('div', { className: 'ui-panel-root' });

    this.unsubscribers.push(
      runtime.bus.on('dreammap:node_hovered', ({ nodeId }) => {
        this.hoveredNodeId = nodeId;
        if (this.lastState) this.render(this.lastState);
      }),
    );
  }

  render(state: SaveGameState): void {
    this.lastState = state;
    clearChildren(this.element);

    const dream = state.activeDream;
    if (!dream || !dream.hero || !dream.mapState) return;

    this.element.appendChild(this.buildLeftHeroHud(state));
    this.element.appendChild(this.buildRightMapHud(state));
  }

  destroy(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.element.remove();
  }

  private buildLeftHeroHud(state: SaveGameState): HTMLElement {
    const dream = state.activeDream;
    const hero = dream?.hero;
    const map = dream?.mapState;
    if (!dream || !hero || !map) return el('div');

    const registries = this.runtime.getRegistries();
    const classDef = registries.classes.tryGet(hero.classId);
    const calc = calculateHeroStats(hero, registries);
    const biomeDef = registries.domains.tryGet(map.primaryBiomeDomainId);
    const bossDef = registries.bosses.tryGet(map.targetBossId);

    const totalItems = Object.values(dream.resources.items).reduce<number>(
      (acc, q) => acc + (q ?? 0),
      0,
    );

    const header = el(
      'div',
      { className: 'ui-sidebar-header stack-sm' },
      el(
        'div',
        { className: 'row-between' },
        el('strong', { text: hero.name }),
        badge(`${classDef?.name ?? hero.classId} • Poz. ${hero.level}`, { colorHex: '#818cf8' }),
      ),
      createProgressBar({
        label: 'Zdrowie (HP)',
        current: hero.currentHp,
        max: calc.derived.maxHp,
        color: '#ef4444',
      }),
      createProgressBar({
        label: 'Mana',
        current: hero.currentMana,
        max: calc.derived.maxMana,
        color: '#6366f1',
      }),
    );

    const body = el('div', { className: 'ui-sidebar-body' });

    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Wyprawa Snu' }),
        this.kv('Biom', biomeDef?.name ?? map.primaryBiomeDomainId),
        this.kv('Cel (Boss)', bossDef?.name ?? map.targetBossId),
        this.kv('Trudność', `Poziom ${map.dreamDifficultyLevel}`),
        this.kv('Oczyszczone areny', `${dream.telemetry.arenasCleared} / ${map.totalLayers}`),
        this.kv('Esencja Snu', `${dream.resources.dreamEssence}`, 'essence-text'),
        this.kv('Surowce w plecaku', `${totalItems} szt.`),
      ),
    );

    const domainRow = el('div', { className: 'row-wrap' });
    for (const [rawId, lvl] of Object.entries(hero.domainLevels)) {
      if (lvl === undefined) continue;
      const dom = registries.domains.tryGet(rawId as DomainId);
      domainRow.appendChild(
        badge(`${dom?.name ?? rawId} ${toRomanLevel(lvl)}`, {
          colorHex: dom?.colorHex ?? '#94a3b8',
        }),
      );
    }
    if (domainRow.childNodes.length > 0) {
      body.appendChild(
        el(
          'div',
          { className: 'card-box' },
          el('div', { className: 'section-title', text: 'Domeny bohatera' }),
          domainRow,
        ),
      );
    }

    return el('aside', { className: 'ui-sidebar left compact' }, header, body);
  }

  private buildRightMapHud(state: SaveGameState): HTMLElement {
    const dream = state.activeDream;
    const map = dream?.mapState;
    if (!dream || !map) return el('div');

    const registries = this.runtime.getRegistries();
    const availableNodes = Object.values(map.nodesById).filter((n) => n.status === 'available');
    const hoveredNode = this.hoveredNodeId ? map.nodesById[this.hoveredNodeId] : undefined;

    const header = el(
      'div',
      { className: 'ui-sidebar-header row-between' },
      el('strong', { text: 'Mapa Snu' }),
      badge(`${map.totalLayers} warstw`, { colorHex: '#38bdf8' }),
    );

    const body = el('div', { className: 'ui-sidebar-body' });

    // Legenda
    const legendRow = el('div', { className: 'row-wrap' });
    for (const info of Object.values(NODE_TYPE_LABELS)) {
      legendRow.appendChild(badge(`[${info.code}] ${info.name}`, { colorHex: info.color }));
    }
    body.appendChild(
      el(
        'div',
        { className: 'card-box' },
        el('div', { className: 'section-title', text: 'Legenda węzłów' }),
        legendRow,
      ),
    );

    // Inspektor podświetlonego węzła
    if (hoveredNode) {
      body.appendChild(this.renderNodeDetails(hoveredNode, registries));
    }

    // Dostępne węzły (można kliknąć tutaj lub na grafie Phaser)
    const availBox = el(
      'div',
      { className: 'card-box' },
      el('div', { className: 'section-title', text: 'Dostępna ścieżka (kliknij węzeł lub poniżej)' }),
    );

    if (availableNodes.length === 0) {
      availBox.appendChild(el('div', { className: 'empty-state', text: 'Brak dostępnych węzłów.' }));
    } else {
      for (const node of availableNodes) {
        const meta = NODE_TYPE_LABELS[node.type];
        const dom = registries.domains.tryGet(node.themeDomainId);
        const subtitle =
          node.type === 'boss_arena' && node.bossId
            ? registries.bosses.tryGet(node.bossId)?.name ?? 'Boss'
            : node.type === 'vendor_camp'
              ? 'Kowal, Mag i Sklepikarz'
              : `${dom?.name ?? node.themeDomainId} • Trudność ${node.difficultyLevel}`;

        availBox.appendChild(
          btn(
            `[${meta.code}] ${meta.name} — ${subtitle}`,
            () => {
              this.runtime.bus.emit('command:request', {
                type: 'dream/enter_node',
                nodeId: node.id,
              });
            },
            { variant: node.type === 'boss_arena' ? 'danger' : 'primary' },
          ),
        );
      }
    }
    body.appendChild(availBox);

    body.appendChild(
      btn(
        'Przerwij Sen i wyśnij książki',
        () => {
          this.runtime.bus.emit('command:request', { type: 'dream/abandon' });
        },
        { variant: 'danger', size: 'sm' },
      ),
    );

    return el('aside', { className: 'ui-sidebar right compact' }, header, body);
  }

  private renderNodeDetails(
    node: DreamMapNode,
    registries: ReturnType<GameRuntime['getRegistries']>,
  ): HTMLElement {
    const meta = NODE_TYPE_LABELS[node.type];
    const dom = registries.domains.tryGet(node.themeDomainId);
    const box = el(
      'div',
      { className: 'card-box highlight' },
      el(
        'div',
        { className: 'row-between' },
        el('strong', { text: `[${meta.code}] ${meta.name}` }),
        badge(`Warstwa ${node.layer + 1}`, { colorHex: meta.color }),
      ),
      this.kv('Domena motywu', dom?.name ?? node.themeDomainId),
      this.kv('Trudność', `Poziom ${node.difficultyLevel}`),
      this.kv('Status', node.status),
    );

    if (node.previewEnemyCount !== undefined) {
      box.appendChild(this.kv('Przeciwnicy (szac.)', String(node.previewEnemyCount)));
    }
    if (node.bossId) {
      const boss = registries.bosses.tryGet(node.bossId);
      box.appendChild(this.kv('Boss', boss?.name ?? node.bossId));
    }
    if (node.vendorIds && node.vendorIds.length > 0) {
      const names = node.vendorIds
        .map((id) => registries.vendors.tryGet(id)?.name ?? id)
        .join(', ');
      box.appendChild(this.kv('NPC w obozie', names));
    }
    if (node.previewInteractableTags && node.previewInteractableTags.length > 0) {
      box.appendChild(this.kv('Obiekty', node.previewInteractableTags.join(', ')));
    }

    return box;
  }

  private kv(label: string, value: string, valueClass?: string): HTMLElement {
    return el(
      'div',
      { className: 'kv-item' },
      el('span', { className: 'kv-label', text: label }),
      el('span', { className: valueClass ? `kv-value ${valueClass}` : 'kv-value', text: value }),
    );
  }
}
