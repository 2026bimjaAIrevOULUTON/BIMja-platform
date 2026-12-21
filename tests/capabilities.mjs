// Every example in examples/capabilities runs headless through the runner with no refusals and writes its files.
// Keeps CAPABILITIES.md honest: if a command or argument changes, this fails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const dir = "examples/capabilities"; const runner = "skills/bimja/scripts/bimja.mjs"; const tmp = mkdtempSync(join(tmpdir(), "bimja-cap-"));
const house = join(tmp, "house.bimja.json");
const run = (plan, extra = []) => { const out = join(tmp, plan.replace(".json", ""));
  execFileSync(process.execPath, [runner, join(dir, plan), "--out", out, ...extra], { stdio: "pipe", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  return JSON.parse(readFileSync(join(out, "results.json"), "utf8")); };
// files each example must produce (by extension or exact name)
const expect = { "01-modelling": [".ifc"], "02-coordination": [".ifc"], "03-drawings": [".pdf", ".dxf"], "05-project-controls": [".html", ".xlsx"], "06-quantity-surveying": [".xlsx"],
  "07-site-workflows": [".xlsx"], "08-code-check": [".xlsx"], "09-handover": [".xlsx"], "11-analytics": [".zip"], "13-logistics": [".json"], "16-structure-and-presentation": [".ifc"] };
const base = run("00-house.json", ["--save", house]); assert.ok(base.steps.every((s) => s.ok)); assert.ok(existsSync(house));
const plans = readdirSync(dir).filter((f) => /^\d\d-.*\.json$/.test(f) && f !== "00-house.json").sort(); let steps = 0;
for (const p of plans) {
  const r = run(p, ["--project", house]); const bad = r.steps.filter((s) => !s.ok);
  assert.equal(bad.length, 0, `${p}: ${JSON.stringify(bad).slice(0, 300)}`); steps += r.steps.length;
  for (const ext of expect[p.replace(".json", "")] || []) assert.ok(r.files.some((f) => f.endsWith(ext)), `${p} writes a ${ext} file`);
  const about = JSON.parse(readFileSync(join(dir, p), "utf8")).about; assert.ok(about && about.length > 20, `${p} says what it shows`);
}
// a few results that show the examples do real work, not just run
const res = (p) => JSON.parse(readFileSync(join(tmp, p, "results.json"), "utf8")).steps; const step = (p, n) => res(p).find((s) => s.name === n).data;
assert.ok(step("02-coordination", "clash_model").total >= 2, "structural columns clash with the walls");
assert.equal(step("08-code-check", "code_check").fail, 0); assert.ok(step("05-project-controls", "cpm").critical.length > 0);
assert.ok(step("06-quantity-surveying", "valuation").gross > 0, "the valuation values work done");
assert.equal(step("09-handover", "check_handover").score, 100);
const md = readFileSync("CAPABILITIES.md", "utf8"); for (const p of plans) assert.ok(md.includes(p), `CAPABILITIES.md lists ${p}`);
rmSync(tmp, { recursive: true, force: true });
console.log(`ok capabilities: ${plans.length} examples, ${steps} steps, no refusals, expected files written`);
