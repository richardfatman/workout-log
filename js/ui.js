// Tiny DOM helpers. Text always goes in as text nodes, never as HTML.
export function h(tag, props, ...kids) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(' ');
  apply(el, props);
  append(el, kids);
  return el;
}
export function svg(tag, props = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  apply(el, props);
  append(el, kids);
  return el;
}
function apply(el, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k);
}

const ICONS = {
  dumbbell: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  chart: 'M4 20V11M10 20V4M16 20v-7M21 20H3',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 4l2.5 5 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8z',
  chevron: 'M9 6l6 6-6 6',
  up: 'M6 14l6-6 6 6',
  down: 'M6 10l6 6 6-6',
};
export const icon = (name, cls = '') => svg('svg', { viewBox: '0 0 24 24', class: 'icon ' + cls, 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));

export function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, msg);
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}

// Bottom sheet. `build(close)` returns the content; resolves with whatever close() is given.
export function sheet(build, { tall = false, label = '' } = {}) {
  return new Promise((resolve) => {
    let result;
    const dlg = h('dialog' + (tall ? '.tall' : ''), { 'aria-label': label });
    const close = (v) => { result = v; dlg.close(); };
    dlg.append(h('div.sheet', build(close)));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

export const choose = (title, message, options) => sheet((close) => [
  h('h2', title), message && h('p.muted', message),
  h('div.stack', options.map((o) => h('button.btn' + (o.kind ? '.' + o.kind : ''), { onclick: () => close(o.value) }, o.label)),
    h('button.btn.quiet', { onclick: () => close() }, 'Cancel')),
], { label: title });

export const segmented = (options, value, onpick, label) => h('div.segmented', { role: 'group', 'aria-label': label },
  options.map(([v, text]) => h('button', { 'aria-pressed': String(v === value), onclick: () => onpick(v) }, text)));

// ---- formatting ----
const nf = (d) => new Intl.NumberFormat(undefined, { maximumFractionDigits: d });
export const fmt = (n, d = 1) => nf(d).format(n);
// `scale` lets every tick on an axis share one style.
export const compact = (n, scale = n) => (n === 0 || Math.abs(scale) < 10000 ? fmt(n, 0) : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n));
const df = (o) => new Intl.DateTimeFormat(undefined, o);
export const day = (t) => df({ weekday: 'short', day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).format(t);
export const shortDay = (t) => df({ day: 'numeric', month: 'short' }).format(t);
export const monthYear = (t) => df({ month: 'long', year: 'numeric' }).format(t);
export const shortMonth = (t) => df({ month: 'short', year: '2-digit' }).format(t);
export const time = (t) => df({ hour: 'numeric', minute: '2-digit' }).format(t);
export const clock = (sec) => { const s = Math.max(0, Math.round(sec)); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
export const duration = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

export const parseNum = (s) => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null; };
