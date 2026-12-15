import type { StudioDiffReport } from '../state/DiffService';
import { badge, btn, el, sectionCard } from './devDomHelpers';

export interface DiffModalOptions {
  readonly diff: StudioDiffReport;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly onConfirmSave: () => Promise<void>;
  readonly onClose: () => void;
}

function formatShortJson(val: unknown): string {
  if (val === undefined) return 'undefined';
  const str = JSON.stringify(val);
  return str.length > 90 ? `${str.slice(0, 87)}...` : str;
}

/**
 * Otwiera modal porównania zmian (Diff JSON przed/po) przed zapisem na dysk.
 */
export function openDiffModal(options: DiffModalOptions): HTMLElement {
  const { diff } = options;

  const backdrop = el('div', { className: 'dev-modal-backdrop' });
  const modal = el('div', { className: 'dev-modal' });

  const closeModal = () => {
    backdrop.remove();
    options.onClose();
  };

  const header = el(
    'div',
    { className: 'dev-modal-header' },
    el(
      'div',
      { className: 'dev-row' },
      el('strong', { text: 'Podgląd zmian przed zapisem (Diff)' }),
      badge(`+${diff.totalAdded}`, 'ok'),
      badge(`~${diff.totalModified}`, 'accent'),
      badge(`-${diff.totalRemoved}`, 'error'),
      badge(`Balans: ${diff.totalBalanceChanges}`, 'warn'),
    ),
    btn('Zamknij', closeModal, { size: 'sm', variant: 'ghost' }),
  );

  const body = el('div', { className: 'dev-modal-body' });

  if (options.errorCount > 0) {
    body.appendChild(
      el(
        'div',
        { className: 'dev-card', style: { borderColor: 'var(--dev-crimson)' } },
        el('strong', {
          text: `Zapis zablokowany: wykryto ${options.errorCount} błędów walidacji.`,
          style: { color: 'var(--dev-crimson)' },
        }),
        el('span', {
          className: 'dev-field-hint',
          text: 'Popraw wszystkie błędy w panelu walidacji zanim zapiszesz pliki JSON.',
        }),
      ),
    );
  }

  if (!diff.hasChanges) {
    body.appendChild(
      el('div', { className: 'dev-empty-state', text: 'Brak niezapisanych zmian względem wersji z dysku.' }),
    );
  } else {
    if (diff.manifestChanged) {
      const list = el('div', { className: 'dev-field-row' });
      for (const f of diff.manifestFieldDiffs) {
        list.appendChild(
          el('div', {
            className: 'dev-field-hint',
            text: `${f.path}: ${formatShortJson(f.before)} → ${formatShortJson(f.after)}`,
          }),
        );
      }
      body.appendChild(sectionCard('Manifest paczki', null, list));
    }

    for (const reg of diff.registries) {
      const list = el('div', { className: 'dev-field-row' });
      for (const item of reg.added) {
        list.appendChild(
          el('div', { className: 'dev-row' }, badge('+ Dodano', 'ok'), el('code', { text: `${item.id} (${item.name})` })),
        );
      }
      for (const item of reg.modified) {
        const fieldsText = item.changedFields
          .slice(0, 5)
          .map((f) => `${f.path}: ${formatShortJson(f.before)} → ${formatShortJson(f.after)}`)
          .join(' | ');
        list.appendChild(
          el(
            'div',
            { className: 'dev-field-row' },
            el('div', { className: 'dev-row' }, badge('~ Zmieniono', 'accent'), el('code', { text: `${item.id} (${item.name})` })),
            el('div', { className: 'dev-field-hint', text: fieldsText }),
          ),
        );
      }
      for (const item of reg.removed) {
        list.appendChild(
          el('div', { className: 'dev-row' }, badge('- Usunięto', 'error'), el('code', { text: `${item.id} (${item.name})` })),
        );
      }
      body.appendChild(sectionCard(`Rejestr: ${reg.label}`, null, list));
    }

    if (diff.libraries.length > 0) {
      const list = el('div', { className: 'dev-field-row' });
      for (const lib of diff.libraries) {
        list.appendChild(
          el('div', {
            className: 'dev-row',
          }, badge('~ Biblioteka', 'accent'), `${lib.label}: ${lib.beforeCount} → ${lib.afterCount} wpisów`),
        );
      }
      body.appendChild(sectionCard('Biblioteki', null, list));
    }

    if (diff.balanceChanges.length > 0) {
      const tableWrap = el('div', { className: 'dev-table-wrap' });
      const table = el('table', { className: 'dev-table' });
      const thead = el(
        'thead',
        undefined,
        el('tr', undefined, el('th', { text: 'Ścieżka' }), el('th', { text: 'Przed' }), el('th', { text: 'Po' })),
      );
      const tbody = el('tbody');
      for (const b of diff.balanceChanges) {
        tbody.appendChild(
          el(
            'tr',
            undefined,
            el('td', undefined, el('code', { text: b.path })),
            el('td', undefined, el('code', { text: formatShortJson(b.before) })),
            el('td', undefined, el('code', { text: formatShortJson(b.after) })),
          ),
        );
      }
      table.append(thead, tbody);
      tableWrap.appendChild(table);
      body.appendChild(sectionCard(`Konfiguracja Balansu (${diff.balanceChanges.length})`, null, tableWrap));
    }
  }

  const saveBtn = btn(
    'Zapisz zmiany na dysk (atomowo + backup)',
    () => {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Zapisywanie...';
      void options
        .onConfirmSave()
        .then(() => {
          closeModal();
        })
        .catch(() => {
          saveBtn.disabled = options.errorCount > 0;
          saveBtn.textContent = 'Zapisz zmiany na dysk (atomowo + backup)';
        });
    },
    {
      variant: 'success',
      disabled: options.errorCount > 0 || !diff.hasChanges,
    },
  );

  const footer = el(
    'div',
    { className: 'dev-modal-footer' },
    btn('Anuluj', closeModal, { variant: 'ghost' }),
    saveBtn,
  );

  modal.append(header, body, footer);
  backdrop.appendChild(modal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  document.body.appendChild(backdrop);
  return backdrop;
}
