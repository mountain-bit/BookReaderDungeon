import {
  REGISTRY_META_BY_KEY,
  type ContentEntryJson,
  type RegistryKey,
} from '../api/types';
import { badge, btn, clearChildren, el } from './devDomHelpers';

export interface SingleIdPickerOptions {
  readonly mode: 'single';
  readonly registryKey: RegistryKey;
  readonly entries: readonly ContentEntryJson[];
  readonly value: string | undefined;
  readonly allowEmpty?: boolean;
  readonly emptyLabel?: string;
  readonly onChange: (nextId: string | undefined) => void;
  readonly onJumpToEntry?: (registryKey: RegistryKey, entryId: string) => void;
}

export interface MultiIdPickerOptions {
  readonly mode: 'multi';
  readonly registryKey: RegistryKey;
  readonly entries: readonly ContentEntryJson[];
  readonly value: readonly string[];
  readonly onChange: (nextIds: readonly string[]) => void;
  readonly onJumpToEntry?: (registryKey: RegistryKey, entryId: string) => void;
}

export type IdPickerOptions = SingleIdPickerOptions | MultiIdPickerOptions;

/**
 * Komponent wyboru pojedynczego lub wielu ID z konkretnego rejestru:
 * posiada wyszukiwarkę, badge walidacji istnienia oraz przycisk „Skocz do wpisu”.
 */
export function renderIdPicker(options: IdPickerOptions): HTMLElement {
  const meta = REGISTRY_META_BY_KEY[options.registryKey];
  const entryMap = new Map(options.entries.map((e) => [e.id, e]));

  const root = el('div', { className: 'dev-field-row' });
  let filterText = '';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'dev-input';
  searchInput.placeholder = `Szukaj w "${meta.label}" (${meta.prefix})...`;

  const body = el('div', { className: 'dev-field-row' });

  const getFilteredEntries = (): readonly ContentEntryJson[] => {
    const q = filterText.trim().toLowerCase();
    if (!q) return options.entries;
    return options.entries.filter(
      (e) => e.id.toLowerCase().includes(q) || e.name.toLowerCase().includes(q),
    );
  };

  const renderBody = () => {
    clearChildren(body);
    const filtered = getFilteredEntries();

    if (options.mode === 'single') {
      const currentVal = options.value ?? '';
      const row = el('div', { className: 'dev-row' });
      const select = document.createElement('select');
      select.className = 'dev-select';
      select.style.flex = '1';

      if (options.allowEmpty !== false) {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = options.emptyLabel ?? '— brak —';
        if (!currentVal) emptyOpt.selected = true;
        select.appendChild(emptyOpt);
      }

      if (currentVal && !entryMap.has(currentVal)) {
        const missingOpt = document.createElement('option');
        missingOpt.value = currentVal;
        missingOpt.textContent = `⚠ [Brakujący] ${currentVal}`;
        missingOpt.selected = true;
        select.appendChild(missingOpt);
      }

      for (const entry of filtered) {
        const opt = document.createElement('option');
        opt.value = entry.id;
        opt.textContent = `${entry.name} (${entry.id})`;
        if (entry.id === currentVal) opt.selected = true;
        select.appendChild(opt);
      }

      select.addEventListener('change', () => {
        const next = select.value.trim();
        options.onChange(next.length > 0 ? next : undefined);
      });

      row.appendChild(select);

      if (currentVal) {
        const exists = entryMap.has(currentVal);
        row.appendChild(
          exists
            ? badge('OK', 'ok', 'Wpis istnieje w rejestrze')
            : badge('Brak!', 'error', `Nie znaleziono "${currentVal}" w rejestrze ${meta.label}`),
        );
        if (exists && options.onJumpToEntry) {
          row.appendChild(
            btn(
              'Skocz do wpisu',
              () => options.onJumpToEntry?.(options.registryKey, currentVal),
              { size: 'sm', variant: 'ghost' },
            ),
          );
        }
      }

      body.appendChild(row);
      return;
    }

    // Tryb multi-select
    const selectedSet = new Set(options.value);
    const chips = el('div', { className: 'dev-chip-list' });
    if (options.value.length === 0) {
      chips.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak wybranych pozycji.' }));
    } else {
      for (const id of options.value) {
        const found = entryMap.get(id);
        const chip = el('span', {
          className: 'dev-chip',
          style: found
            ? undefined
            : {
                borderColor: 'var(--dev-crimson)',
                backgroundColor: 'rgba(248, 113, 113, 0.16)',
                color: '#fee2e2',
              },
        });
        chip.appendChild(
          document.createTextNode(found ? `${found.name} (${id})` : `⚠ ${id}`),
        );

        if (found && options.onJumpToEntry) {
          const jumpBtn = el('button', {
            className: 'dev-chip-remove',
            text: '↗',
            title: 'Skocz do wpisu',
            onClick: () => options.onJumpToEntry?.(options.registryKey, id),
          });
          jumpBtn.type = 'button';
          chip.appendChild(jumpBtn);
        }

        const removeBtn = el('button', {
          className: 'dev-chip-remove',
          text: '×',
          title: 'Usuń z listy',
          onClick: () => {
            options.onChange(options.value.filter((x) => x !== id));
          },
        });
        removeBtn.type = 'button';
        chip.appendChild(removeBtn);
        chips.appendChild(chip);
      }
    }

    const addRow = el('div', { className: 'dev-row' });
    const addSelect = document.createElement('select');
    addSelect.className = 'dev-select';
    addSelect.style.flex = '1';

    const available = filtered.filter((e) => !selectedSet.has(e.id));
    const placeholderOpt = document.createElement('option');
    placeholderOpt.value = '';
    placeholderOpt.textContent =
      available.length > 0 ? '+ Dodaj wpis z listy...' : 'Brak kolejnych wpisów';
    addSelect.appendChild(placeholderOpt);

    for (const entry of available) {
      const opt = document.createElement('option');
      opt.value = entry.id;
      opt.textContent = `${entry.name} (${entry.id})`;
      addSelect.appendChild(opt);
    }

    addSelect.addEventListener('change', () => {
      if (!addSelect.value) return;
      options.onChange([...options.value, addSelect.value]);
    });

    addRow.appendChild(addSelect);
    body.append(chips, addRow);
  };

  searchInput.addEventListener('input', () => {
    filterText = searchInput.value;
    renderBody();
  });

  renderBody();
  root.append(searchInput, body);
  return root;
}
