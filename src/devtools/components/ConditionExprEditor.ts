import type {
  ComparisonOp,
  ConditionActorTarget,
  ConditionExpr,
  ConditionTagTarget,
} from '../../game/core/blueprints/dsl/condition';
import { formatFormula, parseFormula } from '../../game/core/blueprints/dsl/formula';
import type { ContentPackJson } from '../api/types';
import {
  btn,
  checkboxInput,
  clearChildren,
  el,
  numberInput,
  selectInput,
  textInput,
  type SelectOption,
} from './devDomHelpers';
import { renderIdPicker } from './IdPicker';

export interface ConditionExprEditorOptions {
  readonly condition: ConditionExpr;
  readonly pack?: ContentPackJson;
  readonly onChange: (next: ConditionExpr) => void;
}

const CONDITION_KIND_OPTIONS: readonly SelectOption<ConditionExpr['kind']>[] = [
  { value: 'always', label: 'Zawsze (always)' },
  { value: 'and', label: 'I / Wszystkie (AND)' },
  { value: 'or', label: 'LUB / Dowolny (OR)' },
  { value: 'not', label: 'NIE / Negacja (NOT)' },
  { value: 'compare', label: 'Porównanie formuł (compare)' },
  { value: 'flag', label: 'Flaga kontekstu (flag)' },
  { value: 'eq_enum', label: 'Wartość enum (eq_enum)' },
  { value: 'has_tag', label: 'Posiada tag (has_tag)' },
  { value: 'has_status', label: 'Ma status (has_status)' },
  { value: 'hero_level_cmp', label: 'Poziom bohatera (hero_level_cmp)' },
  { value: 'hero_has_feat', label: 'Bohater ma feat (hero_has_feat)' },
  { value: 'hero_domain_level_cmp', label: 'Poziom domeny bohatera' },
  { value: 'book_has_domain', label: 'Książka ma domenę' },
  { value: 'armor_weight_in', label: 'Klasa wagowa zbroi' },
  { value: 'weapon_handedness_eq', label: 'Chwyt broni (1H / 2H)' },
  { value: 'weapon_ap_cost_eq', label: 'Koszt AP broni' },
  { value: 'has_shield_equipped', label: 'Czy ma założoną tarczę' },
  { value: 'shield_is_active', label: 'Czy tarcza jest aktywna' },
  { value: 'interactable_id_in', label: 'ID obiektu areny (interactable_id_in)' },
];

const CMP_OPS: readonly SelectOption<ComparisonOp>[] = [
  { value: 'eq', label: '==' },
  { value: 'neq', label: '!=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
];

const ACTOR_TARGETS: readonly SelectOption<ConditionActorTarget>[] = [
  { value: 'self', label: 'self' },
  { value: 'actor', label: 'actor' },
  { value: 'attacker', label: 'attacker' },
  { value: 'target', label: 'target' },
  { value: 'defender', label: 'defender' },
  { value: 'hero', label: 'hero' },
  { value: 'caster', label: 'caster' },
  { value: 'killer', label: 'killer' },
  { value: 'victim', label: 'victim' },
];

const TAG_TARGETS: readonly SelectOption<ConditionTagTarget>[] = [
  { value: 'weapon', label: 'weapon' },
  { value: 'armor', label: 'armor' },
  { value: 'shield', label: 'shield' },
  { value: 'hero_class', label: 'hero_class' },
  { value: 'ability', label: 'ability' },
  { value: 'interactable', label: 'interactable' },
  { value: 'self', label: 'self' },
];

function createDefaultCondition(kind: ConditionExpr['kind']): ConditionExpr {
  switch (kind) {
    case 'always':
      return { kind: 'always', value: true };
    case 'and':
      return { kind: 'and', conditions: [{ kind: 'always', value: true }] };
    case 'or':
      return { kind: 'or', conditions: [{ kind: 'always', value: true }] };
    case 'not':
      return { kind: 'not', condition: { kind: 'always', value: true } };
    case 'compare':
      return { kind: 'compare', left: { kind: 'var', path: 'self.hpRatio' }, op: 'lte', right: 0.5 };
    case 'flag':
      return { kind: 'flag', name: 'isFirstSwitchThisTurn', expected: true };
    case 'eq_enum':
      return { kind: 'eq_enum', field: 'attackCategory', value: 'melee' };
    case 'has_tag':
      return { kind: 'has_tag', target: 'weapon', tag: 'blade', match: 'any' };
    case 'has_status':
      return { kind: 'has_status', target: 'target', statusId: 'status:burn', match: 'any' };
    case 'hero_level_cmp':
      return { kind: 'hero_level_cmp', op: 'gte', value: 3 };
    case 'hero_has_feat':
      return { kind: 'hero_has_feat', featId: 'feat:example' };
    case 'hero_domain_level_cmp':
      return { kind: 'hero_domain_level_cmp', domainId: 'domain:botany', op: 'gte', value: 2 };
    case 'book_has_domain':
      return { kind: 'book_has_domain', domainId: 'domain:botany', minLevel: 1 };
    case 'armor_weight_in':
      return { kind: 'armor_weight_in', weights: ['light'] };
    case 'weapon_handedness_eq':
      return { kind: 'weapon_handedness_eq', handedness: 'one_handed', slot: 'active' };
    case 'weapon_ap_cost_eq':
      return { kind: 'weapon_ap_cost_eq', apCost: 2 };
    case 'has_shield_equipped':
      return { kind: 'has_shield_equipped', expected: true };
    case 'shield_is_active':
      return { kind: 'shield_is_active', expected: true };
    case 'interactable_id_in':
      return { kind: 'interactable_id_in', ids: [] };
  }
}

/**
 * Rekurencyjny kreator drzewa warunków `ConditionExpr` z operatorami `AND / OR / NOT`
 * oraz wszystkimi typowanymi predykatami DSL.
 */
export function renderConditionExprEditor(options: ConditionExprEditorOptions): HTMLElement {
  const root = el('div', { className: 'dev-cond-node' });

  const renderNode = (
    node: ConditionExpr,
    onUpdate: (next: ConditionExpr) => void,
    onRemove?: () => void,
  ): HTMLElement => {
    const box = el('div', { className: 'dev-hook-item' });

    const topRow = el(
      'div',
      { className: 'dev-row' },
      el(
        'div',
        { style: { flex: '1' } },
        selectInput(node.kind, CONDITION_KIND_OPTIONS, (nextKind) => {
          onUpdate(createDefaultCondition(nextKind));
        }),
      ),
      onRemove
        ? btn('Usuń', onRemove, { size: 'sm', variant: 'danger' })
        : null,
    );
    box.appendChild(topRow);

    switch (node.kind) {
      case 'always': {
        box.appendChild(
          checkboxInput(node.value, 'Wartość logiczna (true/false)', (value) => {
            onUpdate({ kind: 'always', value });
          }),
        );
        break;
      }

      case 'and':
      case 'or': {
        const listWrap = el('div', { className: 'dev-cond-node' });
        node.conditions.forEach((child, idx) => {
          listWrap.appendChild(
            renderNode(
              child,
              (updatedChild) => {
                const nextList = [...node.conditions];
                nextList[idx] = updatedChild;
                onUpdate({ kind: node.kind, conditions: nextList });
              },
              () => {
                onUpdate({
                  kind: node.kind,
                  conditions: node.conditions.filter((_, i) => i !== idx),
                });
              },
            ),
          );
        });
        box.appendChild(listWrap);
        box.appendChild(
          btn(
            `+ Dodaj warunek do ${node.kind.toUpperCase()}`,
            () => {
              onUpdate({
                kind: node.kind,
                conditions: [...node.conditions, { kind: 'always', value: true }],
              });
            },
            { size: 'sm', variant: 'primary' },
          ),
        );
        break;
      }

      case 'not': {
        const innerWrap = el('div', { className: 'dev-cond-node' });
        innerWrap.appendChild(
          renderNode(node.condition, (updated) => {
            onUpdate({ kind: 'not', condition: updated });
          }),
        );
        box.appendChild(innerWrap);
        break;
      }

      case 'compare': {
        const row = el(
          'div',
          { className: 'dev-grid-3' },
          textInput(
            formatFormula(node.left),
            (txt) => {
              try {
                onUpdate({ ...node, left: parseFormula(txt) });
              } catch {
                // Ignoruj niekompletną formułę w trakcie pisania
              }
            },
            { mono: true, placeholder: 'lewa formuła' },
          ),
          selectInput(node.op, CMP_OPS, (op) => onUpdate({ ...node, op })),
          textInput(
            formatFormula(node.right),
            (txt) => {
              try {
                onUpdate({ ...node, right: parseFormula(txt) });
              } catch {
                // Ignoruj niekompletną formułę w trakcie pisania
              }
            },
            { mono: true, placeholder: 'prawa formuła' },
          ),
        );
        box.appendChild(row);
        break;
      }

      case 'flag': {
        box.appendChild(
          el(
            'div',
            { className: 'dev-row' },
            el(
              'div',
              { style: { flex: '1' } },
              textInput(
                node.name,
                (name) => onUpdate({ ...node, name }),
                { mono: true, placeholder: 'nazwa flagi (np. isFirstSwitchThisTurn)' },
              ),
            ),
            checkboxInput(node.expected !== false, 'expected = true', (expected) =>
              onUpdate({ ...node, expected }),
            ),
          ),
        );
        break;
      }

      case 'eq_enum': {
        const valStr = Array.isArray(node.value) ? node.value.join(', ') : String(node.value);
        box.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            textInput(node.field, (field) => onUpdate({ ...node, field }), {
              mono: true,
              placeholder: 'pole (np. attackCategory)',
            }),
            textInput(
              valStr,
              (raw) => {
                const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
                onUpdate({
                  ...node,
                  value: parts.length <= 1 ? (parts[0] ?? '') : parts,
                });
              },
              { mono: true, placeholder: 'wartość lub wartości po przecinku' },
            ),
          ),
        );
        break;
      }

      case 'has_tag': {
        const tagStr = Array.isArray(node.tag) ? node.tag.join(', ') : String(node.tag);
        box.appendChild(
          el(
            'div',
            { className: 'dev-grid-3' },
            selectInput(node.target, TAG_TARGETS, (target) => onUpdate({ ...node, target })),
            textInput(
              tagStr,
              (raw) => {
                const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
                onUpdate({
                  ...node,
                  tag: parts.length <= 1 ? (parts[0] ?? '') : parts,
                });
              },
              { placeholder: 'tag lub tagi po przecinku' },
            ),
            selectInput(
              node.match ?? 'any',
              [
                { value: 'any', label: 'dowolny (any)' },
                { value: 'all', label: 'wszystkie (all)' },
              ],
              (match) => onUpdate({ ...node, match }),
            ),
          ),
        );
        break;
      }

      case 'has_status': {
        const ids = typeof node.statusId === 'string' ? [node.statusId] : [...node.statusId];
        box.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            selectInput(node.target, ACTOR_TARGETS, (target) => onUpdate({ ...node, target })),
            selectInput(
              node.match ?? 'any',
              [
                { value: 'any', label: 'dowolny (any)' },
                { value: 'all', label: 'wszystkie (all)' },
              ],
              (match) => onUpdate({ ...node, match }),
            ),
          ),
        );
        if (options.pack) {
          box.appendChild(
            renderIdPicker({
              mode: 'multi',
              registryKey: 'statuses',
              entries: options.pack.registries.statuses,
              value: ids,
              onChange: (nextIds) => {
                onUpdate({
                  ...node,
                  statusId:
                    nextIds.length <= 1
                      ? ((nextIds[0] ?? 'status:burn') as `status:${string}`)
                      : (nextIds as `status:${string}`[]),
                });
              },
            }),
          );
        } else {
          box.appendChild(
            textInput(
              ids.join(', '),
              (raw) => {
                const parts = raw.split(',').map((s) => s.trim()).filter(Boolean) as `status:${string}`[];
                onUpdate({
                  ...node,
                  statusId: parts.length <= 1 ? (parts[0] ?? 'status:burn') : parts,
                });
              },
              { mono: true, placeholder: 'status:id' },
            ),
          );
        }
        break;
      }

      case 'hero_level_cmp': {
        box.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            selectInput(node.op, CMP_OPS, (op) => onUpdate({ ...node, op })),
            numberInput(node.value, (value) => onUpdate({ ...node, value }), { min: 1 }),
          ),
        );
        break;
      }

      case 'hero_has_feat': {
        if (options.pack) {
          box.appendChild(
            renderIdPicker({
              mode: 'single',
              registryKey: 'feats',
              entries: options.pack.registries.feats,
              value: node.featId,
              allowEmpty: false,
              onChange: (featId) => {
                if (featId) onUpdate({ ...node, featId: featId as `feat:${string}` });
              },
            }),
          );
        } else {
          box.appendChild(
            textInput(node.featId, (v) => onUpdate({ ...node, featId: v as `feat:${string}` }), {
              mono: true,
            }),
          );
        }
        break;
      }

      case 'hero_domain_level_cmp': {
        const domainControl = options.pack
          ? renderIdPicker({
              mode: 'single',
              registryKey: 'domains',
              entries: options.pack.registries.domains,
              value: node.domainId,
              allowEmpty: false,
              onChange: (domainId) => {
                if (domainId) onUpdate({ ...node, domainId: domainId as `domain:${string}` });
              },
            })
          : textInput(node.domainId, (v) => onUpdate({ ...node, domainId: v as `domain:${string}` }), {
              mono: true,
            });
        box.append(
          domainControl,
          el(
            'div',
            { className: 'dev-grid-2' },
            selectInput(node.op, CMP_OPS, (op) => onUpdate({ ...node, op })),
            numberInput(node.value, (value) => onUpdate({ ...node, value }), { min: 0 }),
          ),
        );
        break;
      }

      case 'book_has_domain': {
        const domainControl = options.pack
          ? renderIdPicker({
              mode: 'single',
              registryKey: 'domains',
              entries: options.pack.registries.domains,
              value: node.domainId,
              allowEmpty: false,
              onChange: (domainId) => {
                if (domainId) onUpdate({ ...node, domainId: domainId as `domain:${string}` });
              },
            })
          : textInput(node.domainId, (v) => onUpdate({ ...node, domainId: v as `domain:${string}` }), {
              mono: true,
            });
        box.append(
          domainControl,
          el(
            'div',
            { className: 'dev-row' },
            numberInput(node.minLevel ?? 1, (minLevel) => onUpdate({ ...node, minLevel }), {
              min: 1,
              max: 20,
            }),
            checkboxInput(Boolean(node.primaryOnly), 'Tylko główna domena', (primaryOnly) =>
              onUpdate({ ...node, primaryOnly }),
            ),
          ),
        );
        break;
      }

      case 'armor_weight_in': {
        const allWeights: readonly ('robe' | 'light' | 'medium' | 'heavy')[] = [
          'robe',
          'light',
          'medium',
          'heavy',
        ];
        const row = el('div', { className: 'dev-row' });
        for (const w of allWeights) {
          row.appendChild(
            checkboxInput(node.weights.includes(w), w, (checked) => {
              const next = checked
                ? [...new Set([...node.weights, w])]
                : node.weights.filter((x) => x !== w);
              onUpdate({ ...node, weights: next });
            }),
          );
        }
        box.appendChild(row);
        break;
      }

      case 'weapon_handedness_eq': {
        box.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            selectInput(
              node.handedness,
              [
                { value: 'one_handed', label: 'Jednoręczna (one_handed)' },
                { value: 'two_handed', label: 'Dwuręczna (two_handed)' },
              ],
              (handedness) => onUpdate({ ...node, handedness }),
            ),
            selectInput(
              node.slot ?? 'active',
              [
                { value: 'active', label: 'Aktywny slot' },
                { value: 'attacking', label: 'Broń atakująca' },
              ],
              (slot) => onUpdate({ ...node, slot }),
            ),
          ),
        );
        break;
      }

      case 'weapon_ap_cost_eq': {
        box.appendChild(
          numberInput(node.apCost, (apCost) => onUpdate({ ...node, apCost }), { min: 1, max: 2 }),
        );
        break;
      }

      case 'has_shield_equipped':
      case 'shield_is_active': {
        box.appendChild(
          checkboxInput(node.expected !== false, 'expected = true', (expected) =>
            onUpdate({ ...node, expected }),
          ),
        );
        break;
      }

      case 'interactable_id_in': {
        if (options.pack) {
          box.appendChild(
            renderIdPicker({
              mode: 'multi',
              registryKey: 'interactables',
              entries: options.pack.registries.interactables,
              value: node.ids,
              onChange: (ids) => onUpdate({ ...node, ids: ids as `interactable:${string}`[] }),
            }),
          );
        } else {
          box.appendChild(
            textInput(
              node.ids.join(', '),
              (raw) =>
                onUpdate({
                  ...node,
                  ids: raw
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean) as `interactable:${string}`[],
                }),
              { mono: true, placeholder: 'interactable:id_1, interactable:id_2' },
            ),
          );
        }
        break;
      }
    }

    return box;
  };

  const rerender = (cond: ConditionExpr) => {
    clearChildren(root);
    root.appendChild(
      renderNode(cond, (next) => {
        rerender(next);
        options.onChange(next);
      }),
    );
  };

  rerender(options.condition);
  return root;
}
