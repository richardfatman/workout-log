// The Stats tab is this list. To add your own stat, add an entry to CARDS:
//   { id, title, render(ctx) }  ->  a DOM node, or null when there is nothing to show yet.
// ctx: { workouts, prev, all, range, unit }
//   workouts = in the selected range, prev = the period before it, all = everything
// It then shows up in the app, where it can be hidden or reordered under "Customize".
import { h, fmt, compact, shortDay, shortMonth, day, duration } from './ui.js';
import { barChart, rankedBars, sparkline } from './charts.js';
import { buckets, exerciseHistory, METRICS, minutes, records, setCount, volume, working } from './calc.js';
import { S, exById } from './store.js';

const sum = (list, fn) => list.reduce((n, x) => n + fn(x), 0);

export const metricText = (m, v, unit) => (m.unit === 'w' ? `${fmt(v)} ${unit}` : m.unit === 's' ? `${fmt(v, 0)} s` : `${fmt(v, 0)} reps`);

function delta(now, before) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return h('span.delta' + (pct > 0 ? '.up' : ''), pct === 0 ? 'No change' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`);
}
const tile = (label, value, d) => h('div.tile', h('span.label', label), h('span.value', value), d);

function perBucket({ workouts, range }, fn) {
  return buckets(range).map((b) => {
    const value = fn(workouts.filter((w) => w.start >= b.from && w.start < b.to));
    return range.bucket === 'month' ? { label: shortMonth(b.start), short: shortMonth(b.start), value } : { label: 'Week of ' + shortDay(b.start), short: shortDay(b.start), value };
  });
}
const per = (range) => (range.bucket === 'month' ? 'per month' : 'per week');

export const CARDS = [
  {
    id: 'summary', title: 'Summary',
    render({ workouts, prev, range, unit }) {
      const avg = (l) => (l.length ? Math.round(sum(l, minutes) / l.length) : 0);
      const vol = (l) => sum(l, (w) => volume(w, unit));
      return h('div', h('div.tiles',
        tile('Workouts', fmt(workouts.length, 0), delta(workouts.length, prev.length)),
        tile(`Volume (${unit})`, compact(vol(workouts)), delta(vol(workouts), vol(prev))),
        tile('Working sets', compact(sum(workouts, setCount)), delta(sum(workouts, setCount), sum(prev, setCount))),
        tile('Average length', duration(avg(workouts)))),
      range.prev && prev.length > 0 && h('p.muted.small', 'Compared with the same stretch of the period before.'));
    },
  },
  {
    id: 'lifts', title: 'Key lifts',
    render({ all, range, unit }) {
      const trained = S.exercises.map((e) => ({ e, hist: exerciseHistory(all, e.id, unit) })).filter((x) => x.hist.length);
      const starred = trained.filter((x) => x.e.fav);
      const picks = starred.length ? starred : trained.sort((a, b) => b.hist.length - a.hist.length).slice(0, 4);
      if (!picks.length) return null;
      return h('div', picks.map(({ e, hist }) => {
        const m = METRICS[e.type][0];
        const pts = hist.filter((x) => x.date >= range.from).map((x) => m.get(x.stats)).filter((v) => v != null);
        return h('a.row', { href: '#/ex/' + e.id },
          h('span.grow', h('b', e.name), h('span.muted.small', pts.length ? `${m.best} ${metricText(m, Math.max(...pts), unit)}` : 'Not trained in this range')),
          pts.length > 1 && sparkline(pts.slice(-12)));
      }), !starred.length && h('p.muted.small', 'Your most trained lifts. Star an exercise to choose what appears here.'));
    },
  },
  {
    id: 'volume', title: 'Volume',
    render(ctx) {
      const title = `Volume ${per(ctx.range)}`;
      return h('div', h('p.muted.small', `Weight × reps ${per(ctx.range)}, in ${ctx.unit}. Warm-ups not counted.`),
        barChart({ title, valueName: `Volume (${ctx.unit})`, fmtValue: (v) => `${fmt(v, 0)} ${ctx.unit}`, fmtTick: compact, data: perBucket(ctx, (l) => sum(l, (w) => volume(w, ctx.unit))) }));
    },
  },
  {
    id: 'frequency', title: 'Workouts',
    render(ctx) {
      return h('div', h('p.muted.small', `Sessions ${per(ctx.range)}`),
        barChart({ title: `Workouts ${per(ctx.range)}`, valueName: 'Workouts', height: 140, fmtValue: (v) => fmt(v, 0), fmtTick: (v) => (Number.isInteger(v) ? fmt(v, 0) : ''), data: perBucket(ctx, (l) => l.length) }));
    },
  },
  {
    id: 'muscles', title: 'Sets per muscle',
    render({ workouts, range }) {
      const n = {};
      for (const w of workouts) for (const it of w.items) { const m = exById(it.exId).muscle; n[m] = (n[m] || 0) + working(it).length; }
      const rows = Object.entries(n).filter(([, v]) => v).map(([label, v]) => ({ label, value: v / range.weeks })).sort((a, b) => b.value - a.value);
      return rows.length ? h('div', h('p.muted.small', 'Average working sets per week'), rankedBars(rows, (v) => fmt(v))) : null;
    },
  },
  {
    id: 'records', title: 'Personal records',
    render({ all, range, unit }) {
      const list = records(all, (id) => exById(id).type, unit).filter((r) => r.date >= range.from).reverse();
      if (!list.length) return null;
      return h('div', list.slice(0, 8).map((r) => h('a.row', { href: '#/w/' + r.workoutId },
        h('span.grow', h('b', exById(r.exId).name), h('span.muted.small', `${r.metric.label}, ${day(r.date)}`)),
        h('span.right', h('b', metricText(r.metric, r.value, unit)), h('span.muted.small', `was ${metricText(r.metric, r.prev, unit)}`)))),
      list.length > 8 && h('p.muted.small', `Showing the latest 8 of ${list.length} in this range.`));
    },
  },
];

// Saved order first; cards added to the code later go on the end, visible.
export function cardLayout() {
  const saved = (S.settings.cards || []).filter((c) => CARDS.some((x) => x.id === c.id));
  return [...saved, ...CARDS.filter((c) => !saved.some((s) => s.id === c.id)).map((c) => ({ id: c.id, on: true }))];
}
