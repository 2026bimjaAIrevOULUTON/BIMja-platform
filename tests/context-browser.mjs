// Online ground under a site that starts from 2D drawings: satellite only with the person's own key, the switch that
// keeps the site's location private, plan lines visible over the ground but not through buildings, and the camera for a
// site without a model. Map services are stand-ins; the site plan is invented. Needs a build (dist).
import assert from "node:assert/strict"; import { readFileSync } from "node:fs"; import { spawn } from "node:child_process"; import { chromium } from "playwright";
const PORT = 5187, APP = `http://localhost:${PORT}/`; const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
for (let i = 0; i < 50; i++) { try { if ((await fetch(APP)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
const box = (layer, x0, y0, x1, y1) => ["0", "LWPOLYLINE", "8", layer, "90", "4", "70", "1", ...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].flatMap(([x, y]) => ["10", x, "20", y])];
const dxf = (E, N) => ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "6", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", ...box("C-PROP-BNDY", E - 3000, N - 2000, E + 3000, N + 2000), ...box("C-PROP-BNDY", E - 40, N - 30, E + 40, N + 30), "0", "ENDSEC", "0", "EOF"].join("\n");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), p = await ctx.newPage(); const asked = [], errors = []; p.on("pageerror", (e) => errors.push(e.message));
  const tile = Buffer.from(await p.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.fillStyle = "#204020"; g.fillRect(0, 0, 256, 256); return c.toDataURL("image/png").split(",")[1]; }), "base64");
  await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => { const u = r.request().url(); asked.push(u); if (/api\.open-meteo/.test(u)) return r.fulfill({ body: readFileSync("tests/fixtures/openmeteo-weather-agra.json"), contentType: "application/json", headers: { "access-control-allow-origin": "*" } }); return /openstreetmap\.org|ibasemaps-api/.test(u) ? r.fulfill({ body: tile, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }) : r.abort(); });
  const open = async () => { await p.goto(APP); await p.waitForFunction(() => window.bimja && document.querySelector("#ctxKeySave")?.onclick); };
  const run = (name, args = {}, actor = "human") => p.evaluate(([n, a, actor]) => window.bimja.run(n, a, { actor, apply: true }), [name, args, actor]);
  const locate = async () => { const r = await run("geolocate", { lat: 10.5, lon: 20.5 }); assert.ok(r.ok, JSON.stringify(r.refusals)); await p.waitForTimeout(1500); };
  const esri = () => asked.filter((u) => u.includes("arcgis")), osm = () => asked.filter((u) => u.includes("tile.openstreetmap"));
  /** Boundary-red pixels in the 3D view. */
  const red = async () => { await p.waitForTimeout(700); return p.evaluate(() => { const c = [...document.querySelectorAll("#view canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0], d = document.createElement("canvas"); d.width = c.width; d.height = c.height; const g = d.getContext("2d"); g.drawImage(c, 0, 0); const px = g.getImageData(0, 0, d.width, d.height).data; let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 120 && px[i] > 2 * px[i + 1] && px[i] > 1.6 * px[i + 2]) n++; return n; }); };

  await open(); await locate(); assert.ok(osm().length > 3); assert.match(await p.locator("#mapAttribution").innerText(), /OpenStreetMap contributors/);
  const no = await run("map_context", { imagery: "satellite" }, "agent:t"); assert.equal(no.refusals[0].code, "unavailable"); assert.equal(esri().length, 0, "nothing goes to Esri without a key");
  await p.evaluate(() => { const s = document.querySelector("#ctxSource"); s.value = "satellite"; s.onchange(); document.querySelector("#ctxKey").value = "SECRET-KEY"; document.querySelector("#ctxKeySave").onclick(); }); await p.waitForTimeout(1000);
  assert.ok(esri().length > 3 && esri().every((u) => u.endsWith("?token=SECRET-KEY"))); assert.match(await p.locator("#mapAttribution").innerText(), /Powered by Esri/); assert.ok(!JSON.stringify(await p.evaluate(() => window.bimja.run("save", {}, { actor: "human" }))).includes("SECRET-KEY"), "the key is not in the project");

  // plan lines over the ground, from close and from far
  const at = (await p.evaluate(() => window.bimja.run("save", {}, { actor: "human" }))).data.extra.geo.anchor;
  const imp = await run("site_plan_import", { format: "dxf", data: dxf(at.easting, at.northing), name: "invented.dxf" }); assert.ok(imp.ok, JSON.stringify(imp.refusals)); assert.ok((await run("map_context", { imagery: "satellite", radius_m: 5000 })).ok);
  assert.ok((await run("camera", { site: true, top: true })).ok); await p.waitForTimeout(1000); const far = await red(); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); assert.ok(far > 1000, `plan lines over the ground: ${far} red pixels`);
  // an exported picture shows the site plan as the live view does, on its ground
  const exported = async (args) => { const r = await run("render", { width: 872, height: 696, ...args }); assert.ok(r.ok, JSON.stringify(r.refusals)); return p.evaluate(async (url) => { const i = new Image(); i.src = url; await i.decode(); const d = document.createElement("canvas"); d.width = i.width; d.height = i.height; const g = d.getContext("2d"); g.drawImage(i, 0, 0); const px = g.getImageData(0, 0, d.width, d.height).data; let red = 0, ground = 0; for (let k = 0; k < px.length; k += 4) { if (px[k] > 120 && px[k] > 2 * px[k + 1] && px[k] > 1.6 * px[k + 2]) red++; else if (px[k + 1] > 1.3 * px[k]) ground++; } return { red, ground }; }, r.data); };
  for (const mode of ["coordination", "realtime"]) { const shot = await exported({ mode }); assert.ok(shot.red > far / 2 && shot.ground > 100000, `${mode} picture: ${JSON.stringify(shot)}, live view ${far} red pixels`); }
  assert.ok((await run("camera", { center: [0, 0], radius: 50, top: true })).ok); const near = await red(); assert.ok(near > 500, `close: ${near}`);
  assert.ok((await run("mass", { outline: [[-60000, -50000], [60000, -50000], [60000, 50000], [-60000, 50000]], height: 12000 })).ok); assert.ok((await run("camera", { center: [0, 0], radius: 50, top: true })).ok); const under = await red(); assert.ok(under < near / 10, `a building covers the lines under it: ${near} then ${under}`);
  const pose = async () => { const r = await run("scene", { title: "check" }); assert.ok(r.ok, JSON.stringify(r.refusals)); return Object.values((await p.evaluate(() => window.bimja.run("save", {}, { actor: "human" }))).data.extra.present.scenes).at(-1).camera; };
  // plan view also when fitting the model or some elements: the camera is straight above what it looks at
  const id = (await run("mass", { outline: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]], height: 3000 })).changed[0];
  for (const [args, above] of [[{ top: true }, true], [{ fit: [id], top: true }, true], [{ fit: [id] }, false]]) { assert.ok((await run("camera", args)).ok); const c = await pose(); assert.equal(Math.hypot(c.position[0] - c.target[0], c.position[2] - c.target[2]) < 0.01 * (c.position[1] - c.target[1]), above, JSON.stringify([args, c])); }
  // north point: turns with the camera, a click puts north up; live wind stays in its card, with no arrow over the model (see the picture)
  const angle = () => p.waitForTimeout(300).then(() => p.evaluate(() => +document.querySelector("#northPoint").dataset.angle)); assert.equal(await p.locator("#northPoint small").innerText(), "True north");
  assert.ok((await run("geolocate", { lat: 10.5, lon: 20.5, orient_deg: 30 })).ok); assert.ok((await run("camera", { fit: [id] })).ok); assert.ok(Math.abs(await angle()) > 5); await p.locator("#northPoint").click(); assert.ok(Math.abs(await angle()) < 0.5, "north is up after a click");
  assert.ok((await run("live_data", { weather: true })).ok); await p.waitForFunction(() => /Wind/.test(document.querySelector("#liveCards").textContent));
  if (process.env.SHOT) { await run("camera", { fit: [id] }); await p.waitForTimeout(800); await p.screenshot({ path: process.env.SHOT.replace(".png", "-north.png") }); }
  for (const bad of [{ center: ["a", 1] }, { center: [0, 0], radius: -1 }]) assert.equal((await run("camera", bad)).refusals[0].code, "bad_arg");

  // off stays off: a confidential site is located without asking any map service
  assert.ok((await run("map_context", { imagery: false }, "agent:t")).ok); assert.equal(await p.evaluate(() => localStorage.getItem("bimja.ground")), "off", "turned off by a command");
  assert.ok((await run("map_context", { imagery: true }, "agent:t")).ok); assert.equal(await p.evaluate(() => localStorage.getItem("bimja.ground")), "off", "an agent does not turn it back on for later visits");
  assert.ok((await run("map_context", { imagery: true })).ok); assert.equal(await p.evaluate(() => localStorage.getItem("bimja.ground")), null, "a person does");
  await p.evaluate(() => { const c = document.querySelector("#ctxImagery"); c.checked = false; c.onchange(); }); const q = await ctx.newPage(); await p.close(); asked.length = 0; await q.goto(APP); await q.waitForFunction(() => window.bimja && document.querySelector("#ctxKeySave")?.onclick);
  assert.ok(await q.evaluate(async () => (await window.bimja.run("geolocate", { lat: 10.5, lon: 20.5 }, { actor: "human" })).ok)); await q.waitForTimeout(1500); assert.deepEqual(asked.filter((u) => /openstreetmap|arcgis|overpass/.test(u)), []); assert.deepEqual(errors, []);
  assert.equal((await q.evaluate(() => window.bimja.run("camera", { site: true }, { actor: "human" }))).refusals[0].code, "bad_arg", "no site to frame");
  console.log(`ok context: own key for satellite, credits, plan lines ${far}/${near}/${under} px, camera, map off stays off`);
} finally { await browser.close(); server.kill(); }
