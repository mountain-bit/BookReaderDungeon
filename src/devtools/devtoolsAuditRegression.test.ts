import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT_PACK } from '../game/content';
import { MemoryStorageAdapter } from '../game/core/persistence/storageAdapter';
import { createGameRuntime } from '../game/runtime';
import { createDevContentApiService } from '../../vite-plugins/devContentApiPlugin';
import { DevApiClient } from './api/devApiClient';
import { DevSyncChannel } from './api/devSyncChannel';
import { createDefaultBalanceConfig, fromCoreContentPack } from './api/types';
import { numberInput } from './components/devDomHelpers';
import { DevDrawer } from './drawer/DevDrawer';
import { registerBooksDevModules } from './editors/books';
import { registerBookshopDevModules } from './editors/bookshop';
import { registerEnemyDevModules } from './editors/enemies';
import { registerHeroDevModules } from './editors/hero';
import { registerMapDevModules } from './editors/map';
import { StudioStore, defaultCompileAndValidate } from './state/StudioStore';
import { createEditorRegistry } from './studio/moduleRegistry';
import { StudioShell } from './studio/StudioShell';

interface FakeNodeLike {
  nodeType: number;
  tagName: string;
}

class FakeClassList {
  private readonly set = new Set<string>();
  constructor(private readonly owner: FakeNode) {}

  private sync(): void {
    this.owner._className = [...this.set].join(' ');
  }

  fromString(raw: string): void {
    this.set.clear();
    for (const part of String(raw || '').split(/\s+/)) {
      if (part) this.set.add(part);
    }
  }

  add(...classes: string[]): void {
    for (const c of classes) if (c) this.set.add(c);
    this.sync();
  }

  remove(...classes: string[]): void {
    for (const c of classes) this.set.delete(c);
    this.sync();
  }

  toggle(cls: string, force?: boolean): boolean {
    const has = force !== undefined ? force : !this.set.has(cls);
    if (has) this.set.add(cls);
    else this.set.delete(cls);
    this.sync();
    return has;
  }

  contains(cls: string): boolean {
    return this.set.has(cls);
  }
}

function makeFakeCtx2d(): Record<string, unknown> {
  const noop = () => undefined;
  return new Proxy(
    {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      measureText: (text: string) => ({ width: String(text || '').length * 7 }),
      setLineDash: noop,
    },
    {
      get(target, prop) {
        if (prop in target) {
          return target[prop as keyof typeof target];
        }
        return noop;
      },
    },
  );
}

class FakeNode implements FakeNodeLike {
  readonly nodeType: number;
  readonly tagName: string;
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<(ev: unknown) => void>>();
  style: Record<string, string> = {};
  _className = '';
  classList: FakeClassList;
  _textContent = '';
  id = '';
  type = '';
  value = '';
  checked = false;
  disabled = false;
  selected = false;
  open = false;
  width = 300;
  height = 150;
  dataset: Record<string, string> = {};
  scrollTop = 0;
  selectionStart: number | null = 0;
  selectionEnd: number | null = 0;
  private ctx2d: Record<string, unknown> | null = null;

  constructor(nodeType: number, tagName = '') {
    this.nodeType = nodeType;
    this.tagName = tagName.toUpperCase();
    this.classList = new FakeClassList(this);
  }

  get ownerDocument(): unknown {
    return globalThis.document;
  }

  get className(): string {
    return this._className;
  }

  set className(val: string) {
    this._className = String(val || '');
    this.classList.fromString(this._className);
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get children(): FakeNode[] {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get options(): FakeNode[] {
    return this.querySelectorAll('option');
  }

  get textContent(): string {
    if (this.nodeType === 3) return this._textContent;
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    this._textContent = String(val ?? '');
    if (this.nodeType === 1) {
      this.childNodes = [];
      if (this._textContent) {
        const textNode = new FakeNode(3);
        textNode._textContent = this._textContent;
        textNode.parentNode = this;
        this.childNodes.push(textNode);
      }
    }
  }

  get isConnected(): boolean {
    let cur: FakeNode | null = this;
    while (cur) {
      if (
        cur === (globalThis.document.body as unknown as FakeNode) ||
        cur === (globalThis.document.documentElement as unknown as FakeNode)
      ) {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  contains(other: FakeNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  appendChild<T extends FakeNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T extends FakeNode>(child: T, ref: FakeNode | null): T {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    return child;
  }

  append(...nodes: Array<FakeNode | string | number>): void {
    for (const n of nodes) {
      if (typeof n === 'string' || typeof n === 'number') {
        const t = new FakeNode(3);
        t._textContent = String(n);
        this.appendChild(t);
      } else if (n) {
        this.appendChild(n);
      }
    }
  }

  prepend(...nodes: Array<FakeNode | string | number>): void {
    const ref = this.firstChild;
    for (const n of nodes) {
      if (typeof n === 'string' || typeof n === 'number') {
        const t = new FakeNode(3);
        t._textContent = String(n);
        this.insertBefore(t, ref);
      } else if (n) {
        this.insertBefore(n, ref);
      }
    }
  }

  replaceChildren(...nodes: Array<FakeNode | string | number>): void {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  setAttribute(key: string, val: string): void {
    const str = String(val);
    this.attrs.set(key, str);
    if (key === 'class') this.className = str;
    if (key === 'id') this.id = str;
    if (key === 'type') this.type = str;
  }

  getAttribute(key: string): string | null {
    if (key === 'data-dev-focus-key' && this.dataset.devFocusKey !== undefined) {
      return this.dataset.devFocusKey;
    }
    return this.attrs.get(key) ?? null;
  }

  removeAttribute(key: string): void {
    this.attrs.delete(key);
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: Record<string, unknown>): boolean {
    ev.target = ev.target ?? this;
    ev.currentTarget = this;
    ev.stopPropagation = ev.stopPropagation ?? (() => undefined);
    ev.preventDefault = ev.preventDefault ?? (() => undefined);
    for (const fn of [...(this.listeners.get(String(ev.type)) ?? [])]) {
      fn(ev);
    }
    return true;
  }

  click(): void {
    this.dispatchEvent({ type: 'click', button: 0 });
  }

  focus(): void {
    (globalThis.document as { activeElement: unknown }).activeElement = this;
  }

  blur(): void {
    if ((globalThis.document as { activeElement: unknown }).activeElement === this) {
      (globalThis.document as { activeElement: unknown }).activeElement = null;
    }
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  getBoundingClientRect(): Record<string, number> {
    return { left: 0, top: 0, width: this.width || 300, height: this.height || 150, right: 300, bottom: 150 };
  }

  getContext(kind: string): unknown {
    if (kind === '2d') {
      if (!this.ctx2d) this.ctx2d = makeFakeCtx2d();
      return this.ctx2d;
    }
    return null;
  }

  querySelectorAll(sel: string): FakeNode[] {
    const out: FakeNode[] = [];
    const visit = (n: FakeNode) => {
      for (const c of n.children) {
        if (matchesSimpleSelector(c, sel)) out.push(c);
        visit(c);
      }
    };
    visit(this);
    return out;
  }

  querySelector(sel: string): FakeNode | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

function matchesSimpleSelector(el: FakeNode, sel: string): boolean {
  for (const part of sel.split(',').map((s) => s.trim())) {
    if (part.startsWith('.')) {
      if (el.classList.contains(part.slice(1))) return true;
    } else if (part.startsWith('#')) {
      if (el.id === part.slice(1)) return true;
    } else if (part.startsWith('[')) {
      const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (m && m[1]) {
        const attrVal = el.getAttribute(m[1]);
        if (m[2] === undefined ? attrVal !== null : attrVal === m[2]) return true;
      }
    } else if (el.tagName === part.toUpperCase()) {
      return true;
    }
  }
  return false;
}

describe('Regresje audytu DevTools (runtime DOM, API i Hot-Reload)', () => {
  const savedGlobals: Partial<Record<string, unknown>> = {};
  let fakeBody: FakeNode;

  function saveAndInstallFakeDom(): void {
    const keys = [
      'document',
      'window',
      'HTMLElement',
      'HTMLInputElement',
      'HTMLTextAreaElement',
      'HTMLSelectElement',
      'HTMLCanvasElement',
      'HTMLButtonElement',
      'Node',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ];
    for (const k of keys) {
      savedGlobals[k] = (globalThis as Record<string, unknown>)[k];
    }

    fakeBody = new FakeNode(1, 'body');
    const html = new FakeNode(1, 'html');
    html.appendChild(fakeBody);
    const winListeners = new Map<string, Set<(ev: unknown) => void>>();

    (globalThis as Record<string, unknown>).document = {
      body: fakeBody,
      documentElement: html,
      activeElement: null,
      createElement: (tag: string) => new FakeNode(1, tag),
      createElementNS: (_ns: string, tag: string) => new FakeNode(1, tag),
      createTextNode: (text: string) => {
        const node = new FakeNode(3);
        node._textContent = String(text);
        return node;
      },
      getElementById: (id: string) => fakeBody.querySelector(`#${id}`),
      querySelector: (sel: string) => fakeBody.querySelector(sel),
      querySelectorAll: (sel: string) => fakeBody.querySelectorAll(sel),
      addEventListener: (t: string, fn: (ev: unknown) => void) => fakeBody.addEventListener(t, fn),
      removeEventListener: (t: string, fn: (ev: unknown) => void) => fakeBody.removeEventListener(t, fn),
    };

    (globalThis as Record<string, unknown>).window = {
      addEventListener: (t: string, fn: (ev: unknown) => void) => {
        let set = winListeners.get(t);
        if (!set) {
          set = new Set();
          winListeners.set(t, set);
        }
        set.add(fn);
      },
      removeEventListener: (t: string, fn: (ev: unknown) => void) => {
        winListeners.get(t)?.delete(fn);
      },
      setTimeout: () => 1,
      clearTimeout: () => undefined,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => undefined,
      confirm: () => true,
      prompt: () => null,
      open: () => null,
    };

    (globalThis as Record<string, unknown>).requestAnimationFrame = () => 1;
    (globalThis as Record<string, unknown>).cancelAnimationFrame = () => undefined;
    (globalThis as Record<string, unknown>).HTMLElement = FakeNode;
    (globalThis as Record<string, unknown>).HTMLInputElement = FakeNode;
    (globalThis as Record<string, unknown>).HTMLTextAreaElement = FakeNode;
    (globalThis as Record<string, unknown>).HTMLSelectElement = FakeNode;
    (globalThis as Record<string, unknown>).HTMLCanvasElement = FakeNode;
    (globalThis as Record<string, unknown>).HTMLButtonElement = FakeNode;
    (globalThis as Record<string, unknown>).Node = FakeNode;
  }

  beforeEach(() => {
    saveAndInstallFakeDom();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(savedGlobals)) {
      if (v === undefined) {
        delete (globalThis as Record<string, unknown>)[k];
      } else {
        (globalThis as Record<string, unknown>)[k] = v;
      }
    }
  });

  it('numberInput nie emituje 0 dla pustego pola ani znaku "-" / ".", dopóki liczba nie jest kompletna', () => {
    const onChange = vi.fn();
    const input = numberInput(10, onChange) as unknown as FakeNode;

    for (const intermediate of ['', '   ', '-', '.', '-.']) {
      input.value = intermediate;
      input.dispatchEvent({ type: 'input' });
    }
    expect(onChange).not.toHaveBeenCalled();

    input.value = '42';
    input.dispatchEvent({ type: 'input' });
    expect(onChange).toHaveBeenLastCalledWith(42);

    input.value = '-3.5';
    input.dispatchEvent({ type: 'input' });
    expect(onChange).toHaveBeenLastCalledWith(-3.5);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('StudioShell zachowuje fokus, pozycję kursora i scrollTop podczas edycji pól tekstowych w tej samej encji', () => {
    const pack = fromCoreContentPack(DEFAULT_CONTENT_PACK);
    const balance = createDefaultBalanceConfig();
    const moduleRegistry = createEditorRegistry();
    registerBooksDevModules(moduleRegistry);
    registerHeroDevModules(moduleRegistry);
    registerEnemyDevModules(moduleRegistry);
    registerMapDevModules(moduleRegistry);
    registerBookshopDevModules(moduleRegistry);

    const store = new StudioStore({
      initialPack: pack,
      initialBalance: balance,
      baselinePack: pack,
      baselineBalance: balance,
      revision: 'test-rev',
      compileAndValidate: defaultCompileAndValidate,
    });

    const root = document.createElement('div');
    document.body.appendChild(root);
    const sync = new DevSyncChannel('test-focus-channel');
    const shell = new StudioShell({
      root,
      store,
      api: new DevApiClient(),
      sync,
      moduleRegistry,
    });

    try {
      // 1) Test edytora broni (input firing on every keystroke)
      store.setSection({ kind: 'registry', key: 'weapons' }, pack.registries.weapons[0]!.id);
      const editorPane = (root as unknown as FakeNode).querySelector('.dev-editor-pane')!;
      editorPane.scrollTop = 140;

      const weaponNameInput = editorPane
        .querySelectorAll('input')
        .find((i) => i.type === 'text' && !i.disabled && i.value.length > 0)!;
      expect(weaponNameInput).toBeDefined();

      weaponNameInput.focus();
      weaponNameInput.value = `${weaponNameInput.value}!`;
      weaponNameInput.setSelectionRange(5, 5);
      weaponNameInput.dispatchEvent({ type: 'input' });

      const activeAfterWeaponEdit = document.activeElement as unknown as FakeNode | null;
      expect(activeAfterWeaponEdit).not.toBeNull();
      expect(activeAfterWeaponEdit?.isConnected).toBe(true);
      expect(activeAfterWeaponEdit?.value).toBe(weaponNameInput.value);
      expect(activeAfterWeaponEdit?.selectionStart).toBe(5);
      expect(activeAfterWeaponEdit?.selectionEnd).toBe(5);
      expect((root as unknown as FakeNode).querySelector('.dev-editor-pane')?.scrollTop).toBe(140);

      // 2) Test edytora domeny (committed change event + scrollTop)
      store.setSection({ kind: 'registry', key: 'domains' }, 'domain:biology');
      const domainPane = (root as unknown as FakeNode).querySelector('.dev-editor-pane')!;
      domainPane.scrollTop = 185;

      const domainNameInput = domainPane
        .querySelectorAll('input')
        .find((i) => i.type === 'text' && !i.disabled && i.value === 'Biologia')!;
      expect(domainNameInput).toBeDefined();

      domainNameInput.focus();
      domainNameInput.value = 'Biologia Nowa';
      domainNameInput.setSelectionRange(8, 8);
      domainNameInput.dispatchEvent({ type: 'change' });

      const activeAfterDomainEdit = document.activeElement as unknown as FakeNode | null;
      expect(activeAfterDomainEdit).not.toBeNull();
      expect(activeAfterDomainEdit?.isConnected).toBe(true);
      expect(activeAfterDomainEdit?.value).toBe('Biologia Nowa');
      expect(activeAfterDomainEdit?.selectionStart).toBe(8);
      expect(activeAfterDomainEdit?.selectionEnd).toBe(8);
      expect((root as unknown as FakeNode).querySelector('.dev-editor-pane')?.scrollTop).toBe(185);
    } finally {
      shell.dispose();
      sync.close();
    }
  });

  it('DevDrawer.setPresets odświeża presety na żywo i render zachowuje scrollTop', () => {
    const runtime = createGameRuntime({
      storage: new MemoryStorageAdapter(),
      autoLoad: false,
      masterSeed: 1234,
    });
    const drawer = new DevDrawer(runtime, {
      presets: DEFAULT_CONTENT_PACK.libraries,
    });

    try {
      drawer.setOpen(true);
      const bodyEl = fakeBody.querySelector('.gbr-dev-body')!;
      expect(bodyEl).not.toBeNull();
      bodyEl.scrollTop = 240;

      drawer.setPresets({
        ...DEFAULT_CONTENT_PACK.libraries,
        bookPresets: [
          ...DEFAULT_CONTENT_PACK.libraries.bookPresets,
          {
            id: 'book_preset:audit_live_test',
            name: 'Live Audytowana Księga',
            level: 5,
            traits: [{ domainId: 'domain:biology', level: 5 }],
          },
        ],
      });

      const bodyAfter = fakeBody.querySelector('.gbr-dev-body')!;
      expect(bodyAfter.scrollTop).toBe(240);
      expect(fakeBody.textContent).toContain('Live Audytowana Księga');
    } finally {
      drawer.dispose();
      runtime.dispose();
    }
  });

  it('DevContentApiService zapisuje wyłącznie zmieniony plik nawet przy różnym białym formatowaniu i CRLF pozostałych plików', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gbr-audit-api-'));
    const dataDir = path.join(tempRoot, 'data');
    const backupDir = path.join(tempRoot, 'backups');

    try {
      await fs.cp(path.resolve(process.cwd(), 'src/game/content/data'), dataDir, {
        recursive: true,
      });

      // Wymuś końce linii CRLF w jednym z plików na dysku bez zmiany semantycznej JSON
      const weaponsPath = path.join(dataDir, 'weapons.json');
      const weaponsRaw = await fs.readFile(weaponsPath, 'utf8');
      await fs.writeFile(weaponsPath, weaponsRaw.replace(/\n/g, '\r\n'), 'utf8');

      const service = createDevContentApiService({
        contentDataDir: dataDir,
        backupDir,
      });

      const before = await service.getContent();
      expect(before.pack).not.toBeNull();
      expect(before.balance).not.toBeNull();

      const balanceBefore = before.balance as {
        bookshopPricing: { minAskingPrice: number };
      };
      const origMinPrice = balanceBefore.bookshopPricing.minAskingPrice;
      const mutatedBalance = structuredClone(before.balance) as {
        bookshopPricing: { minAskingPrice: number };
      };
      mutatedBalance.bookshopPricing.minAskingPrice = origMinPrice + 3;

      const saved = await service.saveContent({
        pack: before.pack,
        balance: mutatedBalance,
      });

      expect(saved.ok).toBe(true);
      expect(saved.changedFiles).toEqual(['balanceConfig.json']);
      expect(saved.backupId).not.toBeNull();

      const afterSave = await service.getContent();
      expect(
        (afterSave.balance as { bookshopPricing: { minAskingPrice: number } }).bookshopPricing
          .minAskingPrice,
      ).toBe(origMinPrice + 3);

      const restored = await service.restoreBackup(saved.backupId!);
      expect(restored.ok).toBe(true);

      const afterRestore = await service.getContent();
      expect(
        (afterRestore.balance as { bookshopPricing: { minAskingPrice: number } }).bookshopPricing
          .minAskingPrice,
      ).toBe(origMinPrice);
      expect(afterRestore.revision).toBe(before.revision);
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});
