// Status, live updates, feature requests and the usage log.
//   repository status from the public GitHub API (each part fails on its own, cached, hourly limit reported)
//   the live check: version.txt against this build
//   feature requests: checked, turned into a filled-in GitHub issue, remembered on the device
//   team server: who used it on which day, sign-ins, changes; requests saved with the person's name; admins only
import assert from "node:assert/strict";
import { ago, cachedRepoStatus, compareBuild, deployedVersion, fetchRepoStatus, parseVersion, REPO } from "../src/app/repo-status.js";
import { checkRequest, issueUrl, myRequests, rememberRequest, STAGES, titleOf } from "../src/app/feedback.js";
import { createServer } from "../server/app.mjs";

process.removeAllListeners("warning"); // node:sqlite prints an experimental warning

// ---------- this build against the deployed one
const sha = "73417cd3bb827b56f8d31c8119e26522032ca335";
assert.equal(compareBuild({ sha }, sha), "current"); assert.equal(compareBuild({ sha }, "73417cd"), "current", "short and long ids compare");
assert.equal(compareBuild({ sha }, "53de01c0000000000000000000000000000000ab"), "behind");
assert.equal(compareBuild({ sha: "" }, sha), "unknown", "a local build never asks for a reload"); assert.equal(compareBuild({ sha }, ""), "unknown");
assert.deepEqual(parseVersion(`version 1.2.0\nsha ${sha}\ntime 2026-12-21T08:00:00Z\n`), { version: "1.2.0", sha, time: "2026-12-21T08:00:00Z" });
assert.equal(parseVersion("<!doctype html><title>BIMja</title>").sha, "", "a page served in place of version.txt is not a version");
assert.equal(parseVersion("sha <script>alert(1)</script>").sha, "");
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => String(body) });
let asked = [];
const live = await deployedVersion({ base: "https://x.test/app/", now: () => 1000, fetch: async (u, o) => { asked.push([u, o]); return res(200, `version 1.3.0\nsha ${sha}\n`); } });
assert.equal(live.sha, sha); assert.match(asked[0][0], /^https:\/\/x\.test\/app\/version\.txt\?t=/); assert.equal(asked[0][1].cache, "no-store", "the live check always reaches the network");
assert.equal(await deployedVersion({ fetch: async () => res(404, "") }), null); assert.equal(await deployedVersion({ fetch: async () => { throw new Error("offline"); } }), null);

// ---------- repository status
const gh = (over = {}) => async (url, opts) => {
  asked.push(url); assert.equal(opts.credentials, "omit", "no cookie or token goes to GitHub"); assert.equal(opts.headers.authorization, undefined);
  const path = url.replace(`https://api.github.com/repos/${REPO}`, "");
  for (const [k, v] of Object.entries(over)) if (path.startsWith(k)) return v;
  if (path.startsWith("/commits")) return res(200, [{ sha, html_url: `https://github.com/${REPO}/commit/${sha}`, commit: { message: "Plans: door hinge side\n\nlong body", author: { name: "Angad", date: "2026-12-20T10:00:00Z" } } }, { sha: "b".repeat(40), html_url: "javascript:alert(1)", commit: { message: "Older", author: { name: "A", date: "2026-12-19T10:00:00Z" } } }]);
  if (path.startsWith("/releases/latest")) return res(404, {});
  if (path.startsWith("/actions/workflows/deploy.yml/runs")) return res(200, { workflow_runs: [{ status: "completed", conclusion: "success", head_sha: sha, updated_at: "2026-12-20T10:05:00Z", html_url: `https://github.com/${REPO}/actions/runs/1` }] });
  if (path.startsWith("/pulls")) return res(200, [{ number: 44, title: "Status panel", html_url: `https://github.com/${REPO}/pull/44`, draft: true, user: { login: "x" }, updated_at: "2026-12-21T08:00:00Z" }]);
  if (path.startsWith("/issues")) return res(200, [{ number: 7, title: "IFC4.3 alignment export", html_url: `https://github.com/${REPO}/issues/7`, comments: 1, reactions: { "+1": 2 }, created_at: "2026-12-01T00:00:00Z" }, { number: 9, title: "Curtain wall types", html_url: `https://github.com/${REPO}/issues/9`, comments: 0, reactions: { "+1": 5 }, created_at: "2026-12-02T00:00:00Z" }, { number: 44, title: "a pull request", pull_request: {}, html_url: "" }]);
  if (path === "") return res(200, { open_issues_count: 4, stargazers_count: 3, html_url: `https://github.com/${REPO}` });
  return res(500, {});
};
asked = [];
const st = await fetchRepoStatus({ fetch: gh(), now: () => Date.parse("2026-12-21T08:22:00Z") });
assert.equal(asked.length, 6); assert.equal(st.head.short, "73417cd"); assert.equal(st.head.message, "Plans: door hinge side", "first line of the message only");
assert.equal(st.commits[1].url, "", "only github.com links reach the page");
assert.equal(st.release, null, "no release yet is not an error"); assert.deepEqual(st.errors, {});
assert.equal(st.deploy.state, "success"); assert.equal(st.pulls.length, 1); assert.equal(st.openIssues, 3, "open issues exclude pull requests");
assert.deepEqual(st.requests.map((r) => r.number), [9, 7], "requests: most votes first, pull requests left out");
const lim = await fetchRepoStatus({ fetch: gh({ "/commits": res(403, {}), "/pulls": res(500, {}) }) });
assert.equal(lim.limited, true); assert.equal(lim.head, null); assert.match(lim.errors.commits, /hourly limit/); assert.match(lim.errors.pulls, /500/); assert.equal(lim.deploy.state, "success", "one part failing leaves the others");
assert.equal(lim.openIssues, null);
const down = await fetchRepoStatus({ fetch: async () => { throw new Error("offline"); } }); assert.equal(down.head, null); assert.equal(Object.keys(down.errors).length, 6);
// cache: one read serves ten minutes; a failed read keeps the last good answer
const mem = new Map(); const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }; let t = Date.parse("2026-12-21T08:00:00Z");
asked = []; const c1 = await cachedRepoStatus({ store, fetch: gh(), now: () => t }); assert.equal(c1.cached, undefined); assert.equal(asked.length, 6);
t += 9 * 60e3; const c2 = await cachedRepoStatus({ store, fetch: gh(), now: () => t }); assert.equal(c2.cached, true); assert.equal(asked.length, 6, "no second read inside ten minutes");
t += 2 * 60e3; const c3 = await cachedRepoStatus({ store, fetch: gh({ "": res(403, {}) }), now: () => t }); assert.equal(c3.stale, true); assert.equal(c3.limited, true); assert.equal(c3.head.short, "73417cd");
const c4 = await cachedRepoStatus({ store, fetch: gh(), now: () => t }); assert.equal(c4.cached, undefined, "a failed read is not cached");
assert.equal(ago("2026-12-21T08:00:00Z", Date.parse("2026-12-21T08:03:10Z")), "3 minutes ago"); assert.equal(ago("2026-12-19T08:00:00Z", Date.parse("2026-12-21T09:00:00Z")), "2 days ago"); assert.equal(ago("x"), "");
console.log("ok status: build compared with the deployed one, repository status part by part, cache, hourly limit");

// ---------- feature requests
assert.equal(checkRequest({ task: "short", idea: "something that helps" }).ok, false); assert.equal(checkRequest({ task: "Issue a plant room drawing", idea: "" }).ok, false);
const good = checkRequest({ task: "  Issue a coordinated plant room drawing at RIBA Stage 4 ", stage: "Document", idea: "A sheet set for plant rooms with tagged equipment & clearances", today: "By hand", extra: "dropped" });
assert.deepEqual(good, { ok: true, request: { task: "Issue a coordinated plant room drawing at RIBA Stage 4", stage: "Document", idea: "A sheet set for plant rooms with tagged equipment & clearances", today: "By hand" } });
assert.equal(checkRequest({ task: "Issue a plant room drawing", stage: "Nonsense", idea: "something that helps" }).request.stage, "Other");
assert.equal(checkRequest({ task: "x".repeat(900), idea: "y".repeat(9000) }).request.idea.length, 2000);
const url = new URL(issueUrl(good.request));
assert.equal(url.origin + url.pathname, `https://github.com/${REPO}/issues/new`); assert.equal(url.searchParams.get("template"), "feature_request.yml");
for (const k of ["task", "stage", "idea", "today"]) assert.equal(url.searchParams.get(k), good.request[k], `${k} fills the form field of the same id`);
assert.equal(url.searchParams.get("title"), titleOf(good.request));
{ // the form's field ids and stages are the ones this module fills
  const { readFileSync } = await import("node:fs"); const yml = readFileSync(new URL("../.github/ISSUE_TEMPLATE/feature_request.yml", import.meta.url), "utf8");
  assert.deepEqual([...yml.matchAll(/^\s+id: (\w+)$/gm)].map((m) => m[1]), ["task", "stage", "idea", "today"]);
  assert.deepEqual(/options: \[(.*)\]/.exec(yml)[1].split(",").map((s) => s.trim()), STAGES);
  const usage = readFileSync(new URL("../src/app/usage.js", import.meta.url), "utf8"); for (const s of STAGES) assert.ok(usage.includes(`"${s}"`), `usage stats know the stage ${s}`);
}
assert.ok(issueUrl({ ...good.request, idea: "long words ".repeat(180) }).length <= 6000, "very long requests still open");
assert.equal(titleOf({ task: "a".repeat(200) }).length, 72);
mem.clear(); assert.deepEqual(myRequests(store), []); rememberRequest(store, good.request, { saved: false }); rememberRequest(store, { ...good.request, task: "Second request here" }, { saved: true });
assert.deepEqual(myRequests(store).map((r) => [r.task, r.saved]), [["Second request here", true], [good.request.task, false]]);
mem.set("bimja.requests", "{broken"); assert.deepEqual(myRequests(store), []);
console.log("ok feature requests: checked, filled-in GitHub issue, remembered on the device");

// ---------- team server: usage log and requests with names
const server = await createServer({ db: ":memory:" }); await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`; const S = server.store;
S.createUser({ email: "admin@example.com", name: "Admin", password: "admin-pass-123", admin: true });
S.createUser({ email: "eng@example.com", name: "Engineer", password: "eng-pass-12345" }); S.createUser({ email: "idle@example.com", name: "Idle", password: "idle-pass-12345" });
const call = async (method, path, { token, body } = {}) => { const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), "x-bimja-client": "cli" }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
const login = async (email, password) => (await call("POST", "/api/login", { body: { email, password } })).body.token;
const A = await login("admin@example.com", "admin-pass-123"); const Eg = await login("eng@example.com", "eng-pass-12345"); await login("eng@example.com", "eng-pass-12345");
assert.equal((await call("POST", "/api/login", { body: { email: "idle@example.com", password: "wrong-password-1" } })).status, 401);
assert.equal((await call("GET", "/api/admin/usage")).status, 401); assert.equal((await call("GET", "/api/admin/usage", { token: Eg })).status, 403, "the usage log is for admins");
const proj = (await call("POST", "/api/projects", { token: Eg, body: { name: "Tower" } })).body.project;
for (let i = 0; i < 3; i++) await call("GET", "/api/projects", { token: Eg });
const cmd = await call("POST", `/api/projects/${proj.id}/commands`, { token: Eg, body: { name: "level", args: { name: "L1", elevation: 0 } } });
const u = (await call("GET", "/api/admin/usage?days=7", { token: A })).body;
assert.equal(u.days, 7); const row = (e) => u.people.find((p) => p.email === e);
assert.equal(row("eng@example.com").sign_ins, 2); assert.equal(row("eng@example.com").active_days, 1); assert.ok(row("eng@example.com").last_seen); assert.equal(row("eng@example.com").projects, 1);
if (cmd.body.ok) { assert.equal(row("eng@example.com").changes, 1, "changes come from the audit log"); assert.equal(u.commands[0].name, "level"); }
assert.equal(row("idle@example.com").last_seen, null, "a failed sign-in is not usage"); assert.equal(row("idle@example.com").sign_ins, 0);
assert.equal(u.people[u.people.length - 1].email, "idle@example.com", "people never seen come last");
assert.equal(u.daily.length, 1); assert.equal(u.daily[0].people, 2); assert.ok(!JSON.stringify(u).includes("scrypt"), "no password hashes in the usage log");
const today = new Date().toISOString().slice(0, 10); assert.equal(S.db.prepare("SELECT hits FROM activity WHERE day=? AND user_id=?").get(today, row("eng@example.com").id).hits, 2, "written at each sign-in, then at most once a minute per person, however many requests");
S.touch(row("eng@example.com").id, "2026-01-05T09:00:00.000Z"); S.touch(row("eng@example.com").id, "2026-01-05T17:00:00.000Z");
assert.deepEqual({ ...S.db.prepare("SELECT first_at,last_at,hits FROM activity WHERE day='2026-01-05'").get() }, { first_at: "2026-01-05T09:00:00.000Z", last_at: "2026-01-05T17:00:00.000Z", hits: 2 });
// requests
assert.equal((await call("POST", "/api/feedback", { body: good.request })).status, 401, "requests on a team server carry a name");
assert.equal((await call("POST", "/api/feedback", { token: Eg, body: { task: "x", idea: "y" } })).status, 400);
const fb = (await call("POST", "/api/feedback", { token: Eg, body: { ...good.request, status: "done", user_id: "someone-else" } })).body.request;
assert.equal(fb.status, "new"); assert.equal(fb.email, "eng@example.com"); assert.equal(fb.task, good.request.task);
await call("POST", "/api/feedback", { token: A, body: { ...good.request, task: "Admin's own request" } });
const mineOnly = (await call("GET", "/api/feedback", { token: Eg })).body; assert.equal(mineOnly.all, false); assert.deepEqual(mineOnly.requests.map((r) => r.email), ["eng@example.com"], "people see their own requests");
const all = (await call("GET", "/api/feedback", { token: A })).body; assert.equal(all.all, true); assert.equal(all.requests.length, 2);
assert.equal((await call("PATCH", `/api/feedback/${fb.id}`, { token: Eg, body: { status: "done" } })).status, 403);
assert.equal((await call("PATCH", `/api/feedback/${fb.id}`, { token: A, body: { status: "shipped" } })).status, 400);
assert.equal((await call("PATCH", `/api/feedback/${fb.id}`, { token: A, body: { issue_url: "https://evil.example/x" } })).status, 400);
assert.equal((await call("PATCH", "/api/feedback/f_nope", { token: A, body: { status: "done" } })).status, 404);
const done = (await call("PATCH", `/api/feedback/${fb.id}`, { token: A, body: { status: "planned", issue_url: `https://github.com/${REPO}/issues/12` } })).body.request;
assert.equal(done.status, "planned"); assert.equal(done.issue_url, `https://github.com/${REPO}/issues/12`);
assert.equal((await call("GET", "/api/admin/usage", { token: A })).body.people.find((p) => p.email === "eng@example.com").requests, 1);
for (let i = 0; i < 19; i++) S.addFeedback(row("eng@example.com").id, good.request);
assert.equal((await call("POST", "/api/feedback", { token: Eg, body: good.request })).status, 429, "twenty requests an hour per person");
await new Promise((r) => server.close(r));
console.log("ok usage log: sign-ins, days active and changes per person for admins; requests saved with the person's name");
