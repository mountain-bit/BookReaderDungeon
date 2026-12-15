import type { RegistryKey, ValidationIssue } from '../api/types';
import { badge, btn, clearChildren, el, sectionCard } from './devDomHelpers';

export interface ValidationPanelOptions {
  readonly issues: readonly ValidationIssue[];
  readonly onSelectIssue: (issue: ValidationIssue) => void;
}

/**
 * Panel błędów i ostrzeżeń walidacji z filtrowaniem oraz skokiem do źródła problemu.
 */
export class ValidationPanel {
  private filter: 'all' | 'error' | 'warning' = 'all';
  private lastOptions: ValidationPanelOptions | null = null;

  constructor(private readonly container: HTMLElement) {}

  render(options: ValidationPanelOptions): void {
    this.lastOptions = options;
    clearChildren(this.container);

    const errors = options.issues.filter((i) => i.severity === 'error');
    const warnings = options.issues.filter((i) => i.severity === 'warning');

    const tabs = el(
      'div',
      { className: 'dev-tabs' },
      btn(
        `Wszystkie (${options.issues.length})`,
        () => {
          this.filter = 'all';
          if (this.lastOptions) this.render(this.lastOptions);
        },
        { size: 'sm', active: this.filter === 'all' },
      ),
      btn(
        `Błędy (${errors.length})`,
        () => {
          this.filter = 'error';
          if (this.lastOptions) this.render(this.lastOptions);
        },
        { size: 'sm', active: this.filter === 'error' },
      ),
      btn(
        `Ostrzeżenia (${warnings.length})`,
        () => {
          this.filter = 'warning';
          if (this.lastOptions) this.render(this.lastOptions);
        },
        { size: 'sm', active: this.filter === 'warning' },
      ),
    );

    const visible =
      this.filter === 'error'
        ? errors
        : this.filter === 'warning'
          ? warnings
          : options.issues;

    const listEl = el('div', { className: 'dev-field-row' });
    if (visible.length === 0) {
      listEl.appendChild(
        badge(
          errors.length === 0 ? 'Walidacja OK — brak problemów' : 'Brak wpisów dla wybranego filtra',
          errors.length === 0 ? 'ok' : 'default',
        ),
      );
    } else {
      for (const issue of visible) {
        const isErr = issue.severity === 'error';
        const row = el(
          'div',
          {
            className: 'dev-hook-item',
            style: {
              borderColor: isErr ? 'rgba(248, 113, 113, 0.45)' : 'rgba(251, 191, 36, 0.4)',
            },
          },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(isErr ? 'Błąd' : 'Ostrzeżenie', isErr ? 'error' : 'warn'),
            issue.entryId || issue.registry
              ? btn(
                  issue.entryId ?? String(issue.registry),
                  () => options.onSelectIssue(issue),
                  { size: 'sm', variant: 'ghost' },
                )
              : null,
          ),
          el('div', { text: issue.message, style: { fontSize: '11.5px' } }),
          issue.path
            ? el('div', { className: 'dev-field-hint', text: `Ścieżka: ${issue.path}` })
            : null,
        );
        listEl.appendChild(row);
      }
    }

    const headerBadges = el(
      'div',
      { className: 'dev-row' },
      errors.length > 0 ? badge(`${errors.length} błędów`, 'error') : badge('0 błędów', 'ok'),
      warnings.length > 0 ? badge(`${warnings.length} ostrz.`, 'warn') : null,
    );

    this.container.appendChild(sectionCard('Walidacja Paczki', headerBadges, tabs, listEl));
  }
}

export function isRegistryKeyString(val: unknown): val is RegistryKey {
  return (
    typeof val === 'string' &&
    [
      'domains',
      'classes',
      'weapons',
      'armors',
      'shields',
      'items',
      'feats',
      'abilities',
      'statuses',
      'enemies',
      'aiBehaviors',
      'bosses',
      'interactables',
      'vendors',
      'shelves',
      'decorations',
      'upgrades',
      'customers',
      'shopEvents',
    ].includes(val)
  );
}
