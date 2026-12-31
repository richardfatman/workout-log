# Workout Log

A personal strength training log that runs as an iPhone Home Screen web app. It is hosted on GitHub Pages and hands finished workouts to Apple Fitness through an iOS Shortcut, so it needs no Apple Developer account.

Workouts are stored only on the phone (IndexedDB). They are never uploaded, and none of them are in this repository. Use **Settings → Back up** regularly.

## Install

1. Open the GitHub Pages address in Safari on the iPhone.
2. Tap Share, then Add to Home Screen, and always log from that icon. Safari keeps separate data.
3. In the app, go to **Settings → Set up the shortcut** and follow the steps.

## Customize

There is no build step. Edit a file, push, and the app updates on its next launch.

| To change | Edit |
|---|---|
| The Stats tab | `js/stats.js`: add an entry to `CARDS` |
| How numbers are calculated (1RM, volume, records, calories) | `js/calc.js` |
| Built-in exercises | `js/data.js` |
| Screens, the workout flow and the rest timer | `js/app.js` |
| Rest alerts when the app is closed | `js/push.js` |
| Colors and layout | `css/app.css` |

New files also need adding to `FILES` in `sw.js` to work offline.

A stat card is a title and a function that returns something to show:

```js
{
  id: 'longest', title: 'Longest workout',
  render: ({ workouts }) => h('p', duration(Math.max(...workouts.map(minutes)))),
}
```

## Shortcut input

The app opens `shortcuts://run-shortcut` with this text as input:

```json
{"start": "2026-12-30 18:05", "minutes": 62, "calories": 210}
```

## Rest alerts

With **Settings → Alert when the app is closed** on, starting a rest asks [ntfy.sh](https://ntfy.sh) to send this phone a notification when it ends. ntfy.sh gets a random topic name, the rest length and the phone's push address, but no workout data. Alerts arrive within about 5 seconds of the end and need a signal. To use your own ntfy server, change `SERVER` in `js/push.js`.

## Run locally

`python3 -m http.server`, then open `http://localhost:8000`.
