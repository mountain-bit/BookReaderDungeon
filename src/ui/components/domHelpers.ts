export type DomChild = Node | string | number | null | undefined | false;

export interface ElOptions {
  readonly className?: string;
  readonly id?: string;
  readonly text?: string;
  readonly title?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly dataset?: Readonly<Record<string, string>>;
  readonly style?: Partial<CSSStyleDeclaration>;
  readonly onClick?: (event: MouseEvent) => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: ElOptions,
  ...children: DomChild[]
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
    if (options.dataset) {
      for (const [k, v] of Object.entries(options.dataset)) {
        node.dataset[k] = v;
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

export type ButtonVariant = 'default' | 'primary' | 'accent' | 'success' | 'danger' | 'ghost';

export interface ButtonOptions {
  readonly variant?: ButtonVariant;
  readonly size?: 'sm' | 'md';
  readonly disabled?: boolean;
  readonly active?: boolean;
  readonly title?: string;
  readonly className?: string;
}

export function btn(
  label: string,
  onClick: (event: MouseEvent) => void,
  options: ButtonOptions = {},
): HTMLButtonElement {
  const classes = ['btn'];
  if (options.variant && options.variant !== 'default') {
    classes.push(`btn-${options.variant}`);
  }
  if (options.size === 'sm') {
    classes.push('btn-sm');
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

export interface BadgeOptions {
  readonly colorHex?: string;
  readonly title?: string;
  readonly className?: string;
}

export function badge(label: string, options: BadgeOptions = {}): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = options.className ? `badge ${options.className}` : 'badge';
  if (options.title) {
    span.title = options.title;
  }
  if (options.colorHex) {
    span.style.borderColor = `${options.colorHex}88`;
    span.style.backgroundColor = `${options.colorHex}22`;
    const dot = document.createElement('span');
    dot.className = 'trait-dot';
    dot.style.backgroundColor = options.colorHex;
    span.appendChild(dot);
  }
  span.appendChild(document.createTextNode(label));
  return span;
}

export function clearChildren(node: HTMLElement): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
