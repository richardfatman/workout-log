// All data lives on this device: IndexedDB for history, localStorage for the workout in progress.
import { LIBRARY } from './data.js';
import { convert } from './calc.js';

const STORES = ['workouts', 'exercises', 'routines', 'kv'];
const ACTIVE_KEY = 'workout-log.active';
let db;

const usesPounds = /-(US|LR|MM)\b/i.test(navigator.language || '');
const DEFAULTS = {
  unit: usesPounds ? 'lb' : 'kg',
  bodyweight: null,
  met: 3.5,
  rest: 120,
  sound: true,
  alerts: null, // { topic } once rest alerts are on, see push.js
  awake: true,
  shortcut: 'Log Gym Workout',
  autoSend: false,
  range: '12w',
  cards: null,
  lastBackup: null,
};

export const S = { workouts: [], exercises: [], routines: [], settings: { ...DEFAULTS }, active: null };

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const exById = (id) => S.exercises.find((e) => e.id === id) || { id, name: 'Deleted exercise', muscle: 'Other', type: 'weight' };

const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function write(fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction(STORES, 'readwrite');
    fn((name) => tx.objectStore(name));
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}

export async function load() {
  const open = indexedDB.open('workout-log', 1);
  open.onupgradeneeded = () => STORES.forEach((s) => open.result.createObjectStore(s, s === 'kv' ? undefined : { keyPath: 'id' }));
  db = await wrap(open);
  const tx = db.transaction(STORES);
  const [workouts, exercises, routines, settings] = await Promise.all([
    wrap(tx.objectStore('workouts').getAll()), wrap(tx.objectStore('exercises').getAll()),
    wrap(tx.objectStore('routines').getAll()), wrap(tx.objectStore('kv').get('settings')),
  ]);
  S.workouts = workouts.sort((a, b) => b.start - a.start);
  S.routines = routines;
  S.settings = { ...DEFAULTS, ...settings };
  // Saved copies win over the library, so renamed built-ins stay renamed.
  const saved = new Map(exercises.map((e) => [e.id, e]));
  S.exercises = [...LIBRARY.map((e) => saved.get(e.id) || e), ...exercises.filter((e) => !LIBRARY.some((l) => l.id === e.id))];
  try { S.active = JSON.parse(localStorage.getItem(ACTIVE_KEY)); } catch { S.active = null; }
}

export function saveActive() {
  if (S.active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(S.active));
  else localStorage.removeItem(ACTIVE_KEY);
}

const upsert = (list, rec) => { const i = list.findIndex((x) => x.id === rec.id); if (i < 0) list.push(rec); else list[i] = rec; };

export async function saveWorkout(w) {
  await write((s) => s('workouts').put(w));
  upsert(S.workouts, w);
  S.workouts.sort((a, b) => b.start - a.start);
}
export async function deleteWorkout(id) {
  await write((s) => s('workouts').delete(id));
  S.workouts = S.workouts.filter((w) => w.id !== id);
}
export async function saveExercise(e) { await write((s) => s('exercises').put(e)); upsert(S.exercises, e); }
export async function saveRoutine(r) { await write((s) => s('routines').put(r)); upsert(S.routines, r); }
export async function deleteRoutine(id) { await write((s) => s('routines').delete(id)); S.routines = S.routines.filter((r) => r.id !== id); }

export async function setSettings(patch) {
  // History keeps the unit it was recorded in; only the workout in progress is converted.
  if (patch.unit && patch.unit !== S.settings.unit) {
    if (S.settings.bodyweight) patch.bodyweight = convert(S.settings.bodyweight, S.settings.unit, patch.unit);
    if (S.active) {
      for (const it of S.active.items) for (const s of it.sets) if (s.w != null) s.w = Math.round(convert(s.w, S.active.unit, patch.unit) * 2) / 2;
      S.active.unit = patch.unit;
      saveActive();
    }
  }
  S.settings = { ...S.settings, ...patch };
  await write((s) => s('kv').put(S.settings, 'settings'));
}

// ---- backup ----
export const exportData = () => ({
  app: 'workout-log', version: 1, exportedAt: new Date().toISOString(),
  settings: { ...S.settings, alerts: null }, // alerts belong to this phone
  exercises: S.exercises, routines: S.routines, workouts: S.workouts,
});

const num = (v) => v == null || Number.isFinite(v);
const validItem = (it) => it && typeof it.exId === 'string';
const validWorkout = (w) => w && typeof w.id === 'string' && Number.isFinite(w.start) && Number.isFinite(w.end) && ['kg', 'lb'].includes(w.unit)
  && Array.isArray(w.items) && w.items.every((it) => validItem(it) && Array.isArray(it.sets) && it.sets.every((s) => s && num(s.w) && num(s.r) && num(s.t) && (s.note == null || typeof s.note === 'string')));

// Merges by id: matching records are replaced, nothing already on the phone is deleted.
export async function importData(d) {
  if (d?.app !== 'workout-log' || !Array.isArray(d.workouts) || !Array.isArray(d.exercises) || !Array.isArray(d.routines)) throw new Error('This is not a Workout Log backup file.');
  if (!d.workouts.every(validWorkout) || !d.exercises.every((e) => e && typeof e.id === 'string' && typeof e.name === 'string')
    || !d.routines.every((r) => r && typeof r.id === 'string' && Array.isArray(r.items) && r.items.every(validItem))) throw new Error('This backup file is damaged, so nothing was imported.');
  const fresh = !S.workouts.length;
  await write((s) => {
    d.workouts.forEach((x) => s('workouts').put(x));
    d.exercises.forEach((x) => s('exercises').put(x));
    d.routines.forEach((x) => s('routines').put(x));
    if (fresh && d.settings) s('kv').put({ ...DEFAULTS, ...d.settings, alerts: S.settings.alerts }, 'settings');
  });
  await load();
  return d.workouts.length;
}
