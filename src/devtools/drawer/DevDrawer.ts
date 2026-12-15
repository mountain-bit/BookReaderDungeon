import './devDrawer.css';
import type {
  ArenaPresetBlueprint,
  ContentPackLibraries,
  HeroBuildPresetBlueprint,
} from '../../game/core/blueprints/contentPackTypes';
import { DevSandboxController } from '../../game/core/devtools/DevSandboxController';
import { calculateDerivedStats } from '../../game/core/hero/statCalculator';
import { serializeSaveState } from '../../game/core/persistence/saveSerializer';
import { clampBookLevel, toRomanLevel } from '../../game/core/shared/roman';
import type {
  BookDomainTrait,
  BookLevel,
  BossId,
  DomainId,
  DreamNodeType,
  EnemyId,
  EntityInstanceId,
  GamePhase,
  HeroClassId,
  StatusId,
} from '../../game/core/shared/types';
import type { GameRuntime } from '../../game/runtime';

export type DevDrawerTabId = 'bookshop' | 'arena' | 'combat' | 'save';

export interface DevDrawerOptions {
  readonly presets?: ContentPackLibraries;
  readonly container?: HTMLElement;
}

interface HotReloadLogEntry {
  readonly timeLabel: string;
  readonly warnings: readonly string[];
}

const PHASE_LABELS: Readonly<Record<GamePhase, string>> = {
  bookshop: 'Księgarnia',
  dream_ritual: 'Rytuał Snu',
  dream_map: 'Mapa Snu',
  dream_arena: 'Arena Walki',
  dream_vendor: 'Obóz Handlarzy',
  dream_summary: 'Podsumowanie Snu',
};

const NODE_TYPE_OPTIONS: readonly { readonly value: Exclude<DreamNodeType, 'vendor_camp'>; readonly label: string }[] = [
  { value: 'combat_arena', label: 'Arena Walki (combat_arena)' },
  { value: 'resource_grove', label: 'Gaj Zasobów (resource_grove)' },
  { value: 'elite_arena', label: 'Arena Elitarna (elite_arena)' },
  { value: 'boss_arena', label: 'Arena Bossa (boss_arena)' },
];

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createBtn(
  label: string,
  onClick: () => void,
  options: {
    readonly variant?: 'default' | 'primary' | 'gold' | 'success' | 'danger';
    readonly active?: boolean;
    readonly disabled?: boolean;
    readonly title?: string;
  } = {},
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  const classes = ['gbr-dev-btn'];
  if (options.variant && options.variant !== 'default') {
    classes.push(`gbr-dev-btn-${options.variant}`);
  }
  if (options.active) classes.push('is-active');
  b.className = classes.join(' ');
  b.textContent = label;
  b.disabled = Boolean(options.disabled);
  if (options.title) b.title = options.title;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function createBadge(
  label: string,
  variant: 'default' | 'ok' | 'warn' | 'error' | 'accent' = 'default',
): HTMLSpanElement {
  const cls = variant === 'default' ? 'gbr-dev-badge' : `gbr-dev-badge gbr-dev-badge-${variant}`;
  return createEl('span', cls, label);
}

function createField(label: string, control: HTMLElement): HTMLDivElement {
  const wrap = createEl('div', 'gbr-dev-field');
  wrap.append(createEl('label', 'gbr-dev-label', label), control);
  return wrap;
}

function createSelect(
  value: string,
  options: readonly { readonly value: string; readonly label: string }[],
  onChange: (next: string) => void,
): HTMLSelectElement {
  const sel = createEl('select', 'gbr-dev-select');
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === value) o.selected = true;
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function createNumInput(
  value: number,
  onInput: (next: number) => void,
  opts: { readonly min?: number; readonly max?: number; readonly step?: number } = {},
): HTMLInputElement {
  const input = createEl('input', 'gbr-dev-input gbr-dev-mono');
  input.type = 'number';
  input.value = String(value);
  if (opts.min !== undefined) input.min = String(opts.min);
  if (opts.max !== undefined) input.max = String(opts.max);
  if (opts.step !== undefined) input.step = String(opts.step);
  input.addEventListener('input', () => {
    const parsed = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(parsed)) {
      onInput(parsed);
    }
  });
  return input;
}

/**
 * Wysuwany z prawej strony panel debugowania na żywo w oknie gry (`[F9] DEV`).
 */
export class DevDrawer {
  private readonly runtime: GameRuntime;
  private readonly controller: DevSandboxController;
  private readonly hostContainer: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly drawerEl: HTMLElement;
  private readonly headerBadgesEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly bodyEl: HTMLElement;

  private presets: ContentPackLibraries;
  private isOpen = false;
  private activeTab: DevDrawerTabId = 'bookshop';
  private disposed = false;
  private statusMessage: { readonly kind: 'success' | 'error'; readonly text: string } | null = null;
  private readonly reloadLogs: HotReloadLogEntry[] = [];
  private readonly unsubscribers: Array<() => void> = [];

  // Stan formularzy między przerysowaniami
  private repInputValue = 100;
  private selectedBookPresetId = '';
  private bookPlacement: 'storage' | 'auto_shelf' = 'auto_shelf';
  private customBookLevel: BookLevel = 4;
  private customBookDomainId = '';

  private selectedHeroPresetId = '';
  private customHeroClassId = '';
  private customHeroLevel = 3;
  private selectedArenaPresetId = '';
  private arenaNodeType: Exclude<DreamNodeType, 'vendor_camp'> = 'combat_arena';
  private arenaThemeDomainId = '';
  private arenaBossId = '';
  private arenaEnemyIds: EnemyId[] = [];
  private arenaEnemyPickerId = '';
  private arenaDifficulty = 2;

  private selectedStatusId = '';
  private statusTurns = 2;
  private statusStacks = 1;
  private spawnEntityKind: 'enemy' | 'boss' = 'enemy';
  private spawnDefinitionId = '';
  private spawnX = 6;
  private spawnY = 4;
  private spawnLevel = 1;
  private killTargetEntityId = '';

  private saveJsonText = '';

  constructor(runtime: GameRuntime, options: DevDrawerOptions = {}) {
    this.runtime = runtime;
    this.presets = options.presets ?? {
      bookPresets: [],
      enemyWeaponProfiles: [],
      arenaPresets: [],
      heroBuildPresets: [],
    };
    this.controller = new DevSandboxController(runtime, {
      bookPresets: this.presets.bookPresets,
      persist: false,
    });
    this.hostContainer = options.container ?? document.body;

    this.toggleBtn = createEl('button', 'gbr-dev-toggle');
    this.toggleBtn.type = 'button';
    this.toggleBtn.title = 'Otwórz / zamknij Live Dev Drawer (F9)';
    this.toggleBtn.append(createEl('span', 'gbr-dev-toggle-dot'), document.createTextNode('[F9] DEV'));
    this.toggleBtn.addEventListener('click', () => this.toggle());

    this.drawerEl = createEl('aside', 'gbr-dev-drawer');
    this.drawerEl.setAttribute('aria-label', 'Live Dev Drawer');
    this.drawerEl.addEventListener('keydown', (event) => {
      if (event.key !== 'F9') {
        event.stopPropagation();
      }
    });

    this.headerBadgesEl = createEl('div', 'gbr-dev-row');
    const header = createEl('div', 'gbr-dev-header');
    const titleWrap = createEl('div', 'gbr-dev-title-wrap', '');
    titleWrap.append(createEl('span', 'gbr-dev-title', 'LIVE DEV DRAWER'), this.headerBadgesEl);
    const closeBtn = createBtn('Zamknij [F9]', () => this.setOpen(false));
    header.append(titleWrap, closeBtn);

    this.tabsEl = createEl('div', 'gbr-dev-tabs');
    this.bodyEl = createEl('div', 'gbr-dev-body');

    this.drawerEl.append(header, this.tabsEl, this.bodyEl);
    this.hostContainer.append(this.toggleBtn, this.drawerEl);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F9') {
        event.preventDefault();
        this.toggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    this.unsubscribers.push(() => window.removeEventListener('keydown', onKeyDown));

    this.unsubscribers.push(
      this.runtime.bus.on('state:changed', () => {
        if (!this.disposed && this.isOpen) {
          this.render();
        }
      }),
    );

    this.unsubscribers.push(
      this.runtime.bus.on('content:reloaded', (payload) => {
        if (this.disposed) return;
        const timeLabel = new Date().toLocaleTimeString();
        this.reloadLogs.unshift({
          timeLabel,
          warnings: [...payload.warnings],
        });
        if (this.reloadLogs.length > 15) {
          this.reloadLogs.length = 15;
        }
        if (this.isOpen) {
          this.render();
        }
      }),
    );

    if (!options.presets) {
      void this.tryHydratePresetsFromDevServer();
    }

    this.syncDefaultsFromRegistries();
    this.render();
  }

  private async tryHydratePresetsFromDevServer(): Promise<void> {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/__dev_api/content', { cache: 'no-store' });
      if (!res.ok || this.disposed) return;
      const data = (await res.json()) as {
        pack?: { libraries?: Partial<ContentPackLibraries> };
      };
      const libs = data.pack?.libraries;
      if (!libs || this.disposed) return;
      this.presets = {
        bookPresets: Array.isArray(libs.bookPresets) ? libs.bookPresets : [],
        enemyWeaponProfiles: Array.isArray(libs.enemyWeaponProfiles) ? libs.enemyWeaponProfiles : [],
        arenaPresets: Array.isArray(libs.arenaPresets) ? libs.arenaPresets : [],
        heroBuildPresets: Array.isArray(libs.heroBuildPresets) ? libs.heroBuildPresets : [],
      };
      this.controller.setBookPresets(this.presets.bookPresets);
      this.syncDefaultsFromRegistries();
      if (this.isOpen) this.render();
    } catch {
      // Brak dev serwera HTTP (np. produkcja lub testy) — ignoruj bezpiecznie
    }
  }

  private syncDefaultsFromRegistries(): void {
    const regs = this.runtime.getRegistries();
    const state = this.runtime.getState();

    if (this.presets.bookPresets.length > 0 && !this.selectedBookPresetId) {
      this.selectedBookPresetId = this.presets.bookPresets[0]?.id ?? '';
    }
    if (!this.customHeroClassId) {
      this.customHeroClassId = regs.classes.ids()[0] ?? '';
    }
    if (!this.arenaThemeDomainId) {
      this.arenaThemeDomainId = regs.domains.ids()[0] ?? '';
    }
    if (!this.arenaEnemyPickerId) {
      this.arenaEnemyPickerId = regs.enemies.ids()[0] ?? '';
    }
    if (!this.selectedStatusId) {
      this.selectedStatusId = regs.statuses.ids()[0] ?? '';
    }
    if (!this.spawnDefinitionId) {
      this.spawnDefinitionId =
        this.spawnEntityKind === 'boss'
          ? (regs.bosses.ids()[0] ?? '')
          : (regs.enemies.ids()[0] ?? '');
    }
    this.repInputValue = state.bookshop.reputation;
  }

  setPresets(presets: ContentPackLibraries): void {
    if (this.disposed) return;
    this.presets = presets;
    this.controller.setBookPresets(presets.bookPresets);
    this.syncDefaultsFromRegistries();
    if (this.isOpen) {
      this.render();
    }
  }

  toggle(): void {
    this.setOpen(!this.isOpen);
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.drawerEl.classList.toggle('is-open', open);
    this.toggleBtn.classList.toggle('is-open', open);
    if (open) {
      this.syncDefaultsFromRegistries();
      this.render();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.toggleBtn.remove();
    this.drawerEl.remove();
  }

  private runAction(label: string, fn: () => unknown): void {
    try {
      fn();
      this.statusMessage = { kind: 'success', text: label };
      this.runtime.bus.emit('toast', { kind: 'success', message: `[DEV] ${label}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.statusMessage = { kind: 'error', text: msg };
      this.runtime.bus.emit('toast', { kind: 'error', message: `[DEV] ${msg}` });
    }
    this.render();
  }

  private render(): void {
    const state = this.runtime.getState();

    // Nagłówek z fazą
    this.headerBadgesEl.replaceChildren(
      createBadge(PHASE_LABELS[state.phase] ?? state.phase, 'accent'),
      createBadge(`Dzień ${state.bookshop.day}`, 'default'),
    );

    // Zakładki
    const tabs: readonly { id: DevDrawerTabId; label: string }[] = [
      { id: 'bookshop', label: 'Księgarnia' },
      { id: 'arena', label: 'Szybka Arena' },
      { id: 'combat', label: 'Walka / Podgląd' },
      { id: 'save', label: 'Zapis & Hot-Reload' },
    ];

    this.tabsEl.replaceChildren(
      ...tabs.map((tab) => {
        const b = createEl('button', tab.id === this.activeTab ? 'gbr-dev-tab is-active' : 'gbr-dev-tab', tab.label);
        b.type = 'button';
        b.addEventListener('click', () => {
          this.activeTab = tab.id;
          if (tab.id === 'save' && !this.saveJsonText) {
            this.refreshExportJson();
          }
          this.render();
        });
        return b;
      }),
    );

    const contentNodes: HTMLElement[] = [];
    if (this.statusMessage) {
      contentNodes.push(
        createEl(
          'div',
          `gbr-dev-status-banner ${this.statusMessage.kind === 'error' ? 'is-error' : 'is-success'}`,
          this.statusMessage.text,
        ),
      );
    }

    if (this.activeTab === 'bookshop') {
      this.renderBookshopTab(contentNodes);
    } else if (this.activeTab === 'arena') {
      this.renderArenaTab(contentNodes);
    } else if (this.activeTab === 'combat') {
      this.renderCombatTab(contentNodes);
    } else {
      this.renderSaveTab(contentNodes);
    }

    const prevScrollTop = this.bodyEl.scrollTop;
    this.bodyEl.replaceChildren(...contentNodes);
    this.bodyEl.scrollTop = prevScrollTop;
  }

  private renderBookshopTab(out: HTMLElement[]): void {
    const state = this.runtime.getState();
    const regs = this.runtime.getRegistries();
    const shop = state.bookshop;

    // Ekonomia i Reputacja
    const econCard = createEl('div', 'gbr-dev-card');
    const econHead = createEl('div', 'gbr-dev-card-head');
    econHead.append(
      createEl('span', 'gbr-dev-card-title', 'Złoto & Reputacja'),
      createBadge(`${shop.gold}g • Rep ${shop.reputation} • Tier ${shop.shopTier}`, 'ok'),
    );
    const goldRow = createEl('div', 'gbr-dev-row');
    goldRow.append(
      createBtn('+100g', () => this.runAction('Dodano +100 złota.', () => this.controller.giveGold(100)), {
        variant: 'gold',
      }),
      createBtn('+1000g', () => this.runAction('Dodano +1000 złota.', () => this.controller.giveGold(1000)), {
        variant: 'gold',
      }),
      createBtn(
        'Odblokuj wszystkie domeny',
        () => this.runAction('Odblokowano wszystkie domeny i klasy.', () => this.controller.unlockAllDomains()),
        { variant: 'primary' },
      ),
    );

    const repInput = createNumInput(
      this.repInputValue,
      (v) => {
        this.repInputValue = Math.max(0, Math.round(v));
      },
      { min: 0, step: 10 },
    );
    repInput.style.flex = '1';
    const repRow = createEl('div', 'gbr-dev-row');
    repRow.append(
      repInput,
      createBtn(
        'Ustaw reputację',
        () => this.runAction(`Ustawiono reputację na ${this.repInputValue}.`, () => this.controller.setReputation(this.repInputValue)),
        { variant: 'primary' },
      ),
    );
    econCard.append(econHead, goldRow, createField('Ustaw reputację (reputation)', repRow));
    out.push(econCard);

    // Spawn książek
    const bookCard = createEl('div', 'gbr-dev-card');
    const bookHead = createEl('div', 'gbr-dev-card-head');
    bookHead.append(
      createEl('span', 'gbr-dev-card-title', 'Zespawnuj książkę'),
      createBadge(`${Object.keys(state.booksById).length} tomów`, 'default'),
    );
    bookCard.appendChild(bookHead);

    const placementSelect = createSelect(
      this.bookPlacement,
      [
        { value: 'auto_shelf', label: 'Na półkę (auto_shelf)' },
        { value: 'storage', label: 'Do magazynu (storage)' },
      ],
      (v) => {
        this.bookPlacement = v as 'storage' | 'auto_shelf';
      },
    );
    bookCard.appendChild(createField('Miejsce umieszczenia', placementSelect));

    if (this.presets.bookPresets.length > 0) {
      if (!this.presets.bookPresets.some((p) => p.id === this.selectedBookPresetId)) {
        this.selectedBookPresetId = this.presets.bookPresets[0]?.id ?? '';
      }
      const presetSelect = createSelect(
        this.selectedBookPresetId,
        this.presets.bookPresets.map((p) => ({
          value: p.id,
          label: `${p.name} (${toRomanLevel(clampBookLevel(p.level))})`,
        })),
        (v) => {
          this.selectedBookPresetId = v;
        },
      );
      presetSelect.style.flex = '1';
      const presetRow = createEl('div', 'gbr-dev-row');
      presetRow.append(
        presetSelect,
        createBtn(
          'Spawnuj preset',
          () =>
            this.runAction(`Dodano książkę z presetu ${this.selectedBookPresetId}.`, () =>
              this.controller.spawnBookFromPreset(this.selectedBookPresetId, this.bookPlacement),
            ),
          { variant: 'primary' },
        ),
      );
      bookCard.appendChild(createField('Z presetu (bookPresets)', presetRow));
    } else {
      bookCard.appendChild(createEl('div', 'gbr-dev-hint', 'Brak załadowanych bookPresets — użyj formularza poniżej.'));
    }

    const customLevelInput = createNumInput(
      this.customBookLevel,
      (v) => {
        this.customBookLevel = clampBookLevel(v);
      },
      { min: 1, max: 20, step: 1 },
    );
    const domainOpts = [
      { value: '', label: '— Zwykła książka (bez domeny) —' },
      ...regs.domains.getAll().map((d) => ({ value: d.id, label: d.name })),
    ];
    const customDomainSelect = createSelect(this.customBookDomainId, domainOpts, (v) => {
      this.customBookDomainId = v;
    });
    const customGrid = createEl('div', 'gbr-dev-grid-2');
    customGrid.append(
      createField('Poziom (1..20)', customLevelInput),
      createField('Domena (opcjonalna)', customDomainSelect),
    );
    bookCard.append(
      customGrid,
      createBtn(
        'Spawnuj niestandardową książkę',
        () => {
          const traits: BookDomainTrait[] = this.customBookDomainId
            ? [{ domainId: this.customBookDomainId as DomainId, level: this.customBookLevel }]
            : [];
          this.runAction(
            `Dodano książkę Lv ${toRomanLevel(this.customBookLevel)}.`,
            () =>
              this.controller.spawnCustomBook(
                this.customBookLevel,
                traits,
                undefined,
                this.bookPlacement,
              ),
          );
        },
        { variant: 'success' },
      ),
    );
    out.push(bookCard);

    // Meta-ulepszenia
    const upgCard = createEl('div', 'gbr-dev-card');
    const upgHead = createEl('div', 'gbr-dev-card-head');
    upgHead.append(
      createEl('span', 'gbr-dev-card-title', 'Meta-Ulepszenia (upgrades)'),
      createBadge(`${regs.upgrades.size} pozycji`, 'accent'),
    );
    upgCard.appendChild(upgHead);

    for (const upg of regs.upgrades.getAll()) {
      const currentLvl = state.meta.upgradeLevels[upg.id] ?? 0;
      const row = createEl('div', 'gbr-dev-upgrade-row');
      const top = createEl('div', 'gbr-dev-row-between');
      top.append(
        createEl('strong', undefined, upg.name),
        createBadge(`Lv ${currentLvl}/${upg.maxLevel}`, currentLvl > 0 ? 'ok' : 'default'),
      );

      const controls = createEl('div', 'gbr-dev-row');
      for (let lvl = 0; lvl <= upg.maxLevel; lvl += 1) {
        controls.appendChild(
          createBtn(
            String(lvl),
            () =>
              this.runAction(`${upg.name} -> Poziom ${lvl}`, () =>
                this.controller.setUpgradeLevel(upg.id, lvl),
              ),
            { active: currentLvl === lvl },
          ),
        );
      }

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = String(upg.maxLevel);
      slider.step = '1';
      slider.value = String(currentLvl);
      slider.style.flex = '1';
      slider.addEventListener('change', () => {
        const nextLvl = Math.max(0, Math.min(upg.maxLevel, Math.round(Number(slider.value))));
        this.runAction(`${upg.name} -> Poziom ${nextLvl}`, () =>
          this.controller.setUpgradeLevel(upg.id, nextLvl),
        );
      });
      controls.appendChild(slider);

      row.append(top, controls);
      upgCard.appendChild(row);
    }
    out.push(upgCard);
  }

  private renderArenaTab(out: HTMLElement[]): void {
    const regs = this.runtime.getRegistries();

    // Bohater
    const heroCard = createEl('div', 'gbr-dev-card');
    heroCard.appendChild(createEl('div', 'gbr-dev-card-head', '')).appendChild(
      createEl('span', 'gbr-dev-card-title', 'Konfiguracja Bohatera'),
    );

    const heroPresetOpts = [
      { value: '', label: '— Własna klasa i poziom —' },
      ...this.presets.heroBuildPresets.map((hp) => ({
        value: hp.id,
        label: `${hp.name} (Lv ${hp.level})`,
      })),
    ];
    heroCard.appendChild(
      createField(
        'Preset buildu (heroBuildPresets)',
        createSelect(this.selectedHeroPresetId, heroPresetOpts, (v) => {
          this.selectedHeroPresetId = v;
          const found = this.presets.heroBuildPresets.find((h) => h.id === v);
          if (found) {
            this.customHeroClassId = found.classId;
            this.customHeroLevel = found.level;
          }
          this.render();
        }),
      ),
    );

    const classOpts = regs.classes.getAll().map((c) => ({ value: c.id, label: c.name }));
    const heroGrid = createEl('div', 'gbr-dev-grid-2');
    heroGrid.append(
      createField(
        'Klasa bohatera',
        createSelect(this.customHeroClassId, classOpts, (v) => {
          this.customHeroClassId = v;
          if (this.selectedHeroPresetId) {
            this.selectedHeroPresetId = '';
            this.render();
          }
        }),
      ),
      createField(
        'Poziom bohatera',
        createNumInput(
          this.customHeroLevel,
          (v) => {
            this.customHeroLevel = Math.max(1, Math.min(20, Math.round(v)));
          },
          { min: 1, max: 20, step: 1 },
        ),
      ),
    );
    heroCard.appendChild(heroGrid);
    out.push(heroCard);

    // Arena i Wrogowie
    const arenaCard = createEl('div', 'gbr-dev-card');
    arenaCard.appendChild(createEl('div', 'gbr-dev-card-head', '')).appendChild(
      createEl('span', 'gbr-dev-card-title', 'Konfiguracja Areny i Przeciwników'),
    );

    const arenaPresetOpts = [
      { value: '', label: '— Generowana proceduralnie —' },
      ...this.presets.arenaPresets.map((ap) => ({
        value: ap.id,
        label: `${ap.name} (${ap.width}×${ap.height}, ${ap.nodeType})`,
      })),
    ];
    arenaCard.appendChild(
      createField(
        'Preset areny (arenaPresets)',
        createSelect(this.selectedArenaPresetId, arenaPresetOpts, (v) => {
          this.selectedArenaPresetId = v;
          const found = this.presets.arenaPresets.find((a) => a.id === v);
          if (found) {
            this.arenaNodeType = found.nodeType;
          }
          this.render();
        }),
      ),
    );

    const domainOpts = regs.domains.getAll().map((d) => ({ value: d.id, label: d.name }));
    const arenaMetaGrid = createEl('div', 'gbr-dev-grid-2');
    arenaMetaGrid.append(
      createField(
        'Typ węzła (nodeType)',
        createSelect(this.arenaNodeType, NODE_TYPE_OPTIONS, (v) => {
          this.arenaNodeType = v as Exclude<DreamNodeType, 'vendor_camp'>;
          if (this.selectedArenaPresetId) {
            this.selectedArenaPresetId = '';
            this.render();
          }
        }),
      ),
      createField(
        'Poziom trudności (difficultyLevel)',
        createNumInput(
          this.arenaDifficulty,
          (v) => {
            this.arenaDifficulty = Math.max(1, Math.round(v));
          },
          { min: 1, max: 30, step: 1 },
        ),
      ),
      createField(
        'Domena biomu (themeDomainId)',
        createSelect(this.arenaThemeDomainId, domainOpts, (v) => {
          this.arenaThemeDomainId = v;
        }),
      ),
      createField(
        'Boss (opcjonalny)',
        createSelect(
          this.arenaBossId,
          [
            { value: '', label: '— Brak / domyślny —' },
            ...regs.bosses.getAll().map((b) => ({ value: b.id, label: b.name })),
          ],
          (v) => {
            this.arenaBossId = v;
          },
        ),
      ),
    );
    arenaCard.appendChild(arenaMetaGrid);

    // Wybór jawnych wrogów
    const enemyChips = createEl('div', 'gbr-dev-row');
    if (this.arenaEnemyIds.length === 0) {
      enemyChips.appendChild(
        createEl('span', 'gbr-dev-hint', 'Pusta lista = domyślna obsada z presetu lub generatora.'),
      );
    } else {
      this.arenaEnemyIds.forEach((eId, idx) => {
        const name = regs.enemies.tryGet(eId)?.name ?? eId;
        const chip = createEl('span', 'gbr-dev-chip', name);
        const rm = createEl('button', undefined, '×');
        rm.type = 'button';
        rm.addEventListener('click', () => {
          this.arenaEnemyIds.splice(idx, 1);
          this.render();
        });
        chip.appendChild(rm);
        enemyChips.appendChild(chip);
      });
    }

    const enemyAddRow = createEl('div', 'gbr-dev-row');
    const enemySel = createSelect(
      this.arenaEnemyPickerId,
      regs.enemies.getAll().map((e) => ({ value: e.id, label: `${e.name} (koszt ${e.threatCost})` })),
      (v) => {
        this.arenaEnemyPickerId = v;
      },
    );
    enemySel.style.flex = '1';
    enemyAddRow.append(
      enemySel,
      createBtn(
        '+ Dodaj wroga',
        () => {
          if (this.arenaEnemyPickerId) {
            this.arenaEnemyIds.push(this.arenaEnemyPickerId as EnemyId);
            this.render();
          }
        },
        { variant: 'primary' },
      ),
    );
    arenaCard.append(createField('Wrogowie (opcjonalne nadpisanie)', enemyAddRow), enemyChips);

    const startBtn = createBtn(
      'Start Walki Teraz',
      () => {
        const heroPreset: HeroBuildPresetBlueprint | undefined = this.selectedHeroPresetId
          ? this.presets.heroBuildPresets.find((h) => h.id === this.selectedHeroPresetId)
          : undefined;
        const arenaPreset: ArenaPresetBlueprint | undefined = this.selectedArenaPresetId
          ? this.presets.arenaPresets.find((a) => a.id === this.selectedArenaPresetId)
          : undefined;

        this.runAction('Uruchomiono szybką arenę testową!', () => {
          this.controller.startInstantArena({
            heroPreset,
            classId: this.customHeroClassId
              ? (this.customHeroClassId as HeroClassId)
              : undefined,
            level: this.customHeroLevel,
            difficultyLevel: this.arenaDifficulty,
            arenaPreset,
            nodeType: this.arenaNodeType,
            themeDomainId: this.arenaThemeDomainId
              ? (this.arenaThemeDomainId as DomainId)
              : undefined,
            bossId: this.arenaBossId ? (this.arenaBossId as BossId) : undefined,
            enemyIds: this.arenaEnemyIds.length > 0 ? [...this.arenaEnemyIds] : undefined,
          });
        });
      },
      { variant: 'gold' },
    );
    startBtn.style.width = '100%';
    startBtn.style.padding = '8px';
    arenaCard.appendChild(startBtn);
    out.push(arenaCard);
  }

  private renderCombatTab(out: HTMLElement[]): void {
    const state = this.runtime.getState();
    const regs = this.runtime.getRegistries();
    const dream = state.activeDream;
    const hero = dream?.hero ?? null;
    const arena = dream?.activeArenaState ?? null;

    // Stan bohatera + leczenie + AP/MP + statusy
    const heroCard = createEl('div', 'gbr-dev-card');
    const heroHead = createEl('div', 'gbr-dev-card-head');
    heroHead.append(createEl('span', 'gbr-dev-card-title', 'Bohater & Statusy'));

    if (hero) {
      const derived = calculateDerivedStats(hero, regs, {}, this.runtime.getBalance().hero);
      heroHead.appendChild(
        createBadge(
          `HP ${hero.currentHp}/${derived.maxHp} • MP ${hero.currentMana}/${derived.maxMana}`,
          'ok',
        ),
      );
    } else {
      heroHead.appendChild(createBadge('Brak aktywnego bohatera', 'warn'));
    }
    heroCard.appendChild(heroHead);

    const vitalsRow = createEl('div', 'gbr-dev-row');
    vitalsRow.append(
      createBtn(
        'Pełne leczenie',
        () => this.runAction('Uleczono bohatera do pełna.', () => this.controller.healHeroFull()),
        { variant: 'success', disabled: !hero },
      ),
      createBtn(
        '+2 AP / +5 MP',
        () => this.runAction('Dodano +2 AP i +5 MP.', () => this.controller.grantCombatApMp(2, 5)),
        { variant: 'primary', disabled: !arena },
      ),
    );
    if (arena) {
      vitalsRow.appendChild(
        createBadge(`AP: ${arena.heroRemainingAp} • MP: ${arena.heroRemainingMp}`, 'accent'),
      );
    }
    heroCard.appendChild(vitalsRow);

    const statusGrid = createEl('div', 'gbr-dev-grid-2');
    statusGrid.append(
      createField(
        'Status',
        createSelect(
          this.selectedStatusId,
          regs.statuses.getAll().map((s) => ({ value: s.id, label: `${s.name} (${s.polarity})` })),
          (v) => {
            this.selectedStatusId = v;
          },
        ),
      ),
      createField(
        'Tury / Stacki',
        (() => {
          const row = createEl('div', 'gbr-dev-row');
          const tIn = createNumInput(
            this.statusTurns,
            (v) => {
              this.statusTurns = Math.max(1, Math.round(v));
            },
            { min: 1, max: 20, step: 1 },
          );
          tIn.style.width = '56px';
          const sIn = createNumInput(
            this.statusStacks,
            (v) => {
              this.statusStacks = Math.max(1, Math.round(v));
            },
            { min: 1, max: 20, step: 1 },
          );
          sIn.style.width = '56px';
          row.append(
            tIn,
            sIn,
            createBtn(
              'Nałóż',
              () =>
                this.runAction(`Nałożono status ${this.selectedStatusId}.`, () =>
                  this.controller.addHeroStatus(
                    this.selectedStatusId as StatusId,
                    this.statusTurns,
                    this.statusStacks,
                  ),
                ),
              { variant: 'primary', disabled: !hero || !this.selectedStatusId },
            ),
          );
          return row;
        })(),
      ),
    );
    heroCard.appendChild(statusGrid);

    if (hero && hero.statuses.length > 0) {
      const stList = createEl('div', 'gbr-dev-row');
      for (const st of hero.statuses) {
        const stName = regs.statuses.tryGet(st.statusId)?.name ?? st.statusId;
        const chip = createEl(
          'span',
          'gbr-dev-chip',
          `${stName} ×${st.stacks} (${st.remainingTurns}t)`,
        );
        const rm = createEl('button', undefined, '×');
        rm.type = 'button';
        rm.title = 'Usuń status';
        rm.addEventListener('click', () =>
          this.runAction(`Usunięto status ${stName}.`, () =>
            this.controller.removeHeroStatus(st.statusId),
          ),
        );
        chip.appendChild(rm);
        stList.appendChild(chip);
      }
      heroCard.appendChild(stList);
    }
    out.push(heroCard);

    // Arena: spawn i eliminacja wrogów
    const arenaCard = createEl('div', 'gbr-dev-card');
    const arenaHead = createEl('div', 'gbr-dev-card-head');
    arenaHead.append(
      createEl('span', 'gbr-dev-card-title', 'Arena & Wrogowie'),
      arena
        ? createBadge(`Tura ${arena.turn} • ${arena.enemies.length} wrogów`, 'accent')
        : createBadge('Brak aktywnej areny', 'warn'),
    );
    arenaCard.appendChild(arenaHead);

    const defPool =
      this.spawnEntityKind === 'boss'
        ? regs.bosses.getAll().map((b) => ({ value: b.id, label: b.name }))
        : regs.enemies.getAll().map((e) => ({ value: e.id, label: e.name }));
    if (!defPool.some((d) => d.value === this.spawnDefinitionId)) {
      this.spawnDefinitionId = defPool[0]?.value ?? '';
    }

    const spawnGrid = createEl('div', 'gbr-dev-grid-2');
    spawnGrid.append(
      createField(
        'Typ jednostki',
        createSelect(
          this.spawnEntityKind,
          [
            { value: 'enemy', label: 'Zwykły wróg (enemy)' },
            { value: 'boss', label: 'Boss (boss)' },
          ],
          (v) => {
            this.spawnEntityKind = v as 'enemy' | 'boss';
            this.spawnDefinitionId = '';
            this.render();
          },
        ),
      ),
      createField(
        'Definicja',
        createSelect(this.spawnDefinitionId, defPool, (v) => {
          this.spawnDefinitionId = v;
        }),
      ),
    );

    const coordRow = createEl('div', 'gbr-dev-row');
    const xIn = createNumInput(
      this.spawnX,
      (v) => {
        this.spawnX = Math.max(0, Math.round(v));
      },
      { min: 0, step: 1 },
    );
    xIn.style.width = '58px';
    const yIn = createNumInput(
      this.spawnY,
      (v) => {
        this.spawnY = Math.max(0, Math.round(v));
      },
      { min: 0, step: 1 },
    );
    yIn.style.width = '58px';
    const lvlIn = createNumInput(
      this.spawnLevel,
      (v) => {
        this.spawnLevel = Math.max(1, Math.round(v));
      },
      { min: 1, max: 30, step: 1 },
    );
    lvlIn.style.width = '58px';
    coordRow.append(
      createEl('span', 'gbr-dev-label', 'X:'),
      xIn,
      createEl('span', 'gbr-dev-label', 'Y:'),
      yIn,
      createEl('span', 'gbr-dev-label', 'Lv:'),
      lvlIn,
      createBtn(
        'Spawnuj',
        () =>
          this.runAction(`Zespawnowano ${this.spawnDefinitionId} na (${this.spawnX}, ${this.spawnY}).`, () =>
            this.controller.spawnEnemyInArena(
              this.spawnDefinitionId as EnemyId | BossId,
              this.spawnEntityKind,
              { x: this.spawnX, y: this.spawnY },
              this.spawnLevel,
            ),
          ),
        { variant: 'primary', disabled: !arena || !this.spawnDefinitionId },
      ),
    );
    arenaCard.append(spawnGrid, coordRow);

    if (arena && arena.enemies.length > 0) {
      if (!arena.enemies.some((e) => e.entityId === this.killTargetEntityId)) {
        this.killTargetEntityId = arena.enemies[0]?.entityId ?? '';
      }
      const killRow = createEl('div', 'gbr-dev-row');
      const killSel = createSelect(
        this.killTargetEntityId,
        arena.enemies.map((e) => ({
          value: e.entityId,
          label: `${e.name} (${e.currentHp}/${e.maxHp} HP @ ${e.pos.x},${e.pos.y})`,
        })),
        (v) => {
          this.killTargetEntityId = v;
        },
      );
      killSel.style.flex = '1';
      killRow.append(
        killSel,
        createBtn(
          'Zabij wybranego',
          () =>
            this.runAction(`Wyeliminowano ${this.killTargetEntityId}.`, () =>
              this.controller.killEnemyInArena(this.killTargetEntityId as EntityInstanceId),
            ),
          { variant: 'danger' },
        ),
      );
      arenaCard.appendChild(killRow);
    }

    arenaCard.appendChild(
      createBtn(
        'Wyczyść arenę (Otwórz Portal)',
        () => this.runAction('Wyczyszczono arenę i odblokowano portal.', () => this.controller.clearCurrentArena()),
        { variant: 'danger', disabled: !arena },
      ),
    );
    out.push(arenaCard);

    // Skok do fazy
    const phaseCard = createEl('div', 'gbr-dev-card');
    phaseCard.appendChild(createEl('div', 'gbr-dev-card-head', '')).appendChild(
      createEl('span', 'gbr-dev-card-title', 'Skok do fazy gry (jumpToPhase)'),
    );
    const phaseRow = createEl('div', 'gbr-dev-row');
    const jumpPhases: readonly GamePhase[] = [
      'bookshop',
      'dream_map',
      'dream_summary',
      'dream_ritual',
      'dream_vendor',
    ];
    for (const ph of jumpPhases) {
      phaseRow.appendChild(
        createBtn(
          PHASE_LABELS[ph],
          () => this.runAction(`Przełączono fazę na "${PHASE_LABELS[ph]}".`, () => this.controller.jumpToPhase(ph)),
          { active: state.phase === ph, variant: ph === 'bookshop' || ph === 'dream_map' || ph === 'dream_summary' ? 'primary' : 'default' },
        ),
      );
    }
    phaseCard.appendChild(phaseRow);
    out.push(phaseCard);
  }

  private refreshExportJson(): void {
    const serialized = serializeSaveState(this.runtime.getState());
    this.saveJsonText = JSON.stringify(JSON.parse(serialized), null, 2);
  }

  private renderSaveTab(out: HTMLElement[]): void {
    // Link do Studio
    const studioCard = createEl('div', 'gbr-dev-card');
    const studioRow = createEl('div', 'gbr-dev-row-between');
    studioRow.append(
      createEl('span', 'gbr-dev-card-title', 'Dev Content & Balance Studio'),
      createBtn(
        'Otwórz Dev Studio (/dev.html)',
        () => {
          window.open('/dev.html', '_blank', 'noopener');
        },
        { variant: 'gold' },
      ),
    );
    studioCard.appendChild(studioRow);
    out.push(studioCard);

    // Save JSON Eksport / Import
    const saveCard = createEl('div', 'gbr-dev-card');
    saveCard.appendChild(createEl('div', 'gbr-dev-card-head', '')).appendChild(
      createEl('span', 'gbr-dev-card-title', 'Zapis SaveGameState (JSON)'),
    );

    const saveArea = createEl('textarea', 'gbr-dev-textarea gbr-dev-mono');
    saveArea.value = this.saveJsonText;
    saveArea.placeholder = 'Kliknij "Eksportuj z gry", aby pobrać bieżący Save JSON, lub wklej własny JSON...';
    saveArea.addEventListener('input', () => {
      this.saveJsonText = saveArea.value;
    });

    const saveBtns = createEl('div', 'gbr-dev-row');
    saveBtns.append(
      createBtn(
        'Eksportuj z gry',
        () => {
          this.refreshExportJson();
          this.statusMessage = { kind: 'success', text: 'Wyeksportowano bieżący stan do pola JSON.' };
          this.render();
        },
        { variant: 'primary' },
      ),
      createBtn('Kopiuj Save JSON', () => {
        if (!this.saveJsonText) this.refreshExportJson();
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          void navigator.clipboard.writeText(this.saveJsonText).then(
            () => {
              this.statusMessage = { kind: 'success', text: 'Skopiowano Save JSON do schowka.' };
              this.render();
            },
            () => {
              this.statusMessage = { kind: 'error', text: 'Brak uprawnień schowka — skopiuj ręcznie z pola.' };
              this.render();
            },
          );
        } else {
          this.statusMessage = { kind: 'error', text: 'Schowek niedostępny — skopiuj ręcznie z pola.' };
          this.render();
        }
      }),
      createBtn(
        'Załaduj Save JSON',
        () => {
          const res = this.runtime.importSaveJson(this.saveJsonText);
          if (res.ok) {
            this.statusMessage = {
              kind: 'success',
              text:
                res.warnings.length > 0
                  ? `Wczytano zapis (${res.warnings.length} ostrzeżeń sanitizacji).`
                  : 'Wczytano zapis pomyślnie.',
            };
          } else {
            this.statusMessage = { kind: 'error', text: res.error };
          }
          this.render();
        },
        { variant: 'success' },
      ),
    );

    saveCard.append(saveBtns, saveArea);
    out.push(saveCard);

    // Log ostrzeżeń hot-reload
    const hrCard = createEl('div', 'gbr-dev-card');
    const hrHead = createEl('div', 'gbr-dev-card-head');
    const totalWarnings = this.reloadLogs.reduce((acc, entry) => acc + entry.warnings.length, 0);
    hrHead.append(
      createEl('span', 'gbr-dev-card-title', 'Ostatnie ostrzeżenia Hot-Reload'),
      createEl('div', 'gbr-dev-row', ''),
    );
    hrHead.lastChild?.appendChild(
      createBadge(
        `${this.reloadLogs.length} przeł. • ${totalWarnings} ostrz.`,
        totalWarnings > 0 ? 'warn' : 'ok',
      ),
    );
    if (this.reloadLogs.length > 0) {
      hrHead.lastChild?.appendChild(
        createBtn('Wyczyść', () => {
          this.reloadLogs.length = 0;
          this.render();
        }),
      );
    }
    hrCard.appendChild(hrHead);

    if (this.reloadLogs.length === 0) {
      hrCard.appendChild(
        createEl('div', 'gbr-dev-hint', 'Brak zdarzeń content:reloaded w tej sesji.'),
      );
    } else {
      for (const entry of this.reloadLogs) {
        const logRow = createEl('div', 'gbr-dev-upgrade-row');
        const head = createEl('div', 'gbr-dev-row-between');
        head.append(
          createEl('strong', undefined, `Przeładowano @ ${entry.timeLabel}`),
          createBadge(
            entry.warnings.length > 0 ? `${entry.warnings.length} ostrz.` : 'Czysto',
            entry.warnings.length > 0 ? 'warn' : 'ok',
          ),
        );
        logRow.appendChild(head);
        for (const w of entry.warnings) {
          logRow.appendChild(createEl('div', 'gbr-dev-hint', `• ${w}`));
        }
        hrCard.appendChild(logRow);
      }
    }
    out.push(hrCard);
  }
}

/**
 * Montuje nakładkę deweloperską `DevDrawer` (`[F9] DEV`) na żywej instancji `GameRuntime`
 * i zwraca funkcję czyszczącą (unmount).
 */
export function mountDevDrawer(
  runtime: GameRuntime,
  options?: { readonly presets?: ContentPackLibraries; readonly container?: HTMLElement },
): () => void {
  const drawer = new DevDrawer(runtime, options);
  return () => drawer.dispose();
}
