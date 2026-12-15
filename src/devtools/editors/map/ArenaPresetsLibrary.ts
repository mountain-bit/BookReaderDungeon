import {
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  type ArenaNodeType,
  type CombatBalanceConfig,
  type TerrainBalanceConfig,
} from '../../../game/core/balance/balanceConfig';
import type { ArenaPresetBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import {
  createGridCoverView,
  evaluateVisibilityAndCover,
  type SightlineRayStatus,
  type VisibilityCoverReport,
} from '../../../game/core/coverLos';
import { computeWalkableBfs } from '../../../game/core/dream/arenaPresets';
import {
  createGridMap,
  getTile,
  inBounds,
  posEquals,
  posKey,
  setTile,
  type CoverLevel,
  type GridMap,
  type GridPos,
  type TerrainTileTable,
  type TileKind,
} from '../../../game/core/grid';
import type { VisualSpec } from '../../../game/core/shared/baseTypes';
import type { BossId, EnemyId, InteractableId } from '../../../game/core/shared/ids';
import { drawCharacterToSurface } from '../../../game/visual/characterSpriteDrawer';
import {
  drawHoverOverlayToSurface,
  drawTileToSurface,
  drawVisualSpecToSurface,
} from '../../../game/visual/visualSpecDrawer';
import type { ContentEntryJson } from '../../api/types';
import { createCanvas2dDrawSurface } from '../../canvas/canvas2dSurface';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  textInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevLibraryModule, StudioContext } from '../../studio/moduleRegistry';

const ALL_TILE_KINDS: readonly TileKind[] = [
  'floor',
  'wall',
  'low_cover',
  'water',
  'brush',
  'hazard',
  'exit_portal',
];

const NODE_TYPE_OPTIONS: readonly SelectOption<ArenaNodeType>[] = [
  { value: 'combat_arena', label: 'Arena walki (combat_arena)' },
  { value: 'resource_grove', label: 'Gaj zasobów (resource_grove)' },
  { value: 'elite_arena', label: 'Elitarna arena (elite_arena)' },
  { value: 'boss_arena', label: 'Arena bossa (boss_arena)' },
];

const ENEMY_KIND_OPTIONS: readonly SelectOption<'enemy' | 'boss'>[] = [
  { value: 'enemy', label: 'Wróg (enemy)' },
  { value: 'boss', label: 'Boss (boss)' },
];

type PainterTool =
  | 'paint_tile'
  | 'hero_start'
  | 'exit_portal'
  | 'place_enemy'
  | 'place_interactable'
  | 'erase_entity';

interface ArenaPainterUiState {
  selectedPresetId: string | null;
  searchQuery: string;
  activeTool: PainterTool;
  brushTile: TileKind;
  enemyKind: 'enemy' | 'boss';
  enemyDefId: string;
  interactableDefId: string;
  showLosOverlay: boolean;
  hoveredPos: GridPos | null;
}

const painterState: ArenaPainterUiState = {
  selectedPresetId: null,
  searchQuery: '',
  activeTool: 'paint_tile',
  brushTile: 'wall',
  enemyKind: 'enemy',
  enemyDefId: '',
  interactableDefId: '',
  showLosOverlay: false,
  hoveredPos: null,
};

function isValidTileKind(val: unknown): val is TileKind {
  return typeof val === 'string' && ALL_TILE_KINDS.includes(val as TileKind);
}

function normalizeArenaPreset(raw: Record<string, unknown>, fallbackIdx: number): ArenaPresetBlueprint {
  const width =
    typeof raw.width === 'number' && Number.isFinite(raw.width)
      ? Math.max(5, Math.min(24, Math.round(raw.width)))
      : 12;
  const height =
    typeof raw.height === 'number' && Number.isFinite(raw.height)
      ? Math.max(5, Math.min(24, Math.round(raw.height)))
      : 9;

  const tiles = new Array<TileKind>(width * height).fill('floor');
  if (Array.isArray(raw.tiles)) {
    const limit = Math.min(tiles.length, raw.tiles.length);
    for (let i = 0; i < limit; i += 1) {
      const t = raw.tiles[i];
      if (isValidTileKind(t)) {
        tiles[i] = t;
      }
    }
  }

  const rawHero = raw.heroStartPos as Partial<GridPos> | undefined;
  const heroStartPos: GridPos = {
    x:
      typeof rawHero?.x === 'number' && Number.isFinite(rawHero.x)
        ? Math.max(0, Math.min(width - 1, Math.round(rawHero.x)))
        : 1,
    y:
      typeof rawHero?.y === 'number' && Number.isFinite(rawHero.y)
        ? Math.max(0, Math.min(height - 1, Math.round(rawHero.y)))
        : Math.floor(height / 2),
  };

  const rawPortal = raw.exitPortalPos as Partial<GridPos> | undefined;
  const exitPortalPos: GridPos = {
    x:
      typeof rawPortal?.x === 'number' && Number.isFinite(rawPortal.x)
        ? Math.max(0, Math.min(width - 1, Math.round(rawPortal.x)))
        : Math.max(0, width - 2),
    y:
      typeof rawPortal?.y === 'number' && Number.isFinite(rawPortal.y)
        ? Math.max(0, Math.min(height - 1, Math.round(rawPortal.y)))
        : Math.floor(height / 2),
  };

  const nodeType: ArenaNodeType =
    raw.nodeType === 'resource_grove' ||
    raw.nodeType === 'combat_arena' ||
    raw.nodeType === 'elite_arena' ||
    raw.nodeType === 'boss_arena'
      ? raw.nodeType
      : 'combat_arena';

  const enemies = Array.isArray(raw.enemies)
    ? raw.enemies
        .filter(
          (e): e is { definitionKind: 'enemy' | 'boss'; definitionId: EnemyId | BossId; pos: GridPos } =>
            typeof e === 'object' &&
            e !== null &&
            (e.definitionKind === 'enemy' || e.definitionKind === 'boss') &&
            typeof e.definitionId === 'string' &&
            typeof e.pos === 'object' &&
            e.pos !== null &&
            typeof e.pos.x === 'number' &&
            typeof e.pos.y === 'number',
        )
        .map((e) => ({
          definitionKind: e.definitionKind,
          definitionId: e.definitionId,
          pos: { x: Math.round(e.pos.x), y: Math.round(e.pos.y) },
        }))
    : undefined;

  const interactables = Array.isArray(raw.interactables)
    ? raw.interactables
        .filter(
          (item): item is { interactableId: InteractableId; pos: GridPos } =>
            typeof item === 'object' &&
            item !== null &&
            typeof item.interactableId === 'string' &&
            typeof item.pos === 'object' &&
            item.pos !== null &&
            typeof item.pos.x === 'number' &&
            typeof item.pos.y === 'number',
        )
        .map((item) => ({
          interactableId: item.interactableId,
          pos: { x: Math.round(item.pos.x), y: Math.round(item.pos.y) },
        }))
    : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id
        : `arena_preset:preset_${fallbackIdx + 1}`,
    name:
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name
        : `Nowy Preset ${fallbackIdx + 1}`,
    nodeType,
    width,
    height,
    tiles,
    heroStartPos,
    exitPortalPos,
    ...(enemies && enemies.length > 0 ? { enemies } : {}),
    ...(interactables && interactables.length > 0 ? { interactables } : {}),
  };
}

function createBlankPreset(id: string, name: string): ArenaPresetBlueprint {
  const width = 12;
  const height = 9;
  const grid = createGridMap(width, height, 'floor');
  for (let x = 0; x < width; x += 1) {
    setTile(grid, x, 0, 'wall');
    setTile(grid, x, height - 1, 'wall');
  }
  for (let y = 0; y < height; y += 1) {
    setTile(grid, 0, y, 'wall');
    setTile(grid, width - 1, y, 'wall');
  }
  const heroStartPos: GridPos = { x: 1, y: 4 };
  const exitPortalPos: GridPos = { x: 10, y: 4 };
  setTile(grid, exitPortalPos.x, exitPortalPos.y, 'exit_portal');

  return {
    id,
    name,
    nodeType: 'combat_arena',
    width,
    height,
    tiles: grid.tiles,
    heroStartPos,
    exitPortalPos,
    enemies: [],
    interactables: [],
  };
}

function resizePresetGrid(
  preset: ArenaPresetBlueprint,
  newWidth: number,
  newHeight: number,
): ArenaPresetBlueprint {
  const w = Math.max(5, Math.min(24, Math.round(newWidth)));
  const h = Math.max(5, Math.min(24, Math.round(newHeight)));
  const nextTiles = new Array<TileKind>(w * h).fill('floor');
  const copyW = Math.min(preset.width, w);
  const copyH = Math.min(preset.height, h);

  for (let y = 0; y < copyH; y += 1) {
    for (let x = 0; x < copyW; x += 1) {
      const tile = preset.tiles[y * preset.width + x];
      if (tile) {
        nextTiles[y * w + x] = tile;
      }
    }
  }

  const clampPos = (p: GridPos): GridPos => ({
    x: Math.max(0, Math.min(w - 1, p.x)),
    y: Math.max(0, Math.min(h - 1, p.y)),
  });

  const heroStartPos = clampPos(preset.heroStartPos);
  const exitPortalPos = clampPos(preset.exitPortalPos);
  nextTiles[exitPortalPos.y * w + exitPortalPos.x] = 'exit_portal';

  const enemies = preset.enemies?.filter(
    (e) => e.pos.x >= 0 && e.pos.y >= 0 && e.pos.x < w && e.pos.y < h,
  );
  const interactables = preset.interactables?.filter(
    (item) => item.pos.x >= 0 && item.pos.y >= 0 && item.pos.x < w && item.pos.y < h,
  );

  return {
    ...preset,
    width: w,
    height: h,
    tiles: nextTiles,
    heroStartPos,
    exitPortalPos,
    ...(enemies && enemies.length > 0 ? { enemies } : {}),
    ...(interactables && interactables.length > 0 ? { interactables } : {}),
  };
}

function presetToGridMap(preset: ArenaPresetBlueprint, tilesOverride?: readonly TileKind[]): GridMap {
  const sourceTiles = tilesOverride ?? preset.tiles;
  const grid = createGridMap(preset.width, preset.height, 'floor');
  const limit = Math.min(grid.tiles.length, sourceTiles.length);
  for (let i = 0; i < limit; i += 1) {
    const t = sourceTiles[i];
    if (t) grid.tiles[i] = t;
  }
  return grid;
}

function createTileSwatch(tile: TileKind, size = 18): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  drawTileToSurface(createCanvas2dDrawSurface(ctx), tile, size);
  return canvas;
}

function rayColor(status: SightlineRayStatus): string {
  if (status === 'clear') return '#34d399';
  if (status === 'half_cover') return '#fbbf24';
  return '#f87171';
}

function resolveVisualSpec(entry: ContentEntryJson | undefined): VisualSpec | undefined {
  if (!entry || !entry.visual || typeof entry.visual !== 'object') return undefined;
  return entry.visual;
}

function resolveBalanceTables(ctx: StudioContext): {
  readonly tileTable: TerrainTileTable;
  readonly combatBalance: CombatBalanceConfig;
} {
  const rawBal = ctx.store.getState().draftBalance;
  const rawTerrain = rawBal.terrain as Partial<TerrainBalanceConfig> | undefined;
  const rawCombat = rawBal.combat as Partial<CombatBalanceConfig> | undefined;
  const terrainCfg: TerrainBalanceConfig = rawTerrain?.tiles
    ? {
        tiles: { ...DEFAULT_BALANCE_CONFIG.terrain.tiles, ...rawTerrain.tiles },
        impassableWhenIgnoringTerrain:
          rawTerrain.impassableWhenIgnoringTerrain ??
          DEFAULT_BALANCE_CONFIG.terrain.impassableWhenIgnoringTerrain,
      }
    : DEFAULT_BALANCE_CONFIG.terrain;

  const combatBalance: CombatBalanceConfig = rawCombat
    ? {
        ...DEFAULT_BALANCE_CONFIG.combat,
        ...rawCombat,
        coverLos: {
          ...DEFAULT_BALANCE_CONFIG.combat.coverLos,
          ...(rawCombat.coverLos ?? {}),
        },
      }
    : DEFAULT_BALANCE_CONFIG.combat;

  return {
    tileTable: compileTerrainTable(terrainCfg),
    combatBalance,
  };
}

/**
 * Biblioteka `arenaPresets`: interaktywny edytor siatek aren z narzędziami malowania kafelków,
 * rozmieszczania wrogów/bossów/obiektów interaktywnych oraz podglądem 4-Ray LOS na żywo.
 */
export const ArenaPresetsLibrary: DevLibraryModule<'arenaPresets'> = {
  libraryKey: 'arenaPresets',
  title: 'Presety Aren (Tile Painter)',

  renderLibrary(container, rawItems, ctx, onChange): void {
    const presets = rawItems.map((item, idx) => normalizeArenaPreset(item, idx));
    const draftPack = ctx.store.getState().draftPack;
    const enemyEntries = draftPack.registries.enemies;
    const bossEntries = draftPack.registries.bosses;
    const interactableEntries = draftPack.registries.interactables;

    const enemyMap = new Map(enemyEntries.map((e) => [e.id, e]));
    const bossMap = new Map(bossEntries.map((b) => [b.id, b]));
    const interMap = new Map(interactableEntries.map((i) => [i.id, i]));

    // Utrzymanie domyślnych ID narzędzi
    const activeEnemyPool = painterState.enemyKind === 'boss' ? bossEntries : enemyEntries;
    if (
      activeEnemyPool.length > 0 &&
      !activeEnemyPool.some((e) => e.id === painterState.enemyDefId)
    ) {
      painterState.enemyDefId = activeEnemyPool[0]!.id;
    } else if (activeEnemyPool.length === 0) {
      painterState.enemyDefId = '';
    }

    if (
      interactableEntries.length > 0 &&
      !interactableEntries.some((i) => i.id === painterState.interactableDefId)
    ) {
      painterState.interactableDefId = interactableEntries[0]!.id;
    } else if (interactableEntries.length === 0) {
      painterState.interactableDefId = '';
    }

    const selectedIdx = Math.max(
      0,
      presets.findIndex((p) => p.id === painterState.selectedPresetId),
    );
    const selectedPreset = presets[selectedIdx] ?? null;
    if (selectedPreset) {
      painterState.selectedPresetId = selectedPreset.id;
    } else {
      painterState.selectedPresetId = null;
    }

    const commitPresets = (nextPresets: readonly ArenaPresetBlueprint[], coalesceKey?: string) => {
      onChange(
        nextPresets as unknown as readonly Record<string, unknown>[],
        coalesceKey ? { coalesceKey } : undefined,
      );
    };

    const updateSelectedPreset = (
      updater: (prev: ArenaPresetBlueprint) => ArenaPresetBlueprint,
      coalesceKey?: string,
    ) => {
      if (!selectedPreset) return;
      const updated = updater(selectedPreset);
      const next = presets.map((p, idx) => (idx === selectedIdx ? updated : p));
      painterState.selectedPresetId = updated.id;
      commitPresets(next, coalesceKey);
    };

    const split = el('div', { className: 'dev-registry-split', style: { minHeight: '640px' } });

    // === Lewa kolumna: lista presetów CRUD ===
    const listPane = el('div', { className: 'dev-entry-list-pane' });
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'dev-input';
    searchInput.placeholder = 'Filtruj presety...';
    searchInput.value = painterState.searchQuery;

    const listItemsEl = el('div', { className: 'dev-entry-list-items' });

    const renderListItems = () => {
      clearChildren(listItemsEl);
      const q = painterState.searchQuery.trim().toLowerCase();
      const filtered = q
        ? presets.filter((p) => p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        : presets;

      if (filtered.length === 0) {
        listItemsEl.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak pasujących presetów.' }),
        );
        return;
      }

      for (const p of filtered) {
        const isActive = selectedPreset?.id === p.id;
        listItemsEl.appendChild(
          el(
            'button',
            {
              className: isActive ? 'dev-entry-row is-active' : 'dev-entry-row',
              attrs: { type: 'button' },
              onClick: () => {
                painterState.selectedPresetId = p.id;
                painterState.hoveredPos = null;
                clearChildren(container);
                this.renderLibrary(container, rawItems, ctx, onChange);
              },
            },
            el(
              'div',
              { className: 'dev-entry-row-title' },
              el('span', { text: p.name }),
              badge(`${p.width}×${p.height}`, 'accent'),
            ),
            el(
              'div',
              { className: 'dev-row-between' },
              el('span', { className: 'dev-entry-row-id', text: p.id }),
              badge(p.nodeType.replace('_arena', '').replace('_', ' '), 'default'),
            ),
          ),
        );
      }
    };

    searchInput.addEventListener('input', () => {
      painterState.searchQuery = searchInput.value;
      renderListItems();
    });

    const crudToolbar = el(
      'div',
      { className: 'dev-entry-list-toolbar' },
      searchInput,
      el(
        'div',
        { className: 'dev-row' },
        btn(
          '+ Nowy Preset',
          () => {
            let idx = presets.length + 1;
            let nextId = `arena_preset:custom_${idx}`;
            while (presets.some((p) => p.id === nextId)) {
              idx += 1;
              nextId = `arena_preset:custom_${idx}`;
            }
            const created = createBlankPreset(nextId, `Nowy Preset ${idx}`);
            painterState.selectedPresetId = created.id;
            commitPresets([...presets, created]);
          },
          { size: 'sm', variant: 'primary' },
        ),
        btn(
          'Duplikuj',
          () => {
            if (!selectedPreset) return;
            let idx = 1;
            let copyId = `${selectedPreset.id}_copy`;
            while (presets.some((p) => p.id === copyId)) {
              idx += 1;
              copyId = `${selectedPreset.id}_copy_${idx}`;
            }
            const clone: ArenaPresetBlueprint = {
              ...(JSON.parse(JSON.stringify(selectedPreset)) as ArenaPresetBlueprint),
              id: copyId,
              name: `${selectedPreset.name} (Kopia)`,
            };
            painterState.selectedPresetId = clone.id;
            commitPresets([...presets, clone]);
          },
          { size: 'sm', disabled: !selectedPreset },
        ),
        btn(
          'Usuń',
          () => {
            if (!selectedPreset) return;
            const remaining = presets.filter((_, idx) => idx !== selectedIdx);
            painterState.selectedPresetId = remaining[0]?.id ?? null;
            commitPresets(remaining);
          },
          { size: 'sm', variant: 'danger', disabled: !selectedPreset },
        ),
      ),
    );

    renderListItems();
    listPane.append(crudToolbar, listItemsEl);

    // === Prawa kolumna: Tile Painter Studio ===
    const editorPane = el('div', { className: 'dev-editor-pane' });
    if (!selectedPreset) {
      editorPane.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Brak presetów areny. Kliknij "+ Nowy Preset", aby rozpocząć malowanie siatki.',
        }),
      );
      split.append(listPane, editorPane);
      container.appendChild(split);
      return;
    }

    const { tileTable, combatBalance } = resolveBalanceTables(ctx);

    // 1. Karta metadanych i zmiany rozmiaru siatki
    const idInputEl = textInput(selectedPreset.id, () => undefined, { mono: true });
    idInputEl.addEventListener('change', () => {
      const cleanId = idInputEl.value.trim();
      if (!cleanId) {
        ctx.notify('error', 'ID presetu nie może być puste.');
        idInputEl.value = selectedPreset.id;
        return;
      }
      if (presets.some((p, idx) => idx !== selectedIdx && p.id === cleanId)) {
        ctx.notify('error', `Preset o ID "${cleanId}" już istnieje.`);
        idInputEl.value = selectedPreset.id;
        return;
      }
      updateSelectedPreset((prev) => ({ ...prev, id: cleanId }));
    });

    let stagedWidth = selectedPreset.width;
    let stagedHeight = selectedPreset.height;

    const widthBox = document.createElement('input');
    widthBox.type = 'number';
    widthBox.className = 'dev-input dev-input-mono';
    widthBox.min = '5';
    widthBox.max = '24';
    widthBox.value = String(stagedWidth);
    widthBox.style.width = '70px';
    widthBox.addEventListener('input', () => {
      const val = Number(widthBox.value);
      if (Number.isFinite(val)) stagedWidth = val;
    });

    const heightBox = document.createElement('input');
    heightBox.type = 'number';
    heightBox.className = 'dev-input dev-input-mono';
    heightBox.min = '5';
    heightBox.max = '24';
    heightBox.value = String(stagedHeight);
    heightBox.style.width = '70px';
    heightBox.addEventListener('input', () => {
      const val = Number(heightBox.value);
      if (Number.isFinite(val)) stagedHeight = val;
    });

    const bfsInitial = computeWalkableBfs(
      presetToGridMap(selectedPreset),
      selectedPreset.heroStartPos,
      undefined,
      tileTable,
    );
    const portalReachable = bfsInitial.has(posKey(selectedPreset.exitPortalPos));

    editorPane.appendChild(
      sectionCard(
        `Parametry Presetu: ${selectedPreset.name}`,
        el(
          'div',
          { className: 'dev-row' },
          badge(
            portalReachable
              ? `BFS OK (${bfsInitial.size} pól)`
              : 'UWAGA: Portal odcięty (BFS)!',
            portalReachable ? 'ok' : 'error',
          ),
        ),
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow('ID presetu', idInputEl),
          fieldRow(
            'Nazwa (name)',
            textInput(selectedPreset.name, (name) =>
              updateSelectedPreset(
                (prev) => ({ ...prev, name }),
                `preset.${selectedPreset.id}.name`,
              ),
            ),
          ),
          fieldRow(
            'Typ węzła (nodeType)',
            selectInput(selectedPreset.nodeType, NODE_TYPE_OPTIONS, (nodeType) =>
              updateSelectedPreset((prev) => ({ ...prev, nodeType })),
            ),
          ),
        ),
        el(
          'div',
          { className: 'dev-row' },
          el('span', { className: 'dev-field-label', text: 'Wymiary siatki:' }),
          widthBox,
          el('span', { text: '×' }),
          heightBox,
          btn(
            'Zmień rozmiar (zachowaj kafelki)',
            () => {
              updateSelectedPreset((prev) => resizePresetGrid(prev, stagedWidth, stagedHeight));
            },
            { size: 'sm', variant: 'primary' },
          ),
          btn(
            'Otocz murem',
            () => {
              updateSelectedPreset((prev) => {
                const nextTiles = [...prev.tiles];
                for (let x = 0; x < prev.width; x += 1) {
                  nextTiles[x] = 'wall';
                  nextTiles[(prev.height - 1) * prev.width + x] = 'wall';
                }
                for (let y = 0; y < prev.height; y += 1) {
                  nextTiles[y * prev.width] = 'wall';
                  nextTiles[y * prev.width + (prev.width - 1)] = 'wall';
                }
                nextTiles[prev.heroStartPos.y * prev.width + prev.heroStartPos.x] = 'floor';
                nextTiles[prev.exitPortalPos.y * prev.width + prev.exitPortalPos.x] = 'exit_portal';
                return { ...prev, tiles: nextTiles };
              });
            },
            { size: 'sm', variant: 'ghost' },
          ),
        ),
      ),
    );

    // 2. Paleta narzędzi malowania i opcje podglądu LOS
    const toolButtonsBox = el('div', { className: 'dev-row' });
    const toolSubOptionsBox = el('div', { className: 'dev-row' });

    const renderToolBar = () => {
      clearChildren(toolButtonsBox);
      clearChildren(toolSubOptionsBox);

      const tools: readonly { readonly id: PainterTool; readonly label: string }[] = [
        { id: 'paint_tile', label: 'Maluj Kafelek' },
        { id: 'hero_start', label: 'Hero Start' },
        { id: 'exit_portal', label: 'Exit Portal' },
        { id: 'place_enemy', label: 'Wróg / Boss' },
        { id: 'place_interactable', label: 'Obiekt Interaktywny' },
        { id: 'erase_entity', label: 'Gumka Obiektów' },
      ];

      for (const tool of tools) {
        toolButtonsBox.appendChild(
          btn(
            tool.label,
            () => {
              painterState.activeTool = tool.id;
              renderToolBar();
            },
            { size: 'sm', active: painterState.activeTool === tool.id },
          ),
        );
      }

      if (painterState.activeTool === 'paint_tile') {
        for (const kind of ALL_TILE_KINDS) {
          const chip = btn(
            kind,
            () => {
              painterState.brushTile = kind;
              renderToolBar();
            },
            { size: 'sm', active: painterState.brushTile === kind },
          );
          chip.prepend(createTileSwatch(kind, 16));
          toolSubOptionsBox.appendChild(chip);
        }
      } else if (painterState.activeTool === 'place_enemy') {
        const kindSelect = selectInput(painterState.enemyKind, ENEMY_KIND_OPTIONS, (k) => {
          painterState.enemyKind = k;
          const pool = k === 'boss' ? bossEntries : enemyEntries;
          painterState.enemyDefId = pool[0]?.id ?? '';
          renderToolBar();
        });
        kindSelect.style.width = '150px';

        const pool = painterState.enemyKind === 'boss' ? bossEntries : enemyEntries;
        const idOptions: SelectOption<string>[] =
          pool.length > 0
            ? pool.map((e) => ({ value: e.id, label: `${e.name} (${e.id})` }))
            : [{ value: '', label: '— brak wpisów w rejestrze —' }];

        const idSelect = selectInput(painterState.enemyDefId, idOptions, (id) => {
          painterState.enemyDefId = id;
        });
        idSelect.style.flex = '1';

        toolSubOptionsBox.append(
          kindSelect,
          idSelect,
          el('span', {
            className: 'dev-field-hint',
            text: 'Kliknij kafelek, aby postawić lub usunąć wroga/bossa.',
          }),
        );
      } else if (painterState.activeTool === 'place_interactable') {
        const interOptions: SelectOption<string>[] =
          interactableEntries.length > 0
            ? interactableEntries.map((i) => ({ value: i.id, label: `${i.name} (${i.id})` }))
            : [{ value: '', label: '— brak obiektów w rejestrze —' }];

        const interSelect = selectInput(painterState.interactableDefId, interOptions, (id) => {
          painterState.interactableDefId = id;
        });
        interSelect.style.flex = '1';

        toolSubOptionsBox.append(
          interSelect,
          el('span', {
            className: 'dev-field-hint',
            text: 'Kliknij kafelek, aby postawić lub usunąć obiekt interaktywny.',
          }),
        );
      } else if (painterState.activeTool === 'hero_start') {
        toolSubOptionsBox.appendChild(
          el('span', {
            className: 'dev-field-hint',
            text: 'Kliknij na siatce, aby ustawić pozycję startową bohatera (heroStartPos).',
          }),
        );
      } else if (painterState.activeTool === 'exit_portal') {
        toolSubOptionsBox.appendChild(
          el('span', {
            className: 'dev-field-hint',
            text: 'Kliknij na siatce, aby przenieść Portal Wyjścia (exitPortalPos).',
          }),
        );
      } else {
        toolSubOptionsBox.appendChild(
          el('span', {
            className: 'dev-field-hint',
            text: 'Kliknij kafelek, aby usunąć z niego wrogów oraz obiekty interaktywne.',
          }),
        );
      }
    };

    renderToolBar();

    // 3. Interaktywny Canvas + Live 4-Ray LOS Overlay
    const tilePx = Math.max(28, Math.min(44, Math.floor(600 / Math.max(1, selectedPreset.width))));
    const canvas = document.createElement('canvas');
    canvas.width = selectedPreset.width * tilePx;
    canvas.height = selectedPreset.height * tilePx;
    canvas.style.display = 'block';
    canvas.style.cursor = 'crosshair';

    const hoverTelemetryEl = el('div', { className: 'dev-row' });

    // Lokalny bufor podczas przeciągania pędzla (zapobiega przerywaniu draga przez re-render DOM)
    let activeDragTiles: TileKind[] | null = null;
    let isDragPainting = false;

    const redrawCanvas = () => {
      const tilesSource = activeDragTiles ?? selectedPreset.tiles;
      const grid = presetToGridMap(selectedPreset, tilesSource);
      const bfs = computeWalkableBfs(grid, selectedPreset.heroStartPos, undefined, tileTable);

      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      const surface = createCanvas2dDrawSurface(ctx2d);

      // 1) Kafelki + sygnalizacja odizolowanych przechodnich kieszeni
      for (let y = 0; y < selectedPreset.height; y += 1) {
        for (let x = 0; x < selectedPreset.width; x += 1) {
          const tile = getTile(grid, x, y) ?? 'floor';
          ctx2d.save();
          ctx2d.translate(x * tilePx, y * tilePx);
          drawTileToSurface(surface, tile, tilePx);

          if (tileTable[tile].walkable && !bfs.has(`${x},${y}`)) {
            ctx2d.fillStyle = 'rgba(248, 113, 113, 0.28)';
            ctx2d.fillRect(0, 0, tilePx, tilePx);
          }

          if (painterState.hoveredPos && painterState.hoveredPos.x === x && painterState.hoveredPos.y === y) {
            drawHoverOverlayToSurface(surface, tilePx);
          }
          ctx2d.restore();
        }
      }

      // 2) Obiekty interaktywne
      const interCovers = new Map<string, CoverLevel>();
      for (const inter of selectedPreset.interactables ?? []) {
        const entry = interMap.get(inter.interactableId);
        const rawCover = entry && typeof entry.coverLevel === 'string' ? entry.coverLevel : 'none';
        if (rawCover === 'half' || rawCover === 'full') {
          interCovers.set(posKey(inter.pos), rawCover);
        }

        const visual = resolveVisualSpec(entry);
        ctx2d.save();
        ctx2d.translate(inter.pos.x * tilePx, inter.pos.y * tilePx);
        if (visual) {
          drawVisualSpecToSurface(surface, visual, tilePx);
        } else {
          drawVisualSpecToSurface(
            surface,
            { shape: 'diamond', primaryColor: 0x34d399, accentColor: 0xecfdf5 },
            tilePx,
          );
        }
        ctx2d.restore();
      }

      // 3) Wrogowie i bossowie
      const unitPositions = new Set<string>();
      for (const enemy of selectedPreset.enemies ?? []) {
        unitPositions.add(posKey(enemy.pos));
        const entry =
          enemy.definitionKind === 'boss'
            ? bossMap.get(enemy.definitionId)
            : enemyMap.get(enemy.definitionId);
        const visual = resolveVisualSpec(entry);

        ctx2d.save();
        ctx2d.translate(enemy.pos.x * tilePx, enemy.pos.y * tilePx);
        if (visual?.character) {
          drawCharacterToSurface(surface, visual, tilePx);
        } else if (visual) {
          drawVisualSpecToSurface(surface, visual, tilePx);
        } else {
          drawVisualSpecToSurface(
            surface,
            {
              shape: enemy.definitionKind === 'boss' ? 'boss' : 'circle',
              primaryColor: enemy.definitionKind === 'boss' ? 0xa78bfa : 0xf87171,
              accentColor: 0xfef2f2,
            },
            tilePx,
          );
        }
        ctx2d.restore();
      }

      // 4) Hero Start i Exit Portal
      const drawMarker = (p: GridPos, color: string, txt: string) => {
        const cx = (p.x + 0.5) * tilePx;
        const cy = (p.y + 0.5) * tilePx;
        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, tilePx * 0.3, 0, Math.PI * 2);
        ctx2d.fillStyle = color;
        ctx2d.fill();
        ctx2d.lineWidth = 2;
        ctx2d.strokeStyle = '#f8fafc';
        ctx2d.stroke();
        ctx2d.fillStyle = '#0f172a';
        ctx2d.font = `bold ${Math.max(9, Math.floor(tilePx * 0.28))}px sans-serif`;
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillText(txt, cx, cy);
        ctx2d.restore();
      };

      drawMarker(selectedPreset.heroStartPos, '#38bdf8', 'H');
      drawMarker(selectedPreset.exitPortalPos, '#a78bfa', 'EX');

      // 5) Live 4-Ray LOS Overlay z Hero Start do hoveredPos
      clearChildren(hoverTelemetryEl);
      const hovered = painterState.hoveredPos;
      if (hovered && inBounds(grid, hovered.x, hovered.y)) {
        const hoveredTile = getTile(grid, hovered.x, hovered.y) ?? 'floor';
        hoverTelemetryEl.appendChild(
          badge(`Kursor: (${hovered.x}, ${hovered.y}) • ${hoveredTile}`, 'default'),
        );

        if (painterState.showLosOverlay) {
          const coverView = createGridCoverView(grid, {
            tileTable,
            interactableCovers: interCovers,
            unitPositions,
          });
          const report: VisibilityCoverReport = evaluateVisibilityAndCover(
            coverView,
            selectedPreset.heroStartPos,
            hovered,
            {
              minRange: 1,
              maxRange: 24,
              requiresLineOfSight: true,
              baseAccuracy: combatBalance.coverLos.defaultWeaponAccuracy,
              tileTable,
            },
            combatBalance,
          );

          for (const ray of report.rays) {
            const sx = ray.start.x * tilePx;
            const sy = ray.start.y * tilePx;
            const ex = ray.end.x * tilePx;
            const ey = ray.end.y * tilePx;
            const c = rayColor(ray.status);

            ctx2d.save();
            ctx2d.lineWidth = 2;
            ctx2d.strokeStyle = c;
            if (ray.status === 'blocked_full' && ray.blockingPoint) {
              const bx = ray.blockingPoint.x * tilePx;
              const by = ray.blockingPoint.y * tilePx;
              ctx2d.beginPath();
              ctx2d.moveTo(sx, sy);
              ctx2d.lineTo(bx, by);
              ctx2d.stroke();

              ctx2d.beginPath();
              ctx2d.arc(bx, by, 4, 0, Math.PI * 2);
              ctx2d.fillStyle = '#ef4444';
              ctx2d.fill();
              ctx2d.strokeStyle = '#fef2f2';
              ctx2d.lineWidth = 1.2;
              ctx2d.stroke();
            } else {
              ctx2d.beginPath();
              ctx2d.moveTo(sx, sy);
              ctx2d.lineTo(ex, ey);
              ctx2d.stroke();
            }
            ctx2d.restore();
          }

          hoverTelemetryEl.append(
            badge(
              report.isVisible ? 'LOS: Widoczny' : 'LOS: Zablokowany',
              report.isVisible ? 'ok' : 'error',
            ),
            badge(
              `Osłona: ${report.effectiveCover}`,
              report.effectiveCover === 'none'
                ? 'ok'
                : report.effectiveCover === 'half'
                  ? 'warn'
                  : 'error',
            ),
            badge(
              `Trafienie: ${(report.computedHitChance * 100).toFixed(0)}% (R: ${report.clearRayCount}/${report.halfCoverRayCount}/${report.blockedRayCount})`,
              'accent',
            ),
          );
        }
      } else {
        hoverTelemetryEl.appendChild(
          el('span', {
            className: 'dev-field-hint',
            text: 'Najedź kursorem na planszę, aby podejrzeć współrzędne i opcjonalny 4-Ray LOS.',
          }),
        );
      }
    };

    const getCell = (ev: PointerEvent): GridPos | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const gx = Math.floor(((ev.clientX - rect.left) / rect.width) * selectedPreset.width);
      const gy = Math.floor(((ev.clientY - rect.top) / rect.height) * selectedPreset.height);
      if (gx < 0 || gy < 0 || gx >= selectedPreset.width || gy >= selectedPreset.height) {
        return null;
      }
      return { x: gx, y: gy };
    };

    const paintIntoBuffer = (pos: GridPos) => {
      if (!activeDragTiles) return;
      const idx = pos.y * selectedPreset.width + pos.x;
      if (activeDragTiles[idx] !== painterState.brushTile) {
        activeDragTiles[idx] = painterState.brushTile;
      }
    };

    const handleSingleClickTool = (pos: GridPos) => {
      if (painterState.activeTool === 'hero_start') {
        if (posEquals(pos, selectedPreset.exitPortalPos)) {
          ctx.notify('warning', 'Pozycja startowa bohatera nie powinna pokrywać się z Portalem Wyjścia.');
        }
        updateSelectedPreset((prev) => ({ ...prev, heroStartPos: pos }));
        return;
      }

      if (painterState.activeTool === 'exit_portal') {
        updateSelectedPreset((prev) => {
          const nextTiles = [...prev.tiles];
          const oldIdx = prev.exitPortalPos.y * prev.width + prev.exitPortalPos.x;
          if (nextTiles[oldIdx] === 'exit_portal') {
            nextTiles[oldIdx] = 'floor';
          }
          nextTiles[pos.y * prev.width + pos.x] = 'exit_portal';
          return { ...prev, tiles: nextTiles, exitPortalPos: pos };
        });
        return;
      }

      if (painterState.activeTool === 'place_enemy') {
        const existingIdx = (selectedPreset.enemies ?? []).findIndex((e) => posEquals(e.pos, pos));
        if (existingIdx >= 0) {
          updateSelectedPreset((prev) => ({
            ...prev,
            enemies: (prev.enemies ?? []).filter((_, i) => i !== existingIdx),
          }));
          return;
        }
        if (!painterState.enemyDefId) {
          ctx.notify('warning', 'Brak wybranej definicji wroga/bossa w rejestrze.');
          return;
        }
        updateSelectedPreset((prev) => ({
          ...prev,
          enemies: [
            ...(prev.enemies ?? []),
            {
              definitionKind: painterState.enemyKind,
              definitionId: painterState.enemyDefId as EnemyId | BossId,
              pos,
            },
          ],
        }));
        return;
      }

      if (painterState.activeTool === 'place_interactable') {
        const existingIdx = (selectedPreset.interactables ?? []).findIndex((i) =>
          posEquals(i.pos, pos),
        );
        if (existingIdx >= 0) {
          updateSelectedPreset((prev) => ({
            ...prev,
            interactables: (prev.interactables ?? []).filter((_, i) => i !== existingIdx),
          }));
          return;
        }
        if (!painterState.interactableDefId) {
          ctx.notify('warning', 'Brak wybranej definicji obiektu interaktywnego w rejestrze.');
          return;
        }
        updateSelectedPreset((prev) => ({
          ...prev,
          interactables: [
            ...(prev.interactables ?? []),
            {
              interactableId: painterState.interactableDefId as InteractableId,
              pos,
            },
          ],
        }));
        return;
      }

      if (painterState.activeTool === 'erase_entity') {
        updateSelectedPreset((prev) => ({
          ...prev,
          enemies: (prev.enemies ?? []).filter((e) => !posEquals(e.pos, pos)),
          interactables: (prev.interactables ?? []).filter((i) => !posEquals(i.pos, pos)),
        }));
      }
    };

    canvas.addEventListener('pointerdown', (ev) => {
      const pos = getCell(ev);
      if (!pos) return;
      painterState.hoveredPos = pos;

      if (painterState.activeTool === 'paint_tile') {
        isDragPainting = true;
        activeDragTiles = [...selectedPreset.tiles];
        canvas.setPointerCapture(ev.pointerId);
        paintIntoBuffer(pos);
        redrawCanvas();
        return;
      }

      handleSingleClickTool(pos);
    });

    canvas.addEventListener('pointermove', (ev) => {
      const pos = getCell(ev);
      painterState.hoveredPos = pos;
      if (isDragPainting && pos && painterState.activeTool === 'paint_tile') {
        paintIntoBuffer(pos);
      }
      redrawCanvas();
    });

    const commitDragPaint = () => {
      if (!isDragPainting) return;
      isDragPainting = false;
      const finishedTiles = activeDragTiles;
      activeDragTiles = null;
      if (finishedTiles) {
        updateSelectedPreset(
          (prev) => ({ ...prev, tiles: finishedTiles }),
          `preset.${selectedPreset.id}.tiles`,
        );
      }
    };

    canvas.addEventListener('pointerup', commitDragPaint);
    canvas.addEventListener('pointercancel', commitDragPaint);
    canvas.addEventListener('pointerleave', () => {
      if (!isDragPainting) {
        painterState.hoveredPos = null;
        redrawCanvas();
      }
    });

    const losToggle = checkboxInput(
      painterState.showLosOverlay,
      'Podgląd 4-Ray LOS na żywo (z Hero Start do wskazanego kafelka)',
      (checked) => {
        painterState.showLosOverlay = checked;
        redrawCanvas();
      },
    );

    redrawCanvas();

    editorPane.appendChild(
      sectionCard(
        'Malowanie Siatki Areny (Kliknij lub Przeciągnij)',
        losToggle,
        toolButtonsBox,
        toolSubOptionsBox,
        el('div', { className: 'dev-canvas-stage' }, canvas),
        hoverTelemetryEl,
      ),
    );

    // 4. Listy umieszczonych przeciwników i obiektów interaktywnych
    const enemiesList = el('div', { className: 'dev-chip-list' });
    const placedEnemies = selectedPreset.enemies ?? [];
    if (placedEnemies.length === 0) {
      enemiesList.appendChild(
        el('span', { className: 'dev-field-hint', text: 'Brak umieszczonych wrogów/bossów.' }),
      );
    } else {
      placedEnemies.forEach((e, idx) => {
        const entry =
          e.definitionKind === 'boss' ? bossMap.get(e.definitionId) : enemyMap.get(e.definitionId);
        const removeBtn = el('button', {
          className: 'dev-chip-remove',
          text: '×',
          title: 'Usuń z presetu',
          onClick: () => {
            updateSelectedPreset((prev) => ({
              ...prev,
              enemies: (prev.enemies ?? []).filter((_, i) => i !== idx),
            }));
          },
        });
        removeBtn.type = 'button';

        enemiesList.appendChild(
          el(
            'span',
            { className: 'dev-chip' },
            `${e.definitionKind === 'boss' ? 'BOSS' : 'Wróg'}: ${entry?.name ?? e.definitionId} (${e.pos.x},${e.pos.y})`,
            removeBtn,
          ),
        );
      });
    }

    const interList = el('div', { className: 'dev-chip-list' });
    const placedInters = selectedPreset.interactables ?? [];
    if (placedInters.length === 0) {
      interList.appendChild(
        el('span', { className: 'dev-field-hint', text: 'Brak umieszczonych obiektów interaktywnych.' }),
      );
    } else {
      placedInters.forEach((inter, idx) => {
        const entry = interMap.get(inter.interactableId);
        const removeBtn = el('button', {
          className: 'dev-chip-remove',
          text: '×',
          title: 'Usuń z presetu',
          onClick: () => {
            updateSelectedPreset((prev) => ({
              ...prev,
              interactables: (prev.interactables ?? []).filter((_, i) => i !== idx),
            }));
          },
        });
        removeBtn.type = 'button';

        interList.appendChild(
          el(
            'span',
            { className: 'dev-chip' },
            `${entry?.name ?? inter.interactableId} (${inter.pos.x},${inter.pos.y})`,
            removeBtn,
          ),
        );
      });
    }

    editorPane.appendChild(
      sectionCard(
        'Rozmieszczone Jednostki i Obiekty na Presecie',
        null,
        fieldRow(`Przeciwnicy i Bossowie (${placedEnemies.length})`, enemiesList),
        fieldRow(`Obiekty Interaktywne (${placedInters.length})`, interList),
      ),
    );

    split.append(listPane, editorPane);
    container.appendChild(split);
  },
};
