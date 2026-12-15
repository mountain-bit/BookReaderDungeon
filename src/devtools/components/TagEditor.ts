import { btn, clearChildren, el } from './devDomHelpers';

export interface TagEditorOptions {
  readonly tags: readonly string[];
  readonly suggestions: readonly string[];
  readonly onChange: (nextTags: readonly string[]) => void;
}

let datalistCounter = 0;

/**
 * Edytor tagów z chipami i autouzupełnianiem ze wszystkich tagów paczki.
 */
export function renderTagEditor(options: TagEditorOptions): HTMLElement {
  datalistCounter += 1;
  const datalistId = `dev-tags-datalist-${datalistCounter}`;

  const root = el('div', { className: 'dev-field-row' });
  const chipsContainer = el('div', { className: 'dev-chip-list' });

  const datalist = document.createElement('datalist');
  datalist.id = datalistId;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'dev-input';
  input.placeholder = 'Dodaj tag i naciśnij Enter...';
  input.setAttribute('list', datalistId);

  const renderChips = () => {
    clearChildren(chipsContainer);
    clearChildren(datalist);

    const activeSet = new Set(options.tags);
    for (const s of options.suggestions) {
      if (!activeSet.has(s)) {
        const opt = document.createElement('option');
        opt.value = s;
        datalist.appendChild(opt);
      }
    }

    if (options.tags.length === 0) {
      chipsContainer.appendChild(
        el('span', { className: 'dev-field-hint', text: 'Brak przypisanych tagów.' }),
      );
      return;
    }

    for (const tag of options.tags) {
      const removeBtn = el('button', {
        className: 'dev-chip-remove',
        text: '×',
        title: `Usuń tag "${tag}"`,
        onClick: () => {
          options.onChange(options.tags.filter((t) => t !== tag));
        },
      });
      removeBtn.type = 'button';
      const chip = el('span', { className: 'dev-chip' }, tag, removeBtn);
      chipsContainer.appendChild(chip);
    }
  };

  const addTag = () => {
    const clean = input.value.trim();
    if (!clean) return;
    if (!options.tags.includes(clean)) {
      options.onChange([...options.tags, clean]);
    }
    input.value = '';
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    }
  });

  const addRow = el(
    'div',
    { className: 'dev-row' },
    el('div', { style: { flex: '1' } }, input),
    btn('+ Dodaj tag', addTag, { size: 'sm', variant: 'primary' }),
  );

  renderChips();
  root.append(chipsContainer, addRow, datalist);
  return root;
}
