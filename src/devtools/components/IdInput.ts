import { REGISTRY_META_BY_KEY, type RegistryKey } from '../api/types';
import { badge, btn, clearChildren, el } from './devDomHelpers';

const SLUG_RE = /^[a-z0-9_]+$/;

export interface IdInputOptions {
  readonly registryKey: RegistryKey;
  readonly currentId: string;
  readonly existingIds: readonly string[];
  readonly incomingReferenceCount?: number;
  readonly onRename: (newId: string) => { readonly ok: boolean; readonly error?: string };
}

/**
 * Kontrolka edycji/zmiany ID z zablokowanym prefiksem z ID_PREFIXES,
 * walidacją wzorca ^[a-z0-9_]+$ i kolizji oraz bezpiecznym zastosowaniem refaktoringu w całej paczce.
 */
export function renderIdInput(options: IdInputOptions): HTMLElement {
  const meta = REGISTRY_META_BY_KEY[options.registryKey];
  const prefix = meta.prefix;
  const currentSuffix = options.currentId.startsWith(prefix)
    ? options.currentId.slice(prefix.length)
    : options.currentId;

  const existingSet = new Set(options.existingIds);
  let draftSuffix = currentSuffix;

  const root = el('div', { className: 'dev-field-row' });

  const inputWrap = el('div', { className: 'dev-id-prefix-wrap' });
  const prefixChip = el('span', { className: 'dev-id-prefix', text: prefix });
  const slugInput = document.createElement('input');
  slugInput.type = 'text';
  slugInput.className = 'dev-input dev-input-mono';
  slugInput.value = draftSuffix;
  slugInput.placeholder = 'identyfikator_wpisu';
  inputWrap.append(prefixChip, slugInput);

  const statusRow = el('div', { className: 'dev-row' });

  const validateAndRenderStatus = () => {
    clearChildren(statusRow);
    const trimmed = draftSuffix.trim();
    const candidateId = `${prefix}${trimmed}`;

    if (trimmed.length === 0) {
      statusRow.appendChild(badge('Puste ID', 'error'));
      return;
    }
    if (!SLUG_RE.test(trimmed)) {
      statusRow.appendChild(badge('Dozwolone tylko [a-z0-9_]', 'error'));
      return;
    }
    if (candidateId === options.currentId) {
      statusRow.appendChild(badge('Aktualne ID', 'ok'));
      return;
    }
    if (existingSet.has(candidateId)) {
      statusRow.appendChild(badge('Kolizja ID w rejestrze!', 'error'));
      return;
    }

    const refCount = options.incomingReferenceCount ?? 0;
    const applyBtn = btn(
      refCount > 0 ? `Zmień ID (zaktualizuje ${refCount} ref.)` : 'Zastosuj nowe ID',
      () => {
        const res = options.onRename(candidateId);
        if (!res.ok && res.error) {
          clearChildren(statusRow);
          statusRow.appendChild(badge(res.error, 'error'));
        }
      },
      { size: 'sm', variant: 'gold' },
    );

    statusRow.append(badge('Poprawne — gotowe do zmiany', 'accent'), applyBtn);
  };

  slugInput.addEventListener('input', () => {
    draftSuffix = slugInput.value;
    validateAndRenderStatus();
  });

  validateAndRenderStatus();
  root.append(inputWrap, statusRow);
  return root;
}
