// Fetches live data and writes out/<page>.html (home, family, outside) sized for TRMNL X (1872x1404).
// Usage: node render.mjs
import fs from "node:fs";
import path from "node:path";
import net from "node:net";

// IPv6 is unreachable here and IPv4 connects slowly; give each address 3s instead of 250ms.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

// All personal settings and secrets live in one git-ignored file next to this one:
// config.json (override with TRMNL_CONFIG). See config.example.json.
const CONFIG_PATH = path.resolve(process.env.TRMNL_CONFIG ?? path.join(import.meta.dirname, "config.json"));
const CONFIG = loadConfig(CONFIG_PATH);
process.env.TZ = CONFIG.timezone;
const W = 1872, H = 1404;
const API = CONFIG.api;
const { lat: LAT, lon: LON } = CONFIG.location;
const BUS_STOP = CONFIG.busStop;
// Up to two holiday calendars (Nager.Date): the first is filled on the calendar, the second outlined.
const HOLIDAYS = CONFIG.holidays ?? [{ country: "GB", region: "GB-ENG", label: "UK bank holiday", localNames: true }];
if (HOLIDAYS.length > 2) console.warn(`holidays: only the first 2 of ${HOLIDAYS.length} calendars are shown`);
const PEOPLE = CONFIG.people ?? [];
const BINS = CONFIG.bins;

// Every block is on unless config.json's `blocks` has { "<name>": { "enabled": false } }.
const BLOCK_NAMES = ["weather", "moon", "summary", "hourly", "forecast", "aqi", "progress", "buses", "trains", "bins",
  "ages", "wifi", "calendar", "holidays", "tiles", "chart", "week", "compliment"];
const BLOCKS = CONFIG.blocks ?? {};
for (const k of Object.keys(BLOCKS)) if (!BLOCK_NAMES.includes(k)) console.warn(`blocks: unknown block "${k}" (known: ${BLOCK_NAMES.join(", ")})`);
const on = (name) => BLOCKS[name]?.enabled !== false;

function loadConfig(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "EISDIR") {
      console.error(`${file} is a directory, not a file.

In Docker this happens when the config.json you mount doesn't exist on the host:
Docker creates an empty directory in its place. Put your config.json next to
compose.yaml (or fix the volume path), remove the directory, and start again.`);
      process.exit(1);
    }
    if (e.code !== "ENOENT") throw e;
    console.error(`No config found at ${file}

Create it from the example and fill in your own values:
  cp config.example.json ${path.relative(process.cwd(), file) || file}

Or point TRMNL_CONFIG at another file. See "Configuration" in the README.`);
    process.exit(1);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    console.error(`Config ${file} is not valid JSON: ${e.message}`);
    process.exit(1);
  }
}

const now = process.argv[2] ? new Date(process.argv[2]) : new Date();
const DAY = 864e5;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const getJSON = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};
// Fetch with a last-good fallback in .cache/ so a slow network never blanks a widget.
const cached = async (key, url) => {
  const f = `.cache/${key}.json`;
  try {
    const data = await getJSON(url);
    fs.mkdirSync(".cache", { recursive: true });
    fs.writeFileSync(f, JSON.stringify(data));
    return data;
  } catch (e) {
    console.warn(`fetch failed (${key}):`, e.message);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  }
};

// ---------- icons (Lucide, cached) ----------
const iconCache = new Map();
async function icon(name, size = 48, stroke = 2) {
  if (!iconCache.has(name)) {
    const local = `icons/${name}.svg`, f = fs.existsSync(local) ? local : `.cache/${name}.svg`;
    let svg = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    if (!svg) {
      const r = await fetch(`https://unpkg.com/lucide-static@latest/icons/${name}.svg`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!r?.ok) return ""; // offline: skip the icon this render, retry next time
      svg = await r.text();
      fs.mkdirSync(".cache", { recursive: true });
      fs.writeFileSync(f, svg);
    }
    iconCache.set(name, svg.replace(/<!--.*?-->/gs, ""));
  }
  return iconCache.get(name)
    .replace(/width="\d+"/, `width="${size}"`).replace(/height="\d+"/, `height="${size}"`)
    .replace(/stroke-width="[\d.]+"/, `stroke-width="${stroke}"`);
}
const weatherIcon = (w, night = false) => {
  const id = w?.id ?? 800;
  if (id < 300) return "cloud-lightning";
  if (id < 400) return "cloud-drizzle";
  if (id < 600) return "cloud-rain";
  if (id < 700) return "cloud-snow";
  if (id < 800) return "cloud-fog";
  if (id === 800) return night ? "moon" : "sun";
  if (id === 801) return night ? "cloud-moon" : "cloud-sun";
  return "cloud";
};

// ---------- pure calculations ----------
function age(from, to) {
  let y = to.getFullYear() - from.getFullYear();
  let m = to.getMonth() - from.getMonth();
  let d = to.getDate() - from.getDate();
  const timeBefore = to.getHours() * 60 + to.getMinutes() < from.getHours() * 60 + from.getMinutes();
  if (timeBefore) d--;
  if (d < 0) { m--; d += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
function nextChristmas(n) {
  let c = new Date(n.getFullYear(), 11, 25);
  if (n >= new Date(n.getFullYear(), 11, 26)) c = new Date(n.getFullYear() + 1, 11, 25);
  return c;
}
function progress(n) {
  const y0 = new Date(n.getFullYear(), 0, 1), y1 = new Date(n.getFullYear() + 1, 0, 1);
  const yDays = Math.round((y1 - y0) / DAY), yDay = Math.floor((n - y0) / DAY) + 1;
  const mDays = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  const wDay = ((n.getDay() + 6) % 7) + 1; // Mon=1
  return [
    { label: "Year", a: yDay, b: yDays },
    { label: "Month", a: n.getDate(), b: mDays },
    { label: "Week", a: wDay, b: 7 },
  ];
}
function nextBins(n) {
  const day0 = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  for (let i = 0; i < 28; i++) {
    const d = new Date(day0.getTime() + i * DAY);
    if (i === 0 && n.getHours() >= (BINS.cutoffHour ?? 7)) continue;
    // find what was originally scheduled on some date that maps to d
    const hits = [];
    for (let back = -7; back <= 7; back++) {
      const orig = new Date(d.getTime() + back * DAY);
      const actual = BINS.holidayExceptions?.[ymd(orig)] ?? ymd(orig);
      if (actual !== ymd(d)) continue;
      for (const c of BINS.collections) {
        if (orig.getDay() !== c.dayOfWeek) continue;
        const weeks = Math.floor((orig - new Date(c.referenceDate)) / (7 * DAY));
        if (c.frequency === "weekly" || ((weeks % 2) + 2) % 2 === c.weekOffset) hits.push(c.name);
      }
    }
    if (hits.length) return { date: d, items: [...new Set(hits)] };
  }
  return null;
}
const MOON_ICONS = ["moon-new", "moon-waxing-crescent", "moon-first-quarter", "moon-waxing-gibbous", "moon-full", "moon-waning-gibbous", "moon-last-quarter", "moon-waning-crescent"];
const moonIcon = (p) => MOON_ICONS[Math.round(p * 8) % 8];
function moonName(p) {
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  return names[Math.round(p * 8) % 8];
}
function aqiLabel(v) {
  return v <= 50 ? "Good" : v <= 100 ? "Moderate" : v <= 150 ? "Unhealthy (sensitive)" : v <= 200 ? "Unhealthy" : v <= 300 ? "Very unhealthy" : "Hazardous";
}

// ---------- data ----------
const yr = now.getFullYear();
const [weather, buses, aqi, ...holidayData] = await Promise.all([
  cached("weather", `${API}/weather?lat=${LAT}&lon=${LON}&units=metric&exclude=minutely,alerts`),
  on("buses") && BUS_STOP ? cached("buses", `${API}/tfl/StopPoint/${BUS_STOP.id}/arrivals`) : null,
  on("aqi") ? cached("aqi", `${API}/waqi/feed/${encodeURIComponent(CONFIG.location.aqiCity)}`) : null,
  ...HOLIDAYS.slice(0, 2).map((c) => cached(`holidays-${c.country}-${yr}`, `https://date.nager.at/api/v3/PublicHolidays/${yr}/${encodeURIComponent(c.country)}`)),
]);
// One per calendar: { label, cls, days: Map(date -> name) }. Nationwide holidays plus the region's own.
const calendars = HOLIDAYS.slice(0, 2).map((c, i) => ({
  label: c.label ?? c.region ?? c.country,
  cls: ["ha", "hb"][i],
  days: new Map((holidayData[i] ?? [])
    .filter((h) => h.global || (c.region && (h.counties ?? []).includes(c.region)))
    .map((h) => [h.date, c.localNames ? h.localName : h.name])),
}));
const holidayClasses = (k) => calendars.filter((c) => c.days.has(k)).map((c) => c.cls);
// Compliments are picked by weight, as in MagicScreen: a specific date beats a birthday, then the
// time of day, the weather (day/night first), a bank holiday, and finally the general pool.
// Each category's weight is shared by its items, so one "Happy Christmas!" isn't drowned out by
// seven morning greetings.
// The defaults are compliments.json. config.json `complimentsFile` swaps in your own file instead
// (relative paths resolve next to config.json), and `compliments` adds entries under the same keys.
const compliment = (() => {
  const file = CONFIG.complimentsFile ? path.resolve(path.dirname(CONFIG_PATH), CONFIG.complimentsFile) : "compliments.json";
  const pool = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [k, v] of Object.entries(CONFIG.compliments ?? {})) pool[k] = [...(pool[k] ?? []), ...v];
  const today = ymd(now), md = today.slice(5), h = now.getHours();
  const timeOfDay = h >= 9 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : h >= 18 && h < 22 ? "evening" : "night";
  const c = weather?.current, cond = c?.weather?.[0]?.main?.toLowerCase();
  const dayNight = c && (c.dt < c.sunrise || c.dt > c.sunset) ? "night" : "day";
  const birthdays = PEOPLE.filter((p) => p.born.slice(5, 10) === md)
    .flatMap((p) => (pool.birthday ?? []).map((t) => t.replaceAll("{name}", p.name)));
  const weighted = [
    [pool[today], 400], [pool[md], 300], [birthdays, 300], [pool[timeOfDay], 60],
    [cond && pool[`${dayNight}_${cond}`], 40], [cond && pool[cond], 30],
    [calendars.some((c) => c.days.has(today)) && pool.holiday, 50],
  ].flatMap(([list, w]) => (list || []).map((text, _, all) => ({ text, w: w / all.length })));
  if (weighted.length < 10) weighted.push(...(pool.anytime ?? []).map((text, _, all) => ({ text, w: 10 / all.length })));
  let r = Math.random() * weighted.reduce((sum, x) => sum + x.w, 0);
  return (weighted.find((x) => (r -= x.w) <= 0) ?? weighted[0])?.text ?? "";
})();

// ---------- blocks ----------
const bar = (pct) => `<div class="bar"><div style="width:${pct}%"></div></div>`;
const longDate = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });


const progressBlock = () => `<div class="progress">${progress(now).map((p) => {
  const pct = Math.round((p.a / p.b) * 100);
  return `<div class="prow"><span class="plabel">${p.label}</span>${bar(pct)}<span class="pval">${p.a}/${p.b}</span><span class="ppct">${pct}%</span></div>`;
}).join("")}</div>`;

const agesBlock = () => {
  const rows = PEOPLE.map((p) => {
    const b = new Date(p.born), a = age(b, now);
    return `<div class="age"><div><div class="who">${esc(p.name)}</div><div class="born">${b.toLocaleDateString("en-GB")}${p.timeUnknown ? "" : ` · ${hm(b)}`}</div></div>
      <div class="num">${a.y}<small>y</small> ${a.m}<small>m</small> ${a.d}<small>d</small></div></div>`;
  });
  const c = nextChristmas(now), ms = c - now;
  const txt = ms <= 0 ? "Today!" : `${Math.floor(ms / DAY)}<small>d</small> ${Math.floor((ms % DAY) / 36e5)}<small>h</small> ${Math.floor((ms % 36e5) / 6e4)}<small>m</small>`;
  rows.push(`<div class="age xmas"><div><div class="who">Christmas</div><div class="born">${c.toLocaleDateString("en-GB")}</div></div><div class="num">${txt}</div></div>`);
  return `<div class="ages">${rows.join("")}</div>`;
};

// A widget's message in place of its data. "error": the data couldn't be fetched (boxed);
// "empty": it arrived but there's nothing to show (plain).
const notice = async (iconName, title, hint = "", kind = "error") =>
  `<div class="notice ${kind}">${await icon(iconName, 44)}<div><b>${esc(title)}</b>${hint ? `<span>${esc(hint)}</span>` : ""}</div></div>`;

// An icon with its label underneath, as on Outside's weather row: the weather with its description,
// and tonight's moon with its phase. Both are the same width, so the icons and the labels line up.
const iconLabel = async (name, label, cls = "") =>
  `<div class="nowicon${cls}">${await icon(name, 200, 1.25)}<span>${esc(label)}</span></div>`;

const nowWeatherBlock = async (big = false) => {
  if (!weather) return notice("cloud-off", "Weather unavailable", "No answer from the weather service yet");
  const c = weather.current, night = c.dt < c.sunrise || c.dt > c.sunset;
  // Outside: weather icon over its description, the temperature at the icon's height, the moon at the right.
  if (big) {
    const p = weather.daily[0].moon_phase;
    return `<div class="now big">${await iconLabel(weatherIcon(c.weather[0], night), c.weather[0].description)}
      <div class="temp">${Math.round(c.temp)}°</div>
      ${on("moon") ? await iconLabel(moonIcon(p), moonName(p), " moon") : ""}</div>`;
  }
  return `<div class="now">${await icon(weatherIcon(c.weather[0], night), 150, 1.25)}<div>
    <div class="temp">${Math.round(c.temp)}°</div><div class="desc">${esc(c.weather[0].description)}</div>
    </div>
    <div class="nowstats">
      <div>${await icon("thermometer", 40, 2)}Feels <b>${Math.round(c.feels_like)}°</b></div>
      <div>${await icon("droplets", 40, 2)}<b>${c.humidity}%</b></div>
      <div>${await icon("wind", 40, 2)}<b>${Math.round(c.wind_speed * 3.6)}</b> km/h</div></div></div>`;
};

const forecastBlock = async () => {
  if (!weather) return "";
  const days = await Promise.all(weather.daily.slice(1, 8).map(async (d) => `<div class="fday">
    <div class="fname">${new Date(d.dt * 1000).toLocaleDateString("en-GB", { weekday: "short" })}</div>
    ${await icon(weatherIcon(d.weather[0]), 52, 1.75)}<div class="fhi">${Math.round(d.temp.max)}°</div><div class="flo">${Math.round(d.temp.min)}°</div></div>`));
  return `<div class="forecast">${days.join("")}</div>`;
};

const hourlyBlock = async () => {
  if (!weather?.hourly) return "";
  const hrs = await Promise.all(weather.hourly.slice(1, 25).filter((_, i) => i % 3 === 0).map(async (h) => {
    const d = new Date(h.dt * 1000);
    const night = !weather.daily.slice(0, 2).some((x) => h.dt >= x.sunrise && h.dt <= x.sunset);
    return { dt: h.dt, html: `<div class="fday"><div class="fname">${hm(d)}</div>${await icon(weatherIcon(h.weather[0], night), 44, 1.75)}
      <div class="fhi">${Math.round(h.temp)}°</div><div class="flo">${Math.round((h.pop ?? 0) * 100)}%</div></div>` };
  }));
  const from = hrs[0].dt, to = hrs.at(-1).dt + 3 * 3600;
  const sun = await Promise.all(weather.daily.slice(0, 2).flatMap((d) => [["sunrise", d.sunrise], ["sunset", d.sunset]])
    .filter(([, t]) => t > from && t < to).map(async ([k, t]) => ({ dt: t, html: `<div class="fday sunev"><div class="fname">${hm(new Date(t * 1000))}</div>${await icon(k, 44, 1.75)}
      <div class="fhi">${k === "sunrise" ? "Rise" : "Set"}</div><div class="flo">&nbsp;</div></div>` })));
  const cells = [...hrs, ...sun].sort((a, b) => a.dt - b.dt);
  return `<div class="forecast hourly" style="grid-template-columns:repeat(${cells.length},1fr)">${cells.map((c) => c.html).join("")}</div>`;
};

const skyBlock = async () => {
  if (!weather) return "";
  const t = weather.daily[0], dl = t.sunset - t.sunrise;
  const nextFull = Math.round((((0.5 - t.moon_phase) + 1) % 1) * 29.53);
  return `<div class="sky">
    <div class="skyrow">${await icon("sunrise", 40)}<b>${hm(new Date(t.sunrise * 1000))}</b>${await icon("sunset", 40)}<b>${hm(new Date(t.sunset * 1000))}</b><span class="muted">${Math.floor(dl / 3600)}h ${Math.round((dl % 3600) / 60)}m</span></div>
    <div class="skyrow">${await icon(moonIcon(t.moon_phase), 40)}<b>${moonName(t.moon_phase)}</b><span class="muted">full in ${nextFull}d</span></div></div>`;
};

const aqiBlock = async (all = false) => {
  if (!aqi?.data) return notice("wind", "Air quality unavailable", "No answer from WAQI yet");
  const d = aqi.data, iv = (k) => d.iaqi?.[k]?.v ?? "–";
  const pol = [["pm25", "PM<sub>2.5</sub>"], ["pm10", "PM<sub>10</sub>"], ["o3", "O<sub>3</sub>"], ["no2", "NO<sub>2</sub>"], ["so2", "SO<sub>2</sub>"], ["co", "CO"]].slice(0, all ? 6 : 4);
  return `<div class="aqi"><div class="aqimain"><span class="aqinum">${d.aqi}</span><div class="aqilabel">${aqiLabel(d.aqi)}</div></div>
    <div class="pollutants" style="grid-template-columns:repeat(${pol.length},1fr)">${pol.map(([k, l]) => `<div><b>${iv(k)}</b><span>${l}</span></div>`).join("")}</div></div>`;
};

const busBlock = async (n = 6) => {
  if (!BUS_STOP) return "";
  const arr = (buses ?? []).sort((a, b) => a.timeToStation - b.timeToStation).slice(0, n);
  return `<h2>${await icon("bus-front", 36)} ${esc(BUS_STOP.name)}</h2>${arr.length ? arr.map((b) => {
    const m = Math.floor(b.timeToStation / 60);
    return `<div class="bus"><span class="route">${esc(b.lineName)}</span><span class="dest">${esc(b.destinationName)}</span><span class="mins">${m < 1 ? "due" : m + "'"}</span></div>`;
  }).join("") : await notice("clock", "No buses due", "", "empty")}`;
};

const binsBlock = async () => {
  if (!BINS?.collections?.length) return "";
  const bins = nextBins(now);
  if (!bins) return "";
  const then = nextBins(new Date(bins.date.getTime() + DAY));
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const isToday = ymd(bins.date) === ymd(now), isTomorrow = ymd(bins.date) === ymd(tomorrow);
  const date = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const when = isToday ? "Today" : isTomorrow ? "Tomorrow" : date(bins.date);
  const binIcon = (name) => BINS.collections.find((c) => c.name === name)?.icon ?? "trash";
  const items = await Promise.all(bins.items.map(async (b) => `<div class="bin">${await icon(binIcon(b), 64, 1.75)}<span>${esc(b)}</span></div>`));
  const urgent = isToday || isTomorrow;
  return `<div class="bins${urgent ? " urgent" : ""}">
    <div class="bintop"><div class="binrow">${items.join("")}</div>
      <div class="binwhen">${when}${urgent ? `<span class="binnote">${isTomorrow ? "put out tonight" : "collection today"}</span>` : ""}</div></div>
    ${then ? `<div class="binthen"><span class="thenicons">${(await Promise.all(then.items.map(async (b) => `<span class="thenbin">${await icon(binIcon(b), 36, 1.75)}${esc(b)}</span>`))).join("")}</span><span>${date(then.date)}</span></div>` : ""}</div>`;
};

const calendarBlock = (big = false) => {
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7, nDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: lead }, () => `<div></div>`);
  for (let d = 1; d <= nDays; d++) {
    const dt = new Date(now.getFullYear(), now.getMonth(), d), k = ymd(dt);
    const cls = [(dt.getDay() === 0 || dt.getDay() === 6) && "we", d === now.getDate() && "today", ...holidayClasses(k)].filter(Boolean).join(" ");
    cells.push(`<div class="${cls}">${d}</div>`);
  }
  return `<div class="cal${big ? " big" : ""}"><div class="calhead">${now.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>
    <div class="grid">${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<div class="dow">${x}</div>`).join("")}${cells.join("")}</div>
    <div class="legend">${calendars.map((c) => `<span><i class="k ${c.cls}"></i>${esc(c.label)}</span>`).join("")}<span><i class="k we"></i>Weekend</span></div>
    ${big && on("holidays") ? holidayList(first) : ""}</div>`;
};

// This month's holidays under the big calendar, one row per day; past names struck through
// (grey is too faint on the panel). At most MAX_HOLIDAYS rows: upcoming first, then the latest past.
const MAX_HOLIDAYS = 6;
const holidayList = (first) => {
  const month = ymd(first).slice(0, 7), today = ymd(now);
  const all = [...new Set(calendars.flatMap((c) => [...c.days.keys()]))].filter((k) => k.startsWith(month)).sort();
  if (!all.length) return `<div class="hols"><div class="muted">No bank holidays this month</div></div>`;
  const upcoming = all.filter((k) => k >= today).slice(0, MAX_HOLIDAYS);
  const past = all.filter((k) => k < today);
  const days = [...past.slice(Math.max(0, past.length - (MAX_HOLIDAYS - upcoming.length))), ...upcoming];
  return `<div class="hols">${days.map((k) => {
    const dt = new Date(`${k}T12:00`);
    const names = [...new Set(calendars.map((c) => c.days.get(k)).filter(Boolean))].join(" · ");
    const key = holidayClasses(k).join(" ");
    return `<div class="hol${k < ymd(now) ? " past" : ""}"><i class="k ${key}"></i><b>${dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</b><span class="holname">${esc(names)}</span></div>`;
  }).join("")}</div>`;
};

// Realtime Trains (data.rtt.io), same calls as MMM-UK-Realtime-Trains v2.
// Cached for 60s so live-reload re-renders stay under RTT's 10 req/min limit.
const TRAINS = CONFIG.trains;
// Not cached(): RTT needs a token exchange and Bearer headers. Falls back to the last good copy when RTT fails.
async function getTrains() {
  if (!TRAINS.token) return { error: "Add trains.token to config.json" };
  const cacheFile = ".cache/trains.json";
  const saved = fs.existsSync(cacheFile) ? fs.statSync(cacheFile).mtimeMs : 0;
  if (Date.now() - saved < 60e3) return JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  const result = await fetchTrains().catch((e) => ({ error: "No answer from Realtime Trains", detail: e.message }));
  if (!result.error) {
    fs.mkdirSync(".cache", { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(result));
    return result;
  }
  console.warn("fetch failed (trains):", result.detail ?? result.error);
  return saved ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : result;
}
async function fetchTrains() {
  const token = TRAINS.token;
  let access = token;
  const t = await fetch("https://data.rtt.io/api/get_access_token", { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
  if (t.ok) access = (await t.json()).token;
  else if (t.status !== 401 && t.status !== 403) return { error: `Realtime Trains token error (HTTP ${t.status})` };
  const r = await fetch(`https://data.rtt.io/gb-nr/location?code=${TRAINS.from}&filterTo=${TRAINS.to}&timeWindow=120`, {
    headers: { Authorization: `Bearer ${access}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 204) return { trains: [] };
  if (r.status === 401 || r.status === 403) return { error: "Check trains.token in config.json" };
  if (!r.ok) return { error: `Realtime Trains error (HTTP ${r.status})` };
  const data = await r.json();
  return {
    trains: (data.services ?? []).filter((s) => s.scheduleMetadata?.inPassengerService !== false).map((s) => {
      const dep = s.temporalData?.departure ?? {}, pl = s.locationMetadata?.platform ?? {};
      const sched = new Date(dep.scheduleAdvertised), exp = new Date(dep.realtimeActual || dep.realtimeForecast || dep.scheduleAdvertised);
      return {
        sched: +sched, exp: +exp, delay: Math.round((exp - sched) / 6e4), cancelled: !!dep.isCancelled,
        platform: pl.actual || pl.forecast || pl.planned || "",
        dest: (s.destination ?? []).map((d) => d.location?.description).filter(Boolean).join(" & "),
      };
    }),
  };
}

const trainsBlock = async (n = 3) => {
  if (!TRAINS) return "";
  const t = await getTrains().catch((e) => ({ error: e.message }));
  const head = `<h2>${await icon("train-front", 36)} ${esc(TRAINS.label)}</h2>`;
  if (t.error) return head + await notice("triangle-alert", "Trains unavailable", t.error);
  const rows = t.trains.filter((x) => x.exp >= +now).slice(0, n);
  if (!rows.length) return head + await notice("clock", "No trains in the next 2 hours", "", "empty");
  return head + rows.map((x) => {
    const status = x.cancelled ? "Cancelled" : x.delay > 0 ? `+${x.delay}'` : "On time";
    return `<div class="train${x.cancelled ? " cancelled" : ""}"><span class="ttime">${hm(new Date(x.sched))}</span>
      <span class="dest">${esc(x.dest)}${x.platform ? ` <span class="plat">P${esc(x.platform)}</span>` : ""}</span>
      <span class="tstatus">${status}</span></div>`;
  }).join("");
};

// ---------- detailed weather (Outside page) ----------
const compass = (deg) => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(deg / 22.5) % 16];
const uvLabel = (u) => (u < 3 ? "Low" : u < 6 ? "Moderate" : u < 8 ? "High" : u < 11 ? "Very high" : "Extreme");

const summaryBlock = () => weather?.daily?.[0]?.summary ? `<div class="summary">${esc(weather.daily[0].summary)}</div>` : "";

const tilesBlock = async () => {
  if (!weather) return "";
  const c = weather.current, t = weather.daily[0];
  const kmh = (ms) => Math.round(ms * 3.6);
  const tiles = [
    ["wind", "Wind", `${kmh(c.wind_speed)}<small>km/h</small>`, `${compass(c.wind_deg)}${c.wind_gust ?? t.wind_gust ? ` · gusts ${kmh(c.wind_gust ?? t.wind_gust)}` : ""}`],
    ["sun", "UV index", `${Math.round(c.uvi)}`, `max ${Math.round(t.uvi)} · ${uvLabel(t.uvi)}`],
    ["droplets", "Humidity", `${c.humidity}<small>%</small>`, `dew point ${Math.round(c.dew_point)}°`],
    ["gauge", "Pressure", `${c.pressure}<small>hPa</small>`, `${c.pressure < 1000 ? "Low" : c.pressure > 1020 ? "High" : "Normal"}`],
    ["eye", "Visibility", `${(c.visibility / 1000).toFixed(c.visibility < 10000 ? 1 : 0)}<small>km</small>`, `${c.clouds}% cloud cover`],
    ["umbrella", "Rain today", `${Math.round((t.pop ?? 0) * 100)}<small>%</small>`, `${(t.rain ?? 0).toFixed(1)} mm expected`],
  ];
  return `<div class="tiles">${(await Promise.all(tiles.map(async ([ic, label, val, sub]) =>
    `<div class="tile"><div class="tlabel">${await icon(ic, 30)}${label}</div><div class="tval">${val}</div><div class="tsub">${sub}</div></div>`))).join("")}</div>`;
};

const chartBlock = () => {
  if (!weather?.hourly) return "";
  const hrs = weather.hourly.slice(0, 24), w = 820, h = 300, pad = { l: 8, r: 8, t: 36, b: 44 };
  const temps = hrs.map((x) => x.temp), lo = Math.floor(Math.min(...temps)) - 1, hi = Math.ceil(Math.max(...temps)) + 1;
  const step = (w - pad.l - pad.r) / hrs.length;
  const x = (i) => pad.l + step * (i + 0.5);
  const y = (v) => pad.t + (h - pad.t - pad.b) * (1 - (v - lo) / (hi - lo));
  const bars = hrs.map((p, i) => {
    const bh = (h - pad.t - pad.b) * (p.pop ?? 0);
    return `<rect x="${x(i) - step * 0.35}" y="${h - pad.b - bh}" width="${step * 0.7}" height="${bh}" rx="3" fill="#c8c8c8"/>`;
  }).join("");
  const line = hrs.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.temp).toFixed(1)}`).join("");
  const iMax = temps.indexOf(Math.max(...temps)), iMin = temps.indexOf(Math.min(...temps));
  const label = (i) => `<circle cx="${x(i)}" cy="${y(temps[i])}" r="7" fill="#000"/><text x="${x(i)}" y="${y(temps[i]) - 16}" text-anchor="middle" font-size="26" font-weight="600">${Math.round(temps[i])}°</text>`;
  const ticks = hrs.map((p, i) => i % 3 ? "" : `<text x="${x(i)}" y="${h - 10}" text-anchor="middle" font-size="22" fill="#555">${hm(new Date(p.dt * 1000)).slice(0, 2)}</text>`).join("");
  return `<div class="chart"><div class="chead"><b>Next 24 hours</b><span><i class="k line"></i>Temperature <i class="k bar"></i>Chance of rain</span></div>
    <svg viewBox="0 0 ${w} ${h}" width="100%"><line x1="0" x2="${w}" y1="${h - pad.b}" y2="${h - pad.b}" stroke="#000" stroke-width="2"/>${bars}
    <path d="${line}" fill="none" stroke="#000" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>${label(iMax)}${iMin !== iMax ? label(iMin) : ""}${ticks}</svg></div>`;
};

const weekBlock = async () => {
  if (!weather?.daily) return "";
  const days = weather.daily;
  const lo = Math.min(...days.map((d) => d.temp.min)), hi = Math.max(...days.map((d) => d.temp.max));
  const pct = (v) => ((v - lo) / (hi - lo || 1)) * 100;
  const rows = await Promise.all(days.map(async (d, i) => `<div class="wrow">
    <span class="wday">${i ? new Date(d.dt * 1000).toLocaleDateString("en-GB", { weekday: "short" }) : "Today"}</span>${await icon(weatherIcon(d.weather[0]), 40, 1.75)}
    <span class="wpop">${Math.round((d.pop ?? 0) * 100)}%</span><span class="wlo">${Math.round(d.temp.min)}°</span>
    <div class="wbar"><div style="left:${pct(d.temp.min)}%;right:${100 - pct(d.temp.max)}%"></div></div><span class="whi">${Math.round(d.temp.max)}°</span></div>`));
  return `<div class="week">${rows.join("")}</div>`;
};

const wifiMiniBlock = async () => {
  if (!CONFIG.wifi?.ssid) return "";
  const { ssid, password, security = "WPA" } = CONFIG.wifi;
  const e = (s) => String(s).replace(/([\\;,:"])/g, "\\$1");
  const { default: QRCode } = await import("qrcode");
  const svg = await QRCode.toString(`WIFI:T:${security};S:${e(ssid)};P:${e(password)};;`, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  return `<div class="wifimini"><div class="qr">${svg}</div><div><div class="wifititle">${await icon("wifi", 40)} Guest Wi-Fi</div><div class="muted">Scan to join</div></div></div>`;
};

const complimentBlock = () =>`<div class="compliment">${esc(compliment)}</div>`;

// Battery comes from the device (BYOS server passes its last Battery-Voltage).
// Percent uses TRMNL's published percent_charged formula (help.trmnl.com device battery FAQ).
const batteryItem = async (item) => {
  const v = parseFloat(process.env.BATTERY_VOLTAGE);
  if (!v) return "";
  const raw = (v - 3) / 0.012;
  const pct = raw >= 88 ? 100 : raw >= 85 ? 95 : raw >= 83 ? 90 : raw >= 10 ? raw : 1;
  const ic = pct < 15 ? "battery-warning" : pct < 40 ? "battery-low" : pct < 75 ? "battery-medium" : "battery-full";
  return item(ic, "");
};

// Wi-Fi signal from the device's RSSI header (dBm), passed in by the BYOS server.
const wifiItem = async (item) => {
  const r = parseFloat(process.env.RSSI);
  if (!r) return "";
  return item(r >= -60 ? "wifi" : r >= -70 ? "wifi-high" : r >= -80 ? "wifi-low" : "wifi-zero", "");
};

const headerBlock = await (async () => {
  const left = `<div class="hdate"><span class="htime">${hm(now)}</span>${longDate}</div>`;
  if (!weather) return `<header>${left}</header>`;
  const c = weather.current, t = weather.daily[0];
  const night = c.dt < c.sunrise || c.dt > c.sunset;
  const item = async (ic, txt) => `<span class="hitem">${await icon(ic, 38)}${txt}</span>`;
  return `<header>${left}<div class="hwx">
    ${await item(weatherIcon(c.weather[0], night), `<b>${Math.round(c.temp)}°</b>`)}
    ${await item("sunrise", hm(new Date(t.sunrise * 1000)))}
    ${await item("sunset", hm(new Date(t.sunset * 1000)))}
    ${await item(moonIcon(t.moon_phase), moonName(t.moon_phase))}
    ${await wifiItem(item)}${await batteryItem(item)}</div></header>`;
})();

// ---------- pages ----------
// A block by name: its HTML, or "" when `blocks` disables it.
const block = async (name, fn) => (on(name) ? await fn() : "");
// Columns with nothing in them are dropped, so the rest widen; a page with no columns left says so.
const col = (...parts) => (parts.join("").trim() ? `<div class="col">${parts.join("")}</div>` : "");
const centred = (html) => `<div class="col center">${html}</div>`;
const emptyPage = centred(await notice("eye-off", "Nothing to show", "Every block on this page is disabled in config.json.", "empty page"));
const page = (...cols) => {
  const c = cols.filter(Boolean);
  return `<div class="screen">${headerBlock}<div class="body cols${c.length || 1}">${c.length ? c.join("") : emptyPage}</div>${on("compliment") ? complimentBlock() : ""}</div>`;
};
const pages = {
  home: page(
    col(await block("weather", nowWeatherBlock), await block("summary", summaryBlock), await block("hourly", hourlyBlock),
      await block("forecast", forecastBlock), await block("aqi", aqiBlock), await block("progress", progressBlock)),
    col(await block("buses", () => busBlock(6)), await block("trains", () => trainsBlock(4)), await block("bins", binsBlock))),
  family: page(
    col(await block("ages", agesBlock), await block("wifi", wifiMiniBlock)),
    col(await block("calendar", () => calendarBlock(true)))),
  // Everything here is weather, so without it the page is one big notice.
  outside: weather ? page(
    col(await block("weather", () => nowWeatherBlock(true)), await block("summary", summaryBlock), await block("tiles", tilesBlock)),
    col(await block("chart", chartBlock), await block("week", weekBlock)))
    : page(centred(await notice("cloud-off", "Weather unavailable", "No answer from the weather service yet. This page fills in with the next good answer.", "error page"))),
};

const css = fs.readFileSync("style.css", "utf8").replaceAll("$W", W).replaceAll("$H", H);
fs.mkdirSync("out", { recursive: true });
for (const [name, body] of Object.entries(pages)) {
  fs.writeFileSync(`out/${name}.html`, `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
<style>${css}</style></head><body>${body}</body></html>`);
}
console.log("pages:", Object.keys(pages).join(" "));
