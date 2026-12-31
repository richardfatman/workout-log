// Rest alerts while the app is closed. iOS suspends a web app in the background, so ntfy.sh
// (a free public push service) holds the alert and sends it when the rest is over.
// It sees a random topic name, the delay and this phone's push address. Never workout data.
import { S, setSettings } from './store.js';

const SERVER = 'https://ntfy.sh';
const EARLY = 5; // seconds. ntfy delivers 1 to 11 s late, so asking early centres the error.
const MIN_DELAY = 10; // ntfy refuses anything shorter
export const CUTOFF = EARLY + 1; // with the app open, drop the push this long before the end and beep instead

export const alertsSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const newTopic = () => 'wl-' + [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Plain-text bodies and query parameters keep these "simple" requests, with no CORS preflight.
async function post(path, body) {
  const r = await fetch(SERVER + path, { method: 'POST', body, keepalive: true });
  if (!r.ok) throw new Error(`ntfy.sh answered ${r.status}`);
}

async function subscription() {
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  if (existing) return existing;
  const r = await fetch(SERVER + '/v1/config');
  if (!r.ok) throw new Error(`ntfy.sh answered ${r.status}`);
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (await r.json()).web_push_public_key });
}

// Points this phone at one topic, replacing the topic it had.
async function listenTo(topic) {
  const { endpoint, keys } = (await subscription()).toJSON();
  await post('/v1/webpush', JSON.stringify({ endpoint, auth: keys.auth, p256dh: keys.p256dh, topics: [topic] }));
  if (S.settings.alerts?.topic !== topic) await setSettings({ alerts: { topic } });
}

// One request at a time, in order, so a quick Stop then Start can't cross over.
let queue = Promise.resolve();
const inOrder = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

// Call directly from a tap: iOS only shows the permission prompt then.
export async function enableAlerts() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them for this app in iPhone Settings, under Notifications.');
  return inOrder(async () => {
    await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
    await listenTo(newTopic());
  });
}

export function disableAlerts() {
  return inOrder(async () => {
    await setSettings({ alerts: null });
    await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
  });
}

// ntfy forgets a phone after 60 days without contact, so check in on every launch.
export function refreshAlerts() {
  if (!S.settings.alerts) return;
  if (!alertsSupported() || Notification.permission !== 'granted') { setSettings({ alerts: null }); return; }
  inOrder(() => S.settings.alerts && listenTo(S.settings.alerts.topic)).catch(() => {});
}

// Sending to the same topic and id replaces an alert that is still waiting. Resolves to whether one is set.
export const scheduleAlert = (end) => inOrder(async () => {
  if (!S.settings.alerts) return false;
  const wait = Math.round((end - Date.now()) / 1000) - EARLY;
  if (wait < MIN_DELAY) { await moveOn(); return false; }
  await post(`/${S.settings.alerts.topic}/rest?in=${wait}s`, 'Rest over');
  return true;
});

// Cancelling through ntfy would push a hidden "deleted" event, and iOS revokes notifications for apps
// that receive pushes without showing them. Moving to a new topic leaves the old alert with no listener.
const moveOn = () => S.settings.alerts && listenTo(newTopic());
export const cancelAlert = () => inOrder(moveOn);
