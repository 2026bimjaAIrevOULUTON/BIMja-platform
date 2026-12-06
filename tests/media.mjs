// Photos on site records (metadata in the project, bytes on the device by hash) and QR deep links (generate,
// resolve to open records and sheets, superseded sheet prints).
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";

await (await import("../src/author/kernel.js")).loadKernel();
const run = (b, n, a = {}) => b.execute({ name: n, args: a, actor: "human" });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const no = (r, code) => { assert.ok(!r.ok); assert.equal(r.refusals[0].code, code, r.refusals[0].message); };
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
const jpeg = "/9j/" + "A".repeat(400);
const rec = ok(run(b, "field_record", { type: "ncr", title: "Bed joints over 15 mm, east wall", by: "Engineer" }));
const ph = ok(run(b, "photo", { action: "attach", record: rec.id, data: jpeg, caption: "East wall", gps: { lat: 25.2, lon: 55.27, acc_m: 6 }, pin: { model: [5000, 0, 1200] }, by: "Engineer" }));
assert.equal(ph.mime, "image/jpeg"); assert.ok(ph.hash && ph.id.startsWith("PH-")); assert.deepEqual(b.extra.field.records[rec.id].photos, [ph.id]);
assert.ok(!JSON.stringify(b.extra).includes("AAAAAAAAAAAAAAAAAAAA"), "image bytes are not stored in the project");
assert.equal(ok(run(b, "photo", { action: "get", id: ph.id })).data, jpeg, "bytes on this device");
no(run(b, "photo", { action: "attach", record: rec.id, data: "GIF89a" + "A".repeat(200) }), "bad_arg");
no(run(b, "photo", { action: "attach", record: "nope", data: jpeg }), "no_such_element");
// review fix: the bytes are not kept in the command log (or a saved project); the log keeps the hash, and replay attaches by hash
const logged = b.log.find((e) => e.name === "photo"); assert.equal(logged.args.data, undefined); assert.equal(logged.args.hash, ph.hash);
assert.ok(!JSON.stringify(ok(run(b, "save"))).includes(jpeg.slice(40, 140)), "no image bytes in the saved project");
{ const rb = Bus.replay(b.log, () => installCore(new Bus())); assert.equal(Object.values(rb.extra.media.photos)[0].hash, ph.hash, "replay re-attaches by hash"); }
// save / load elsewhere: metadata travels, bytes do not
const saved = ok(run(b, "save")); const b2 = installCore(new Bus()); ok(run(b2, "load_project", { project: saved }));
const g2 = ok(run(b2, "photo", { action: "get", id: ph.id })); assert.equal(g2.data, null); assert.match(g2.note, /device/);
// QR: a room, with an open record pinned to its element, on the plan
ok(run(b, "sheets_auto")); const room = b.model.elements.find((e) => e.kind === "room"); const wall = b.model.elements.find((e) => e.kind === "wall");
ok(run(b, "field_record", { id: rec.id, elements: [wall.id], by: "Engineer" }));
const q = ok(run(b, "qr", { action: "generate", target: { room: room.id } })); assert.match(q.url, /#qr=/); assert.match(q.svg, /^<svg/);
assert.equal(ok(run(b, "qr", { action: "generate", target: { room: room.id } })).code, q.code, "same target, same code");
const rr = ok(run(b, "qr", { action: "resolve", code: q.url })); assert.equal(rr.kind, "room"); assert.equal(rr.name, room.name); assert.ok(rr.sheets.some((h) => /plan/i.test(h.view)), "room found on the plan");
const qe = ok(run(b, "qr", { action: "generate", target: { element: wall.id } })); assert.ok(ok(run(b, "qr", { action: "resolve", code: qe.code })).open_records.some((x) => x.id === rec.id), "open NCR on the wall");
// a printed sheet QR goes stale when the sheet is re-issued
const plan = b.extra.docs.sheets.find((s) => s.kind === "plan").id; ok(run(b, "publish", { status: "S2", sheets: [plan], date: "2026-03-01" }));
const qs = ok(run(b, "qr", { action: "generate", target: { sheet: plan } })); assert.equal(ok(run(b, "qr", { action: "resolve", code: qs.code })).superseded, false);
ok(run(b, "publish", { status: "S2", sheets: [plan], date: "2026-03-15" })); const st = ok(run(b, "qr", { action: "resolve", code: qs.code }));
assert.equal(st.superseded, true); assert.match(st.warning, /current revision/);
// review fix: printing the new revision gets a new code; the old print still resolves as superseded
const qs2 = ok(run(b, "qr", { action: "generate", target: { sheet: plan } })); assert.notEqual(qs2.code, qs.code);
assert.equal(ok(run(b, "qr", { action: "resolve", code: qs2.code })).superseded, false); assert.equal(ok(run(b, "qr", { action: "resolve", code: qs.code })).superseded, true, "the P01 print stays superseded");
no(run(b, "qr", { action: "resolve", code: "XX-Z9999" }), "no_such_element"); no(run(b, "qr", { action: "generate", target: { room: wall.id } }), "no_such_element");
console.log(`ok media: photo metadata in the project and bytes on the device, QR for room/element/sheet resolves to open records and sheets, superseded print warns`);
{ // reading photos or resolving a code changes nothing: no revision, no log entry, no agent proposal
  const r0 = b.rev, l0 = b.log.length; ok(run(b, "photo", { action: "list" })); ok(run(b, "qr", { action: "resolve", code: qs.code }));
  const ag = b.execute({ name: "photo", args: { action: "list" }, actor: "agent:x" }); assert.ok(ag.ok && !ag.proposal && ag.data.photos);
  assert.equal(b.rev, r0); assert.equal(b.log.length, l0);
  console.log("ok media: read actions leave the revision and log alone");
}
