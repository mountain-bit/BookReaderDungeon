import { el } from './domHelpers';

export interface ProgressBarOptions {
  readonly label: string;
  readonly current: number;
  readonly max: number;
  readonly color: string;
  readonly sublabel?: string;
}

export function createProgressBar(options: ProgressBarOptions): HTMLElement {
  const safeMax = Math.max(1, options.max);
  const clamped = Math.max(0, Math.min(safeMax, options.current));
  const pct = Math.round((clamped / safeMax) * 100);

  const head = el(
    'div',
    { className: 'stat-bar-head' },
    el('span', { text: options.label }),
    el('span', {
      text: options.sublabel ?? `${Math.round(options.current)} / ${Math.round(options.max)}`,
    }),
  );

  const fill = el('div', {
    className: 'stat-bar-fill',
    style: {
      width: `${pct}%`,
      backgroundColor: options.color,
    },
  });

  const track = el('div', { className: 'stat-bar-track' }, fill);
  return el('div', { className: 'stat-bar' }, head, track);
}

export interface PipRowOptions {
  readonly label: string;
  readonly current: number;
  readonly max: number;
  readonly color: string;
}

export function createPipRow(options: PipRowOptions): HTMLElement {
  const total = Math.max(options.max, options.current, 0);
  const pips = el('div', { className: 'pip-list' });

  for (let i = 0; i < total; i += 1) {
    const filled = i < options.current;
    const pip = el('span', {
      className: filled ? 'pip filled' : 'pip',
      style: filled ? { backgroundColor: options.color, color: options.color } : undefined,
    });
    pips.appendChild(pip);
  }

  return el(
    'div',
    { className: 'pip-row' },
    el('span', { className: 'kv-label', text: `${options.label} (${options.current}/${options.max})` }),
    pips,
  );
}
