// A DWG opens in the local app and in the built app, and the local app does not hand out private files from the repository
// folder. The npm CDN is a stand-in that is as strict about paths as the real one. Needs a build (dist). With BIMJA_DWG_DIR
// (LibreDWG's public drawings, fetched by CI) real drawings are read; without it only the reader's start is checked.
import assert from "node:assert/strict"; import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs"; import { join } from "node:path"; import { spawn } from "node:child_process"; import { chromium } from "playwright"; import { loadDWG, readDWG } from "../src/site/dwg.js"; import { sitePlan } from "../src/site/siteplan.js";
const PKG = "node_modules/@mlightcad/libredwg-web", DIR = process.env.BIMJA_DWG_DIR, LAYERS = { road: "." }, real = [];
if (DIR && existsSync(DIR)) { await loadDWG(); for (const file of ["example_2000.dwg", "example_2018.dwg"]) { const bytes = readFileSync(join(DIR, file)); real.push({ file, base64: bytes.toString("base64"), counts: sitePlan(readDWG(new Uint8Array(bytes)).entities, { layers: LAYERS, scale: 1 }).counts }); } }
const secret = `private-${process.pid}.txt`, SECRET = "ONLY-FOR-THE-OWNER"; writeFileSync(secret, SECRET);
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }); const servers = [];
try {
  await Promise.all([["local app", 5191, []], ["built app", 5192, ["preview"]]].map(async ([name, port, args]) => {
    const app = `http://localhost:${port}/`; servers.push(spawn(process.execPath, ["node_modules/vite/bin/vite.js", ...args, "--port", String(port), "--strictPort"], { stdio: "ignore" }));
    for (let i = 0; i < 100; i++) { try { if ((await fetch(app)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
    const get = async (path) => { const r = await fetch(app + path); return { status: r.status, text: await r.text() }; };
    for (const path of [secret, `${secret}?raw`, `${secret}?import&raw`, `@fs/${join(process.cwd(), secret).replace(/^\//, "")}`]) assert.ok(!(await get(path)).text.includes(SECRET), `${name} hands out ${path}`);
    for (const path of ["package.json", "server/index.mjs", "AGENTS.md"]) { const { text } = await get(path); assert.ok(!text.includes(readFileSync(path, "utf8").slice(0, 200)), `${name} hands out ${path}`); }
    const ctx = await browser.newContext({ serviceWorkers: "block" }), p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await ctx.route((u) => u.hostname !== "localhost", (r) => { const u = new URL(r.request().url()); if (u.hostname !== "cdn.jsdelivr.net") return r.abort();
      const m = /^\/npm\/@mlightcad\/libredwg-web@[\d.]+\/([\w-][\w.-]*(?:\/[\w-][\w.-]*)*)$/.exec(u.pathname), path = m && join(PKG, m[1]), headers = { "access-control-allow-origin": "*" }; return path && existsSync(path) ? r.fulfill({ path, headers }) : r.fulfill({ status: 404, body: "not found", headers }); });
    await p.goto(app); await p.waitForFunction(() => window.bimja && document.querySelector("#sitePlanFile")?.onchange, null, { timeout: 60000 });
    const read = async (file) => { await p.evaluate(() => { document.querySelector("#toast")?.remove(); }); await p.setInputFiles("#sitePlanFile", file); await p.waitForFunction(() => { const t = document.querySelector("#toast")?.textContent; return t && !/^Loading/.test(t); }, null, { timeout: 40000 }); return p.locator("#toast").textContent(); };
    // the reader is forgiving: a broken file is an empty drawing to it. Either answer shows that it started.
    const broken = await read({ name: "broken.dwg", mimeType: "application/octet-stream", buffer: Buffer.from("AC1015 not a drawing") }); assert.match(broken, /DWG could not be read|no site plan linework/, `${name}: ${broken}`);
    for (const { file, base64, counts } of real) { const r = await p.evaluate(([name, base64, layers]) => window.bimja.run("site_plan_import", { format: "dwg", name, base64, layers, scale: 1 }, { actor: "human", apply: true }), [file, base64, LAYERS]); assert.ok(r.ok, `${name}, ${file}: ${JSON.stringify(r.refusals)}`); assert.deepEqual(r.data.counts, counts, `${name}, ${file}: the same drawing as read outside the browser`); }
    assert.deepEqual(errors, [], name);
  }));
  console.log(`ok dwg (browser): reader starts in the local and the built app, ${real.length ? `${real.length} real drawings read` : "real drawings skipped (set BIMJA_DWG_DIR)"}, private files stay private`);
} finally { rmSync(secret, { force: true }); await browser.close(); for (const s of servers) s.kill(); }
