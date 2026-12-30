// Small SVG charts: one series, one axis, tap/hover/arrow-key readout, and a table twin.
import { h, svg } from './ui.js';

const M = { top: 18, right: 14, bottom: 22, left: 40 };

function ticks(min, max, count = 4) {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}

// data: [{ label, short, value }]
function frame({ data, title, height, fmtValue, fmtTick, domain, xAt, draw, valueName }) {
  const tip = h('div.tip', { hidden: true });
  const plot = h('div.plot', { style: `height:${height}px`, tabindex: 0, role: 'img', 'aria-label': `${title}. ${data.length} points. Latest: ${data.at(-1).label}, ${fmtValue(data.at(-1).value)}. Use arrow keys to read values.` });
  let active = -1;
  let geo;

  function render() {
    const W = plot.clientWidth;
    if (!W) return;
    const ys = ticks(...domain);
    const [lo, hi] = [ys[0], ys.at(-1)];
    const iw = W - M.left - M.right, ih = height - M.top - M.bottom;
    const y = (v) => M.top + ih - ((v - lo) / (hi - lo)) * ih;
    const x = (i) => M.left + xAt(i, iw);
    const root = svg('svg', { width: W, height, 'aria-hidden': 'true' });
    ys.forEach((v, i) => root.append(
      svg('line', { x1: M.left, x2: W - M.right, y1: y(v), y2: y(v), class: i ? 'grid' : 'axis' }),
      svg('text', { x: M.left - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, fmtTick(v, hi))));
    // As many date labels as fit, always including the latest.
    const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(iw / 58))));
    let lastX = Infinity;
    for (let i = data.length - 1; i >= 0; i--) {
      if ((data.length - 1 - i) % every || lastX - x(i) < 50) continue;
      lastX = x(i);
      const atEdge = x(i) > W - M.right - 18;
      root.append(svg('text', { x: atEdge ? W - 2 : x(i), y: height - 5, 'text-anchor': atEdge ? 'end' : 'middle', class: 'tick' }, data[i].short));
    }
    geo = { x, y, W };
    draw(root, { x, y, iw, base: y(lo), active });
    plot.querySelector('svg')?.remove();
    plot.prepend(root);
  }

  function show(i) {
    if (i === active) return;
    active = i;
    render();
    tip.hidden = i < 0;
    if (i < 0) return;
    tip.replaceChildren(h('strong', fmtValue(data[i].value)), h('span', data[i].label));
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(geo.W - half, Math.max(half, geo.x(i))) + 'px';
  }
  const nearest = (e) => {
    const px = e.clientX - plot.getBoundingClientRect().left;
    let best = 0;
    data.forEach((_, i) => { if (Math.abs(geo.x(i) - px) < Math.abs(geo.x(best) - px)) best = i; });
    return best;
  };
  plot.append(tip);
  plot.addEventListener('pointerdown', (e) => show(nearest(e)));
  plot.addEventListener('pointermove', (e) => show(nearest(e)));
  plot.addEventListener('pointerleave', () => show(-1));
  plot.addEventListener('blur', () => show(-1));
  plot.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    show(active < 0 ? data.length - 1 : Math.min(data.length - 1, Math.max(0, active + d)));
  });
  new ResizeObserver(render).observe(plot);

  return h('div.chart', plot, h('details', h('summary', 'View as table'),
    h('table', h('thead', h('tr', h('th', 'Date'), h('th', valueName))),
      h('tbody', [...data].reverse().map((d) => h('tr', h('td', d.label), h('td', fmtValue(d.value))))))));
}

export function barChart({ data, title, valueName, fmtValue, fmtTick = fmtValue, height = 180 }) {
  const max = Math.max(...data.map((d) => d.value));
  const peak = data.findIndex((d) => d.value === max);
  return frame({
    data, title, height, fmtValue, fmtTick, valueName, domain: [0, max || 1],
    xAt: (i, iw) => (iw / data.length) * (i + 0.5),
    draw(root, { x, y, iw, base, active }) {
      const bw = Math.min(24, Math.max(2, iw / data.length - 2));
      data.forEach((d, i) => {
        if (!d.value) return;
        const top = y(d.value), r = Math.min(4, bw / 2, base - top), l = x(i) - bw / 2;
        root.append(svg('path', {
          class: 'bar' + (i === active ? ' on' : ''),
          d: `M${l},${base}V${top + r}Q${l},${top} ${l + r},${top}H${l + bw - r}Q${l + bw},${top} ${l + bw},${top + r}V${base}Z`,
        }));
      });
      if (max > 0 && active < 0 && data.filter((d) => d.value === max).length === 1) root.append(svg('text', { x: x(peak), y: y(max) - 5, 'text-anchor': 'middle', class: 'val' }, fmtTick(max, max)));
    },
  });
}

// data also carries `t` (timestamp) so gaps between sessions keep their real width.
export function lineChart({ data, title, valueName, fmtValue, fmtTick = fmtValue, height = 200 }) {
  const vals = data.map((d) => d.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.1 || hi * 0.05 || 1;
  lo = Math.max(0, lo - pad); hi += pad;
  const t0 = data[0].t, span = data.at(-1).t - t0;
  return frame({
    data, title, height, fmtValue, fmtTick, valueName, domain: [lo, hi],
    xAt: (i, iw) => 8 + (iw - 16) * (span ? (data[i].t - t0) / span : 0.5),
    draw(root, { x, y, base, active }) {
      if (active >= 0) root.append(svg('line', { x1: x(active), x2: x(active), y1: M.top, y2: base, class: 'cross' }));
      root.append(svg('path', { class: 'trace', d: data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join('') }));
      data.forEach((d, i) => { if (data.length <= 20 || i === data.length - 1 || i === active) root.append(svg('circle', { cx: x(i), cy: y(d.value), r: i === active ? 5.5 : 4, class: 'dot' })); });
      if (active < 0) {
        const n = data.length - 1;
        const falling = n > 0 && data[n - 1].value > data[n].value; // keep the label off the line
        root.append(svg('text', { x: x(n) + 6, y: y(data[n].value) + (falling ? 19 : -9), 'text-anchor': 'end', class: 'val' }, fmtTick(data[n].value, hi)));
      }
    },
  });
}

// Horizontal bars with the value at the tip; every value is labelled, so no axis or table is needed.
export function rankedBars(rows, fmtValue) {
  const max = Math.max(...rows.map((r) => r.value));
  return h('div.hbars', rows.map((r) => h('div.hbar', h('span.name', r.label),
    h('span.track', h('span.fill', { style: `width:${(r.value / max) * 100}%` })), h('span.num', fmtValue(r.value)))));
}

export function sparkline(values) {
  const W = 96, H = 28, lo = Math.min(...values), hi = Math.max(...values);
  const x = (i) => 4 + (i / (values.length - 1)) * (W - 9);
  const y = (v) => (hi === lo ? H / 2 : H - 5 - ((v - lo) / (hi - lo)) * (H - 10));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', 'aria-hidden': 'true' },
    svg('path', { class: 'spark-line', d: values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('') }),
    svg('circle', { cx: x(values.length - 1), cy: y(values.at(-1)), r: 4, class: 'dot' }));
}
