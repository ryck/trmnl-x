// Minimal BYOS server for one TRMNL X.
// Renders the dashboard pages to 16-grey PNGs on a timer and serves them to the device
// via the BYOS protocol (GET /api/setup, GET /api/display, POST /api/log).
// Usage: npm start  ->  http://localhost:4322
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA = path.join(import.meta.dirname, "data");
const CONFIG_PATH = path.resolve(process.env.TRMNL_CONFIG ?? path.join(ROOT, "config.json"));
const CONFIG = (() => {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch (e) {
    console.error(e.code === "ENOENT"
      ? `No config found at ${CONFIG_PATH}\nCopy config.example.json to it and fill it in, or set TRMNL_CONFIG. See "Configuration" in the README.`
      : e.code === "EISDIR"
        ? `${CONFIG_PATH} is a directory, not a file.\nIn Docker this happens when the config.json you mount doesn't exist on the host: Docker creates an empty directory in its place. Put your config.json next to compose.yaml (or fix the volume path), remove the directory, and start again.`
        : `Could not read config ${CONFIG_PATH}: ${e.message}`);
    process.exit(1);
  }
})();
const { port: PORT = 4322, pages: PAGES = ["home", "family", "outside"], refreshSeconds: REFRESH_SECONDS = 300, renderMinutes: RENDER_MINUTES = 5 } = CONFIG.server ?? {};
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1872, H = 1404;

fs.mkdirSync(path.join(DATA, "images"), { recursive: true });
const devicesFile = path.join(DATA, "devices.json");
const devices = fs.existsSync(devicesFile) ? JSON.parse(fs.readFileSync(devicesFile, "utf8")) : {};
const saveDevices = () => fs.writeFileSync(devicesFile, JSON.stringify(devices, null, 2));

// ---- rendering: render.mjs -> HTML -> Chromium screenshot -> 16 greys PNG ----
let stamp = 0, lastRender = null, rendering = null;
const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage"] });

async function renderAll() {
  const seen = Object.values(devices).map((d) => d.seen).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0];
  await promisify(execFile)("node", ["render.mjs"], { cwd: ROOT, env: { ...process.env, BATTERY_VOLTAGE: seen?.battery ?? "", RSSI: seen?.rssi ?? "" } });
  const t = Math.floor(Date.now() / 1000);
  const tab = await browser.newPage();
  await tab.setViewport({ width: W, height: H });
  for (const p of PAGES) {
    await tab.goto(`file://${ROOT}/out/${p}.html`, { waitUntil: "load" });
    const shot = await tab.screenshot({ type: "png" });
    const { data } = await sharp(shot).removeAlpha().toColourspace("b-w").raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i++) data[i] = Math.round(data[i] / 17) * 17;
    const png = await sharp(data, { raw: { width: W, height: H, channels: 1 } }).png({ palette: true, colours: 16, dither: 0 }).toBuffer();
    fs.writeFileSync(path.join(DATA, "images", `${p}.png`), png);
  }
  await tab.close();
  stamp = t;
  lastRender = { at: new Date().toISOString(), error: null };
  console.log(`rendered ${PAGES.join(", ")} @ ${stamp}`);
}

function render() {
  rendering ??= renderAll()
    .catch((e) => { lastRender = { at: new Date().toISOString(), error: e.message }; console.error("render failed:", e.message); })
    .finally(() => { rendering = null; });
  return rendering;
}
await render();
setInterval(render, RENDER_MINUTES * 60e3);

// ---- BYOS device API ----
const app = new Hono();
const base = (c) => `http://${c.req.header("host")}`;

app.get("/api/setup", (c) => {
  const mac = c.req.header("id");
  if (!mac) return c.json({ status: 404, message: "Missing ID header" });
  devices[mac] ??= { api_key: crypto.randomBytes(16).toString("hex"), friendly_id: crypto.randomBytes(3).toString("hex").toUpperCase(), index: 0 };
  saveDevices();
  console.log(`setup ${mac} -> ${devices[mac].friendly_id}`);
  const d = devices[mac];
  return c.json({ status: 200, api_key: d.api_key, friendly_id: d.friendly_id, image_url: `${base(c)}/images/${PAGES[0]}-${stamp}.png`, message: `Registered as ${d.friendly_id}` });
});

app.get("/api/display", (c) => {
  const token = c.req.header("access-token");
  const mac = Object.keys(devices).find((m) => devices[m].api_key === token);
  if (!mac) return c.json({ status: 202, refresh_rate: 60 }); // unknown device: poll again, never wipe it
  const d = devices[mac];
  const page = PAGES[d.index++ % PAGES.length];
  d.seen = { at: new Date().toISOString(), page, battery: c.req.header("battery-voltage"), rssi: c.req.header("rssi"), fw: c.req.header("fw-version"), model: c.req.header("model") };
  saveDevices();
  const filename = `${page}-${stamp}`;
  return c.json({
    status: 0, image_url: `${base(c)}/images/${filename}.png`, filename, refresh_rate: REFRESH_SECONDS,
    reset_firmware: false, update_firmware: false, firmware_url: null, special_function: "none",
  });
});

app.post("/api/log", async (c) => {
  console.log(`device log (${c.req.header("id")}):`, JSON.stringify(await c.req.json().catch(() => null)));
  return c.json({ status: 200 });
});

// The stamp in the URL only busts the device cache; we always serve the latest render.
app.get("/images/:file", (c) => {
  const page = c.req.param("file").replace(/-\d+\.png$|\.png$/, "");
  const f = path.join(DATA, "images", `${page}.png`);
  if (!PAGES.includes(page) || !fs.existsSync(f)) return c.notFound();
  return c.body(fs.readFileSync(f), 200, { "content-type": "image/png", "cache-control": "no-store" });
});

// ---- status page ----
app.post("/render", async (c) => { await render(); return c.json(lastRender); });
app.get("/", (c) => c.html(`<!doctype html><meta charset="utf-8"><title>TRMNL BYOS</title>
<style>body{font:14px system-ui;margin:20px;background:#222;color:#ddd}img{width:100%;max-width:936px;display:block;margin:8px 0 24px;background:#fff}pre{background:#111;padding:10px}</style>
<h1>TRMNL BYOS</h1><p>Last render: ${lastRender?.at ?? "never"} ${lastRender?.error ? `— <b>error:</b> ${lastRender.error}` : ""} · refresh ${REFRESH_SECONDS}s · re-render every ${RENDER_MINUTES} min
<form method="post" action="/render" style="display:inline"><button>Render now</button></form></p>
<h2>Devices</h2><pre>${JSON.stringify(Object.fromEntries(Object.entries(devices).map(([m, d]) => [m, { friendly_id: d.friendly_id, seen: d.seen }])), null, 2)}</pre>
${PAGES.map((p) => `<h2>${p}</h2><img src="/images/${p}-${stamp}.png">`).join("")}`));

serve({ fetch: app.fetch, port: PORT }, () => console.log(`BYOS server: http://localhost:${PORT}`));
