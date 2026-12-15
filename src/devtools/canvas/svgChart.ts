const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export interface SvgLineSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly values: readonly number[];
  readonly dashed?: boolean;
  readonly stepped?: boolean;
}

export interface SvgLineChartOptions {
  readonly width?: number;
  readonly height?: number;
  readonly xLabels?: readonly string[];
  readonly series: readonly SvgLineSeries[];
  readonly yUnit?: string;
}

export interface SvgBarItem {
  readonly label: string;
  readonly value: number;
  readonly color?: string;
}

export interface SvgBarChartOptions {
  readonly width?: number;
  readonly height?: number;
  readonly bars: readonly SvgBarItem[];
  readonly yUnit?: string;
}

function buildSteppedPath(coords: readonly { x: number; y: number }[]): string {
  const first = coords[0];
  if (!first) return '';
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    if (!prev || !curr) continue;
    d += ` L ${curr.x.toFixed(2)} ${prev.y.toFixed(2)} L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`;
  }
  return d;
}

function buildLinearPath(coords: readonly { x: number; y: number }[]): string {
  const first = coords[0];
  if (!first) return '';
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const curr = coords[i];
    if (curr) {
      d += ` L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`;
    }
  }
  return d;
}

function formatAxisNumber(val: number): string {
  if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(1)}k`;
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(1);
}

/**
 * Renderuje wieloseryjny wykres liniowy/schodkowy SVG z siatką, legendą i tooltipem wartości.
 */
export function renderSvgLineChart(
  container: HTMLElement,
  options: SvgLineChartOptions,
): SVGSVGElement {
  container.innerHTML = '';
  container.classList.add('dev-svg-chart-wrap');

  const width = options.width ?? 460;
  const height = options.height ?? 190;
  const pad = { top: 18, right: 16, bottom: 28, left: 46 };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const allValues = options.series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const rawMin = allValues.length > 0 ? Math.min(0, ...allValues) : 0;
  const rawMax = allValues.length > 0 ? Math.max(...allValues) : 10;
  const span = rawMax - rawMin || 1;
  const yMin = rawMin;
  const yMax = rawMax + span * 0.08;
  const maxPoints = Math.max(1, ...options.series.map((s) => s.values.length));

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'dev-svg-chart',
  });

  // Siatka pozioma (4 podziały)
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i += 1) {
    const ratio = i / gridSteps;
    const y = pad.top + plotH * (1 - ratio);
    const val = yMin + (yMax - yMin) * ratio;

    svg.appendChild(
      svgEl('line', {
        x1: pad.left,
        y1: y,
        x2: pad.left + plotW,
        y2: y,
        stroke: 'rgba(148, 163, 184, 0.16)',
        'stroke-width': 1,
      }),
    );

    const lbl = svgEl('text', {
      x: pad.left - 6,
      y: y + 3,
      'text-anchor': 'end',
      fill: '#94a3b8',
      'font-size': 10,
    });
    lbl.textContent = formatAxisNumber(val);
    svg.appendChild(lbl);
  }

  // Etykiety osi X
  const xStepTick = Math.max(1, Math.ceil(maxPoints / 10));
  for (let i = 0; i < maxPoints; i += xStepTick) {
    const x =
      maxPoints === 1 ? pad.left + plotW / 2 : pad.left + (i / (maxPoints - 1)) * plotW;
    const lbl = svgEl('text', {
      x,
      y: pad.top + plotH + 15,
      'text-anchor': 'middle',
      fill: '#94a3b8',
      'font-size': 10,
    });
    lbl.textContent = options.xLabels?.[i] ?? String(i + 1);
    svg.appendChild(lbl);
  }

  const tooltip = document.createElement('div');
  tooltip.className = 'dev-chart-tooltip';
  tooltip.style.display = 'none';

  // Serie danych
  for (const series of options.series) {
    if (series.values.length === 0) continue;
    const coords = series.values.map((val, idx) => {
      const x =
        series.values.length === 1
          ? pad.left + plotW / 2
          : pad.left + (idx / (series.values.length - 1)) * plotW;
      const ratio = (val - yMin) / (yMax - yMin || 1);
      const y = pad.top + plotH * (1 - ratio);
      return { x, y, val, idx };
    });

    const d = series.stepped ? buildSteppedPath(coords) : buildLinearPath(coords);
    const pathAttrs: Record<string, string | number> = {
      d,
      fill: 'none',
      stroke: series.color,
      'stroke-width': series.dashed ? 1.75 : 2.25,
    };
    if (series.dashed) {
      pathAttrs['stroke-dasharray'] = '5 4';
    }
    svg.appendChild(svgEl('path', pathAttrs));

    for (const pt of coords) {
      const circle = svgEl('circle', {
        cx: pt.x,
        cy: pt.y,
        r: series.dashed ? 2.5 : 3.2,
        fill: series.color,
        stroke: '#0c1220',
        'stroke-width': 1,
        style: 'cursor: crosshair;',
      });

      const titleTag = svgEl('title');
      const xTitle = options.xLabels?.[pt.idx] ?? String(pt.idx + 1);
      const unit = options.yUnit ? ` ${options.yUnit}` : '';
      titleTag.textContent = `${series.label} [${xTitle}]: ${pt.val.toFixed(2)}${unit}`;
      circle.appendChild(titleTag);

      circle.addEventListener('mouseenter', () => {
        tooltip.textContent = titleTag.textContent;
        tooltip.style.display = 'block';
        tooltip.style.left = `${Math.min(width - 130, Math.max(8, pt.x + 8))}px`;
        tooltip.style.top = `${Math.max(4, pt.y - 24)}px`;
      });
      circle.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
      });

      svg.appendChild(circle);
    }
  }

  container.appendChild(svg);
  container.appendChild(tooltip);

  if (options.series.length > 1) {
    const legend = document.createElement('div');
    legend.className = 'dev-row';
    legend.style.marginTop = '4px';
    legend.style.fontSize = '11px';
    for (const s of options.series) {
      const item = document.createElement('span');
      item.className = 'dev-row';
      item.style.gap = '4px';
      const swatch = document.createElement('span');
      swatch.style.width = '12px';
      swatch.style.height = '2px';
      swatch.style.backgroundColor = s.color;
      swatch.style.display = 'inline-block';
      if (s.dashed) {
        swatch.style.borderTop = `2px dashed ${s.color}`;
        swatch.style.backgroundColor = 'transparent';
      }
      const txt = document.createElement('span');
      txt.textContent = s.label;
      txt.style.color = '#94a3b8';
      item.append(swatch, txt);
      legend.appendChild(item);
    }
    container.appendChild(legend);
  }

  return svg;
}

/**
 * Renderuje lekki wykres słupkowy SVG z siatką i etykietami wartości.
 */
export function renderSvgBarChart(
  container: HTMLElement,
  options: SvgBarChartOptions,
): SVGSVGElement {
  container.innerHTML = '';
  container.classList.add('dev-svg-chart-wrap');

  const width = options.width ?? 460;
  const height = options.height ?? 180;
  const pad = { top: 18, right: 14, bottom: 32, left: 42 };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const maxVal = Math.max(1, ...options.bars.map((b) => (Number.isFinite(b.value) ? b.value : 0)));
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'dev-svg-chart',
  });

  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i += 1) {
    const ratio = i / gridSteps;
    const y = pad.top + plotH * (1 - ratio);
    svg.appendChild(
      svgEl('line', {
        x1: pad.left,
        y1: y,
        x2: pad.left + plotW,
        y2: y,
        stroke: 'rgba(148, 163, 184, 0.16)',
        'stroke-width': 1,
      }),
    );
    const lbl = svgEl('text', {
      x: pad.left - 6,
      y: y + 3,
      'text-anchor': 'end',
      fill: '#94a3b8',
      'font-size': 10,
    });
    lbl.textContent = formatAxisNumber(maxVal * ratio);
    svg.appendChild(lbl);
  }

  const count = Math.max(1, options.bars.length);
  const slotW = plotW / count;
  const barW = Math.max(8, slotW * 0.65);

  options.bars.forEach((bar, i) => {
    const x = pad.left + i * slotW + (slotW - barW) / 2;
    const h = (Math.max(0, bar.value) / maxVal) * plotH;
    const y = pad.top + plotH - h;

    const rect = svgEl('rect', {
      x,
      y,
      width: barW,
      height: Math.max(1, h),
      rx: 3,
      fill: bar.color ?? '#38bdf8',
    });
    const titleTag = svgEl('title');
    titleTag.textContent = `${bar.label}: ${bar.value}${options.yUnit ? ` ${options.yUnit}` : ''}`;
    rect.appendChild(titleTag);
    svg.appendChild(rect);

    const lbl = svgEl('text', {
      x: x + barW / 2,
      y: pad.top + plotH + 14,
      'text-anchor': 'middle',
      fill: '#94a3b8',
      'font-size': 10,
    });
    lbl.textContent = bar.label;
    svg.appendChild(lbl);
  });

  container.appendChild(svg);
  return svg;
}
