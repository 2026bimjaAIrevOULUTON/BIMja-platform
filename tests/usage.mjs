// Usage stats: off without a key, under Do Not Track / Global Privacy Control, when opted out or embedded; one event per
// command and actor kind per visit; only the file extension leaves the browser; query strings are stripped from URLs.
import assert from "node:assert/strict";
import { usageAllowed, featureTracker, fileKind, trackFiles, usageEvent, OPT_OUT_KEY } from "../src/app/usage.js";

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
console.log("ok usage: privacy controls, command deduplication, file loads, restricted PostHog payloads");
