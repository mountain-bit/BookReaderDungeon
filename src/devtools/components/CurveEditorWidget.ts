import { evaluateNumericCurve, type NumericCurveSpec } from '../../game/core/balance/curves';
import { toRomanLevel, type BookLevel } from '../../game/core/shared/roman';
import { renderSvgLineChart } from '../canvas/svgChart';
import {
  clearChildren,
  el,
  fieldRow,
  numberInput,
  selectInput,
  type SelectOption,
} from './devDomHelpers';

export interface CurveEditorWidgetOptions {
  readonly label?: string;
  readonly curve: NumericCurveSpec;
  readonly baselineCurve?: NumericCurveSpec;
  readonly maxPreviewLevel?: number;
  readonly onChange: (nextCurve: NumericCurveSpec, coalesceKey?: string) => void;
}

const CURVE_KIND_OPTIONS: readonly SelectOption<NumericCurveSpec['kind']>[] = [
  { value: 'linear', label: 'Liniowa (base + (lvl-1) × perLevel)' },
  { value: 'exponential', label: 'Wykładnicza (base × (1 + rate)^(lvl-1))' },
  { value: 'polynomial', label: 'Wielomianowa (base + lin×d + quad×d²)' },
  { value: 'table', label: 'Tabela poziomów 1..20 (+ overflow)' },
];

function sampleCurve(spec: NumericCurveSpec, maxLevel: number): number[] {
  const out: number[] = [];
  for (let lvl = 1; lvl <= maxLevel; lvl += 1) {
    out.push(Number(evaluateNumericCurve(spec, lvl).toFixed(2)));
  }
  return out;
}

function buildDefaultTableValues(fromCurve: NumericCurveSpec): number[] {
  return sampleCurve(fromCurve, 20);
}

/**
 * Edytor `NumericCurveSpec` obsługujący 4 tryby (`linear`, `exponential`, `polynomial`, `table`),
 * podgląd i edycję tabeli poziomów 1..20 oraz wykres SVG z opcjonalnym porównaniem `baseline`.
 */
export function renderCurveEditorWidget(options: CurveEditorWidgetOptions): HTMLElement {
  const maxLevel = Math.max(5, Math.min(20, options.maxPreviewLevel ?? 20));
  let current: NumericCurveSpec = options.curve;

  const root = el('div', { className: 'dev-card' });
  const header = el('div', { className: 'dev-card-header' });
  header.appendChild(
    el('span', { className: 'dev-card-title', text: options.label ?? 'Krzywa skalowania' }),
  );

  const controlsBox = el('div', { className: 'dev-field-row' });
  const chartBox = el('div');
  const tableBox = el('div', { className: 'dev-table-wrap' });

  const redrawChartAndTable = () => {
    const draftValues = sampleCurve(current, maxLevel);
    const series = [
      {
        id: 'draft',
        label: 'Szkic (Draft)',
        color: '#38bdf8',
        values: draftValues,
        stepped: current.kind === 'table',
      },
      ...(options.baselineCurve
        ? [
            {
              id: 'baseline',
              label: 'Baseline',
              color: '#94a3b8',
              values: sampleCurve(options.baselineCurve, maxLevel),
              dashed: true,
              stepped: options.baselineCurve.kind === 'table',
            },
          ]
        : []),
    ];

    const xLabels = Array.from({ length: maxLevel }, (_, i) =>
      i < 20 ? toRomanLevel((i + 1) as BookLevel) : String(i + 1),
    );
    renderSvgLineChart(chartBox, {
      height: 175,
      xLabels,
      series,
    });

    // Tabela poziomów 1..20
    clearChildren(tableBox);
    const table = el('table', { className: 'dev-table' });
    const thead = el('thead');
    const headRow = el('tr');
    const bodyRow = el('tr');

    for (let lvl = 1; lvl <= 20; lvl += 1) {
      const roman = toRomanLevel(lvl as BookLevel);
      headRow.appendChild(el('th', { text: `${lvl} (${roman})`, style: { textAlign: 'center' } }));

      const td = el('td', { style: { textAlign: 'center', minWidth: '52px' } });
      if (current.kind === 'table') {
        const tableSpec = current;
        const val = tableSpec.valuesByLevel[lvl - 1] ?? evaluateNumericCurve(tableSpec, lvl);
        const cellInput = numberInput(
          Number(val.toFixed(2)),
          (nextVal) => {
            const nextValues = Array.from({ length: 20 }, (_, i) =>
              i === lvl - 1
                ? nextVal
                : (tableSpec.valuesByLevel[i] ?? evaluateNumericCurve(tableSpec, i + 1)),
            );
            current = {
              kind: 'table',
              valuesByLevel: nextValues,
              ...(tableSpec.overflowPerLevel !== undefined
                ? { overflowPerLevel: tableSpec.overflowPerLevel }
                : {}),
            };
            redrawChartAndTable();
            options.onChange(current, `curve.table.${lvl}`);
          },
          { step: 0.5 },
        );
        cellInput.style.textAlign = 'center';
        cellInput.style.padding = '2px 4px';
        td.appendChild(cellInput);
      } else {
        td.textContent = evaluateNumericCurve(current, lvl).toFixed(1).replace(/\.0$/, '');
      }
      bodyRow.appendChild(td);
    }

    thead.appendChild(headRow);
    const tbody = el('tbody', undefined, bodyRow);
    table.append(thead, tbody);
    tableBox.appendChild(table);
  };

  const renderControls = () => {
    clearChildren(controlsBox);

    controlsBox.appendChild(
      fieldRow(
        'Tryb krzywej',
        selectInput(current.kind, CURVE_KIND_OPTIONS, (nextKind) => {
          const base1 = evaluateNumericCurve(current, 1);
          if (nextKind === 'linear') {
            current = { kind: 'linear', base: base1, perLevel: 5 };
          } else if (nextKind === 'exponential') {
            current = { kind: 'exponential', base: Math.max(1, base1), growthRate: 0.15 };
          } else if (nextKind === 'polynomial') {
            current = { kind: 'polynomial', base: base1, linear: 5, quadratic: 1 };
          } else {
            current = {
              kind: 'table',
              valuesByLevel: buildDefaultTableValues(current),
              overflowPerLevel: 0,
            };
          }
          renderControls();
          redrawChartAndTable();
          options.onChange(current);
        }),
        { inline: true },
      ),
    );

    if (current.kind === 'linear') {
      const spec = current;
      controlsBox.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Baza (poziom 1)',
            numberInput(
              spec.base,
              (base) => {
                current = { ...spec, base };
                redrawChartAndTable();
                options.onChange(current, 'curve.base');
              },
              { step: 0.5 },
            ),
          ),
          fieldRow(
            'Przyrost / poziom (perLevel)',
            numberInput(
              spec.perLevel,
              (perLevel) => {
                current = { ...spec, perLevel };
                redrawChartAndTable();
                options.onChange(current, 'curve.perLevel');
              },
              { step: 0.5 },
            ),
          ),
        ),
      );
    } else if (current.kind === 'exponential') {
      const spec = current;
      controlsBox.appendChild(
        el(
          'div',
          { className: 'dev-grid-2' },
          fieldRow(
            'Baza (poziom 1)',
            numberInput(
              spec.base,
              (base) => {
                current = { ...spec, base };
                redrawChartAndTable();
                options.onChange(current, 'curve.base');
              },
              { step: 0.5 },
            ),
          ),
          fieldRow(
            'Tempo wzrostu (growthRate)',
            numberInput(
              spec.growthRate,
              (growthRate) => {
                current = { ...spec, growthRate };
                redrawChartAndTable();
                options.onChange(current, 'curve.growthRate');
              },
              { step: 0.01, min: -0.99 },
            ),
          ),
        ),
      );
    } else if (current.kind === 'polynomial') {
      const spec = current;
      controlsBox.appendChild(
        el(
          'div',
          { className: 'dev-grid-3' },
          fieldRow(
            'Baza (base)',
            numberInput(
              spec.base,
              (base) => {
                current = { ...spec, base };
                redrawChartAndTable();
                options.onChange(current, 'curve.base');
              },
              { step: 0.5 },
            ),
          ),
          fieldRow(
            'Liniowy (linear)',
            numberInput(
              spec.linear,
              (linear) => {
                current = { ...spec, linear };
                redrawChartAndTable();
                options.onChange(current, 'curve.linear');
              },
              { step: 0.5 },
            ),
          ),
          fieldRow(
            'Kwadratowy (quadratic)',
            numberInput(
              spec.quadratic,
              (quadratic) => {
                current = { ...spec, quadratic };
                redrawChartAndTable();
                options.onChange(current, 'curve.quadratic');
              },
              { step: 0.25 },
            ),
          ),
        ),
      );
    } else {
      const spec = current;
      controlsBox.appendChild(
        fieldRow(
          'Przyrost powyżej tabeli (overflowPerLevel)',
          numberInput(
            spec.overflowPerLevel ?? 0,
            (overflowPerLevel) => {
              current = { ...spec, overflowPerLevel };
              redrawChartAndTable();
              options.onChange(current, 'curve.overflow');
            },
            { step: 0.5 },
          ),
          { inline: true },
        ),
      );
    }
  };

  renderControls();
  redrawChartAndTable();
  root.append(header, controlsBox, chartBox, tableBox);
  return root;
}
