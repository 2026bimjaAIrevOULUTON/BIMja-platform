// Usage stats: off without a key, under Do Not Track / Global Privacy Control, when opted out or embedded; one event per
// command and actor kind per visit; only the file extension leaves the browser; query strings are stripped from URLs.
import assert from "node:assert/strict";
import { usageAllowed, featureTracker, fileKind, stripUrls, OPT_OUT_KEY } from "../src/app/usage.js";

const store = (v) => ({ getItem: (k) => (k === OPT_OUT_KEY ? v : null) });
assert.equal(usageAllowed({}), false, "no key: off (forks, local dev, tests)");
assert.equal(usageAllowed({ key: "phc_x" }), true);
assert.equal(usageAllowed({ key: "phc_x", nav: { doNotTrack: "1" } }), false, "Do Not Track");
assert.equal(usageAllowed({ key: "phc_x", nav: { globalPrivacyControl: true } }), false, "Global Privacy Control");
assert.equal(usageAllowed({ key: "phc_x", store: store("off") }), false, "opted out on privacy.html");
assert.equal(usageAllowed({ key: "phc_x", store: store(null) }), true);
assert.equal(usageAllowed({ key: "phc_x", embedded: true }), false, "embedded in another site");
assert.equal(usageAllowed({ key: "phc_x", store: { getItem() { throw new Error("blocked"); } } }), true, "blocked storage does not break the app");

const sent = []; const track = featureTracker((ev, p) => sent.push([ev, p]));
track({ name: "clash", actor: "human", args: { secret: "model data" } }, { ok: true });
track({ name: "clash", actor: "human" }, { ok: true });
track({ name: "clash", actor: "agent:console" }, { ok: true });
track({ name: "export_ifc", actor: "human" }, { ok: false });
track({ name: "cost" }, { ok: true });
assert.deepEqual(sent, [["feature_used", { command: "clash", actor: "human" }], ["feature_used", { command: "clash", actor: "agent" }], ["feature_used", { command: "cost", actor: "human" }]]);
assert.ok(!JSON.stringify(sent).includes("model data"), "command arguments never leave the browser");

assert.equal(fileKind("C:/jobs/Client X/tower.IFC"), "ifc"); assert.equal(fileKind("site plan.dwg"), "dwg"); assert.equal(fileKind("README"), "other");
const ev = stripUrls({ properties: { $current_url: "https://x.github.io/BIMja-platform/?model=https://secret/a.ifc#v", $referrer: "https://www.linkedin.com/feed/?trk=1", n: 1 } });
assert.equal(ev.properties.$current_url, "https://x.github.io/BIMja-platform/"); assert.equal(ev.properties.$referrer, "https://www.linkedin.com/feed/"); assert.equal(ev.properties.n, 1);
console.log("ok usage: off without key / DNT / GPC / opt-out / embed; one event per command and actor; extension only; URLs stripped");
