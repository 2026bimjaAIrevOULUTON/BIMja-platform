// Usage stats: off without a key, under Do Not Track / Global Privacy Control, when opted out or embedded; one event per
// command and actor kind per visit; only the file extension leaves the browser; query strings are stripped from URLs.
import assert from "node:assert/strict";
import { usageAllowed, featureTracker, fileKind, trackFiles, usageEvent, usageSender, visitorId, uuid7, deviceOf, OPT_OUT_KEY } from "../src/app/usage.js";

const store = (v) => ({ getItem: (k) => (k === OPT_OUT_KEY ? v : null) });
assert.equal(usageAllowed({}), false, "no key: off (forks, local dev, tests)");
assert.equal(usageAllowed({ key: "phc_x" }), true);
assert.equal(usageAllowed({ key: "phc_x", nav: { doNotTrack: "1" } }), false, "Do Not Track");
assert.equal(usageAllowed({ key: "phc_x", nav: { globalPrivacyControl: true } }), false, "Global Privacy Control");
assert.equal(usageAllowed({ key: "phc_x", store: store("off") }), false, "opted out on privacy.html");
assert.equal(usageAllowed({ key: "phc_x", store: store(null) }), true);
assert.equal(usageAllowed({ key: "phc_x", embedded: true }), false, "embedded in another site");
assert.equal(usageAllowed({ key: "phc_x", store: { getItem() { throw new Error("blocked"); } } }), false, "blocked storage prevents tracking");

const sent = []; const track = featureTracker((ev, p) => sent.push([ev, p]));
track({ name: "clash", actor: "human", args: { secret: "model data" } }, { ok: true });
track({ name: "clash", actor: "human" }, { ok: true });
track({ name: "clash", actor: "agent:console" }, { ok: true });
track({ name: "export_ifc", actor: "human" }, { ok: false });
track({ name: "cost" }, { ok: true });
assert.deepEqual(sent, [["feature_used", { command: "clash", actor: "human" }], ["feature_used", { command: "clash", actor: "agent" }], ["feature_used", { command: "cost", actor: "human" }]]);
assert.ok(!JSON.stringify(sent).includes("model data"), "command arguments never leave the browser");

assert.equal(fileKind("C:/jobs/Client X/tower.IFC"), "ifc"); assert.equal(fileKind("site plan.dwg"), "dwg"); assert.equal(fileKind("README"), "other");
assert.equal(fileKind("private.client"), "other");
track({ name: "private client" }, { ok: true });
assert.equal(sent.length, 3, "only registered commands are reported");

const win = new EventTarget(), doc = new EventTarget(), files = [];
trackFiles((name, props) => files.push([name, props]), win, doc);
Object.assign(doc, { type: "file", id: "file", files: [{ name: "private.ifc" }] });
doc.dispatchEvent(new Event("change"));
assert.deepEqual(files, [], "selecting an IFC is not yet a successful open");
const loaded = () => win.dispatchEvent(new CustomEvent("bimja:loaded", { detail: { file: "private.IFC", elements: 123 } }));
loaded(); // picker
loaded(); // drop
Object.assign(doc, { id: "private", files: [{ name: "private.dwg" }, { name: "private.dxf" }] });
doc.dispatchEvent(new Event("change"));
assert.deepEqual(files, [
  ["file_opened", { kind: "ifc" }], ["file_opened", { kind: "ifc" }],
  ["file_selected", { kind: "dwg" }], ["file_selected", { kind: "dxf" }]
]);

const url = "https://x.github.io/BIMja-platform/?model=https://private/a.ifc#private";
const sdk = {
  token: "phc_test", distinct_id: "random", $session_id: "session", $process_person_profile: false,
  $current_url: url, $referrer: "https://www.linkedin.com/private/?trk=1", $title: "private.ifc — BIMja",
  $initial_referrer: url, $session_entry_url: url, $pathname: "/private", utm_source: "private",
  $set_once: { $initial_current_url: url }, $set: { name: "private" }, $browser: "Chrome",
  $os: { detail: "private" }, input: "private", futureProperty: "private"
};
for (const [event, props] of [["$pageview", {}], ["$pageleave", {}], ...sent, ...files]) {
  const out = usageEvent({ event, properties: { ...sdk, ...props }, uuid: "id", timestamp: 42, $set: { name: "private" } });
  assert.equal(out.event, event);
  assert.equal(out.uuid, "id");
  assert.equal(out.timestamp, 42);
  assert.deepEqual(out.properties, {
    token: "phc_test", distinct_id: "random", $session_id: "session", $process_person_profile: false,
    $current_url: "https://x.github.io/BIMja-platform/", $host: "x.github.io", $pathname: "/BIMja-platform/",
    $referrer: "https://www.linkedin.com", $referring_domain: "www.linkedin.com", $browser: "Chrome", ...props
  });
}
assert.equal(usageEvent({ event: "$autocapture", properties: sdk }), null);
assert.equal(usageEvent({ event: "feature_used", properties: { command: "private" } }), null);
assert.deepEqual(usageEvent({ event: "$pageview", properties: { $referrer: "file:///private", $current_url: "invalid" } }).properties, {});
const asked = usageEvent({ event: "feature_requested", properties: { ...sdk, stage: "Document", task: "private", idea: "private" } });
assert.equal(asked.properties.stage, "Document"); assert.ok(!JSON.stringify(asked).includes("private"), "the text of a feature request never leaves the browser");
assert.equal(usageEvent({ event: "feature_requested", properties: { stage: "Client X" } }).properties.stage, "Other");
{ // sending: one request for many events, nothing private, nothing after opting out, and the earlier visitor id is kept
  const mem = (o = {}) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => { o[k] = v; }, removeItem: (k) => { delete o[k]; }, o });
  const old = mem({ ph_k_posthog: JSON.stringify({ distinct_id: "old-id", $sesid: 1 }) }); assert.equal(visitorId(old, "k"), "old-id"); assert.deepEqual(old.o, { "bimja.visitor": "old-id" });
  const s = mem({ ph_k_posthog: "broken" }), id = visitorId(s, "k"); assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); assert.equal(visitorId(s, "k"), id); assert.ok(uuid7(1) < uuid7(2));
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"; assert.equal(deviceOf({ userAgent: ua }).$browser, "Chrome"); assert.equal(deviceOf({ userAgent: ua }).$os, "Windows"); assert.equal(deviceOf({ userAgent: ua + " Edg/143.0" }).$browser, "Microsoft Edge");
  const out = []; let ok = true; const cap = usageSender({ key: "k", host: "https://h", store: s, allowed: () => ok, send: (u, b) => out.push([u, JSON.parse(b)]), win: { navigator: { userAgent: ua }, location: { href: url }, document: { referrer: "" } } });
  cap("$pageview"); cap("feature_used", { command: "clash", actor: "human", secret: "private" }); cap("made_up"); assert.equal(out.length, 0, "events wait"); cap.flush(); cap.flush();
  assert.equal(out.length, 1, "one request"); const [to, body] = out[0]; assert.equal(to, "https://h/batch/"); assert.equal(body.api_key, "k"); assert.deepEqual(body.batch.map((e) => e.event), ["$pageview", "feature_used"]);
  assert.ok(body.batch.every((e) => e.properties.distinct_id === id && e.properties.$process_person_profile === false)); assert.ok(!JSON.stringify(body).includes("private"));
  cap("$pageview"); ok = false; cap.flush(); cap("$pageview"); cap.flush(); assert.equal(out.length, 1, "nothing after opting out"); }
console.log("ok usage: privacy controls, command deduplication, file loads, restricted PostHog payloads");
