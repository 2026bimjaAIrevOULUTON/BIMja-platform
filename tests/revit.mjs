// Revit bridge: catalogue and combination checks, model → Revit mapping, family plans, approval of agent writes,
// replay, and the wire protocol end to end against a fake bridge (and against the add-in's real C# WebSocket server
// when .NET is installed: dotnet build revit/BIMja.Bridge.Harness -c Release).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { CATEGORIES, catalogueFrom, combinations, validate } from "../src/revit/catalogue.js";
import { formsOf } from "../src/revit/family.js";
import { connectRevit } from "../src/revit/link.js";
import { loadApi, searchApi, apiStats } from "../src/revit/api.js";

const mk = () => { const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" }); return b; };
const run = (b, n, a, actor = "human") => b.execute({ name: n, args: a, actor });
const refusal = (r) => r.refusals?.[0]?.code;

// --- catalogue: every seed category is valid, the matrix is large, bad combinations are refused with typed codes
const cat = catalogueFrom(null);
const nCombos = combinations(cat); assert.ok(nCombos > 2000, `combinations ${nCombos}`);
for (const [k, c] of Object.entries(CATEGORIES)) for (const p of c.placements) assert.equal(validate(cat, { category: k, placement: p }), p);
assert.throws(() => validate(cat, { category: "OST_Walls", placement: "face_hosted" }), (e) => e.code === "invalid_host");
assert.throws(() => validate(cat, { category: "OST_Nope" }), (e) => e.code === "unknown_category");
assert.throws(() => validate(cat, { category: "OST_Levels", operation: "rotate" }), (e) => e.code === "invalid_combination");
const merged = catalogueFrom({ categories: { OST_Furniture: { placements: ["face_hosted", "teleport"] }, OST_NewThing: { label: "New", placements: ["direct_shape"] }, "bad key": {} }, calls: { scan_call: { route: "x" }, "Bad Name": {} } });
assert.ok(merged.categories.OST_Furniture.placements.includes("face_hosted") && !merged.categories.OST_Furniture.placements.includes("teleport"), "scanned placements merge, unknown ones dropped");
assert.ok(merged.categories.OST_NewThing && !merged.categories["bad key"] && merged.calls.scan_call && !merged.calls["Bad Name"]);

// --- commands on the sample house
const b = mk();
run(b, "family", { name: "Pump 50", ifc_class: "IfcPump", parameters: { Flow: { value: 12, spec: "number" } }, parts: [{ shape: "box", min: [-300, -200, 0], max: [300, 200, 500] }] });
run(b, "family", { name: "Bollard", ifc_class: "IfcBuildingElementProxy", parts: [{ shape: "revolve", center: [0, 0], profile: [[0, 0], [110, 0], [110, 900], [0, 960]] }] });
assert.ok(run(b, "place", { family: "Pump 50", at: [2000, 2000], level: "L1" }).ok);
const pumpId = Object.values(b.model.data.elements).find((e) => e.family === "Pump 50").id;
const sync = run(b, "revit_sync", {}); assert.ok(sync.ok, JSON.stringify(sync.refusals));
const ops = b.extra.revit.outbox; const kinds = (c) => ops.filter((o) => o.category === c).length;
const walls = b.model.elements.filter((e) => e.kind === "wall").length, doors = b.model.elements.filter((e) => e.kind === "door").length;
assert.equal(kinds("OST_Walls"), walls); assert.equal(kinds("OST_Doors"), doors); assert.equal(kinds("OST_Levels"), b.model.data.levels.length);
assert.ok(ops.findIndex((o) => o.category === "OST_Levels") < ops.findIndex((o) => o.category === "OST_Walls"), "levels before walls");
assert.ok(ops.findIndex((o) => o.category === "OST_Walls") < ops.findIndex((o) => o.category === "OST_Doors"), "hosts before doors");
assert.ok(ops.findIndex((o) => o.op === "build_family") < ops.findIndex((o) => o.bimja_id === pumpId), "families before their instances");
const door = ops.find((o) => o.category === "OST_Doors"); assert.ok(b.model.data.elements[door.host]?.kind === "wall" && door.placement === "wall_hosted");
const pump = ops.find((o) => o.bimja_id === pumpId); assert.equal(pump.category, "OST_MechanicalEquipment"); assert.deepEqual(pump.at, [2000, 2000, 0]);
assert.ok(new Set(ops.map((o) => o.seq)).size === ops.length && ops.every((o, i) => o.seq === i + 1), "sequence numbers are unique and ordered");

// a polar array of a placed family keeps each copy's orientation
const pa = run(b, "array", { source: pumpId, polar: { center: [0, 0], count: 4 } }); assert.ok(pa.ok, JSON.stringify(pa.refusals));
const rots = pa.data.ids.map((id) => b.model.data.elements[id].rot); assert.deepEqual(rots, [90, 180, 270], "copies rotate with the array");
// family plans: one box flexes, a revolve is native, a csg is freeform; type values must name real parameters
const fb = run(b, "revit_family_build", { family: "Pump 50", types: { "Pump 50": {}, "Pump 80": { Width: 800, Height: 650 } }, connectors: [{ domain: "pipe", at: [300, 0, 250], dir: [1, 0, 0], size: { diameter: 80 } }] });
assert.ok(fb.ok, JSON.stringify(fb.refusals)); assert.equal(fb.data.report.flexes, true); assert.deepEqual(fb.data.types, ["Pump 50", "Pump 80"]);
assert.ok(fb.data.parameters.some((p) => p.startsWith("Width")) && fb.data.parameters.some((p) => p.startsWith("IfcExportAs")));
const bol = run(b, "revit_family_build", { family: "Bollard" }).data; assert.equal(bol.report.forms.revolution, 1); assert.equal(bol.report.flexes, false);
assert.equal(refusal(run(b, "revit_family_build", { family: "Pump 50", types: { X: { Colour: 1 } } })), "bad_arg", "unknown type parameter refused");
assert.equal(refusal(run(b, "revit_family_build", { family: "Nope" })), "no_such_element");
assert.equal(refusal(run(b, "revit_family_build", { family: "Pump 50", category: "OST_Walls" })), "invalid_combination", "walls are not loadable families");
const twisted = formsOf({ shape: "extrude", outline: [[0, 0], [100, 0], [100, 100], [0, 100]], height: 300, twist_deg: 45 }); assert.equal(twisted[0].kind, "freeform"); assert.ok(twisted[0].mesh.verts.length > 0);
const tapered = formsOf({ shape: "extrude", outline: [[0, 0], [100, 0], [100, 100], [0, 100]], height: 300, top_scale: 0.5 }); assert.equal(tapered[0].kind, "blend"); assert.ok(tapered[0].fallback?.verts?.length, "native forms carry a fallback solid");
assert.equal(formsOf({ shape: "opening", at: [0, 0, 0], width: 900, height: 2100, depth: 300 })[0].void, true);

// the other commands validate before queueing
assert.equal(refusal(run(b, "revit_create", { category: "OST_Walls", placement: "face_hosted", level: "L1", start: [0, 0], end: [1, 0] })), "invalid_host");
assert.equal(refusal(run(b, "revit_create", { category: "OST_Doors", placement: "wall_hosted", host: "NOPE", at: [0, 0], family: "x" })), "invalid_host");
assert.equal(refusal(run(b, "revit_create", { category: "OST_Walls", level: "L1", start: [0, 0] })), "bad_arg", "system_wall needs end");
assert.ok(run(b, "revit_create", { from: walls ? b.model.elements.find((e) => e.kind === "wall").id : null }).ok, "create from a BIMja element");
assert.ok(run(b, "revit_system", { kind: "duct", level: "L1", system_type: "Supply Air", size: { width: 600, height: 400 }, points: [[0, 0, 2800], [6000, 0, 2800], [6000, 4000, 2800]] }).ok);
assert.equal(refusal(run(b, "revit_system", { kind: "duct", level: "L1", points: [[0, 0, 0], [1, 0, 0]] })), "bad_arg", "ducts need a system type");
assert.ok(run(b, "revit_param", { scope: "shared", name: "Asset Tag", spec: "text", categories: ["OST_MechanicalEquipment"] }).ok);
assert.equal(refusal(run(b, "revit_param", { scope: "builtin", name: "lowercase", target: "W1", value: 1 })), "bad_arg");
assert.equal(refusal(run(b, "revit_param", { scope: "instance", name: "Mark", value: "X" })), "bad_arg", "instance params need a target");
assert.ok(run(b, "revit_view", { kind: "schedule", name: "Equipment", schedule: { category: "OST_MechanicalEquipment", fields: ["Mark", "Type"] } }).ok);
assert.ok(run(b, "revit_view", { kind: "floor_plan", name: "L1 GA", level: "L1", scale: 100, filters: [{ name: "Fire doors", categories: ["OST_Doors"], parameter: "Fire Rating", equals: "60", color: "#c8102e" }] }).ok);
assert.ok(run(b, "revit_sheet", { number: "A-1001", name: "GA", views: [{ view: "view:L1 GA", at: [420, 297] }] }).ok);
assert.ok(run(b, "revit_modify", { target: "W1", operation: "move", by: [0, 500, 0] }).ok);
assert.equal(refusal(run(b, "revit_modify", { target: "W1", operation: "rotate" })), "bad_arg");
assert.equal(refusal(run(b, "revit_call", { name: "format_c_drive" })), "invalid_combination");
assert.ok(run(b, "revit_call", { name: "set_project_info", args: { name: "Project Number", value: "SHD-120" } }).ok);
assert.equal(refusal(run(b, "revit_call", { name: "set_project_info", args: {} })), "bad_arg");

// revit_api: the scanned Revit API (2025–2027) as steps; members, argument counts, versions and the blocklist are checked
await loadApi(); const st0 = apiStats(); assert.ok(st0.types > 2000 && st0.members > 25000 && st0.element_classes > 300, JSON.stringify(st0));
const okApi = (steps, extra = {}) => { const r = run(b, "revit_api", { steps, ...extra }); assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; };
assert.deepEqual(okApi([{ call: "Architecture.Railing.Create", args: ["$doc", { loop: [[0, 0], [6000, 0], [6000, 4000]] }, { type: { class: "Architecture.RailingType", name: "1100mm" } }, { level: "L1" }], tag: "RAIL-01" }]).routes, ["Architecture.Railing.Create"]);
okApi([{ call: "Wall.Create", args: ["$doc", { line: [[0, 0], [5000, 0]] }, { level: "L1" }, false], as: "w" }, { on: { ref: "w" }, call: "Flip" }, { on: "$w", get: "Width" }]);
okApi([{ call: "Toposolid.Create", args: ["$doc", { points: [[0, 0, 0], [10000, 0, 500], [0, 10000, 0]] }, { type: { class: "ToposolidType", name: "Toposolid" } }, { level: "L1" }] }]);
okApi([{ on: "doc.Create", call: "NewOpening", args: [{ id: "W1" }, { xyz: [500, 0, 0] }, { xyz: [1500, 0, 2100] }] }]);
okApi([{ call: "Architecture.StairsRun.CreateStraightRun", args: ["$doc", "$stairs", { line: [[0, 0], [4000, 0]] }, { enum: "StairsRunJustification.Center" }] }], { scope: { stairs: { base: "L1", top: b.model.data.levels[1]?.id || "L1" } }, tag: "ST-01" });
okApi([{ new: "XYZ", args: [0, 0, 1], as: "up" }, { call: "ElementTransformUtils.RotateElement", args: ["$doc", { id: "W1" }, { line: [[0, 0], [0, 0, 1000]] }, { deg: 15 }] }]);
for (const [steps, why] of [
  [[{ on: "doc", call: "Close", args: [false] }], "documents"], [[{ call: "Wall.Create", args: [1] }], "argument count"], [[{ call: "Nope.Create" }], "unknown type"],
  [[{ on: "W1", call: "Explode" }], "unknown member"], [[{ call: "ExtensibleStorage.Schema.EraseSchemaAndAllEntities", args: [] }], "storage blocked"],
  [[{ call: "Wall.Create", args: [{ banana: 1 }, 2, 3] }], "unknown argument form"], [[{ on: { ref: "nope" }, call: "Flip" }], "unknown ref"]])
  assert.equal(run(b, "revit_api", { steps }).ok, false, why);
const found = searchApi({ query: "Rebar CreateFromCurves" }); assert.ok(found.length >= 2 && found.every((f) => f.route.includes("Rebar")));
const creates = run(b, "revit_api_search", { query: "create", creates: true, limit: 500 }).data; assert.ok(creates.count >= 100, `element-creating routes: ${creates.count}`);

// agents propose; nothing reaches the outbox until a person applies
const before = b.extra.revit.outbox.length;
const prop = run(b, "revit_create", { category: "OST_DuctCurves", level: "L1", system_type: "Supply Air", start: [0, 0, 2800], end: [1000, 0, 2800] }, "agent:hvac_consultant");
assert.ok(prop.ok && prop.proposal, "agent write is a proposal"); assert.equal(b.extra.revit.outbox.length, before, "proposal queues nothing");
assert.ok(b.applyProposal(prop.proposal).ok); assert.equal(b.extra.revit.outbox.length, before + 1, "applied proposal queues its operation");
// status and the combination list are read-only
const st = run(b, "revit_bridge", { combinations: "OST_DuctCurves", outbox: true }).data; assert.equal(st.connected, false); assert.ok(st.combinations.length > 10 && st.combinations.every((c) => c.category === "OST_DuctCurves"));
assert.equal(run(b, "revit_query", {}).data.live, false);
// replay rebuilds the same outbox
const replay = Bus.replay(b.log, () => installCore(new Bus()));
assert.deepEqual(replay.extra.revit.outbox.map((o) => o.seq), b.extra.revit.outbox.map((o) => o.seq), "outbox replays");

// --- wire protocol against a bridge in Node
async function wire(label, start) {
  const bus = mk(); run(bus, "revit_sync", {}); const total = bus.extra.revit.outbox.length;
  const { url, stop } = await start();
  const link = connectRevit(bus, url, { WS: WebSocket, client: "test" });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !(link.connected && bus.extra.revit.outbox.length === 0 && bus.extra.revit.mirror && bus.proposals.size)) await new Promise((r) => setTimeout(r, 50));
  const s = bus.extra.revit;
  assert.ok(link.connected, `${label}: connected`); assert.match(link.revit, /Revit/);
  assert.equal(s.outbox.length, 0, `${label}: outbox drained (${total} operations)`); assert.equal(s.applied, total);
  const roofs = bus.model.elements.filter((e) => e.kind === "roof").length;
  assert.equal(link.errors.filter((e) => e.error).length, roofs, `${label}: failures reported per operation`);
  assert.ok(Object.keys(s.ids).length >= total - roofs - 1, `${label}: Revit ids recorded`);
  assert.ok(s.mirror.elements.length > 0, `${label}: mirror received`);
  assert.ok(s.catalogue?.calls?.harness_call || s.catalogue?.categories, `${label}: scanned catalogue stored`);
  // the hand edit from Revit arrives as a proposal; applying it moves the wall in BIMja
  const p = [...bus.proposals.values()].find((x) => x.cmd.name === "revit_change"); assert.ok(p, `${label}: change proposal`);
  const wallId = p.cmd.args.changes[0].bimja_id; assert.ok(bus.applyProposal(p.id).ok, `${label}: apply change`);
  assert.deepEqual(bus.model.data.elements[wallId].b, [7777, 0], `${label}: wall end moved after approval`);
  // a new applied command flows straight through, and revit_api results come back
  run(bus, "revit_param", { scope: "global", name: "Floor to floor", spec: "length", value: 3500 });
  assert.ok(run(bus, "revit_api", { steps: [{ on: "doc.ProjectInformation", get: "Name" }] }).ok);
  const t2 = Date.now() + 5000; while (Date.now() < t2 && bus.extra.revit.outbox.length) await new Promise((r) => setTimeout(r, 30));
  assert.equal(bus.extra.revit.outbox.length, 0, `${label}: later operations flow`);
  const res = run(bus, "revit_bridge", { results: true }).data.results; assert.deepEqual(res[res.length - 1].value, ["Name"], `${label}: revit_api result returned`);
  link.close(); await stop();
  return total;
}

// JS fake bridge: same behaviour as the C# harness
const jsBridge = () => new Promise((resolve) => {
  const token = randomBytes(18).toString("base64url"); const wss = new WebSocketServer({ host: "127.0.0.1", port: 0, path: `/${token}` }); let u = 1000, changed = false;
  wss.on("connection", (ws) => {
    const send = (m) => ws.send(JSON.stringify(m));
    send({ type: "hello", protocol: 1, revit: "Revit 2025 (fake)", document: "Fake.rvt", catalogue: { categories: { OST_Furniture: { placements: ["point"] } }, calls: { harness_call: { route: "x" } } } });
    ws.on("message", (d) => {
      const m = JSON.parse(String(d));
      if (m.type === "mirror") send({ type: "mirror", document: "Fake.rvt", elements: [] });
      if (m.type !== "ops") return;
      const results = m.ops.map((o) => (o.category === "OST_Roofs" ? { seq: o.seq, ok: false, bimja_id: o.bimja_id, error: "fake: roofs fail" } : { seq: o.seq, ok: true, bimja_id: o.bimja_id, unique_id: `u-${u++}`, ...(o.op === "api" ? { value: o.steps.map((x) => x.call || x.get || x.new) } : {}) }));
      send({ type: "ack", batch: m.batch, results }); send({ type: "mirror", document: "Fake.rvt", elements: results.filter((r) => r.ok && r.bimja_id).map((r) => ({ unique_id: r.unique_id, bimja_id: r.bimja_id })) });
      const wall = m.ops.find((o) => o.category === "OST_Walls"); if (wall && !changed) { changed = true; send({ type: "change", changes: [{ bimja_id: wall.bimja_id, kind: "modified", start: [0, 0, 0], end: [7777, 0, 0] }] }); }
    });
  });
  wss.on("listening", () => resolve({ url: `ws://127.0.0.1:${wss.address().port}/${token}`, stop: () => new Promise((r) => wss.close(r)) }));
});
const nJs = await wire("node bridge", jsBridge);

// the add-in's real WebSocket server (C#), when built
const dll = "revit/BIMja.Bridge.Harness/bin/Release/net8.0/BIMja.Bridge.Harness.dll";
let cs = "skipped (build revit/BIMja.Bridge.Harness to include it)";
if (existsSync(dll)) {
  const csBridge = () => new Promise((resolve, reject) => {
    const p = spawn("dotnet", [dll], { stdio: ["ignore", "pipe", "ignore"] });
    p.on("error", reject); p.stdout.once("data", (d) => resolve({ url: String(d).trim().split("\n")[0], stop: async () => p.kill() }));
  });
  const n = await wire("C# WsServer", csBridge);
  // the real server refuses a wrong token and a foreign browser origin
  const { url, stop } = await csBridge();
  const tryOpen = (u, opts) => new Promise((r) => { const w = new WebSocket(u, opts); w.on("open", () => { w.close(); r(true); }); w.on("error", () => r(false)); });
  assert.equal(await tryOpen(url.replace(/\/[^/]+$/, "/wrongtokenwrongtoken")), false, "wrong token refused");
  assert.equal(await tryOpen(url, { origin: "https://evil.example" }), false, "foreign origin refused");
  assert.equal(await tryOpen(url, { origin: "http://localhost:5173" }), true, "BIMja origin accepted");
  await stop();
  cs = `${n} operations through the C# server, token and origin checks`;
}
console.log(`ok revit: ${nCombos} valid combinations, Revit API ${st0.members} members in ${st0.types} types (${creates.count}+ element-creating routes), house → ${ops.length} operations, family plans (flex, revolution, freeform), refusals, proposals, replay; wire: ${nJs} operations through a Node bridge; ${cs}`);
process.exit(0);
