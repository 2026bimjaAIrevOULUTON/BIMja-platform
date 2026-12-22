// The page must never show without its own style and code: a page saved before an update reloads itself once, a stopped
// local app says so and opens again by itself, and "npm run dev" leaves no offline worker behind. Needs a build (dist).
import assert from "node:assert/strict"; import http from "node:http"; import { readFileSync } from "node:fs"; import { join, extname } from "node:path"; import { spawn } from "node:child_process"; import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm" }, PORT = 5189, APP = `http://localhost:${PORT}/`;
let updated = false; // after an update the main style and code have new names, and the old names are gone
const make = () => { const s = http.createServer((q, r) => { const f = q.url.split("?")[0].slice(1) || "index.html", main = /assets\/index-.*\.(js|css)$/.test(f); let body;
  try { if (main && updated) throw 0; body = readFileSync(join("dist", f.replace("new-index", "index"))); } catch { r.writeHead(404); return r.end(); }
  if (updated && f === "index.html") body = String(body).replace(/assets\/index-/g, "assets/new-index-");
  r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "max-age=600" }); r.end(body); }); return new Promise((ok) => s.listen(PORT, () => ok(s))); };
const stop = (s) => new Promise((ok) => { s.close(ok); s.closeAllConnections(); });
const whole = (p) => p.waitForFunction(() => window.bimja && document.styleSheets.length && document.querySelectorAll("#briefType option").length, null, { timeout: 30000 });
const forget = (p) => p.evaluate(async () => { for (const e of document.querySelectorAll("link[rel=stylesheet],script[src]")) { const u = e.href || e.src; await fetch(u, { cache: "reload" }).catch(() => {}); for (const k of await caches.keys()) await (await caches.open(k)).delete(u); } });
let server = await make(); const browser = await chromium.launch();
try {
  for (const serviceWorkers of ["allow", "block"]) { updated = false; const c = await browser.newContext({ serviceWorkers }), p = await c.newPage(); await p.goto(APP); await whole(p); if (serviceWorkers === "allow") await p.waitForFunction(() => navigator.serviceWorker.controller);
    updated = true; await forget(p); const q = await c.newPage(); await q.goto(APP); await whole(q); assert.equal(await q.locator("#partial").count(), 0); await c.close(); }
  updated = false; const c = await browser.newContext(), p = await c.newPage(); await p.goto(APP); await whole(p); await p.waitForFunction(() => navigator.serviceWorker.controller); await p.reload(); await whole(p); await forget(p);
  await p.evaluate(() => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "./assets/gone.css"; document.head.append(l); }); await p.waitForTimeout(500); await whole(p); assert.equal(await p.locator("#partial").count(), 0, "a running app is left alone");
  await (await c.newCDPSession(p)).send("Network.clearBrowserCache"); await stop(server); const q = await c.newPage(); await q.goto(APP); await q.locator("#partial").waitFor({ timeout: 15000 }); assert.match(await q.locator("#partial").innerText(), /npm run dev/); await q.waitForTimeout(2500); if (process.env.SHOT) await q.screenshot({ path: process.env.SHOT });
  server = await make(); await whole(q); assert.equal(await q.locator("#partial").count(), 0, "opens by itself when the app is back"); await stop(server);
  // the same address, now "npm run dev": the worker left by an earlier visit goes away
  const dev = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
  try { const d = await c.newPage(); for (let i = 0; ; i++) try { await d.goto(APP); await whole(d); break; } catch (e) { if (i > 5) throw e; await d.waitForTimeout(1000); } await d.waitForFunction(async () => !(await navigator.serviceWorker.getRegistrations()).length && !(await caches.keys()).some((k) => k.startsWith("bimja-runtime-"))); } finally { dev.kill(); }
  console.log("ok shell: an outdated page reloads itself, a stopped local app says so and comes back, dev keeps no offline worker");
} finally { await browser.close(); server.close(); }
