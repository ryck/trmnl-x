// Live preview: re-renders on file changes and auto-reloads the browser.
// Usage: node dev.mjs  ->  http://localhost:4321
import http from "node:http";
import fs from "node:fs";
import { execFile } from "node:child_process";

const PORT = 4321;
const PAGES = ["home", "family", "outside"];
let version = 0, rendering = false, queued = false, lastError = "";

function render() {
  if (rendering) return void (queued = true);
  rendering = true;
  // Random battery + Wi-Fi on each render so every header icon shows up in the preview (real values come from the device).
  const battery = process.env.BATTERY_VOLTAGE ?? (3 + Math.random() * 1.2).toFixed(2);
  const rssi = process.env.RSSI ?? String(-45 - Math.floor(Math.random() * 45));
  console.log(`fake battery ${battery} V, rssi ${rssi} dBm`);
  execFile("node", ["render.mjs"], { env: { ...process.env, BATTERY_VOLTAGE: battery, RSSI: rssi } }, (err, _out, stderr) => {
    lastError = err ? stderr || err.message : "";
    version++;
    console.log(err ? `render failed:\n${lastError}` : `rendered v${version}`);
    rendering = false;
    if (queued) { queued = false; render(); }
  });
}

const WATCHED = ["render.mjs", "style.css", "compliments.json"];
fs.watch(".", (_e, f) => { if (WATCHED.includes(f)) render(); });
render();

const index = `<!doctype html><html><head><meta charset="utf-8"><title>TRMNL X preview</title>
<style>
body{margin:0;background:#2b2b2b;font-family:system-ui;color:#ddd}
header{display:flex;gap:12px;align-items:center;padding:10px 16px;position:sticky;top:0;background:#1e1e1e;z-index:1}
button{background:#3a3a3a;color:#ddd;border:0;border-radius:6px;padding:6px 12px;cursor:pointer}
button.on{background:#ddd;color:#111}
label{margin-left:auto;font-size:13px}
#err{white-space:pre-wrap;color:#ff8080;font:12px monospace;padding:0 16px}
main{display:grid;gap:16px 20px;padding:16px 20px;grid-template-columns:1fr 1fr;justify-items:center}
main.single{grid-template-columns:1fr}
.frame{position:relative;overflow:hidden;background:#fff;box-shadow:0 2px 12px #0008}
.frame iframe{position:absolute;top:0;left:0;width:1872px;height:1404px;border:0;transform-origin:0 0}
.eink iframe{filter:grayscale(1) contrast(1.05)}
.name{font-size:12px;margin:0 0 4px;opacity:.7}
body{overflow:hidden}
</style></head><body>
<header><b>TRMNL X</b>
<button data-p="all" class="on">All</button>${PAGES.map((p) => `<button data-p="${p}">${p}</button>`).join("")}
<button id="refresh">↻ fresh data</button>
<label><input type="checkbox" id="eink" checked> e-ink grayscale</label></header>
<div id="err"></div><main class="eink"></main>
<script>
const PAGES=${JSON.stringify(PAGES)};let show="all",v=-1;
const main=document.querySelector("main");
function build(){
  main.className=(show==="all"?"":"single ")+(eink.checked?"eink":"");
  main.innerHTML=(show==="all"?PAGES:[show]).map(p=>'<div><p class="name">'+p+'</p><div class="frame"><iframe src="/out/'+p+'.html?v='+v+'"></iframe></div></div>').join("");
  fit();
}
function fit(){
  const single=show!=="all",top=document.querySelector("header").offsetHeight+document.getElementById("err").offsetHeight;
  const availH=single?innerHeight-top-56:(innerHeight-top-90)/2;
  const availW=single?innerWidth-40:(innerWidth-60)/2;
  const s=Math.min(availW/1872,availH/1404);
  document.querySelectorAll(".frame").forEach(f=>{f.style.width=1872*s+"px";f.style.height=1404*s+"px";f.firstChild.style.transform="scale("+s+")"});
}
addEventListener("resize",fit);
function select(p){show=p;document.querySelectorAll("button[data-p]").forEach(x=>x.classList.toggle("on",x.dataset.p===p));build()}
document.querySelectorAll("button[data-p]").forEach(b=>b.onclick=()=>select(b.dataset.p));
addEventListener("keydown",e=>{
  if(e.key==="Escape")return select("all");
  const d={ArrowRight:1,ArrowLeft:-1}[e.key];if(!d)return;
  const i=PAGES.indexOf(show);
  select(PAGES[i<0?(d>0?0:PAGES.length-1):(i+d+PAGES.length)%PAGES.length]);
});
eink.onchange=build;
refresh.onclick=()=>fetch("/render",{method:"POST"});
setInterval(async()=>{const r=await(await fetch("/version")).json();document.getElementById("err").textContent=r.error;if(r.version!==v){v=r.version;build()}},800);
</script></body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") return res.end(index);
  if (url.pathname === "/version") return res.end(JSON.stringify({ version, error: lastError }));
  if (url.pathname === "/render") { render(); return res.end("ok"); }
  const m = url.pathname.match(/^\/out\/([a-z]+)\.html$/);
  if (m && fs.existsSync(`out/${m[1]}.html`)) {
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(fs.readFileSync(`out/${m[1]}.html`));
  }
  res.statusCode = 404; res.end("not found");
}).listen(PORT, () => console.log(`preview: http://localhost:${PORT}`));
