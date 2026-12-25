// Revit handover: approval by a person, the plan, the handover file, the receipt; then the pyRevit extension itself runs
// that file against a simulated Revit (tests/pyrevit), whose calls are checked against the Revit 2025-2027 API catalogue.
// BIMJA_IPY=<path to ipy.dll> also runs it in IronPython 2.7, which pyRevit uses. Real Revit is not part of this test.
import assert from "node:assert/strict"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js"; import { loadHandover } from "../src/revit/commands.js";
import API from "../src/revit/api-catalogue.js"; import { SAMPLE_HOUSE, SAMPLE_FRAME } from "./fixtures/house.js";

await loadHandover(); const bus = installCore(new Bus());
const ex = (name, args = {}, actor = "human") => bus.execute({ name, args, actor });
const run = (name, args) => { const r = ex(name, args); assert.ok(r.ok, `${name}: ${JSON.stringify(r.refusals)}`); return r.data; };
const refused = (code, name, args, actor) => { const r = ex(name, args, actor); assert.equal(r.ok, false, `${name} should be refused`); assert.equal(r.refusals[0].code, code, r.refusals[0].message); return r.refusals[0].message; };

refused("bad_arg", "revit_handover_plan", {}); refused("bad_arg", "revit_handover_approve", { by: "Reviewer" });
const named = JSON.parse(JSON.stringify(SAMPLE_HOUSE).replaceAll("Living", "Büro कक्ष 𝄞")); assert.notDeepEqual(named, SAMPLE_HOUSE); // names in any script
run("script", { commands: named }); run("script", { commands: SAMPLE_FRAME });
for (const [name, x] of [["1", 0], ["2", 6000], ["3", 10000]]) run("grid", { name, start: [x, -4000], end: [x, 9000] });
for (const [name, y] of [["A", 0], ["B", 8000]]) run("grid", { name, start: [-1000, y], end: [11000, y] });
run("family", { name: "Pump 50", ifc_class: "IfcPump", parts: [{ shape: "box", min: [-300, -200, 0], max: [300, 200, 500] }] });
run("place", { family: "Pump 50", at: [2000, 2000], level: "L1", rot: 0 });
assert.match(run("revit_handover_plan", {}).warnings[0], /not placed on the map/);
run("geolocate", { lat: 27.17, lon: 78.04 });

const plan = run("revit_handover_plan", { project: "Pilot é घर", titleblock: "A1 metric" });
assert.deepEqual(plan.files.map((f) => f.code), ["A", "S", "M", "LINK"]); assert.deepEqual(plan.warnings, []);
assert.ok(plan.files.every((f) => /^[\w.-]+\.rvt$/.test(f.filename)) && new Set(plan.files.map((f) => f.filename)).size === 4, "plain, unique file names");
for (const kind of ["coordinates", "levels", "grids", "elements", "views", "schedules", "annotate", "sheets"]) assert.ok(plan.tasks.some((t) => t.file === "A" && t.kind === kind), `A has a ${kind} task`);
assert.equal(plan.tasks.at(-2).kind, "links");

// the plan can be changed, within its rules
const info = run("revit_handover_task", { action: "add", file: "A", kind: "project_info", title: "Project information", params: { "Project Number": "P-100" } }).task;
const extra = run("revit_handover_task", { action: "add", file: "A", kind: "views", title: "Extra view", views: [{ kind: "3d", name: "Client 3D" }] }).task;
run("revit_handover_task", { action: "add", file: "A", kind: "sheets", title: "Extra sheet", sheets: [{ number: "A-901", name: "Client view", views: [{ view: "view:Client 3D", at: [400, 300] }] }] });
assert.match(refused("bad_arg", "revit_handover_task", { action: "add", file: "S", kind: "sheets", title: "x", sheets: [{ number: "S-901", name: "x", views: [{ view: "view:Client 3D" }] }] }), /not in the views of S/);
assert.match(refused("bad_arg", "revit_handover_task", { id: extra.id, skip: true }), /not in the views/); assert.ok(!run("revit_handover_status").plan.tasks.find((t) => t.id === extra.id).skip, "a refused change leaves the plan as it was");
refused("bad_arg", "revit_handover_task", { action: "remove", id: "A-01" }); refused("no_such_element", "revit_handover_task", { id: "A-99", skip: true });
run("revit_handover_task", { id: info.id, skip: true }); run("revit_handover_task", { id: info.id, skip: false });

// only a person approves, and only the model as it is
refused("not_approved", "revit_handover_file"); const byAgent = ex("revit_handover_approve", { by: "x" }, "agent:a"); if (byAgent.ok) bus.applyProposal?.(byAgent.proposal); assert.equal(run("revit_handover_status").approval, null, "an agent cannot approve");
run("revit_handover_approve", { by: "Reviewer" });
const file = run("revit_handover_file"), pack = JSON.parse(file.content); assert.equal(run("revit_handover_file", { content: false }).content, undefined);
assert.equal(pack.approved.by, "Reviewer"); assert.equal(pack.id, run("revit_handover_file").id ?? pack.id);
const ops = pack.files.flatMap((f) => f.tasks.flatMap((t) => (t.kind === "elements" ? t.ops : []))); assert.equal(new Set(ops.map((o) => o.bimja_id)).size, ops.length, "each element is in one file");
const wall = bus.model.elements.find((e) => e.kind === "wall" && e.type === "Interior 115"); run("set", { id: wall.id, height: 2500 });
assert.match(refused("not_approved", "revit_handover_file"), /changed after Reviewer/); assert.equal(run("revit_handover_status").approval.current, false);
bus.model.data.grids[0].a[0] += 500; bus.model.data.grids[0].b[0] += 500; run("revit_handover_approve", { by: "Reviewer" }); const changed = run("revit_handover_file").content;

// named models, once the project has them
const other = installCore(new Bus()); other.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
other.model.data.models = { M1: { title: "Block A" } }; const w0 = other.model.elements.find((e) => e.kind === "wall"); w0.model = "M1"; (other.model.data.elements[w0.id]).model = "M1";
const byModel = other.execute({ name: "revit_handover_plan", args: { split: "model" }, actor: "human" }); assert.ok(byModel.ok, JSON.stringify(byModel.refusals)); assert.deepEqual(byModel.data.files.map((f) => f.code), ["M1", "OTHER", "LINK"]);

// the pyRevit side
const here = path.dirname(fileURLToPath(import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "handover-")), at = (n) => path.join(tmp, n), api = JSON.stringify(API);
fs.writeFileSync(at("api.json"), api); fs.writeFileSync(at("pack.json"), file.content); fs.writeFileSync(at("changed.json"), changed);
const py = (bin, pre, env, script, args, input) => { const r = spawnSync(bin, [...pre, path.join(here, "pyrevit", script), ...args], { input, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...env }, maxBuffer: 1 << 26 }); assert.equal(r.status, 0, `${bin} ${script}\n${r.error || ""}${r.stdout}${r.stderr}`); return r.stdout.trim().split("\n").at(-1); };
const engines = [["python3", [], {}]]; if (process.env.BIMJA_IPY) engines.push(["dotnet", [process.env.BIMJA_IPY], { DOTNET_ROLL_FORWARD: "Major", IRONPYTHONPATH: process.env.BIMJA_IPY_LIB || path.join(path.dirname(process.env.BIMJA_IPY), "..", "Lib") }]);
const python = !spawnSync("python3", ["--version"]).error; if (!python) { fs.rmSync(tmp, { recursive: true }); console.log("ok revit handover, app side only: the pyRevit side needs python3, which is not on this computer"); process.exit(0); }
const names = py("python3", [], {}, "check_api.py", [], api); let receipt;
engines.forEach(([bin, pre, env], i) => { fs.mkdirSync(at(`out${i}`)); receipt = fs.readFileSync(py(bin, pre, env, "run_tests.py", [at("api.json"), at("pack.json"), at("changed.json"), at(`out${i}`)]), "utf8"); });

const got = run("revit_handover_receipt", { receipt }); assert.equal(got.files_saved, 3); assert.equal(got.failed, 0); // the last run found one file open in Revit and left it alone
const back = run("revit_handover_status").receipt.files; assert.match(back[0].error, /is open in Revit/); assert.ok(back.slice(1).every((f) => f.saved && f.coordinates === "PASS"));
refused("bad_arg", "revit_handover_receipt", { receipt: "{" }); refused("bad_arg", "revit_handover_receipt", { receipt: { ...JSON.parse(receipt), project: "Another" } });
fs.rmSync(tmp, { recursive: true });
console.log(`ok revit handover: ${plan.files.length} files, ${plan.tasks.length} tasks; ${names}; pyRevit buttons run against a simulated Revit in ${engines.map((e) => (e[0] === "dotnet" ? "IronPython 2.7" : "Python 3")).join(" and ")}`);
