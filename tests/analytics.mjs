// Analytics export: star schema tables with keys, CSV quoting, full and delta exports (insert, update, delete with
// tombstones), README relationships, audit log.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { toCsv } from "../src/analytics/export.js";

const run = (b, n, a = {}) => b.execute({ name: n, args: a, actor: "human" });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
assert.equal(toCsv(["a", "b"], [{ a: 'say "hi"', b: "x,y" }]), 'a,b\r\n"say ""hi""","x,y"\r\n');
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
ok(run(b, "auto_sequence", { start: "2026-01-05" })); ok(run(b, "cost", { sample: true })); ok(run(b, "budget", { from_estimate: true })); ok(run(b, "schedule_baseline", {}));
const sc = ok(run(b, "analytics_schema")); const tab = (n) => sc.tables.find((t) => t.table === n);
assert.equal(tab("fact_activity").rows, 5); assert.deepEqual(tab("bridge_activity_element").key, ["activity_id", "element_id"]); assert.ok(tab("fact_cost_line").rows > 0);
assert.equal(run(b, "analytics_export", { mode: "delta" }).refusals[0].code, "bad_arg", "delta needs a previous export");
const unzip = async (b64) => { const { inflateRawSync } = await import("node:zlib"); const buf = Buffer.from(b64, "base64"); const out = {}; let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) { const m = buf.readUInt16LE(i + 8), cs = buf.readUInt32LE(i + 18), nl = buf.readUInt16LE(i + 26), xl = buf.readUInt16LE(i + 28); const name = buf.toString("utf8", i + 30, i + 30 + nl); const d = buf.subarray(i + 30 + nl + xl, i + 30 + nl + xl + cs); out[name] = (m === 8 ? inflateRawSync(d) : d).toString("utf8"); i += 30 + nl + xl + cs; } return out; };
const full = ok(run(b, "analytics_export", {})); const F = await unzip(full.base64);
{ // review fix: authored elements carry their level id (records expose the storey name), so dim_element joins dim_level
  const { buildTables } = await import("../src/analytics/export.js"); const T = buildTables(b); const lv = new Set(T.dim_level.rows.map((r) => r.level_id));
  const walls = T.dim_element.rows.filter((r) => r.ifc_class === "IfcWall"); assert.ok(walls.length && walls.every((r) => lv.has(r.level_id)), "every wall has a level that exists in dim_level"); }
assert.ok(F["README.md"].includes("fact_activity.wbs_id → dim_wbs.wbs_id")); assert.equal(F["fact_activity.csv"].trim().split("\r\n").length, 6, "header + 5 activities");
assert.ok(F["fact_activity.csv"].split("\r\n")[0].startsWith("activity_id,code,name,wbs_id,start,finish,baseline_start"));
// progress one activity, raise and then void a site record, export the changes
const A = Object.keys(b.extra.time.activities);
ok(run(b, "progress", { data_date: "2026-01-20", updates: [{ activity: A[0], percent: 60, actual_cost: 1000 }] }));
const r1 = ok(run(b, "field_record", { type: "rfi", title: "Lintel over the kitchen door", by: "Site engineer" }));
const d1 = ok(run(b, "analytics_export", { mode: "delta" })); const D1 = await unzip(d1.base64);
assert.deepEqual(d1.counts.fact_activity, { insert: 0, update: 1, delete: 0 }); assert.deepEqual(d1.counts.fact_site_record, { insert: 1, update: 0, delete: 0 }); assert.equal(d1.counts.dim_element.update, 0);
assert.ok(D1["fact_activity.csv"].split("\r\n")[1].startsWith(`update,${A[0]},`)); assert.equal(d1.counts.fact_progress_period.insert, 1);
delete b.extra.field.records[r1.id]; // removed (e.g. a draft deleted): the next delta carries a tombstone
const d2 = ok(run(b, "analytics_export", { mode: "delta" })); const D2 = await unzip(d2.base64);
assert.deepEqual(d2.counts.fact_site_record, { insert: 0, update: 0, delete: 1 }); assert.ok(D2["fact_site_record.csv"].includes(`delete,${r1.id},`));
const log = ok(run(b, "analytics_log")).exports; assert.deepEqual(log.map((e) => e.mode), ["full", "delta", "delta"]); assert.ok(log.every((e) => e.sha && e.at));
console.log(`ok analytics: ${sc.tables.length} tables, full + delta (update, insert, tombstone delete), README relationships, ${log.length} exports logged`);
