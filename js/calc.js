// Pure calculations: no DOM, no storage.
const DAY = 864e5;
const LB_PER_KG = 2.20462262;

export function convert(v, from, to) {
  if (v == null || from === to) return v;
  return Math.round((from === 'kg' ? v * LB_PER_KG : v / LB_PER_KG) * 10) / 10;
}

// Epley estimate. Above 12 reps the formula is too unreliable to be worth plotting.
export function e1rm(w, r) {
  if (!(w > 0) || !(r >= 1) || r > 12) return null;
  return r === 1 ? w : w * (1 + r / 30);
}

export const minutes = (w) => Math.max(1, Math.round((w.end - w.start) / 6e4));
export const working = (item) => item.sets.filter((s) => s.done && !s.warm);
export const setCount = (w) => w.items.reduce((n, it) => n + working(it).length, 0);

// Weight x reps over working sets (warm-ups excluded), in `unit`.
export function volume(w, unit) {
  let v = 0;
  for (const it of w.items) for (const s of working(it)) if (s.w > 0 && s.r > 0) v += convert(s.w, w.unit, unit) * s.r;
  return v;
}

export function itemStats(item, from, unit) {
  const out = { e1rm: null, top: null, vol: 0, maxReps: 0, reps: 0, longest: 0, time: 0, sets: 0 };
  for (const s of working(item)) {
    const w = convert(s.w, from, unit);
    out.sets++;
    if (s.r > 0) {
      out.reps += s.r;
      out.maxReps = Math.max(out.maxReps, s.r);
      if (w > 0) {
        out.vol += w * s.r;
        out.top = Math.max(out.top ?? 0, w);
        const e = e1rm(w, s.r);
        if (e) out.e1rm = Math.max(out.e1rm ?? 0, e);
      }
    }
    if (s.t > 0) { out.time += s.t; out.longest = Math.max(out.longest, s.t); }
  }
  return out;
}

// What can be charted for each exercise type. `get` reads from itemStats().
export const METRICS = {
  weight: [
    { id: 'e1rm', label: 'Est. 1RM', best: 'Best est. 1RM', unit: 'w', get: (s) => s.e1rm },
    { id: 'top', label: 'Heaviest', best: 'Heaviest set', unit: 'w', get: (s) => s.top },
    { id: 'vol', label: 'Volume', best: 'Most volume', unit: 'w', get: (s) => s.vol || null },
  ],
  bodyweight: [
    { id: 'maxReps', label: 'Best set', best: 'Best set', unit: 'reps', get: (s) => s.maxReps || null },
    { id: 'reps', label: 'Total reps', best: 'Most reps', unit: 'reps', get: (s) => s.reps || null },
    { id: 'top', label: 'Added weight', best: 'Most added weight', unit: 'w', get: (s) => s.top },
  ],
  time: [
    { id: 'longest', label: 'Longest', best: 'Longest hold', unit: 's', get: (s) => s.longest || null },
    { id: 'time', label: 'Total time', best: 'Most total time', unit: 's', get: (s) => s.time || null },
  ],
};
const PR_METRICS = { weight: ['e1rm', 'top'], bodyweight: ['maxReps', 'top'], time: ['longest'] };

// One entry per workout with working sets of the exercise, oldest first. Warm-up-only sessions don't count.
export function exerciseHistory(workouts, exId, unit) {
  return workouts
    .filter((w) => w.items.some((it) => it.exId === exId))
    .sort((a, b) => a.start - b.start)
    .map((w) => {
      const sets = w.items.filter((it) => it.exId === exId).flatMap((it) => it.sets);
      return { workout: w, date: w.start, sets, stats: itemStats({ sets }, w.unit, unit) };
    })
    .filter((x) => x.stats.sets);
}

// Every record ever set, oldest first. The first session of a lift is the baseline, not a record.
export function records(workouts, typeOf, unit) {
  const best = new Map();
  const out = [];
  for (const w of [...workouts].sort((a, b) => a.start - b.start)) {
    for (const exId of new Set(w.items.map((it) => it.exId))) {
      const type = typeOf(exId);
      const st = itemStats({ sets: w.items.filter((it) => it.exId === exId).flatMap((it) => it.sets) }, w.unit, unit);
      for (const id of PR_METRICS[type] || []) {
        const m = METRICS[type].find((x) => x.id === id);
        const v = m.get(st);
        if (v == null) continue;
        const key = exId + '|' + id;
        const prev = best.get(key);
        if (prev == null) best.set(key, v);
        else if (v > prev + 0.05) { out.push({ workoutId: w.id, date: w.start, exId, metric: m, value: v, prev }); best.set(key, v); }
      }
    }
  }
  return out;
}

// Heaviest weight moved for at least n reps, n = 1..12. Rep counts sharing one record are merged (n to upTo).
export function repRecords(history, unit) {
  const rows = [];
  for (let n = 1; n <= 12; n++) {
    let best = null;
    for (const h of history) for (const s of h.sets) {
      if (s.done && !s.warm && s.w > 0 && s.r >= n) {
        const w = convert(s.w, h.workout.unit, unit);
        if (!best || w > best.w) best = { n, w, r: s.r, date: h.date };
      }
    }
    const last = rows.at(-1);
    if (best && last && last.w === best.w) last.upTo = n;
    else if (best) rows.push({ ...best, upTo: n });
  }
  return rows;
}

// Sets from the most recent earlier session of this exercise, converted to `unit`.
export function lastSets(workouts, exId, unit, before = Infinity, excludeId = null) {
  let last = null;
  for (const w of workouts) {
    if (w.id !== excludeId && w.start < before && (!last || w.start > last.start) && w.items.some((it) => it.exId === exId)) last = w;
  }
  if (!last) return [];
  return last.items.filter((it) => it.exId === exId).flatMap((it) => it.sets).map((s) => ({ ...s, w: convert(s.w, last.unit, unit) }));
}

// ---- time ranges ----
export function startOfWeek(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d;
}
const addWeeks = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + 7 * n); return d; };

export const RANGES = { '4w': { label: '4 weeks', weeks: 4 }, '12w': { label: '12 weeks', weeks: 12 }, '1y': { label: '1 year', weeks: 52 }, all: { label: 'All', weeks: null } };

export function rangeOf(key, workouts, now = Date.now()) {
  const { weeks } = RANGES[key];
  const first = workouts.length ? Math.min(...workouts.map((w) => w.start)) : now;
  const from = +(weeks ? addWeeks(startOfWeek(now), 1 - weeks) : startOfWeek(first));
  const span = Math.ceil((now - from) / (7 * DAY));
  // The comparison period covers the same elapsed time, so a half-finished week isn't unfair.
  const prev = weeks ? { from: +addWeeks(from, -weeks), to: +addWeeks(now, -weeks) } : null;
  return { from, to: now, prev, bucket: span > 26 ? 'month' : 'week', weeks: Math.max(1, (now - Math.max(from, +startOfWeek(first))) / (7 * DAY)) };
}
export const inRange = (workouts, r) => (r ? workouts.filter((w) => w.start >= r.from && w.start <= r.to) : []);

export function buckets(range) {
  const out = [];
  let d = new Date(range.from);
  if (range.bucket === 'month') d = new Date(d.getFullYear(), d.getMonth(), 1);
  while (+d <= range.to) {
    const next = range.bucket === 'month' ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : addWeeks(d, 1);
    out.push({ from: Math.max(+d, range.from), to: +next, start: +d });
    d = next;
  }
  return out;
}

// ---- Apple Fitness hand-off ----
// Active calories: (MET - 1) x kg x hours. A rough estimate; editable before sending.
export function estimateKcal(mins, bodyweight, unit, met) {
  if (!(bodyweight > 0)) return null;
  return Math.round((met - 1) * convert(bodyweight, unit, 'kg') * (mins / 60));
}

const p2 = (n) => String(n).padStart(2, '0');
export function localStamp(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

const runShortcut = (name, text) => `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text)}`;

// The rest timer shortcut gets the length in seconds and nothing else.
export const timerURL = (name, seconds) => runShortcut(name, String(seconds));

// The keys here are the ones the iOS Shortcut reads: start, minutes, calories.
export function shortcutURL(name, { start, mins, kcal }) {
  return runShortcut(name, JSON.stringify({ start: localStamp(start), minutes: mins, calories: Math.round(kcal || 0) }));
}

// ---- CSV ----
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+@\t\r]/.test(s) || /^-\D/.test(s)) s = "'" + s; // keep spreadsheets from running it as a formula
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function toCSV(workouts, exName) {
  const rows = [['date', 'workout', 'duration_min', 'exercise', 'set', 'type', 'weight', 'unit', 'reps', 'seconds', 'exercise_note', 'workout_note', 'set_note']];
  for (const w of [...workouts].sort((a, b) => a.start - b.start))
    for (const it of w.items) it.sets.forEach((s, i) =>
      rows.push([localStamp(w.start), w.name, minutes(w), exName(it.exId), i + 1, s.warm ? 'warm-up' : 'working', s.w, s.w == null ? '' : w.unit, s.r, s.t, it.note, w.note, s.note]));
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
