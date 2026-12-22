// A view nobody touches is not drawn, and everything that changes it still shows: the camera, a command, and a change
// made straight to the scene. Needs a build (dist).
import assert from "node:assert/strict"; import http from "node:http"; import { readFileSync } from "node:fs"; import { join, extname } from "node:path"; import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm" };
const server = http.createServer((q, r) => { try { const f = q.url.split("?")[0].slice(1) || "index.html", b = readFileSync(join("dist", f)); r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch(); try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 700 }, serviceWorkers: "block" }), errors = []; p.on("pageerror", (e) => errors.push(e.message)); await p.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  await p.addInitScript(() => { const raf = window.requestAnimationFrame; window.__raf = 0; window.requestAnimationFrame = (f) => { window.__raf++; return raf(f); }; });
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForFunction(() => window.bimja && window.__bimjaViewer);
  const drawn = () => p.evaluate(() => [__bimjaViewer.renderer.info.render.frame, __raf]);
  const quiet = async (what) => { await p.waitForTimeout(3000); const a = await drawn(); await p.waitForTimeout(2000); const b = await drawn(); assert.ok(b[0] - a[0] <= 1 && b[1] - a[1] <= 5, `${what}: at rest, yet ${b[0] - a[0]} drawings and ${b[1] - a[1]} frame callbacks in 2 s`); };
  // what is on the canvas is a fresh drawing of the scene; a glide that ends below a hundredth of a pixel may flip single edge pixels
  const stale = () => p.evaluate(() => { const v = __bimjaViewer, g = v.renderer.getContext(), w = g.drawingBufferWidth, h = g.drawingBufferHeight, read = () => { const a = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, a); return new Uint32Array(a.buffer); };
    const a = read(); v.renderer.render(v.scene, v.camera); const b = read(); let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; });
  const current = async (what) => { const n = await stale(); assert.ok(n < 40, `${what}: the view is out of date (${n} pixels)`); };
  await quiet("empty app"); await current("empty app");
  const run = (name, args) => p.evaluate(async ([n, a]) => { const r = await bimja.run(n, a, { apply: true }); if (!r.ok) throw Error(JSON.stringify(r.refusals)); }, [name, args]);
  const look = () => p.evaluate(() => __bimjaViewer.renderer.domElement.toDataURL()); let was = await look();
  // a slow machine takes longer over the glide that follows a drag: wait until 0.7 s pass without a drawing (the exact last one comes 0.3 s after the glide)
  const settled = async (what) => { for (let k = 0, f = (await drawn())[0]; k < 30; k++) { await p.waitForTimeout(700); const g = (await drawn())[0]; if (g === f) return; f = g; } assert.fail(`${what}: still drawing after 20 s`); };
  const changed = async (what, ms = 1500) => { await p.waitForTimeout(ms); await settled(what); await current(what); const now = await look(); assert.ok(now !== was, `${what}: nothing changed on screen`); was = now; };
  await run("script", { commands: [{ name: "wall", args: { start: [0, 0], end: [8000, 0] } }, { name: "wall", args: { start: [8000, 0], end: [8000, 5000] } }] }); await changed("walls by command");
  const b = await p.locator("#canvas canvas").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 120, y + 30, { steps: 8 }); await p.mouse.up(); await changed("orbit"); await p.mouse.wheel(0, 300); await changed("zoom");
  await p.click("#xray"); await changed("x-ray"); await p.click("#xray"); await changed("x-ray off"); await run("section", { height: 0.5 }); await changed("section");
  await p.evaluate(() => { __bimjaViewer.camera.position.x += 5; }); await changed("camera moved by code");
  await p.evaluate(() => { __bimjaViewer.auth.children[0].material.color.set("#ff0000"); }); await changed("a colour changed without telling the view");
  await p.evaluate(() => { __bimjaViewer.grid.visible = false; }); await changed("the grid hidden without telling the view");
  await p.click("#northPoint"); await p.waitForTimeout(800); assert.equal(Math.abs(Number(await p.locator("#northPoint").getAttribute("data-angle"))), 0, "the north point follows the camera"); was = "";
  await p.click("#walkBtn"); await changed("walk"); await p.keyboard.down("w"); const at = () => p.evaluate(() => __bimjaViewer.camera.position.toArray()), from = await at(); await p.waitForTimeout(500); await p.keyboard.up("w"); const to = await at(); assert.ok(Math.hypot(...to.map((v, i) => v - from[i])) > 0.2, "W walks"); await settled("walk forward"); await current("walk forward");
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 500, y, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(800); await settled("look around"); await current("look around"); await quiet("standing still");
  await p.keyboard.press("Escape"); await quiet("after all of it"); assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
console.log("ok idle: no drawing at rest, and every change shows");
