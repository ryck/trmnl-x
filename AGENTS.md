# AGENTS.md

A guide for AI coding agents (and humans) changing trmnl-x: what lives where, how a render works, and step-by-step recipes for the common changes. The [README](README.md) is the user guide; read its Configuration section for every config key.

## Map

| File | What it does |
|---|---|
| `render.mjs` | The whole dashboard. Reads `config.json`, fetches every data source, builds each widget as an HTML string, assembles pages and writes `out/<page>.html`. |
| `style.css` | All styles, inlined into every page. `$W` / `$H` are replaced with 1872 / 1404. |
| `compliments.json` | Default compliments for the footer, keyed by date, time of day, weather and so on. |
| `icons/` | Custom SVGs (moon phases, bin types). They win over a Lucide icon of the same name. |
| `config.example.json` | Every config key with placeholder values. The real file is `config.json` next to it (git-ignored; `/app/config.json` in Docker; override with `TRMNL_CONFIG`). |
| `CHANGELOG.md` | User-facing changes by day. The website shows a copy. |
| `dev.mjs` | Live preview at `http://localhost:4321`. Re-runs `render.mjs` when `render.mjs`, `style.css` or `compliments.json` change. |
| `server/index.mjs` | The BYOS server (Hono): runs `render.mjs`, screenshots each page with headless Chromium, cuts it to 16 greys with `sharp`, and serves the device API. |
| `server/Dockerfile`, `server/compose.yaml` | The published image (`ghcr.io/ryck/trmnl-x-server`) and how to run it. |
| `docs/*.png` | README screenshots, rendered from a demo config. |

There is no build step, framework or test suite: plain Node ESM, one dependency (`qrcode`) in the root.

## How a render works (`render.mjs`, top to bottom)

1. **Config.** `CONFIG` is parsed from `config.json`; `process.env.TZ` is set from `CONFIG.timezone`. Constants such as `API`, `LAT`/`LON`, `BUS_STOP`, `PEOPLE`, `BINS` are pulled out near the top (`TRAINS` sits next to `getTrains()`).
2. **Time.** `now` is the current time, or `process.argv[2]` (`node render.mjs "2026-12-25T08:00"`). Use `now`, never `new Date()`, so fake dates work.
3. **Helpers.**
   - `cached(key, url)`: fetches JSON with a 10 s timeout and saves it to `.cache/<key>.json`; if the fetch fails it returns the last good copy, or `null`. Use it for every new external call so a flaky API never blanks a widget. (The one exception is `getTrains()`, which needs a token exchange and Bearer headers; it reuses `.cache/trains.json` for 60 s and falls back to it when RTT fails.)
   - `icon(name, size = 48, stroke = 2)`: inline SVG from `icons/<name>.svg` or [Lucide](https://lucide.dev) (fetched once, cached in `.cache/`). Returns `""` if offline.
   - `esc(s)`: HTML-escape. **Escape every string that came from an API or config** in new code.
   - `ymd(d)` → `2026-12-25`, `hm(d)` → `08:00`, `DAY` = ms in a day.
4. **Data.** One `Promise.all` under `// ---------- data ----------` fetches weather, buses, AQI and holidays in parallel. Trains are fetched in `getTrains()`.
5. **Blocks.** Each widget is a `xxxBlock()` function (some `async`, because of `icon()`) that returns an HTML string. Most start with `<h2>${await icon(...)} Title</h2>`. Empty states: if the widget is **not configured**, return `""` so it disappears; if it is configured but the **data is missing or empty**, keep the heading and show `await notice(icon, title, hint, kind)`: `kind` `"error"` (the default, boxed) when the data couldn't be fetched, with a hint saying what to check; `"empty"` (plain) when it arrived but there's nothing to show (see `busBlock`, `trainsBlock`, `aqiBlock`). A page that is all one source, like Outside, can swap to a single `"error page"` notice.
6. **Shared chrome.** `headerBlock` (time, date, weather, sunrise, sunset, moon, Wi-Fi, battery) and `complimentBlock()` appear on every page.
7. **Pages.** Under `// ---------- pages ----------`:
   ```js
   const col = (...parts) => `<div class="col">${parts.join("")}</div>`;
   const page = (n, ...cols) => /* header + n-column grid + compliment */;
   const pages = { home: page(2, col(...), col(...)), family: ..., outside: ... };
   ```
   Each key becomes `out/<key>.html`.

   Layout: `.body` is a CSS grid of equal columns (`.cols1`–`.cols3`); each `.col` is a flex column with a 30px gap and 2px black dividers between columns. The body is about **1150px tall** (1404 minus the 96px header, its 36px margin and the ~120px compliment footer), and that is the whole height budget per column: nothing scrolls. The current columns are full (Home's right column holds 6 buses, 4 trains and bins), so a new widget usually means passing smaller counts to its neighbours, e.g. `busBlock(4)`, `trainsBlock(3)`, or moving it to another page.

The BYOS server and the preview only run `render.mjs` and read `out/`; they never import from it.

## Recipes

### Add a widget

1. **Config** (if it needs any): read it near the top, e.g. `const TIDES = CONFIG.tides;`. Add placeholder values to `config.example.json` and a row to the README Configuration table.
2. **Data**: add a `cached("tides", url)` call to the `Promise.all` in the data section (and its name to the destructuring), or fetch inside an async block if it is only used there. If the widget is optional, skip the fetch when its config is missing: `TIDES ? cached(...) : null`.
3. **Block**:
   ```js
   const tidesBlock = async () => {
     if (!TIDES || !tides) return "";
     return `<h2>${await icon("waves", 36)} ${esc(TIDES.name)}</h2>
       ${tides.slice(0, 4).map((t) => `<div class="tide"><span>${hm(new Date(t.time))}</span><b>${esc(t.type)}</b></div>`).join("")}`;
   };
   ```
4. **CSS**: add a short rule set to `style.css` next to similar widgets (see `.bus`, `.train` for list rows). Follow the e-ink rules below.
5. **Place it**: add its name to `BLOCK_NAMES` near the top (so `blocks` in config.json can turn it off) and `await block("tides", tidesBlock)` to a `col(...)` in `pages`. Skip its fetch when it is off: `on("tides") && TIDES ? cached(...) : null`. Document the name in the README's `blocks` row.
6. **Check** in `npm run dev`, on every page it appears on, with the E-ink toggle on.

### Add, remove or reorder a page

1. Add a key to `pages` in `render.mjs`: `garden: page(2, col(...), col(...))` (1, 2 or 3 columns: `.cols1`–`.cols3` in `style.css`).
2. Add it to `PAGES` (and an icon to `PAGE_ICONS`) at the top of `dev.mjs` so the preview shows it.
3. Add it to `server.pages` in `config.example.json`; that list is the device's playlist order. The server defaults to `["home", "family", "outside"]`.

### Add or replace a data source

Today weather, buses and air quality go through `CONFIG.api`, a small proxy that adds the API keys server-side. It must serve:

| Path | Returns |
|---|---|
| `/weather?lat=&lon=&units=metric&exclude=minutely,alerts` | [OpenWeather One Call 3.0](https://openweathermap.org/api/one-call-3) JSON |
| `/tfl/<path>` | Any [TfL Unified API](https://api.tfl.gov.uk) path, query string passed through (used today: `StopPoint/<id>/arrivals`; e.g. `Line/victoria,northern/Status` works too) |
| `/waqi/<path>` | Any [WAQI API](https://aqicn.org/api/) path (used today: `feed/<city>`) |

To use an API without a proxy, call it directly in `cached()` with a key read from config (e.g. `CONFIG.openweather.key`), document the key in `config.example.json` with a placeholder, and keep the shape the blocks expect. Holidays (Nager.Date) and trains (Realtime Trains, token in `trains.token`) are already called directly.

### Change compliments

Edit `compliments.json`, or the weighting in the `compliment` IIFE in `render.mjs`. Keys and weights are documented in the README's Compliments section; keep both in sync.

### Add a header icon from the device

Follow `batteryItem` / `wifiItem`: read a value from `process.env`, return `item(iconName, "")` or `""`. The value is passed in as an env var by `renderAll()` in `server/index.mjs` (from the device's last `/api/display` headers, stored in `devices[...].seen`) and faked in `render()` in `dev.mjs`.

## Design rules for e-ink

- Fixed canvas: **1872×1404**, no scrolling. Nothing may overflow; long text needs `overflow:hidden; text-overflow:ellipsis; white-space:nowrap` or a fixed number of items.
- **16 greys only.** The server rounds every pixel to a multiple of 17 (`#000`, `#111` … `#fff`). No colour, no gradients, no shadows, no opacity. Use `#000` for content and `#555` for secondary text (`.muted`); lighter greys are hard to read on the panel.
- **Big and bold**: body text 26–36px, headings with a 36px icon, 2px black rules (`border: 2px solid #000`) between sections.
- Font is **Inter** (Google Fonts in dev, `fonts-inter` in Docker). Icons are Lucide at stroke 2.
- The panel only changes when the device wakes (every `server.refreshSeconds`), so show times as clock times, not "in 3 minutes" that will be stale. Bus/train minutes are the accepted exception.

## Privacy rules

- **Everything personal or secret lives in `config.json` only**: names, birthdays, addresses, stop ids, coordinates, Wi-Fi passwords, API tokens, the proxy URL. Never hard-code them in code, CSS, docs, tests or commits.
- Never print the contents of `config.json` or anything from `.cache/`.
- Screenshots in `docs/` (and on the website) must come from a **demo config** with invented people and public places, rendered into a scratch copy of the repo. Never commit a render of a real config.
- Before committing, grep the diff for names, stop ids, coordinates and hostnames from your own config.

## Verify a change

| What changed | How to check |
|---|---|
| Any widget, page or style | `npm run dev`, look at every page (`1`–`3`, `Esc` for all), toggle E-ink with `G`, refresh data with `R`. A failed render shows in the status pill and terminal. |
| Date logic (countdowns, bins, compliments) | `node render.mjs "2026-12-25T08:00"`, then open `out/<page>.html`. |
| Header device icons | `BATTERY_VOLTAGE=3.5 RSSI=-75 npm run dev`. |
| The server | `npm --prefix server start` (needs `cd server && npm install` once), open `http://localhost:4322`, then act as a device: `curl -H 'ID: AA:BB:CC:DD:EE:FF' localhost:4322/api/setup` and `curl -H 'access-token: <api_key>' localhost:4322/api/display`. |
| `server/` deps or the Dockerfile | `docker build -f server/Dockerfile -t trmnl-x-test .` and run it with your config mounted (see `server/compose.yaml`). On Apple Silicon build the native arm64 image to test; Chromium does not run in the emulated amd64 image. |

## Release

- Image: `docker buildx build --platform linux/amd64 -f server/Dockerfile -t ghcr.io/ryck/trmnl-x-server:latest --push .` (forks: use your own registry name).
- When config keys, compliments rules or the device API change, update the README and the website reference ([trmnl-x.ryck.dev](https://trmnl-x.ryck.dev), `src/data/reference.ts` in its repo).
- When a commit changes what users see or do (widgets, pages, config keys, the server, the image), add a line to `CHANGELOG.md` under today's date, in Added, Changed, Removed or Fixed. One line per bullet, no nesting, only inline code and absolute links. Skip docs, screenshots and refactors. Commit hashes are optional, since a commit can't include its own.
- After any change to `CHANGELOG.md`, sync the website's copy: run `pnpm sync:changelog && pnpm test` in `~/Projects/Repos/trmnl-x.ryck.dev` (skip if it isn't there). Commit and push it there only when asked, since a push deploys the site.
