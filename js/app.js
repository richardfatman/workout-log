import { S, load, uid, exById, saveActive, saveWorkout, deleteWorkout, saveExercise, saveRoutine, deleteRoutine, setSettings, exportData, importData } from './store.js';
import { h, icon, toast, sheet, choose, segmented, fmt, compact, day, shortDay, monthYear, time, clock, duration, parseNum } from './ui.js';
import { MUSCLES, TYPES } from './data.js';
import { RANGES, METRICS, rangeOf, inRange, startOfWeek, volume, setCount, minutes, working, lastSets, exerciseHistory, records, repRecords, estimateKcal, shortcutURL, timerURL, toCSV } from './calc.js';
import { CARDS, cardLayout, metricText } from './stats.js';
import { lineChart } from './charts.js';

const root = document.getElementById('app');
const tabs = document.getElementById('tabs');
const go = (hash) => { location.hash = hash; };
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);

// ---------- shared pieces ----------
const page = (title, { back, action } = {}, ...body) => [
  h('header', back && h('button.icon-btn', { onclick: () => (history.length > 1 ? history.back() : go(back)), 'aria-label': 'Back' }, icon('back')), h('h1', title), action),
  h('main', body),
];
const field = (label, input, hint) => h('label.field', h('span', label), input, hint && h('small', hint));
const empty = (title, text) => h('div.empty', h('b', title), h('p', text));
const typeOf = (id) => exById(id).type;

function setText(s, type, unit) {
  if (type === 'time') return `${s.t} s`;
  if (type === 'bodyweight') return s.w ? `${s.w > 0 ? '+' : '−'}${fmt(Math.abs(s.w))} ${unit} × ${s.r}` : `${s.r} reps`;
  return `${fmt(s.w)} ${unit} × ${s.r}`;
}

// ---------- starting ----------
async function start(items, name) {
  if (S.active) {
    const a = await choose('A workout is already running', 'Finish or discard it before starting another.', [{ label: 'Go to current workout', value: 'go', kind: 'primary' }]);
    if (a) go('#/workout');
    return;
  }
  const hour = new Date().getHours();
  S.active = {
    id: uid(), name: name || (hour < 12 ? 'Morning workout' : hour < 17 ? 'Afternoon workout' : 'Evening workout'),
    start: Date.now(), unit: S.settings.unit, note: '', items,
  };
  saveActive();
  go('#/workout');
}
const blank = (n, warm = []) => Array.from({ length: n }, (_, i) => ({ w: null, r: null, t: null, warm: !!warm[i], done: false }));
const fromRoutine = (r) => r.items.map((it) => ({ exId: it.exId, note: '', sets: blank(it.sets || 3) }));
const fromWorkout = (w) => w.items.map((it) => ({ exId: it.exId, note: '', sets: blank(it.sets.length, it.sets.map((s) => s.warm)) }));

// ---------- home ----------
function home() {
  const week = S.workouts.filter((w) => w.start >= startOfWeek(Date.now()));
  const since = S.workouts.filter((w) => w.end > (S.settings.lastBackup || 0)).length;
  return page('Workout', {},
    isIOS && !standalone() && h('div.note', h('b', 'Add this to your Home Screen first'),
      h('p', 'Tap Share, then Add to Home Screen, and log from there. Safari and the Home Screen app keep separate data, so workouts logged here won’t appear there.')),
    S.active
      ? h('a.card.resume', { href: '#/workout' }, h('span.grow', h('b', S.active.name), h('span.small', { 'data-elapsed': S.active.start })), h('span.btn.primary', 'Resume'))
      : h('button.btn.primary.big', { onclick: () => start([]) }, 'Start empty workout'),
    h('div.head', h('h2', 'Routines'), h('button.link', { onclick: () => go('#/routine/new') }, 'New routine')),
    S.routines.length
      ? h('div.card.list', S.routines.map((r) => h('div.row',
        h('button.grow.plain', { onclick: () => start(fromRoutine(r), r.name) }, h('b', r.name), h('span.muted.small.clip', r.items.map((i) => exById(i.exId).name).join(', '))),
        h('button.icon-btn', { onclick: () => go('#/routine/' + r.id), 'aria-label': 'Edit ' + r.name }, icon('more')))))
      : empty('No routines yet', 'Create one here, or finish a workout and save it as a routine.'),
    S.workouts.length > 0 && [
      h('div.head', h('h2', 'This week')),
      h('div.card', h('div.tiles', h('div.tile', h('span.label', 'Workouts'), h('span.value', String(week.length))),
        h('div.tile', h('span.label', `Volume (${S.settings.unit})`), h('span.value', compact(week.reduce((n, w) => n + volume(w, S.settings.unit), 0)))))),
    ],
    since >= 5 && h('div.note', h('b', `${since} workouts not backed up`), h('p', 'Your log exists only on this phone.'), h('button.btn', { onclick: backup }, 'Back up now')));
}

// ---------- workout editor (live workout and editing history) ----------
function editor(w, { live }) {
  const list = h('div');
  const save = () => { if (live) saveActive(); };
  const redraw = () => { const y = scrollY; save(); list.replaceChildren(...w.items.map(card), addButton()); scrollTo(0, y); };

  const addButton = () => h('button.btn.big', { onclick: async () => {
    const ids = await pickExercises();
    if (!ids?.length) return;
    for (const exId of ids) w.items.push({ exId, note: '', sets: blank(Math.max(1, lastSets(S.workouts, exId, w.unit, w.start, w.id).filter((s) => !s.warm).length || 3)) });
    redraw();
    list.children[w.items.length - ids.length]?.scrollIntoView({ block: 'start' });
  } }, 'Add exercise');

  function card(item, index) {
    const ex = exById(item.exId);
    const last = lastSets(S.workouts, item.exId, w.unit, w.start, w.id);
    // Suggest last time's matching set (warm-ups match warm-ups), else the set above.
    const hint = (i) => {
      const s = item.sets[i];
      const nth = item.sets.slice(0, i).filter((x) => x.warm === s.warm).length;
      return last.filter((x) => !!x.warm === s.warm)[nth] || item.sets.slice(0, i).reverse().find((x) => x.warm === s.warm && x.done) || null;
    };
    const cols = ex.type === 'time' ? [['t', 'sec']] : [['w', ex.type === 'bodyweight' ? `+${w.unit}` : w.unit], ['r', 'reps']];

    const row = (s, i) => {
      const hi = hint(i);
      const inputs = cols.map(([key, label]) => {
        const el = h('input', {
          inputmode: key === 'w' ? 'decimal' : 'numeric', value: s[key] ?? '', placeholder: hi?.[key] ?? '', autocomplete: 'off',
          'aria-label': `${ex.name} set ${i + 1} ${label}`,
          oninput: () => { const v = parseNum(el.value); s[key] = v == null ? null : key === 'w' ? v : Math.max(0, Math.round(v)); save(); },
          onfocus: () => setTimeout(() => el.select()),
        });
        return el;
      });
      const toggle = () => {
        if (s.done) { s.done = false; redraw(); return; }
        cols.forEach(([key]) => { if (s[key] == null && hi?.[key] != null) s[key] = hi[key]; });
        const missing = cols.findIndex(([key]) => (key === 'w' ? ex.type === 'weight' && s.w == null : !(s[key] > 0)));
        if (missing >= 0) { redraw(); toast(`Enter ${cols[missing][0] === 'w' ? 'a weight' : cols[missing][0] === 'r' ? 'reps' : 'seconds'} first`); list.children[index].querySelectorAll('.set:not(.labels)')[i].querySelectorAll('input')[missing].focus(); return; }
        s.done = true;
        if (live) s.at = Date.now();
        redraw();
      };
      const n = item.sets.slice(0, i + 1).filter((x) => !x.warm).length;
      const editNote = async () => {
        const t = await askText(`Note for ${ex.name}, ${s.warm ? 'warm-up' : `set ${n}`}`, s.note);
        if (t == null) return;
        if (t) s.note = t; else delete s.note;
        redraw();
      };
      return h('div.set' + (s.done ? '.done' : ''),
        h('button.num', { 'aria-label': `Set ${i + 1} options`, onclick: async () => {
          const a = await choose(`${ex.name}, set ${i + 1}`, null, [{ label: s.warm ? 'Make it a working set' : 'Make it a warm-up', value: 'warm' }, { label: 'Delete set', value: 'del', kind: 'danger' }]);
          if (a === 'warm') s.warm = !s.warm;
          if (a === 'del') item.sets.splice(i, 1);
          if (a) redraw();
        } }, s.warm ? 'W' : n),
        h('span.prev', hi && last.includes(hi) ? (ex.type === 'time' ? `${hi.t} s` : hi.w ? `${fmt(hi.w)}×${hi.r}` : `${hi.r}`) : '–'),
        inputs,
        h('button.note-btn' + (s.note ? '.accent' : ''), { onclick: editNote, 'aria-label': `${s.note ? 'Edit' : 'Add'} note for set ${i + 1}` }, icon('note')),
        h('button.tick-btn', { onclick: toggle, 'aria-pressed': String(s.done), 'aria-label': `Complete set ${i + 1}` }, icon('check')),
        s.note && h('button.set-note', { onclick: editNote }, s.note));
    };

    return h('section.card.exercise',
      h('div.head', h('a.ex-name', { href: '#/ex/' + ex.id }, ex.name),
        h('button.icon-btn', { 'aria-label': ex.name + ' options', onclick: async () => {
          const a = await choose(ex.name, null, [
            index > 0 && { label: 'Move up', value: -1 }, index < w.items.length - 1 && { label: 'Move down', value: 1 },
            { label: item.note ? 'Edit note' : 'Add note', value: 'note' }, { label: 'Remove exercise', value: 'del', kind: 'danger' }].filter(Boolean));
          if (a === 'del') w.items.splice(index, 1);
          if (a === 1 || a === -1) w.items.splice(index + a, 0, w.items.splice(index, 1)[0]);
          if (a === 'note') { const t = await askText('Note for ' + ex.name, item.note); if (t != null) item.note = t; }
          if (a) redraw();
        } }, icon('more'))),
      item.note && h('p.muted.small', item.note),
      h('div.sets' + (cols.length === 1 ? '.one' : ''),
        h('div.set.labels', h('span', 'Set'), h('span', 'Last'), cols.map(([, l]) => h('span', l)), h('span'), h('span')),
        item.sets.map(row)),
      h('div.set-actions',
        h('button.link', { onclick: () => { item.sets.push(blank(1)[0]); redraw(); } }, 'Add set'),
        h('button.link', { onclick: () => { item.sets.splice(item.sets.findLastIndex((s) => s.warm) + 1, 0, blank(1, [true])[0]); redraw(); } }, 'Add warm-up')));
  }

  list.append(...w.items.map(card), addButton());
  const name = h('input.title-input', { value: w.name, 'aria-label': 'Workout name', oninput: () => { w.name = name.value; save(); } });
  const note = h('textarea', { rows: 2, placeholder: 'Workout note', 'aria-label': 'Workout note', oninput: () => { w.note = note.value; save(); } });
  note.value = w.note || '';
  return { name, list, note };
}

const cleaned = (w) => ({ ...w, name: w.name.trim() || 'Workout', items: w.items.map((it) => ({ ...it, sets: it.sets.filter((s) => s.done) })).filter((it) => it.sets.length) });

function workout() {
  if (!S.active) { go('#/'); return []; }
  const { name, list, note } = editor(S.active, { live: true });
  keepAwake();
  return [
    h('header.live', h('button.icon-btn', { onclick: () => go('#/'), 'aria-label': 'Back' }, icon('back')),
      h('span.elapsed', { 'data-elapsed': S.active.start }), h('button.btn.primary', { onclick: finish }, 'Finish')),
    h('main', name, list, note, h('button.btn.danger.quiet', { onclick: async () => {
      if (await choose('Discard this workout?', 'Nothing from this session will be saved.', [{ label: 'Discard workout', value: true, kind: 'danger' }])) { stopRest(); S.active = null; saveActive(); go('#/'); }
    } }, 'Discard workout')),
  ];
}

async function finish() {
  const a = S.active;
  const w = cleaned(a);
  if (!w.items.length) { toast('Tick off at least one set first'); return; }
  const open = a.items.reduce((n, it) => n + it.sets.filter((s) => !s.done).length, 0);
  if (open && !(await choose('Finish workout?', `${open} unticked ${open === 1 ? 'set' : 'sets'} won’t be saved.`, [{ label: 'Finish workout', value: true, kind: 'primary' }]))) return;
  w.end = Date.now();
  const lastSet = Math.max(...w.items.flatMap((it) => it.sets.map((s) => s.at || 0)));
  if (lastSet && w.end - lastSet > 20 * 6e4) {
    const pick = await choose('When did you finish?', `Your last set was at ${time(lastSet)}.`, [{ label: `At my last set, ${time(lastSet)}`, value: lastSet, kind: 'primary' }, { label: `Just now, ${time(w.end)}`, value: w.end }]);
    if (!pick) return;
    w.end = pick;
  }
  w.kcal = estimateKcal(minutes(w), S.settings.bodyweight, S.settings.unit, S.settings.met);
  try { await saveWorkout(w); } catch (e) { toast('Could not save: ' + e.message); return; } // the live copy is kept
  stopRest(); // first, so it can still say if the iPhone timer is running
  S.active = null;
  saveActive();
  navigator.storage?.persist?.();
  location.replace('#/w/' + w.id);
  if (S.settings.autoSend) sendToFitness(w);
}

// ---------- Apple Fitness ----------
function openURL(url) { const a = h('a', { href: url }); document.body.append(a); a.click(); a.remove(); }
function sendToFitness(w) {
  // Shortcuts can't report back to a Home Screen app, so this records the hand-off, not success.
  openURL(shortcutURL(S.settings.shortcut, { start: w.start, mins: minutes(w), kcal: w.kcal }));
  w.sentAt = Date.now();
  return saveWorkout(w);
}

// ---------- workout detail ----------
function detail(id) {
  const w = S.workouts.find((x) => x.id === id);
  if (!w) return page('Workout', { back: '#/history' }, empty('Workout not found', 'It may have been deleted.'));
  const unit = S.settings.unit;
  const prs = records(S.workouts, typeOf, unit).filter((r) => r.workoutId === id);
  const kcal = h('input', { inputmode: 'numeric', value: w.kcal ?? '', placeholder: '0', 'aria-label': 'Active calories', onchange: () => { const v = parseNum(kcal.value); w.kcal = v == null ? null : Math.max(0, Math.round(v)); saveWorkout(w); } });
  const menu = h('button.icon-btn', { 'aria-label': 'Workout options', onclick: async () => {
    const a = await choose(w.name, null, [{ label: 'Repeat this workout', value: 'repeat' }, { label: 'Save as routine', value: 'routine' }, { label: 'Edit', value: 'edit' }, { label: 'Delete workout', value: 'del', kind: 'danger' }]);
    if (a === 'repeat') start(fromWorkout(w), w.name);
    if (a === 'edit') go('#/edit/' + id);
    if (a === 'routine') { await saveRoutine({ id: uid(), name: w.name, items: w.items.map((it) => ({ exId: it.exId, sets: Math.max(1, working(it).length) })) }); toast('Saved to your routines'); }
    if (a === 'del' && await choose('Delete this workout?', w.sentAt ? 'This can’t be undone. The copy in Apple Fitness stays until you delete it there.' : 'This can’t be undone.', [{ label: 'Delete workout', value: true, kind: 'danger' }])) { await deleteWorkout(id); location.replace('#/history'); }
  } }, icon('more'));
  const tile = (l, v) => h('div.tile', h('span.label', l), h('span.value', v));
  return page(w.name, { back: '#/history', action: menu },
    h('p.muted', `${day(w.start)}, ${time(w.start)} to ${time(w.end)}`),
    h('div.card', h('div.tiles', tile('Length', duration(minutes(w))), tile(`Volume (${unit})`, compact(volume(w, unit))), tile('Working sets', String(setCount(w))), tile('Exercises', String(w.items.length)))),
    prs.length > 0 && h('section.card', h('h2', prs.length === 1 ? '1 new record' : `${prs.length} new records`),
      prs.map((r) => h('div.row', h('span.grow', h('b', exById(r.exId).name), h('span.muted.small', r.metric.label)), h('span.right', h('b', metricText(r.metric, r.value, unit)), h('span.muted.small', `was ${metricText(r.metric, r.prev, unit)}`))))),
    h('section.card', h('h2', 'Apple Fitness'),
      h('label.row', h('span.grow', 'Active calories', h('span.muted.small', S.settings.bodyweight ? 'Estimated. Change it if you know better.' : 'Set your body weight in Settings to get an estimate.')), kcal),
      h('button.btn.big' + (w.sentAt ? '' : '.primary'), { onclick: async () => {
        kcal.dispatchEvent(new Event('change'));
        if (w.sentAt && !(await choose('Send it again?', 'Apple Fitness will show this workout twice unless you delete the first one.', [{ label: 'Send again', value: true, kind: 'primary' }]))) return;
        await sendToFitness(w);
        render();
      } }, w.sentAt ? 'Send again' : 'Add to Apple Fitness'),
      w.sentAt ? h('p.muted.small', `Handed to Shortcuts ${day(w.sentAt)}, ${time(w.sentAt)}.`) : h('a.link', { href: '#/setup' }, 'First time? Set up the shortcut')),
    w.note && h('section.card', h('h2', 'Note'), h('p', w.note)),
    w.items.map((it) => { const ex = exById(it.exId); let n = 0; return h('section.card', h('a.ex-name', { href: '#/ex/' + ex.id }, ex.name), it.note && h('p.muted.small', it.note),
      it.sets.map((s) => h('div.line', h('span.muted', s.warm ? 'Warm-up' : `Set ${++n}`), h('span', setText(s, ex.type, w.unit)), s.note && h('span.muted.small.line-note', s.note)))); }));
}

function edit(id) {
  const orig = S.workouts.find((x) => x.id === id);
  if (!orig) return page('Edit', { back: '#/history' }, empty('Workout not found', 'It may have been deleted.'));
  const w = structuredClone(orig);
  const { name, list, note } = editor(w, { live: false });
  const d = new Date(w.start - new Date(w.start).getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const startIn = h('input', { type: 'datetime-local', value: d });
  const lenIn = h('input', { inputmode: 'numeric', value: String(minutes(w)) });
  return [h('header', h('button.btn.quiet', { onclick: () => history.back() }, 'Cancel'), h('span.grow'), h('button.btn.primary', { onclick: async () => {
    const out = cleaned(w);
    const t = +new Date(startIn.value), len = parseNum(lenIn.value);
    if (!out.items.length) { toast('Keep at least one ticked set'); return; }
    if (!Number.isFinite(t) || !(len > 0)) { toast('Check the start time and length'); return; }
    // Only touch the times if they were changed, so seconds aren't lost.
    if (startIn.value !== d || Math.round(len) !== minutes(w)) { out.start = startIn.value === d ? w.start : t; out.end = out.start + Math.round(len) * 6e4; }
    await saveWorkout(out);
    history.back();
  } }, 'Save')),
  h('main', name, h('div.card', field('Started', startIn), field('Length in minutes', lenIn)), list, note)];
}

// ---------- history ----------
function historyPage() {
  if (!S.workouts.length) return page('History', {}, empty('No workouts yet', 'Finished workouts show up here.'));
  const groups = new Map();
  for (const w of S.workouts) { const k = monthYear(w.start); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); }
  return page('History', {}, [...groups].map(([k, ws]) => [h('div.head', h('h2', k), h('span.muted.small', `${ws.length} ${ws.length === 1 ? 'workout' : 'workouts'}`)),
    h('div.card.list', ws.map((w) => h('a.row', { href: '#/w/' + w.id }, h('span.grow', h('b', w.name), h('span.muted.small', `${day(w.start)}, ${duration(minutes(w))}, ${compact(volume(w, S.settings.unit))} ${S.settings.unit}`),
      h('span.muted.small.clip', w.items.map((i) => exById(i.exId).name).join(', '))), icon('chevron', 'muted'))))]));
}

// ---------- stats ----------
const rangePicker = () => segmented(Object.entries(RANGES).map(([k, r]) => [k, r.label]), S.settings.range, async (v) => { await setSettings({ range: v }); render(); }, 'Time range');

function stats() {
  const range = rangeOf(S.settings.range, S.workouts);
  const ctx = { workouts: inRange(S.workouts, range), prev: inRange(S.workouts, range.prev), all: S.workouts, range, unit: S.settings.unit };
  return page('Stats', { action: h('button.link', { onclick: customize }, 'Customize') },
    S.workouts.length ? [rangePicker(), ctx.workouts.length
      ? cardLayout().filter((c) => c.on).map(({ id }) => { const c = CARDS.find((x) => x.id === id); const body = c.render(ctx); return body && h('section.card', h('h2', c.title), body); })
      : empty('Nothing in this range', 'Pick a longer range to see older workouts.')]
      : empty('No stats yet', 'Finish a workout and your numbers appear here.'),
    h('a.card.row', { href: '#/exercises' }, h('b.grow', 'All exercises'), icon('chevron', 'muted')));
}

async function customize() {
  let layout = cardLayout();
  await sheet((close) => {
    const list = h('div');
    const draw = () => list.replaceChildren(...layout.map((c, i) => { const title = CARDS.find((x) => x.id === c.id).title; return h('div.row',
      h('label.grow.check', h('input', { type: 'checkbox', checked: c.on, onchange: (e) => { layout[i] = { ...c, on: e.target.checked }; } }), title),
      h('button.icon-btn', { disabled: i === 0, 'aria-label': `Move ${title} up`, onclick: () => { layout.splice(i - 1, 0, layout.splice(i, 1)[0]); draw(); } }, icon('up')),
      h('button.icon-btn', { disabled: i === layout.length - 1, 'aria-label': `Move ${title} down`, onclick: () => { layout.splice(i + 1, 0, layout.splice(i, 1)[0]); draw(); } }, icon('down'))); }));
    draw();
    return [h('h2', 'Customize stats'), list, h('button.btn.primary.big', { onclick: () => close() }, 'Done')];
  }, { label: 'Customize stats' });
  await setSettings({ cards: layout });
  render();
}

// ---------- exercises ----------
function exerciseList() {
  const counts = new Map();
  for (const w of S.workouts) for (const it of w.items) if (working(it).length) counts.set(it.exId, (counts.get(it.exId) || 0) + 1);
  const out = h('div');
  const q = h('input.search', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: draw });
  function draw() {
    const found = S.exercises.filter((e) => e.name.toLowerCase().includes(q.value.trim().toLowerCase()));
    out.replaceChildren(...MUSCLES.map((m) => [m, found.filter((e) => e.muscle === m).sort((a, b) => a.name.localeCompare(b.name))]).filter(([, l]) => l.length).flatMap(([m, l]) => [h('div.head', h('h2', m)),
      h('div.card.list', l.map((e) => h('a.row', { href: '#/ex/' + e.id }, h('span.grow', h('b', e.name), counts.has(e.id) && h('span.muted.small', `${counts.get(e.id)} ${counts.get(e.id) === 1 ? 'session' : 'sessions'}`)), e.fav && icon('star', 'fav'), icon('chevron', 'muted'))))]));
    if (!found.length) out.replaceChildren(empty('No match', 'Try another name, or add it as a new exercise.'));
  }
  draw();
  return page('Exercises', { back: '#/stats', action: h('button.link', { onclick: async () => { const e = await exerciseForm({ name: q.value.trim() }); if (e) go('#/ex/' + e.id); } }, 'New') }, q, out);
}

function exerciseForm(ex = {}) {
  return sheet((close) => {
    const name = h('input', { value: ex.name || '', autocomplete: 'off' });
    const pick = (opts, v) => { const s = h('select', opts.map(([k, l]) => h('option', { value: k }, l))); s.value = v; return s; };
    const muscle = pick(MUSCLES.map((m) => [m, m]), ex.muscle || 'Chest');
    const type = pick(Object.entries(TYPES), ex.type || 'weight');
    return [h('h2', ex.id ? 'Edit exercise' : 'New exercise'), field('Name', name), field('Muscle', muscle),
      // Changing the type would reinterpret sets already logged.
      ex.id && S.workouts.some((w) => w.items.some((i) => i.exId === ex.id)) ? h('p.muted.small', `Logged as ${TYPES[ex.type].toLowerCase()}. This can’t change once it has history.`) : field('Logged as', type),
      h('div.stack', h('button.btn.primary', { onclick: async () => {
        const n = name.value.trim();
        if (!n) { toast('Give it a name'); return; }
        if (S.exercises.some((e) => e.id !== ex.id && e.name.toLowerCase() === n.toLowerCase())) { toast('You already have an exercise with that name'); return; }
        const rec = { ...ex, id: ex.id || uid(), name: n, muscle: muscle.value, type: type.value };
        await saveExercise(rec);
        close(rec);
      } }, 'Save'), h('button.btn.quiet', { onclick: () => close() }, 'Cancel'))];
  }, { label: 'Exercise' });
}

function pickExercises() {
  return sheet((close) => {
    const chosen = [];
    const recent = [...new Set(S.workouts.slice(0, 15).flatMap((w) => w.items.map((i) => i.exId)))].slice(0, 8).map(exById).filter((e) => S.exercises.includes(e));
    const out = h('div.scroll');
    const add = h('button.btn.primary.big', { disabled: true, onclick: () => close(chosen) }, 'Add');
    const q = h('input.search', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: draw });
    const row = (e) => h('button.row.plain', { 'aria-pressed': String(chosen.includes(e.id)), onclick: () => { const i = chosen.indexOf(e.id); if (i < 0) chosen.push(e.id); else chosen.splice(i, 1); draw(); } },
      h('span.grow', h('b', e.name), h('span.muted.small', e.muscle)), chosen.includes(e.id) && icon('check', 'accent'));
    function draw() {
      const text = q.value.trim();
      const y = out.scrollTop;
      const found = S.exercises.filter((e) => (e.name + ' ' + e.muscle).toLowerCase().includes(text.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
      const exists = S.exercises.some((e) => e.name.toLowerCase() === text.toLowerCase());
      out.replaceChildren(...[!text && recent.length > 0 && h('h3', 'Recent'), !text && recent.map(row), !text && h('h3', 'All exercises'), found.map(row),
        !exists && h('button.row.plain.accent', { onclick: async () => { const e = await exerciseForm({ name: text }); if (e) { chosen.push(e.id); q.value = ''; draw(); } } }, text ? `Create “${text}”` : 'Create new exercise')].flat().filter(Boolean));
      out.scrollTop = y;
      add.disabled = !chosen.length;
      add.textContent = chosen.length > 1 ? `Add ${chosen.length} exercises` : 'Add exercise';
    }
    draw();
    return [h('div.head', h('h2', 'Add exercises'), h('button.link', { onclick: () => close() }, 'Cancel')), q, out, add];
  }, { tall: true, label: 'Add exercises' });
}

const metricChoice = {};
function exercisePage(id) {
  const ex = S.exercises.find((e) => e.id === id);
  if (!ex) return page('Exercise', { back: '#/exercises' }, empty('Exercise not found', 'It may have been removed.'));
  const unit = S.settings.unit;
  const hist = exerciseHistory(S.workouts, id, unit);
  const range = rangeOf(S.settings.range, S.workouts);
  const usable = METRICS[ex.type].filter((m) => hist.some((x) => m.get(x.stats) != null));
  const m = usable.find((x) => x.id === metricChoice[id]) || usable[0];
  const data = m ? hist.filter((x) => x.date >= range.from).map((x) => ({ t: x.date, label: day(x.date), short: shortDay(x.date), value: m.get(x.stats) })).filter((d) => d.value != null) : [];
  const reps = ex.type === 'weight' ? repRecords(hist, unit) : [];
  return page(ex.name, { back: '#/exercises', action: h('button.icon-btn', { 'aria-pressed': String(!!ex.fav), 'aria-label': ex.fav ? 'Unstar exercise' : 'Star exercise', onclick: async () => { await saveExercise({ ...ex, fav: !ex.fav }); render(); } }, icon('star', ex.fav ? 'fav' : '')) },
    h('p.muted', `${ex.muscle}, ${TYPES[ex.type].toLowerCase()} `, h('button.link', { onclick: async () => { if (await exerciseForm(ex)) render(); } }, 'Edit')),
    !hist.length ? empty('Not logged yet', 'Your progress on this exercise appears here after the first session.') : [
      rangePicker(),
      h('section.card', usable.length > 1 && segmented(usable.map((x) => [x.id, x.label]), m.id, (v) => { metricChoice[id] = v; render(); }, 'Measure'),
        data.length ? [h('div.hero', h('span.label', `${m.best} in this range`), h('span.value', metricText(m, Math.max(...data.map((d) => d.value)), unit))),
          lineChart({ data, title: `${ex.name}, ${m.label}`, valueName: m.label, fmtValue: (v) => metricText(m, v, unit), fmtTick: compact })]
          : empty('Nothing in this range', 'Pick a longer range.'),
        m?.id === 'e1rm' && h('p.muted.small', 'Epley estimate from your best working set of 12 reps or fewer.')),
      reps.length > 0 && h('section.card', h('h2', 'Rep records'), h('p.muted.small', 'Heaviest weight for at least this many reps, all time'),
        h('table', h('thead', h('tr', h('th', 'Reps'), h('th', 'Weight'), h('th', 'Date'))), h('tbody', reps.map((r) => h('tr', h('td', r.upTo > r.n ? `${r.n} to ${r.upTo}` : String(r.n)), h('td', `${fmt(r.w)} ${unit}`), h('td', day(r.date))))))),
      h('section.card', h('h2', 'Sessions'), [...hist].reverse().slice(0, 20).map((x) => h('a.row', { href: '#/w/' + x.workout.id }, h('span.grow', h('b', day(x.date)), h('span.muted.small', x.sets.filter((s) => !s.warm).map((s) => setText(s, ex.type, x.workout.unit)).join(', '))), icon('chevron', 'muted')))),
    ]);
}

// ---------- routines ----------
function routine(id) {
  const orig = S.routines.find((r) => r.id === id);
  const r = orig ? structuredClone(orig) : { id: uid(), name: '', items: [] };
  const name = h('input.title-input', { value: r.name, placeholder: 'Routine name', 'aria-label': 'Routine name', oninput: () => { r.name = name.value; } });
  const list = h('div');
  const move = (i, d) => { r.items.splice(i + d, 0, r.items.splice(i, 1)[0]); draw(); };
  const draw = () => list.replaceChildren(...r.items.map((it, i) => { const n = exById(it.exId).name; return h('div.card', h('div.row', h('b.grow', n),
    h('button.icon-btn', { disabled: i === 0, 'aria-label': `Move ${n} up`, onclick: () => move(i, -1) }, icon('up')), h('button.icon-btn', { disabled: i === r.items.length - 1, 'aria-label': `Move ${n} down`, onclick: () => move(i, 1) }, icon('down'))),
  h('div.row', h('span.grow.stepper', h('button', { 'aria-label': 'Fewer sets', onclick: () => { it.sets = Math.max(1, it.sets - 1); draw(); } }, '−'), h('span', `${it.sets} ${it.sets === 1 ? 'set' : 'sets'}`), h('button', { 'aria-label': 'More sets', onclick: () => { it.sets++; draw(); } }, '+')),
    h('button.link.danger', { onclick: () => { r.items.splice(i, 1); draw(); } }, 'Remove'))); }),
  h('button.btn.big', { onclick: async () => { for (const exId of (await pickExercises()) || []) r.items.push({ exId, sets: 3 }); draw(); } }, 'Add exercise'));
  draw();
  return [h('header', h('button.btn.quiet', { onclick: () => go('#/') }, 'Cancel'), h('span.grow'), h('button.btn.primary', { onclick: async () => {
    r.name = r.name.trim();
    if (!r.name || !r.items.length) { toast(r.name ? 'Add at least one exercise' : 'Give the routine a name'); return; }
    await saveRoutine(r);
    go('#/');
  } }, 'Save')),
  h('main', name, list, orig && h('button.btn.danger.quiet', { onclick: async () => { if (await choose('Delete this routine?', 'Workouts you logged with it are kept.', [{ label: 'Delete routine', value: true, kind: 'danger' }])) { await deleteRoutine(r.id); go('#/'); } } }, 'Delete routine'))];
}

function askText(title, value) {
  return sheet((close) => { const t = h('textarea', { rows: 3, 'aria-label': title }); t.value = value || ''; return [h('h2', title), t, h('div.stack', h('button.btn.primary', { onclick: () => close(t.value.trim()) }, 'Save'), h('button.btn.quiet', { onclick: () => close() }, 'Cancel'))]; }, { label: title });
}

// ---------- settings ----------
async function shareFile(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6e4);
  return true;
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function backup() {
  if (await shareFile(`workout-log-${today()}.json`, 'application/json', JSON.stringify(exportData()))) { await setSettings({ lastBackup: Date.now() }); render(); }
}

function settings() {
  const s = S.settings;
  const set = (patch) => setSettings(patch).then(render);
  const toggle = (label, key, hint) => h('label.row', h('span.grow', label, hint && h('span.muted.small', hint)), h('input', { type: 'checkbox', role: 'switch', checked: s[key], onchange: (e) => set({ [key]: e.target.checked }) }));
  const number = (label, key, hint, { min = 1, dec = false } = {}) => { const el = h('input', { inputmode: dec ? 'decimal' : 'numeric', value: s[key] ?? '', 'aria-label': label, onchange: () => { const v = parseNum(el.value); set({ [key]: v >= min ? v : key === 'bodyweight' ? null : s[key] }); } }); return h('label.row', h('span.grow', label, hint && h('span.muted.small', hint)), el); };
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try { const n = await importData(JSON.parse(await f.text())); toast(`Restored ${n} ${n === 1 ? 'workout' : 'workouts'}`); render(); } catch (e) { toast(e instanceof SyntaxError ? 'That file isn’t a backup.' : e.message); }
  } });
  return page('Settings', {},
    h('div.head', h('h2', 'Logging')),
    h('div.card.list', h('div.row', h('span.grow', 'Units'), segmented([['kg', 'kg'], ['lb', 'lb']], s.unit, (v) => set({ unit: v }), 'Units')),
      number('Rest timer in seconds', 'rest', 'You start it from the bar at the bottom of a workout', { min: 5 }),
      toggle('Rest timer sound', 'sound', 'Plays while the app is open'),
      toggle('Use the iPhone timer', 'iphoneTimer', 'Rings even when the phone is locked or the app is closed. Set up its shortcut first.'),
      h('a.row', { href: '#/timer' }, h('span.grow', h('b', 'Set up the timer shortcut')), icon('chevron', 'muted')), toggle('Keep screen on', 'awake', 'During a workout')),
    h('div.head', h('h2', 'Apple Fitness')),
    h('div.card.list', h('a.row', { href: '#/setup' }, h('span.grow', h('b', 'Set up the shortcut')), icon('chevron', 'muted')),
      toggle('Send when I finish', 'autoSend', 'Turn on once the test in setup works'),
      number(`Body weight (${s.unit})`, 'bodyweight', 'Used only to estimate calories', { dec: true }),
      h('div.row', h('span.grow', 'Effort'), segmented([[3.5, 'Moderate'], [6, 'Hard']], s.met, (v) => set({ met: v }), 'Effort'))),
    h('div.head', h('h2', 'Your data')),
    h('div.card', h('p.muted.small', `${S.workouts.length} ${S.workouts.length === 1 ? 'workout' : 'workouts'}, stored only on this phone. ${s.lastBackup ? `Last backup ${day(s.lastBackup)}.` : 'Never backed up.'} Deleting the app deletes them.`),
      h('div.stack', h('button.btn.primary', { onclick: backup }, 'Back up'), h('button.btn', { onclick: () => file.click() }, 'Restore from backup'),
        h('button.btn', { onclick: () => shareFile(`workouts-${today()}.csv`, 'text/csv', toCSV(S.workouts, (id) => exById(id).name)) }, 'Export CSV')), file));
}

function setup() {
  const s = S.settings;
  const nameIn = h('input', { value: s.shortcut, 'aria-label': 'Shortcut name', autocapitalize: 'off', onchange: () => { setSettings({ shortcut: nameIn.value.trim() || 'Log Gym Workout' }); } });
  const step = (...t) => h('li', t);
  const b = (t) => h('b', t);
  return page('Apple Fitness', { back: '#/settings' },
    h('p', 'Build this shortcut once. After that, a finished workout goes to Apple Health, and Fitness shows it from there.'),
    h('section.card', h('h2', '1. Name it'), h('p', 'In the Shortcuts app, tap + and give the new shortcut exactly this name:'), nameIn),
    h('section.card', h('h2', '2. Add these actions in order'), h('ol',
      step(b('Get Dictionary from Input'), '. Tap the blank and choose Shortcut Input.'),
      step(b('Get Dictionary Value'), '. Key: ', h('code', 'start'), '. From: Dictionary.'),
      step(b('Get Dates from Input'), '. Input: the Dictionary Value from step 2.'),
      step(b('Get Dictionary Value'), '. Key: ', h('code', 'minutes'), '. From: Dictionary (step 1).'),
      step(b('Get Numbers from Input'), '. Input: the Dictionary Value from step 4.'),
      step(b('Get Dictionary Value'), '. Key: ', h('code', 'calories'), '. From: Dictionary (step 1).'),
      step(b('Get Numbers from Input'), '. Input: the Dictionary Value from step 6.'),
      step(b('Log Workout'), '. Type: Traditional Strength Training. Tap the arrow to show every field, then set Date to Dates (step 3), Duration to Numbers (step 5) with the unit min, and Calories to Numbers (step 7) with the unit kcal. Type 0 in ', b('Distance'), ': left blank, the shortcut fails.')),
    h('p.muted.small', 'To fill a field, tap it and pick Select Variable, then tap the result under the right action. Don’t type a duration: use the variable.')),
    h('section.card', h('h2', '3. Test it'), h('p', 'This sends a 10-minute, 1 kcal workout that started 10 minutes ago. Choose Always Allow if asked, then check the length and time in Fitness and delete the test there.'),
      h('button.btn.primary.big', { onclick: () => openURL(shortcutURL(S.settings.shortcut, { start: Date.now() - 6e5, mins: 10, kcal: 1 })) }, 'Send test workout')),
    h('section.card', h('h2', 'If it says there was a problem'), h('ul',
      h('li', 'Check that Distance in Log Workout is 0, not blank.'),
      h('li', 'Start it from the test button above. Run from inside the Shortcuts app, it gets no workout to log and fails.'),
      h('li', 'In the Health app, go to Sharing, Apps, Shortcuts and allow it to write Workouts, Active Energy and Walking + Running Distance.'),
      h('li', 'Check that the keys are exactly start, minutes and calories, in lower case, and that each one reads from Dictionary (step 1).'))),
    h('section.card', h('h2', 'Good to know'), h('ul',
      h('li', 'Fitness receives the type, start time, length and calories. It has no place for exercises or sets, so those stay here.'),
      h('li', 'If your Apple Watch already records the session, don’t send it from here too, or it counts twice.'))));
}

function timerSetup() {
  const nameIn = h('input', { value: S.settings.timerShortcut, 'aria-label': 'Shortcut name', autocapitalize: 'off', onchange: () => { setSettings({ timerShortcut: nameIn.value.trim() || 'Rest Timer' }); } });
  const b = (t) => h('b', t);
  return page('iPhone timer', { back: '#/settings' },
    h('p', 'A web app can’t ring once you leave it. The iPhone’s own timer can, and it needs no signal. Build this shortcut once and Start rest will use it.'),
    h('section.card', h('h2', '1. Name it'), h('p', 'In the Shortcuts app, tap + and give the new shortcut exactly this name:'), nameIn),
    h('section.card', h('h2', '2. Add these actions in order'), h('ol',
      h('li', b('Get Numbers from Input'), '. Tap the blank and choose Shortcut Input.'),
      h('li', b('Start Timer'), ' (from the Clock app). Set the length to Numbers and the unit to seconds.'))),
    h('section.card', h('h2', '3. Test it'), h('p', 'This starts a 10-second timer. Lock the phone straight away and wait for it to ring.'),
      h('button.btn.primary.big', { onclick: () => openURL(timerURL(S.settings.timerShortcut, 10)) }, 'Start a 10-second timer'),
      h('p', 'If it rings, turn on ', b('Use the iPhone timer'), ' in Settings.')),
    h('section.card', h('h2', 'Good to know'), h('ul',
      h('li', 'Starting a rest opens Shortcuts for a moment. Tap the back arrow at the top left of the screen to return here.'),
      h('li', 'To end a rest early, stop the timer on the Lock Screen or in Clock. This app can’t stop it for you.'))),
    h('section.card', h('h2', 'Start a rest without leaving this app'), h('ol',
      h('li', 'Make a second shortcut with only ', b('Start Timer'), ', set to your usual rest.'),
      h('li', 'In iPhone Settings, go to Accessibility, Touch, Back Tap, Double Tap and pick that shortcut.'),
      h('li', 'Tap the back of your phone twice to start a rest. It always uses the length you set there.'))));
}

// ---------- rest timer ----------
const restBar = document.getElementById('rest');
const restLength = () => (S.settings.rest > 0 ? S.settings.rest : 120);
let audio;
function startRest() {
  // Sound has to be unlocked by a tap, and this is one.
  if (S.settings.sound) { try { audio ||= new AudioContext(); audio.resume().catch(() => {}); } catch { /* no audio, the bar still shows */ } }
  const seconds = restLength();
  S.active.rest = { end: Date.now() + seconds * 1000, total: seconds, iphone: S.settings.iphoneTimer };
  saveActive();
  tick();
  if (S.settings.iphoneTimer) openURL(timerURL(S.settings.timerShortcut, seconds));
}
function stopRest() {
  if (S.active?.rest) {
    if (S.active.rest.iphone) toast('The iPhone timer is still running. Stop it on the Lock Screen or in Clock.');
    delete S.active.rest;
    saveActive();
  }
  tick();
}
function adjustRest(sec) { const r = S.active.rest; r.end += sec * 1000; r.total = Math.max(1, r.total + sec); saveActive(); tick(); }
function adjustLength(sec) { setSettings({ rest: Math.min(900, Math.max(15, restLength() + sec)) }); tick(); }
function beep() {
  if (!S.settings.sound || audio?.state !== 'running') return;
  [0, 0.25, 0.5].forEach((at) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g).connect(audio.destination); o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.15); });
}
const restText = h('b.rest-time');
const restFill = h('span.rest-fill');
const restIdle = h('span');
const idleBar = h('div.rest-idle', h('button.btn', { onclick: () => adjustLength(-15), 'aria-label': 'Shorter rest' }, '−15'),
  h('button.btn.primary.grow', { onclick: startRest }, restIdle), h('button.btn', { onclick: () => adjustLength(15), 'aria-label': 'Longer rest' }, '+15'));
const restAdjust = [h('button', { onclick: () => adjustRest(-15) }, '−15'), h('button', { onclick: () => adjustRest(15) }, '+15')];
const runBar = h('div.rest-run', restFill, restText, restAdjust, h('button', { onclick: stopRest }, 'Stop'));
restBar.append(idleBar, runBar);
function tick() {
  document.querySelectorAll('[data-elapsed]').forEach((el) => { el.textContent = clock((Date.now() - el.dataset.elapsed) / 1000); });
  const r = S.active?.rest;
  if (r) {
    const left = (r.end - Date.now()) / 1000;
    if (left <= 0) { if (left > -3) { if (!r.iphone) beep(); toast('Rest over'); } delete S.active.rest; saveActive(); }
    else {
      restText.textContent = clock(Math.ceil(left));
      restAdjust.forEach((el) => { el.hidden = !!r.iphone; }); // the iPhone timer can't be changed from here
      restFill.style.width = Math.min(100, (left / r.total) * 100) + '%';
    }
  }
  const running = !!S.active?.rest;
  const idle = !running && !!S.active && location.hash === '#/workout';
  restIdle.textContent = `Start rest ${clock(restLength())}`;
  runBar.hidden = !running;
  idleBar.hidden = !idle;
  restBar.hidden = !running && !idle;
  document.body.classList.toggle('resting', running || idle);
}
let lock;
async function keepAwake() {
  if (!S.settings.awake || !S.active || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not supported or low battery */ }
}
document.addEventListener('visibilitychange', () => {
  tick();
  if (location.hash === '#/workout') keepAwake();
});

// ---------- router ----------
const routes = { '': home, workout, history: historyPage, w: detail, edit, stats, exercises: exerciseList, ex: exercisePage, routine, settings, setup, timer: timerSetup };
const tabOf = { '': '', workout: '', routine: '', history: 'history', w: 'history', edit: 'history', stats: 'stats', exercises: 'stats', ex: 'stats', settings: 'settings', setup: 'settings', timer: 'settings' };
function render() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const view = routes[name] || home;
  const y = scrollY;
  root.replaceChildren(...view(arg && decodeURIComponent(arg)).flat(Infinity).filter((x) => x instanceof Node));
  if (view === workout || view === edit) document.body.classList.add('focus'); else document.body.classList.remove('focus');
  if (name !== 'workout') lock?.release?.();
  tabs.querySelectorAll('a').forEach((a) => { if (a.dataset.tab === (tabOf[name] ?? '')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  tick();
  scrollTo(0, y);
}
tabs.append(...[['', 'Workout', 'dumbbell'], ['history', 'History', 'clock'], ['stats', 'Stats', 'chart'], ['settings', 'Settings', 'gear']].map(([t, l, i]) => h('a', { href: '#/' + t, 'data-tab': t }, icon(i), l)));

const scrolls = new Map(); // so Back returns to where you were
let current = location.hash;
addEventListener('scroll', () => scrolls.set(current, scrollY), { passive: true });
let popped = false;
addEventListener('popstate', () => { popped = true; });
let ready = false;
addEventListener('hashchange', () => {
  if (!ready) return; // still loading: the first render picks up the new address
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  current = location.hash;
  const y = popped && !root.dataset.link ? scrolls.get(current) || 0 : 0;
  delete root.dataset.link; popped = false;
  render();
  scrollTo(0, y);
});
document.addEventListener('click', (e) => { if (e.target.closest?.('a[href^="#"]')) root.dataset.link = '1'; }, true);

try {
  await load();
  ready = true;
  current = location.hash;
  if (standalone()) navigator.storage?.persist?.();
  render();
  setInterval(tick, 500);
  if (S.settings.alerts) { // left over from a version that sent alerts through ntfy.sh
    setSettings({ alerts: undefined });
    navigator.serviceWorker?.ready.then((reg) => reg.pushManager?.getSubscription()).then((sub) => sub?.unsubscribe()).catch(() => {});
  }
} catch (e) {
  root.replaceChildren(h('main', empty('Couldn’t open your log', `${e?.message || e}. Close the app and open it again. Private browsing can also block storage.`)));
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
