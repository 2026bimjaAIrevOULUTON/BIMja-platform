#!/usr/bin/env node
// BIMja path-traced render worker: turns a render job into images with Blender Cycles.
//
//   node skills/bimja/scripts/render_cycles.mjs job.json --out renders/ [--views a,b] [--looks golden,daylight]
//        [--samples 48] [--scale 0.5] [--assets ~/.bimja/render-assets] [--blender /path/to/blender]
//   node skills/bimja/scripts/render_cycles.mjs --project p.bimja.json --out renders/ [--job-args '{"looks":["daylight"]}']
//
// job.json is the output of the render_job command (any BIMja session: MCP, runner, window.bimja). The worker:
//   1. writes scene.json and one config per look,
//   2. downloads the CC0 skies and trees the job names (Poly Haven) into the asset cache, once,
//   3. runs tools/render/cycles_render.py with Python + bpy (pip install bpy), or with a Blender binary,
//   4. writes <look>/<view>.png and render_report.json (timings, settings, assumptions).
// Needs Python 3.11+ with `pip install bpy` (or Blender 4.2+ on PATH). About 2 GB RAM; 3–8 min per 1600×900 frame on 2 CPU cores.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path"; import { fileURLToPath } from "node:url"; import { spawnSync } from "node:child_process"; import { homedir } from "node:os";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const argv = process.argv.slice(2); const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const out = resolve(opt("--out", "renders")); mkdirSync(out, { recursive: true });
let job;
if (opt("--project")) { // read-only: build the job straight from the saved project file (nothing is loaded into a session or changed)
  await (await import(join(root, "src/author/kernel.js"))).loadKernel();
  const { Model } = await import(join(root, "src/author/model.js")); const { renderJob } = await import(join(root, "src/render/job.js")); const { renderState } = await import(join(root, "src/render/state.js"));
  const { sunPosition, sunVector, localToUtc } = await import(join(root, "src/twin/sun.js"));
  const doc = JSON.parse(readFileSync(opt("--project"), "utf8")); const model = new Model(doc.model || doc); const extra = doc.extra || {};
  const L = extra.geo?.location; const sunAt = (date, time) => { if (!L) return null; const p = sunPosition(L.lat, L.lon, localToUtc(date, time, L.timezone ?? Math.round(L.lon / 7.5) / 2)); return { direction: sunVector(p.azimuth_deg, p.elevation_deg, L.orient_deg || 0) }; };
  job = renderJob(model, renderState(extra), sunAt, JSON.parse(opt("--job-args", "{}"))); writeFileSync(join(out, "job.json"), JSON.stringify(job));
} else job = JSON.parse(readFileSync(argv.find((a) => a.endsWith(".json")), "utf8"));
if (job.format !== "bimja-render-job") { console.error("not a BIMja render job (run the render_job command)"); process.exit(1); }
const cfg = job.config; const assets = resolve(opt("--assets", join(homedir(), ".bimja", "render-assets"))); mkdirSync(assets, { recursive: true });
const py = opt("--python", process.env.PYTHON || "python3"); const blender = opt("--blender", null);
writeFileSync(join(out, "scene.json"), JSON.stringify(job.scene));

// 2. assets (CC0, Poly Haven), fetched once into the cache
const need = cfg.assets.map((a) => a.split(":")); const fetchScript = join(root, "tools/render/polyhaven.py");
for (const [kind, id, res] of need) {
  const done = kind === "hdri" ? existsSync(join(assets, id, `${id}_${res}.hdr`)) : existsSync(join(assets, id));
  if (done) continue; console.log(`fetching ${kind} ${id} (${res})`);
  const r = spawnSync(py, [fetchScript, kind, res, id], { cwd: assets, stdio: "inherit" }); if (r.status !== 0) console.error(`could not fetch ${id}; it will be skipped`);
}

// 3. one config per look, then Blender
const scale = +opt("--scale", 1); const looks = (opt("--looks") || Object.keys(cfg.looks).join(",")).split(","); const views = opt("--views", "");
const report = { started: new Date().toISOString(), job: job.summary, looks: {}, note: cfg.note };
for (const name of looks) {
  const L = cfg.looks[name]; if (!L) { console.error(`no look ${name} in the job`); continue; }
  const look = { ...L, sky: { ...L.sky, hdri: join(assets, L.sky.id, `${L.sky.id}_${L.sky.res}.hdr`) } };
  const c = { scene: join(out, "scene.json"), out_dir: join(out, name), views: cfg.views, width: Math.round(cfg.width * scale), height: Math.round(cfg.height * scale), samples: +opt("--samples", cfg.samples),
    look, dressing: { ...cfg.dressing, assets_dir: assets }, materials: cfg.material_overrides || {}, seed: cfg.seed };
  const cf = join(out, `config_${name}.json`); writeFileSync(cf, JSON.stringify(c, null, 1));
  const script = join(root, "tools/render/cycles_render.py"); const t0 = Date.now();
  const r = blender ? spawnSync(blender, ["-b", "-P", script, "--", cf, views], { stdio: "inherit" }) : spawnSync(py, [script, cf, views], { stdio: "inherit" });
  report.looks[name] = { ok: r.status === 0, seconds: Math.round((Date.now() - t0) / 1000), date: L.date, time: L.time, sun: L.sun, sun_source: L.sun_source, sky: L.sky.id, samples: c.samples, size: [c.width, c.height] };
  if (r.status !== 0) console.error(`look ${name} failed (exit ${r.status}); is bpy installed? pip install bpy`);
}
writeFileSync(join(out, "render_report.json"), JSON.stringify(report, null, 1));
console.log(`render report -> ${join(out, "render_report.json")}`);
