import {
  REGISTRY_META_BY_KEY,
  type ReferenceEdge,
  type ReferenceGraph,
  type RegistryKey,
} from '../api/types';
import { badge, btn, clearChildren, el, sectionCard } from './devDomHelpers';
import { renderIdInput } from './IdInput';

export interface ReferenceGraphPanelOptions {
  readonly activeRegistryKey: RegistryKey | null;
  readonly selectedEntryId: string | null;
  readonly existingIdsInActiveRegistry: readonly string[];
  readonly graph: ReferenceGraph;
  readonly onNavigateTo: (registryKey: RegistryKey, entryId: string) => void;
  readonly onRenameId: (
    registryKey: RegistryKey,
    oldId: string,
    newId: string,
  ) => { readonly ok: boolean; readonly error?: string };
}

function lookupEdges(
  map: Readonly<Record<string, readonly ReferenceEdge[]>>,
  entryId: string,
  registryKey: RegistryKey | null,
): readonly ReferenceEdge[] {
  const direct = map[entryId];
  if (direct) return direct;
  if (registryKey) {
    const prefixed = map[`${registryKey}:${entryId}`];
    if (prefixed) return prefixed;
  }
  return [];
}

/**
 * Panel grafu referencji krzyżowych (`buildReferenceGraph`) wraz z bezpieczną zmianą ID w całej paczce.
 */
export function renderReferenceGraphPanel(
  container: HTMLElement,
  options: ReferenceGraphPanelOptions,
): void {
  clearChildren(container);

  if (!options.selectedEntryId || !options.activeRegistryKey) {
    container.appendChild(
      sectionCard(
        'Graf referencji',
        null,
        el('div', {
          className: 'dev-field-hint',
          text: 'Wybierz wpis z rejestru, aby zobaczyć powiązania i bezpiecznie zmienić ID.',
        }),
      ),
    );
    return;
  }

  const entryId = options.selectedEntryId;
  const regKey = options.activeRegistryKey;
  const outgoing = lookupEdges(options.graph.outgoingByNode, entryId, regKey);
  const incoming = lookupEdges(options.graph.incomingByNode, entryId, regKey);

  // Sekcja bezpiecznego rename ID
  const renameCard = sectionCard(
    'Zmień ID bezpiecznie w całej paczce',
    badge(`${incoming.length} ref.`, incoming.length > 0 ? 'warn' : 'default'),
    renderIdInput({
      registryKey: regKey,
      currentId: entryId,
      existingIds: options.existingIdsInActiveRegistry,
      incomingReferenceCount: incoming.length,
      onRename: (newId) => options.onRenameId(regKey, entryId, newId),
    }),
  );

  // Wychodzące
  const outList = el('div', { className: 'dev-field-row' });
  if (outgoing.length === 0) {
    outList.appendChild(el('span', { className: 'dev-field-hint', text: 'Ten wpis nie odwołuje się do innych ID.' }));
  } else {
    for (const edge of outgoing) {
      const targetMeta = REGISTRY_META_BY_KEY[edge.toRegistry];
      outList.appendChild(
        el(
          'div',
          { className: 'dev-row-between' },
          el('span', { className: 'dev-field-hint', text: `${edge.fieldPath} → ${targetMeta.label}` }),
          btn(
            edge.toId,
            () => options.onNavigateTo(edge.toRegistry, edge.toId),
            { size: 'sm', variant: 'ghost' },
          ),
        ),
      );
    }
  }
  const outCard = sectionCard(`Używa (${outgoing.length})`, null, outList);

  // Przychodzące
  const inList = el('div', { className: 'dev-field-row' });
  if (incoming.length === 0) {
    inList.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak innych wpisów wskazujących na to ID.' }));
  } else {
    for (const edge of incoming) {
      const fromLabel =
        edge.fromRegistry === 'libraries'
          ? 'Biblioteki'
          : REGISTRY_META_BY_KEY[edge.fromRegistry].label;
      inList.appendChild(
        el(
          'div',
          { className: 'dev-row-between' },
          el('span', { className: 'dev-field-hint', text: `${fromLabel} (${edge.fieldPath})` }),
          edge.fromRegistry !== 'libraries'
            ? btn(
                edge.fromId,
                () => {
                  if (edge.fromRegistry !== 'libraries') {
                    options.onNavigateTo(edge.fromRegistry, edge.fromId);
                  }
                },
                { size: 'sm', variant: 'ghost' },
              )
            : badge(edge.fromId, 'default'),
        ),
      );
    }
  }
  const inCard = sectionCard(`Używane przez (${incoming.length})`, null, inList);

  container.append(renameCard, outCard, inCard);
}
