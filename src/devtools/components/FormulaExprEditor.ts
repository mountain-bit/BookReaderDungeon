import {
  evaluateFormula,
  formatFormula,
  parseFormula,
  type FormulaEvalScope,
  type FormulaValue,
} from '../../game/core/blueprints/dsl/formula';
import {
  badge,
  btn,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  textInput,
} from './devDomHelpers';

export { evaluateFormula, formatFormula, parseFormula };

export interface FormulaExprEditorOptions {
  readonly label?: string;
  readonly value: FormulaValue;
  readonly onChange: (nextValue: FormulaValue, coalesceKey?: string) => void;
}

type FormulaEditorMode = 'const' | 'formula' | 'preview';

const VARIABLE_SUGGESTIONS: readonly string[] = [
  'self.baseStats.strength',
  'self.baseStats.agility',
  'self.baseStats.intelligence',
  'self.derived.spellPower',
  'self.level',
  'self.hpRatio',
  'stacks',
  'remainingTurns',
  'baseDamage',
  'incomingDamage',
  'distance',
  'weapon.enhancementLevel',
];

/**
 * Edytor `FormulaValue` (stała liczbowa lub AST wyrażenia):
 * - tryb stałej,
 * - tryb formuły tekstowej z parserem `parseFormula`,
 * - tryb podglądu wyniku na mockowym kontekście zmiennych.
 */
export function renderFormulaExprEditor(options: FormulaExprEditorOptions): HTMLElement {
  let current: FormulaValue = options.value;
  let mode: FormulaEditorMode = typeof current === 'number' ? 'const' : 'formula';
  let exprDraft = formatFormula(current);
  let parseError: string | null = null;

  let mockLevel = 5;
  let mockStrength = 10;
  let mockIntelligence = 12;
  let mockSpellPower = 14;
  let mockStacks = 2;
  let mockBaseDamage = 18;
  let mockDistance = 3;

  const root = el('div', { className: 'dev-card' });
  const header = el('div', { className: 'dev-card-header' });
  const title = el('span', { className: 'dev-card-title', text: options.label ?? 'Formuła wartości' });
  const tabs = el('div', { className: 'dev-tabs' });
  const body = el('div', { className: 'dev-field-row' });

  header.append(title, tabs);

  const buildMockScope = (): FormulaEvalScope => ({
    self: {
      entityId: 'mock:self',
      isHero: true,
      pos: { x: 0, y: 0 },
      level: mockLevel,
      maxHp: 60,
      currentHp: 42,
      maxMana: 30,
      currentMana: 20,
      baseStats: {
        speed: 8,
        reflex: 8,
        strength: mockStrength,
        agility: 9,
        intelligence: mockIntelligence,
      },
      derived: {
        maxHp: 60,
        maxMana: 30,
        movementPoints: 4,
        actionPointsPerTurn: 2,
        meleeAttackBonus: Math.floor(mockStrength * 0.5),
        rangedAttackBonus: 4,
        spellPower: mockSpellPower,
        armorRating: 5,
        evasionChance: 0.12,
        critChance: 0.15,
        critMultiplier: 1.5,
        blockChance: 0.2,
        blockDamageReduction: 0.5,
        manaRegenPerTurn: 4,
      },
      statuses: [],
    },
    stacks: mockStacks,
    remainingTurns: 2,
    turn: 3,
    distance: mockDistance,
    baseDamage: mockBaseDamage,
    incomingDamage: mockBaseDamage,
    damageDealt: mockBaseDamage,
    difficultyLevel: 2,
    weaponApCost: 1,
    weaponEnhancementLevel: 2,
  });

  const renderTabs = () => {
    clearChildren(tabs);
    const items: readonly { id: FormulaEditorMode; label: string }[] = [
      { id: 'const', label: 'Stała' },
      { id: 'formula', label: 'Formuła' },
      { id: 'preview', label: 'Podgląd' },
    ];
    for (const item of items) {
      tabs.appendChild(
        btn(
          item.label,
          () => {
            mode = item.id;
            renderTabs();
            renderBody();
          },
          { size: 'sm', active: mode === item.id },
        ),
      );
    }
  };

  const renderBody = () => {
    clearChildren(body);

    if (mode === 'const') {
      const numericVal =
        typeof current === 'number' ? current : evaluateFormula(current, buildMockScope());
      body.appendChild(
        fieldRow(
          'Wartość stała',
          numberInput(
            numericVal,
            (num) => {
              current = num;
              exprDraft = String(num);
              parseError = null;
              options.onChange(num, 'formula.const');
            },
            { step: 0.5 },
          ),
          { inline: true },
        ),
      );
      return;
    }

    if (mode === 'formula') {
      const statusHolder = el('div', { className: 'dev-row' });
      const updateStatus = () => {
        clearChildren(statusHolder);
        if (parseError) {
          statusHolder.appendChild(badge(parseError, 'error'));
        } else {
          const sample = evaluateFormula(current, buildMockScope());
          statusHolder.append(
            badge('AST OK', 'ok'),
            badge(`Podgląd mock = ${sample.toFixed(2).replace(/\.00$/, '')}`, 'accent'),
          );
        }
      };

      const exprField = textInput(
        exprDraft,
        (raw) => {
          exprDraft = raw;
          try {
            const parsed = parseFormula(raw);
            current = parsed;
            parseError = null;
            updateStatus();
            options.onChange(parsed, 'formula.expr');
          } catch (err) {
            parseError = err instanceof Error ? err.message : 'Błąd składni formuły.';
            updateStatus();
          }
        },
        { mono: true, placeholder: 'np. round(self.derived.spellPower * 0.6 + 4)' },
      );

      const quickVars = el('div', { className: 'dev-chip-list' });
      for (const v of VARIABLE_SUGGESTIONS) {
        quickVars.appendChild(
          btn(
            `+ ${v}`,
            () => {
              const nextStr = exprDraft.trim().length > 0 ? `${exprDraft} + ${v}` : v;
              exprDraft = nextStr;
              exprField.value = nextStr;
              try {
                const parsed = parseFormula(nextStr);
                current = parsed;
                parseError = null;
                updateStatus();
                options.onChange(parsed, 'formula.expr');
              } catch (err) {
                parseError = err instanceof Error ? err.message : 'Błąd składni.';
                updateStatus();
              }
            },
            { size: 'sm', variant: 'ghost' },
          ),
        );
      }

      updateStatus();
      body.append(
        fieldRow('Wyrażenie (+ - * / round floor ceil abs min max clamp)', exprField),
        statusHolder,
        el('div', { className: 'dev-field-hint', text: 'Kliknij zmienną, aby wstawić do formuły:' }),
        quickVars,
      );
      return;
    }

    // Tryb podglądu na mocku
    const resultBadge = badge('', 'accent');
    const recomputePreview = () => {
      const val = evaluateFormula(current, buildMockScope());
      resultBadge.textContent = `Wynik = ${val.toFixed(2).replace(/\.00$/, '')}`;
    };

    const grid = el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow('Poziom (level)', numberInput(mockLevel, (v) => { mockLevel = v; recomputePreview(); }, { min: 1 })),
      fieldRow('Siła (strength)', numberInput(mockStrength, (v) => { mockStrength = v; recomputePreview(); })),
      fieldRow('Inteligencja', numberInput(mockIntelligence, (v) => { mockIntelligence = v; recomputePreview(); })),
      fieldRow('Moc czarów (spellPower)', numberInput(mockSpellPower, (v) => { mockSpellPower = v; recomputePreview(); })),
      fieldRow('Stacki (stacks)', numberInput(mockStacks, (v) => { mockStacks = v; recomputePreview(); }, { min: 0 })),
      fieldRow('Obrażenia bazowe', numberInput(mockBaseDamage, (v) => { mockBaseDamage = v; recomputePreview(); }, { min: 0 })),
      fieldRow('Dystans (distance)', numberInput(mockDistance, (v) => { mockDistance = v; recomputePreview(); }, { min: 0 })),
    );

    recomputePreview();
    body.append(
      el('div', { className: 'dev-row-between' }, el('code', { text: formatFormula(current) }), resultBadge),
      grid,
    );
  };

  renderTabs();
  renderBody();
  root.append(header, body);
  return root;
}
