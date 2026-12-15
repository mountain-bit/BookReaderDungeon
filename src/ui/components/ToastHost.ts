import { el } from './domHelpers';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

interface ActiveToast {
  readonly node: HTMLElement;
  readonly timerId: number;
}

const MAX_TOASTS = 5;
const TOAST_TTL_MS = 3800;

export class ToastHost {
  readonly element: HTMLElement;
  private readonly active: ActiveToast[] = [];

  constructor() {
    this.element = el('div', { className: 'toast-stack' });
  }

  show(kind: ToastKind, message: string): void {
    const node = el('div', {
      className: `toast ${kind}`,
      text: message,
      onClick: () => {
        this.dismiss(node);
      },
    });

    const timerId = window.setTimeout(() => {
      this.dismiss(node);
    }, TOAST_TTL_MS);

    this.active.push({ node, timerId });
    this.element.appendChild(node);

    while (this.active.length > MAX_TOASTS) {
      const oldest = this.active.shift();
      if (oldest) {
        window.clearTimeout(oldest.timerId);
        oldest.node.remove();
      }
    }
  }

  private dismiss(node: HTMLElement): void {
    const idx = this.active.findIndex((item) => item.node === node);
    if (idx === -1) return;
    const entry = this.active[idx];
    if (entry) {
      window.clearTimeout(entry.timerId);
      entry.node.remove();
    }
    this.active.splice(idx, 1);
  }

  destroy(): void {
    for (const item of this.active) {
      window.clearTimeout(item.timerId);
      item.node.remove();
    }
    this.active.length = 0;
    this.element.remove();
  }
}
