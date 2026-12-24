// Live preview: re-renders on file changes and auto-reloads the browser.
// Usage: node dev.mjs  ->  http://localhost:4321
import http from "node:http";
import fs from "node:fs";
import { execFile } from "node:child_process";

const PORT = 4321;
const PAGES = ["home", "family", "outside"];
let version = 0, rendering = false, queued = false, lastError = "", renderedAt = null, fake = {};

function render() {
  if (rendering) return void (queued = true);
  rendering = true;
  // Random battery + Wi-Fi on each render so every header icon shows up in the preview (real values come from the device).
  const battery = process.env.BATTERY_VOLTAGE ?? (3 + Math.random() * 1.2).toFixed(2);
  const rssi = process.env.RSSI ?? String(-45 - Math.floor(Math.random() * 45));
  fake = { battery, rssi };
  console.log(`fake battery ${battery} V, rssi ${rssi} dBm`);
  execFile("node", ["render.mjs"], { env: { ...process.env, BATTERY_VOLTAGE: battery, RSSI: rssi } }, (err, _out, stderr) => {
    lastError = err ? stderr || err.message : "";
    version++;
    renderedAt = Date.now();
    console.log(err ? `render failed:\n${lastError}` : `rendered v${version}`);
    rendering = false;
    if (queued) { queued = false; render(); }
  });
}

const WATCHED = ["render.mjs", "style.css", "compliments.json"];
fs.watch(".", (_e, f) => { if (WATCHED.includes(f)) render(); });
render();

const PAGE_ICONS = { home: "house", family: "users", outside: "cloud-sun" };

// The trmnl-x.ryck.dev favicon with a red accent, so the preview tab stands out from the site's.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <style>.fg{stroke:#0a0a0a}.accent{fill:#c70000}@media (prefers-color-scheme:dark){.fg{stroke:#fafafa}.accent{fill:#ff6467}}</style>
  <g class="fg" fill="none" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="6" y="10" width="52" height="44" rx="8"/><path d="M17 24 H40"/><path d="M17 34 H30"/>
  </g>
  <rect x="35" y="31" width="12" height="12" rx="3" class="accent"/>
</svg>`;

const index = `<!doctype html><html><head><meta charset="utf-8"><title>TRMNL X preview</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="https://unpkg.com/lucide@latest/dist/umd/lucide.min.js"></script>
<style>
:root{--bg:#18181b;--panel:#232327;--line:#34343a;--fg:#e4e4e7;--muted:#9f9fa9;--accent:#fafafa;--ok:#4ade80;--bad:#f87171;--ease:cubic-bezier(.2,.8,.2,1)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);font:14px/1.2 system-ui,sans-serif;color:var(--fg);overflow:hidden;height:100vh;display:flex;flex-direction:column}
svg.lucide{width:16px;height:16px;stroke-width:2;flex:none}
header{display:flex;gap:16px;align-items:center;padding:10px 16px;background:var(--panel);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.2px}
button{display:inline-flex;align-items:center;gap:7px;background:transparent;color:var(--muted);border:0;border-radius:8px;padding:7px 12px;cursor:pointer;font:inherit;transition:color .2s,background .2s,transform .1s}
button:hover{color:var(--fg);background:#ffffff0d}
button:active{transform:scale(.96)}
nav{position:relative;display:flex;gap:2px;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:3px}
nav button{position:relative;z-index:1;text-transform:capitalize}
nav button.on{color:#111}
nav .pill{position:absolute;top:3px;bottom:3px;left:0;width:0;background:var(--accent);border-radius:7px;transition:transform .35s var(--ease),width .35s var(--ease)}
.right{margin-left:auto;display:flex;align-items:center;gap:8px}
.chip .ic{display:inline-flex}.chip .wv{margin-right:2px}.chip .ic[data-k="w"]{margin-left:6px}
.chip{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:12px;padding:5px 10px;border:1px solid var(--line);border-radius:999px;font-variant-numeric:tabular-nums}
.status svg{display:none}
.status.ok .i-ok,.status.busy .i-busy,.status.bad .i-bad{display:block}
.status.ok .i-ok{color:var(--ok)}.status.bad{color:var(--bad);border-color:#f8717155}
.busy .i-busy,.spin svg{animation:spin .9s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.toggle.on{color:var(--fg);background:#ffffff14}
#err{white-space:pre-wrap;color:var(--bad);font:12px/1.4 ui-monospace,monospace;background:#2a1517;padding:0 16px;max-height:0;overflow:auto;transition:max-height .3s var(--ease),padding .3s}
#err.show{max-height:30vh;padding:10px 16px;border-bottom:1px solid #f8717133}
main{flex:1;display:grid;gap:18px 22px;padding:18px 22px;grid-template-columns:1fr 1fr;place-content:center;justify-items:center;min-height:0}
main.single{grid-template-columns:1fr}
.card{animation:in .4s var(--ease) both}
main.all .card:nth-child(2){animation-delay:.04s}main.all .card:nth-child(3){animation-delay:.08s}main.all .card:nth-child(4){animation-delay:.12s}
main.from-right .card{animation-name:in-right}main.from-left .card{animation-name:in-left}
@keyframes in{from{opacity:0;transform:translateY(12px) scale(.98)}}
@keyframes in-right{from{opacity:0;transform:translateX(48px)}}
@keyframes in-left{from{opacity:0;transform:translateX(-48px)}}
.name{display:flex;align-items:center;gap:6px;font-size:12px;margin:0 0 6px;color:var(--muted);text-transform:capitalize}
.frame{position:relative;overflow:hidden;background:#fff;border-radius:6px;box-shadow:0 10px 30px #0008,0 0 0 1px #ffffff10;transition:transform .25s var(--ease),box-shadow .25s}
main.all .frame{cursor:zoom-in}
main.all .frame:hover{transform:translateY(-3px);box-shadow:0 16px 40px #000a,0 0 0 1px #ffffff30}
.frame iframe{position:absolute;top:0;left:0;width:1872px;height:1404px;border:0;transform-origin:0 0;opacity:0;transition:opacity .35s ease;pointer-events:none}
.frame iframe.in{opacity:1}
.eink iframe{filter:grayscale(1) contrast(1.05)}
footer{display:flex;gap:14px;justify-content:center;padding:0 0 12px;color:#71717a;font-size:12px}
kbd{font:11px ui-monospace,monospace;border:1px solid var(--line);border-bottom-width:2px;border-radius:4px;padding:1px 5px;color:var(--muted)}
</style></head><body>
<header>
  <div class="brand"><i data-lucide="tablet"></i>TRMNL X</div>
  <nav><span class="pill"></span>
    <button data-p="all"><i data-lucide="layout-grid"></i>All</button>
    ${PAGES.map((p) => `<button data-p="${p}"><i data-lucide="${PAGE_ICONS[p] ?? "file"}"></i>${p}</button>`).join("")}
  </nav>
  <div class="right">
    <span class="chip" id="fake" title="Fake device values for this render"><span class="ic" data-k="b"><i data-lucide="battery-medium"></i></span><span class="bv"></span><span class="ic" data-k="w"><i data-lucide="wifi"></i></span><span class="wv"></span></span>
    <span class="chip status busy" id="status"><i data-lucide="loader-circle" class="i-busy"></i><i data-lucide="circle-check" class="i-ok"></i><i data-lucide="circle-alert" class="i-bad"></i><span>Rendering…</span></span>
    <button id="refresh" title="Fetch fresh data (R)"><i data-lucide="refresh-cw"></i>Fresh data</button>
    <button id="eink" class="toggle on" title="E-ink grayscale (G)"><i data-lucide="contrast"></i>E-ink</button>
  </div>
</header>
<div id="err"></div>
<main class="all eink"></main>
<footer><span><kbd>←</kbd> <kbd>→</kbd> pages</span><span><kbd>1</kbd>–<kbd>${PAGES.length}</kbd> jump</span><span><kbd>Esc</kbd> all</span><span><kbd>R</kbd> fresh data</span><span><kbd>G</kbd> e-ink</span></footer>
<script>
const PAGES=${JSON.stringify(PAGES)},ICONS=${JSON.stringify(PAGE_ICONS)},ORDER=["all",...PAGES];
let show="all",v=-1,eink=true,busy=false;
const $=(s)=>document.querySelector(s),main=$("main");
lucide.createIcons();

function movePill(){const b=$('nav button.on'),pill=$("nav .pill");pill.style.width=b.offsetWidth+"px";pill.style.transform="translateX("+b.offsetLeft+"px)"}

function scale(){
  const top=$("header").offsetHeight+$("#err").offsetHeight+$("footer").offsetHeight;
  const single=show!=="all";
  const availH=single?innerHeight-top-60:(innerHeight-top-90)/2, availW=single?innerWidth-44:(innerWidth-66)/2;
  return Math.min(availW/1872,availH/1404);
}
function fit(){
  const s=scale();
  document.querySelectorAll(".frame").forEach(f=>{f.style.width=1872*s+"px";f.style.height=1404*s+"px";f.querySelectorAll("iframe").forEach(i=>i.style.transform="scale("+s+")")});
}

// Load a page into a frame on top of the old one, fade it in, then drop the old one (no white flash).
function load(frame,p){
  const ifr=document.createElement("iframe");
  ifr.src="/out/"+p+".html?v="+v;ifr.style.transform="scale("+scale()+")";
  ifr.onload=()=>{requestAnimationFrame(()=>ifr.classList.add("in"));setTimeout(()=>[...frame.querySelectorAll("iframe")].filter(x=>x!==ifr).forEach(x=>x.remove()),400)};
  frame.appendChild(ifr);
}

function build(dir){
  main.className=(show==="all"?"all":"single")+(eink?" eink":"")+(dir?" from-"+dir:"");
  main.innerHTML=(show==="all"?PAGES:[show]).map(p=>'<div class="card" data-p="'+p+'"><p class="name"><i data-lucide="'+(ICONS[p]||"file")+'"></i>'+p+'</p><div class="frame"></div></div>').join("");
  lucide.createIcons();
  fit();
  main.querySelectorAll(".card").forEach(c=>{load(c.querySelector(".frame"),c.dataset.p);c.querySelector(".frame").onclick=()=>show==="all"&&select(c.dataset.p)});
}
function reload(){main.querySelectorAll(".card").forEach(c=>load(c.querySelector(".frame"),c.dataset.p))}

function select(p){
  if(p===show)return;
  const dir=show==="all"||p==="all"?"":ORDER.indexOf(p)>ORDER.indexOf(show)?"right":"left";
  show=p;
  document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("on",x.dataset.p===p));
  movePill();build(dir);
}
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>select(b.dataset.p));

function setEink(on){eink=on;$("#eink").classList.toggle("on",on);main.classList.toggle("eink",on)}
$("#eink").onclick=()=>setEink(!eink);
function refresh(){setStatus("busy","Rendering…");$("#refresh").classList.add("spin");fetch("/render",{method:"POST"})}
$("#refresh").onclick=refresh;

addEventListener("keydown",e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==="Escape")return select("all");
  if(e.key==="r"||e.key==="R")return refresh();
  if(e.key==="g"||e.key==="G")return setEink(!eink);
  const n=parseInt(e.key);if(n>=1&&n<=PAGES.length)return select(PAGES[n-1]);
  const d={ArrowRight:1,ArrowLeft:-1}[e.key];if(!d)return;
  const i=PAGES.indexOf(show);
  select(PAGES[i<0?(d>0?0:PAGES.length-1):(i+d+PAGES.length)%PAGES.length]);
});
addEventListener("resize",()=>{fit();movePill()});

function setStatus(kind,text){const s=$("#status");s.className="chip status "+kind;s.lastElementChild.textContent=text}
const battIcon=(v)=>{const p=(v-3)/0.012;return p>=75?"battery-full":p>=40?"battery-medium":p>=15?"battery-low":"battery-warning"};
const wifiIcon=(r)=>r>=-60?"wifi":r>=-70?"wifi-high":r>=-80?"wifi-low":"wifi-zero";
function setIcon(el,name){if(el.dataset.ic===name)return;el.dataset.ic=name;el.innerHTML='<i data-lucide="'+name+'"></i>';lucide.createIcons()}
setInterval(async()=>{
  const r=await(await fetch("/version")).json();
  $("#err").textContent=r.error;$("#err").classList.toggle("show",!!r.error);
  if(r.rendering)setStatus("busy","Rendering…");
  else{$("#refresh").classList.remove("spin");setStatus(r.error?"bad":"ok",r.error?"Render failed":"Updated "+new Date(r.renderedAt).toLocaleTimeString("en-GB"))}
  if(r.fake.battery){$("#fake .bv").textContent=r.fake.battery+" V";$("#fake .wv").textContent=r.fake.rssi+" dBm";
    setIcon($('#fake [data-k="b"]'),battIcon(+r.fake.battery));setIcon($('#fake [data-k="w"]'),wifiIcon(+r.fake.rssi))}
  if(r.version!==v){const first=v<0;v=r.version;first?build():reload();fit()}
},800);
select("all");document.querySelector('nav button[data-p="all"]').classList.add("on");movePill();
</script></body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") return res.end(index);
  if (url.pathname === "/favicon.svg") { res.setHeader("Content-Type", "image/svg+xml"); return res.end(favicon); }
  if (url.pathname === "/version") return res.end(JSON.stringify({ version, error: lastError, rendering, renderedAt, fake }));
  if (url.pathname === "/render") { render(); return res.end("ok"); }
  const m = url.pathname.match(/^\/out\/([a-z]+)\.html$/);
  if (m && fs.existsSync(`out/${m[1]}.html`)) {
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(fs.readFileSync(`out/${m[1]}.html`));
  }
  res.statusCode = 404; res.end("not found");
}).listen(PORT, () => console.log(`preview: http://localhost:${PORT}`));
