// A linked DWG in the built app follows its file: linked through a real browser file handle, reloaded by itself when the file
// is saved, kept when the save is damaged, back after a page refresh (with one click when the browser asks again), unloaded
// and detached. The npm CDN is a stand-in. Needs a build (dist).
import assert from "node:assert/strict"; import { existsSync, readFileSync } from "node:fs"; import { join } from "node:path"; import { spawn } from "node:child_process"; import { chromium } from "playwright";
const near1 = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m}: ${a} is not ${b}`), PKG = "node_modules/@mlightcad/libredwg-web", app = "http://localhost:5193/", b64 = (n) => readFileSync(`tests/fixtures/linked-${n}.dwg`).toString("base64");
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "5193", "--strictPort"], { stdio: "ignore" }), browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(app)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 }), p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await ctx.route((u) => u.hostname !== "localhost", (r) => { const u = new URL(r.request().url()), m = u.hostname === "cdn.jsdelivr.net" && /^\/npm\/@mlightcad\/libredwg-web@[\d.]+\/([\w-][\w.-]*(?:\/[\w-][\w.-]*)*)$/.exec(u.pathname), path = m && join(PKG, m[1]); return path && existsSync(path) ? r.fulfill({ path, headers: { "access-control-allow-origin": "*" } }) : r.abort(); });
  // the picker needs a person, so it hands over a file of the browser's private file system: the same kind of handle
  await ctx.addInitScript(() => { const dir = () => navigator.storage.getDirectory(); window.showOpenFilePicker = async (o) => { window.__asked = o; return [await (await dir()).getFileHandle("site.dwg")]; };
    window.__save = async (b64) => { const w = await (await (await dir()).getFileHandle("site.dwg", { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); await w.close(); };
    if (sessionStorage.getItem("ask")) { let yes = false; FileSystemHandle.prototype.queryPermission = async () => (yes ? "granted" : "prompt"); FileSystemHandle.prototype.requestPermission = async () => { yes = true; return "granted"; }; } });
  const ready = () => p.waitForFunction(() => window.bimja && document.querySelector("#dwgLink")?.onclick, null, { timeout: 60000 }), state = (s) => p.waitForFunction((s) => document.querySelector(".dwg-link")?.dataset.state === s, s, { timeout: 30000 });
  const read = (args = {}) => p.evaluate((a) => window.bimja.dwg_links(a), args).then((r) => r.data), layers = async () => (await read()).links[0].layers.map((l) => l.name), shot = (n) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${n}.png` });
  const open = () => p.evaluate(() => { window.__bimjaShowStage("site"); document.querySelector('#subtabs button[data-tab="site"]').click(); });
  await p.goto(app); await ready();
  // the very first command waits for the reader (about 10 MB) instead of answering "try again"
  { const r = await p.evaluate(async (b) => { const r = await window.bimja.dwg_link({ name: "first.dwg", base64: b }, { apply: true }); if (r.ok) await window.bimja.dwg_unlink({ id: r.data.id }, { apply: true }); return r; }, b64("v1")); assert.ok(r.ok, JSON.stringify(r.refusals)); assert.equal(r.data.state, "loaded"); }
  await p.evaluate((b) => window.__save(b), b64("v1")); await open();
  await p.click("#dwgLink"); await state("loaded"); const first = (await read()).links[0]; assert.equal(first.name, "site.dwg"); assert.equal(first.coords, "map"); assert.equal(await p.evaluate(() => window.__asked.mode), "read", "read-only access is asked for");
  await p.waitForTimeout(500); await shot("linked"); assert.ok(!(await layers()).includes("NEW-LAYER"));
  // a survey, then another floor level, arrive after the drawing: its heights and its look follow the site
  const site = () => p.evaluate(() => { const g = window.__bimjaViewer.scene.getObjectByName("linked drawings"); let top = -Infinity; const drawnLevel = (y) => Math.abs(y - 0.06) > 1e-4; g.traverse((o) => { const a = o.geometry?.attributes.position; if (a) for (let i = 0; i < a.count; i++) if (drawnLevel(a.getY(i))) top = Math.max(top, a.getY(i)); }); let m; g.traverse((o) => (m ||= o.material)); return { top, over: !m.depthTest }; });
  const command = (name, args) => p.evaluate(([name, args]) => { const r = window.__bimjaBus.execute({ name, args, actor: "human" }); if (!r.ok) throw new Error(JSON.stringify(r.refusals)); }, [name, args]), before = await site(); assert.equal(before.over, false);
  // a plan with a few levelled lines lies flat on the ground and says so; the person can ask for the drawn levels
  assert.equal(before.top, -Infinity, "nothing floats"); assert.equal(await p.getAttribute(".dwg-link", "data-level"), "flat"); assert.match(await p.textContent(".dwg-link"), /Heights: flat on the ground \(only 1 % of the line ends carry a level\)/);
  await p.selectOption(".dwg-link select", "drawn"); await p.waitForFunction(() => document.querySelector(".dwg-link")?.dataset.level === "drawn"); assert.match(await p.textContent(".dwg-link"), /Heights: drawn levels, 210\.00 m stands at the ground/); near1((await site()).top, 5.31, "215.25 m drawn, 210 m at the ground");
  await command("survey_import", { format: "csv", coords: "local", data: "x,y,z\n-50,-50,212\n50,-50,212\n50,50,212\n-50,50,212\n0,0,212" }); await p.waitForTimeout(300); const survey = await site(); assert.equal(survey.over, true, "with terrain the drawing is drawn over it"); near1(survey.top, 215.25 - 212.45 + 0.06, "the survey's floor level is the zero now");
  await command("site_grade", { ffl: 214, pad: [[-5000, -5000], [5000, -5000], [5000, 5000], [-5000, 5000]] }); await p.waitForTimeout(300); near1((await site()).top, 215.25 - 214 + 0.06, "and follows a new floor level");
  // saved in CAD: the app follows without a click
  await p.evaluate((b) => window.__save(b), b64("v2")); await p.waitForFunction(() => document.querySelector(".dwg-link details")?.textContent.includes("NEW-LAYER"), null, { timeout: 30000 }); assert.equal((await read()).links.length, 1);
  // a damaged save: the last good version stays, and the next good save is picked up
  await p.evaluate(() => window.__save(btoa("AC1015 half a file"))); await p.waitForFunction(() => /error/.test(document.querySelector(".dwg-link")?.dataset.state), null, { timeout: 30000 }); assert.ok((await layers()).includes("NEW-LAYER"));
  await p.evaluate((b) => window.__save(b), b64("v1")); await state("loaded"); await p.waitForFunction(() => !document.querySelector(".dwg-link details")?.textContent.includes("NEW-LAYER"), null, { timeout: 30000 });
  // layers, unload, load
  await p.click(".dwg-link summary"); const road = p.locator(".dwg-link details label", { hasText: "C-ROAD" }).locator("input"); await road.uncheck(); await p.waitForFunction(async () => (await window.bimja.dwg_links({})).data.links[0].layers.find((l) => l.name === "C-ROAD").on === false);
  await p.click('.dwg-link button:has-text("Unload")'); await state("unloaded"); await p.click('.dwg-link button:has-text("Load")'); await state("loaded");
  // after a refresh the drawing is back; when the browser wants to be asked again, one click does it
  // Zoom shows the whole drawing; the view the person then chose is still there after the refresh
  const cam = () => p.evaluate(() => { const v = window.__bimjaViewer; return [...v.camera.position.toArray(), ...v.controls.target.toArray()]; });
  await p.click('.dwg-link button:has-text("Zoom")'); const whole = await cam(), back = Math.hypot(whole[0] - whole[3], whole[1] - whole[4], whole[2] - whole[5]); assert.ok(back > 150 && back < 3000, `far enough back for the drawing (about 220 m wide) without its stray line at 0,0: ${back}`);
  await p.evaluate(() => { const v = window.__bimjaViewer; v.camera.position.set(v.controls.target.x + 7, 12, v.controls.target.z + 9); v.controls.update(); }); const mine = await cam();
  await p.waitForTimeout(2500); await p.reload(); await ready(); await open(); await state("loaded"); await p.waitForTimeout(1800); (await cam()).forEach((v, i) => assert.ok(Math.abs(v - mine[i]) < 1e-3, `the view after the refresh: ${v} was ${mine[i]}`)); assert.equal((await read()).links[0].layers.find((l) => l.name === "C-ROAD").on, false);
  await p.evaluate(() => sessionStorage.setItem("ask", "1")); await p.reload(); await ready(); await open(); await state("ask"); assert.equal((await read()).links[0].state, "not found"); await shot("ask"); await p.click('.dwg-link button:has-text("Allow")'); await state("loaded");
  // the file is gone, then back
  await p.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry("site.dwg")); await state("missing"); assert.equal((await read()).links[0].state, "loaded", "what was read stays on screen");
  await p.evaluate((b) => window.__save(b), b64("v2")); await p.waitForFunction(() => document.querySelector(".dwg-link details")?.textContent.includes("NEW-LAYER"), null, { timeout: 30000 });
  await p.click('.dwg-link button:has-text("Detach")'); await p.waitForFunction(() => !document.querySelector(".dwg-link")); assert.equal((await read()).links.length, 0); assert.ok(await p.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle("site.dwg")).getFile()).size > 1000), "the file is untouched");
  assert.deepEqual(errors, []); console.log("ok dwg links (browser): follows the file, keeps the last good version, comes back after a refresh, asks once when it must");
} finally { await browser.close(); server.kill(); }
