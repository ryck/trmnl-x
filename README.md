# trmnl-x

![Status: alpha](https://img.shields.io/badge/status-alpha-e7000b) — still in development: config keys, pages and the image may change between versions.

[![trmnl-x cycling through its Home, Family and Outside screens](https://trmnl-x.ryck.dev/og.gif)](https://trmnl-x.ryck.dev)

A home dashboard for the [TRMNL X](https://trmnl.com) e-ink display (1872×1404, 16 greys), plus a tiny
[BYOS](https://docs.trmnl.com/go/diy/byos) server that renders it and serves it to the device — no TRMNL cloud needed.

**Website:** [trmnl-x.ryck.dev](https://trmnl-x.ryck.dev) — screens, how it works, and the full config and API reference.

Pages rotate on each device wake-up:

| Page | Shows |
|---|---|
| **Home** | Current weather, today's summary, next 24 h (with sunrise/sunset), 7-day forecast, air quality, year/month/week progress, live buses, live trains, next bin day |
| **Family** | Ages (years/months/days) for each person, Christmas countdown, month calendar with weekends and up to two sets of bank holidays (listed by day and name below it), guest Wi-Fi QR code |
| **Outside** | Detailed weather: conditions, summary, wind/UV/humidity/pressure/visibility/rain tiles, 24 h temperature + rain chart, 8-day outlook |

| Home | Family | Outside |
|---|---|---|
| ![Home](docs/home.png) | ![Family](docs/family.png) | ![Outside](docs/outside.png) |

<sub>Rendered with a demo config, quantised to the panel's 16 greys exactly as the device receives them.</sub>

Every page shares a header (time, date, weather, sunrise, sunset, moon phase, Wi-Fi signal, battery) and a footer with a random compliment.

## How it works

```
 config.json ──┐
               ▼
  render.mjs ──► out/<page>.html ──► headless Chromium ──► 16-grey PNG ──► TRMNL X
  (fetches data,                      (screenshot)         (sharp)         (BYOS API)
   builds HTML)
```

- **`render.mjs`** fetches all data, builds one self-contained HTML file per page (CSS inlined, icons as inline SVG) and writes them to `out/`. Every source falls back to its last good response in `.cache/`, so a flaky API never blanks a widget.
- **`server/index.mjs`** ([Hono](https://hono.dev)) runs `render.mjs` every few minutes, screenshots each page with Chromium (`puppeteer-core`), quantises it to 16 greys as a 4-bit PNG (`sharp`, ~50–75 KB) and speaks the BYOS protocol to the device.
- **`dev.mjs`** is a live preview for designing: it re-renders on every file change and auto-reloads the browser.

### BYOS protocol

| Endpoint | What it does |
|---|---|
| `GET /api/setup` | First boot. Registers the device by its MAC (`ID` header) and returns an `api_key` + `friendly_id`. |
| `GET /api/display` | Every wake-up. Returns the next page's `image_url`, a `filename` (changes only when the image changes, so the device skips re-downloads) and `refresh_rate` (seconds to sleep). Records the device's `Battery-Voltage` and `RSSI`, which the next render shows in the header. |
| `POST /api/log` | Device error logs, printed to stdout. |
| `GET /images/<page>-<stamp>.png` | The rendered image. |
| `GET /` | Status page: last render, devices (battery, signal, firmware), all current images, "Render now" button. |

Unknown devices get `status: 202` (poll again) — never a firmware reset.

## Configuration

Everything personal — location, people, stops, schedules **and secrets** — lives in a single `config.json` in the project folder. It is git-ignored and never baked into the image (Docker mounts it at `/app/config.json`). Override the path with `TRMNL_CONFIG=/path/to/config.json`.

Start from the example:

```sh
cp config.example.json config.json
chmod 600 config.json
```

| Key | Description |
|---|---|
| `timezone` | IANA zone used for all dates and times, e.g. `Europe/London`. |
| `api` | Base URL of a proxy exposing `/weather` ([OpenWeather One Call 3.0](https://openweathermap.org/api/one-call-3) format), `/tfl/...` ([TfL Unified API](https://api.tfl.gov.uk)) and `/waqi/...` ([WAQI](https://aqicn.org/api/)). |
| `location.lat`, `location.lon` | Where the weather is for. |
| `location.aqiCity` | City name for the WAQI air-quality feed. |
| `busStop.id`, `busStop.name` | TfL StopPoint NaPTAN id (find it with `https://api.tfl.gov.uk/StopPoint/Search/<name>`) and the label to show. |
| `trains.from`, `trains.to` | CRS station codes for [Realtime Trains](https://www.realtimetrains.co.uk) (e.g. `KGX`, `EDB`). |
| `trains.label` | Widget title. |
| `trains.token` | Realtime Trains API token (`data.rtt.io`). Refresh tokens are exchanged automatically. |
| `holidays` | Up to two bank holiday calendars from [Nager.Date](https://date.nager.at), each `{"country", "region", "label", "localNames"}`. The first is filled on the calendar, the second outlined. Default: `[{"country": "GB", "region": "GB-ENG", "label": "UK bank holiday", "localNames": true}]`. |
| `holidays[].country` | [Country code](https://date.nager.at/Country) (e.g. `GB`, `ES`, `DE`). |
| `holidays[].region` | Optional ISO 3166-2 region, adding its own holidays to the nationwide ones (e.g. `GB-SCT`, `ES-MD`). Without it, only nationwide holidays are shown, which in the UK leaves out Easter Monday and the August bank holiday. |
| `holidays[].label` | Name in the calendar legend (default: the region or country code). |
| `holidays[].localNames` | `true` to show holiday names in the local language instead of English. Also gives `GB` "Boxing Day" rather than "St. Stephen's Day". |
| `people[]` | `name`, `born` (`YYYY-MM-DDTHH:mm`) and optional `timeUnknown: true` to hide the time and count from midnight. |
| `bins.cutoffHour` | After this hour on collection day, show the *next* collection. |
| `bins.collections[]` | `name`, `icon` (Lucide name or a file in `icons/`), `dayOfWeek` (0 = Sun), `frequency` (`weekly` / `biweekly`), `weekOffset` (0/1, which fortnight) and a `referenceDate` the fortnights count from. |
| `bins.holidayExceptions` | `{"original-date": "revised-date"}` for bank-holiday changes. |
| `bins.source` | Optional note: where the schedule came from. |
| `wifi.ssid`, `.password`, `.security` | Guest network for the QR code (`WPA`, `WEP` or `nopass`). Only the QR is shown, never the password. Omit `wifi` to hide it. |
| `complimentsFile` | Optional path to your own compliments file, used **instead of** the defaults in [`compliments.json`](compliments.json). Relative paths resolve next to `config.json`. |
| `compliments` | Optional entries **added to** the list in use, under the same keys (see below). |
| `server.port` | BYOS server port (default `4322`). |
| `blocks` | Optional on/off switch per block: `{"trains": {"enabled": false}}`. Anything not listed stays on. Names: `weather`, `summary`, `hourly`, `forecast`, `aqi`, `progress`, `buses`, `trains`, `bins` (Home); `ages`, `wifi`, `calendar`, `holidays` (Family; `holidays` is the list under the calendar); `moon`, `tiles`, `chart`, `week` (Outside; `weather` and `summary` appear there too, and `moon` sits at the right of `weather`); `compliment` (the footer on every page). A disabled block isn't fetched and doesn't need its config section. A column with every block off disappears and the others widen. |
| `server.pages` | Playlist order (default `["home", "family", "outside"]`). |
| `server.refreshSeconds` | How long the device sleeps between wake-ups (default `300`). |
| `server.renderMinutes` | How often pages are re-rendered (default `5`). |

### Compliments

The footer picks one compliment per render by weighted lottery, like [MagicMirror's compliments module](https://docs.magicmirror.builders/modules/compliments.html): every pool that matches the moment goes in the draw with its weight.

| Key | When | Weight |
|---|---|---|
| `YYYY-MM-DD` | That exact date | 400 |
| `MM-DD` | That day every year (e.g. `12-25`) | 300 |
| `birthday` | Someone in `people[]` has a birthday; `{name}` is replaced | 300 |
| `morning`, `afternoon`, `evening`, `night` | 9–12, 12–18, 18–22, otherwise | 60 |
| `day_<weather>`, `night_<weather>` | Current OpenWeather condition (`clear`, `clouds`, `rain`, `drizzle`, `snow`, `thunderstorm`, `mist`…) by day or night | 40 |
| `<weather>` | Same, any time | 30 |
| `holiday` | Today is a holiday in one of the `holidays` calendars | 50 |
| `anytime` | Fallback when fewer than 10 match | 10 |

Each key's weight is shared by its entries, so a single `"12-25": ["Happy Christmas!"]` still wins most of the time on the day.

```jsonc
// config.json
"compliments": { "anytime": ["You make this house a home"], "12-03": ["Happy anniversary!"] }
```

To replace the defaults entirely, put your own file next to `config.json` (in Docker, mount it into `/app`) and set `"complimentsFile": "my-compliments.json"`. Don't name it `compliments.json`, or it replaces the defaults file itself.

## Designing (live preview)

Extending it with your own widgets, pages or data sources? [AGENTS.md](AGENTS.md) maps the code and has step-by-step recipes; point your AI coding agent at it.

Needs Node 22+ and Google Chrome.

```sh
npm install
npm run dev        # http://localhost:4321
```

- `←` / `→` switch pages, `Esc` shows all; pages are scaled to fit the window.
- "e-ink grayscale" approximates the panel; "↻ fresh data" re-fetches everything.
- Battery and Wi-Fi values are random on each render so every header icon gets exercised (fix them with `BATTERY_VOLTAGE=3.9 RSSI=-60 npm run dev`).
- `node render.mjs "2026-12-25T08:00"` renders at a fake time (useful for countdowns and bin days).
- `npm run preview` writes panel-accurate PNGs to `out/` (needs `agent-browser` and `uv`).

Icons are [Lucide](https://lucide.dev), fetched from unpkg and cached in `.cache/`. SVGs in `icons/` take priority (custom moon phases and bin types).

## Running the server

### Docker (recommended)

The image is published at `ghcr.io/ryck/trmnl-x-server` (linux/amd64). On the host:

```sh
mkdir trmnl-x && cd trmnl-x
curl -O https://raw.githubusercontent.com/ryck/trmnl-x/main/server/compose.yaml
cp /path/to/your/config.json .   # chmod 600
docker compose pull && docker compose up -d && docker compose logs -f
```

Then open `http://<host>:4322`. `config.json` is mounted read-only; device keys and images persist in the `data` volume, API fallbacks in `cache`.

### Without Docker

```sh
npm install && (cd server && npm install)
CHROME_PATH="/path/to/chrome" npm --prefix server start
```

`CHROME_PATH` defaults to Google Chrome on macOS.

### Pointing the TRMNL X at it

During device Wi-Fi setup, choose the custom server option and enter `http://<host>:4322`. On first boot the device calls `/api/setup` and gets registered automatically; it shows up on the status page with its battery and signal.

Firmware updates come from TRMNL's cloud, so to update firmware, temporarily point the device back to TRMNL.

## Building and publishing the image

```sh
docker buildx build --platform linux/amd64 -f server/Dockerfile \
  -t ghcr.io/ryck/trmnl-x-server:latest --push .
```

The image contains only code. It runs as the unprivileged `node` user with Chromium and the Inter font.

## Notes

- **Battery** percent uses TRMNL's published `percent_charged` formula (3.0 V floor); the X has its own discharge curve, so treat it as approximate. **Wi-Fi** bars: ≥ −60 dBm full, ≥ −70 high, ≥ −80 low, else zero.
- The header **time is the render time**, not a live clock: the panel only changes when the device wakes.
- The PNGs are 4-bit palette images with exactly 16 evenly spaced greys. TRMNL documents "PNG, 16 greys" for the X without specifying the PNG colour type; if a device rejects palette PNGs, switch to 8-bit greyscale in `server/index.mjs`.
