export type DevDomChild = Node | string | number | null | undefined | false;

export interface DevElOptions {
  readonly className?: string;
  readonly id?: string;
  readonly text?: string;
  readonly title?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly style?: Partial<CSSStyleDeclaration>;
  readonly onClick?: (event: MouseEvent) => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: DevElOptions,
  ...children: DevDomChild[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options) {
    if (options.className) node.className = options.className;
    if (options.id) node.id = options.id;
    if (options.text !== undefined) node.textContent = options.text;
    if (options.title) node.title = options.title;
    if (options.attrs) {
      for (const [k, v] of Object.entries(options.attrs)) {
        node.setAttribute(k, v);
      }
    }
    if (options.style) {
      Object.assign(node.style, options.style);
    }
    if (options.onClick) {
      (node as HTMLElement).addEventListener('click', options.onClick);
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }

  return node;
}

export function clearChildren(node: HTMLElement): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export type DevButtonVariant = 'default' | 'primary' | 'success' | 'gold' | 'danger' | 'ghost';

export interface DevButtonOptions {
  readonly variant?: DevButtonVariant;
  readonly size?: 'sm' | 'md';
  readonly disabled?: boolean;
  readonly active?: boolean;
  readonly title?: string;
  readonly className?: string;
}

export function btn(
  label: string,
  onClick: (event: MouseEvent) => void,
  options: DevButtonOptions = {},
): HTMLButtonElement {
  const classes = ['dev-btn'];
  if (options.variant && options.variant !== 'default') {
    classes.push(`dev-btn-${options.variant}`);
  }
  if (options.size === 'sm') {
    classes.push('dev-btn-sm');
  }
  if (options.active) {
    classes.push('is-active');
  }
  if (options.className) {
    classes.push(options.className);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = classes.join(' ');
  button.textContent = label;
  button.disabled = Boolean(options.disabled);
  if (options.title) {
    button.title = options.title;
  }
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(event);
  });
  return button;
}

export type DevBadgeVariant = 'default' | 'ok' | 'warn' | 'error' | 'accent';

export function badge(
  label: string,
  variant: DevBadgeVariant = 'default',
  title?: string,
): HTMLSpanElement {
  const cls = variant === 'default' ? 'dev-badge' : `dev-badge dev-badge-${variant}`;
  return el('span', { className: cls, text: label, title });
}

export function fieldRow(
  label: string,
  control: HTMLElement,
  options: { readonly inline?: boolean; readonly hint?: string } = {},
): HTMLDivElement {
  const row = el('div', {
    className: options.inline ? 'dev-field-row dev-field-row-inline' : 'dev-field-row',
  });
  const labelNode = el('label', { className: 'dev-field-label', text: label });
  row.appendChild(labelNode);

  if (options.hint) {
    const wrap = el('div', { className: 'dev-field-row' }, control, el('div', { className: 'dev-field-hint', text: options.hint }));
    row.appendChild(wrap);
  } else {
    row.appendChild(control);
  }
  return row;
}

export function textInput(
  value: string,
  onChange: (next: string) => void,
  options: {
    readonly placeholder?: string;
    readonly mono?: boolean;
    readonly disabled?: boolean;
    readonly listId?: string;
  } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = options.mono ? 'dev-input dev-input-mono' : 'dev-input';
  input.value = value;
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.disabled) input.disabled = true;
  if (options.listId) input.setAttribute('list', options.listId);
  input.addEventListener('input', () => {
    onChange(input.value);
  });
  return input;
}

export function textareaInput(
  value: string,
  onChange: (next: string) => void,
  options: {
    readonly placeholder?: string;
    readonly mono?: boolean;
    readonly rows?: number;
  } = {},
): HTMLTextAreaElement {
  const area = document.createElement('textarea');
  area.className = options.mono ? 'dev-textarea dev-textarea-mono' : 'dev-textarea';
  area.value = value;
  if (options.placeholder) area.placeholder = options.placeholder;
  if (options.rows) area.rows = options.rows;
  area.addEventListener('input', () => {
    onChange(area.value);
  });
  return area;
}

export function numberInput(
  value: number,
  onChange: (next: number) => void,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly disabled?: boolean;
  } = {},
): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'dev-input dev-input-mono';
  input.value = Number.isFinite(value) ? String(value) : '0';
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  if (options.disabled) input.disabled = true;
  input.addEventListener('input', () => {
    const raw = input.value.trim();
    if (raw === '' || raw === '-' || raw === '.' || raw === '-.') {
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  });
  return input;
}

export function checkboxInput(
  checked: boolean,
  label: string,
  onChange: (next: boolean) => void,
): HTMLLabelElement {
  const wrap = document.createElement('label');
  wrap.className = 'dev-checkbox-label';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = checked;
  box.addEventListener('change', () => {
    onChange(box.checked);
  });
  wrap.append(box, document.createTextNode(label));
  return wrap;
}

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
}

export function selectInput<T extends string = string>(
  value: T,
  options: readonly SelectOption<T>[],
  onChange: (next: T) => void,
): HTMLSelectElement {
  const select = document.createElement('select');
  select.className = 'dev-select';
  for (const opt of options) {
    const optEl = document.createElement('option');
    optEl.value = opt.value;
    optEl.textContent = opt.label;
    if (opt.value === value) {
      optEl.selected = true;
    }
    select.appendChild(optEl);
  }
  select.addEventListener('change', () => {
    onChange(select.value as T);
  });
  return select;
}

export function numberToCssHex(color: number): string {
  const safe = Number.isFinite(color) ? (Math.trunc(color) >>> 0) & 0xffffff : 0;
  return `#${safe.toString(16).padStart(6, '0')}`;
}

export function cssHexToNumber(cssHex: string): number {
  const clean = cssHex.trim().replace(/^#/, '');
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed & 0xffffff : 0;
}

/**
 * Kontrolka wyboru koloru dla 24-bitowych liczb RGB (`0x38bdf8`).
 */
export function colorNumberInput(
  value: number,
  onChange: (next: number) => void,
): HTMLDivElement {
  const cssVal = numberToCssHex(value);
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = cssVal;
  picker.style.width = '34px';
  picker.style.height = '28px';
  picker.style.border = '1px solid var(--dev-border)';
  picker.style.borderRadius = '4px';
  picker.style.background = 'transparent';
  picker.style.cursor = 'pointer';

  const hexText = textInput(
    cssVal,
    (txt) => {
      if (/^#?[0-9a-fA-F]{6}$/.test(txt.trim())) {
        const num = cssHexToNumber(txt);
        picker.value = numberToCssHex(num);
        onChange(num);
      }
    },
    { mono: true },
  );
  hexText.style.width = '92px';

  picker.addEventListener('input', () => {
    const num = cssHexToNumber(picker.value);
    hexText.value = numberToCssHex(num);
    onChange(num);
  });

  return el('div', { className: 'dev-row' }, picker, hexText);
}

export function sectionCard(
  title: string,
  headerActions?: HTMLElement | null,
  ...children: DevDomChild[]
): HTMLDivElement {
  const card = el('div', { className: 'dev-card' });
  const header = el(
    'div',
    { className: 'dev-card-header' },
    el('span', { className: 'dev-card-title', text: title }),
    headerActions ?? null,
  );
  card.appendChild(header);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      card.appendChild(document.createTextNode(String(child)));
    } else {
      card.appendChild(child);
    }
  }
  return card;
}
