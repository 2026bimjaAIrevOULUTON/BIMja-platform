// Team server end to end over HTTP: accounts and sessions, project roles (row-level access), server-authoritative
// commands with the audit log, live events, the undo rule, read-only Power BI keys, photo blobs, persistence across a
// restart, and the cross-site and rate-limit guards.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, roleFor } from "../server/app.mjs";

process.removeAllListeners("warning"); // node:sqlite prints an experimental warning
const dir = mkdtempSync(join(tmpdir(), "bimja-srv-")); const db = join(dir, "t.db");
let server = await createServer({ db }); await new Promise((r) => server.listen(0, r));
let base = `http://127.0.0.1:${server.address().port}`;
const S = server.store;
const admin = S.createUser({ email: "admin@example.com", name: "Admin", password: "admin-pass-123", admin: true });

const call = async (method, path, { token, body, headers = {} } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = r.headers.get("content-type") || ""; return { status: r.status, body: ct.includes("json") ? await r.json() : await r.text(), headers: r.headers };
};
const login = async (email, password) => { const r = await call("POST", "/api/login", { body: { email, password }, headers: { "x-bimja-client": "cli" } }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.token; };

// ---------- accounts
assert.equal((await call("GET", "/api/me")).status, 401);
assert.equal((await call("POST", "/api/login", { body: { email: "admin@example.com", password: "wrong-password" } })).status, 401);
const A = await login("admin@example.com", "admin-pass-123");
const cookieLogin = await call("POST", "/api/login", { body: { email: "admin@example.com", password: "admin-pass-123" } });
assert.match(cookieLogin.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/); assert.equal(cookieLogin.body.token, undefined, "browsers get a cookie, not a token");
assert.equal((await call("POST", "/api/users", { token: A, body: { email: "short@example.com", password: "short" } })).status, 400);
for (const [email, name] of [["eng@example.com", "Engineer"], ["site@example.com", "Site"], ["client@example.com", "Client"], ["outsider@example.com", "Outsider"]])
  assert.equal((await call("POST", "/api/users", { token: A, body: { email, name, password: `${name.toLowerCase()}-pass-123` } })).status, 200);
assert.equal((await call("POST", "/api/users", { body: { email: "self@example.com", password: "self-pass-1234" } })).status, 403, "no open sign-up by default");
const ENG = await login("eng@example.com", "engineer-pass-123"), SITE = await login("site@example.com", "site-pass-123"), CLI = await login("client@example.com", "client-pass-123"), OUT = await login("outsider@example.com", "outsider-pass-123");
assert.equal((await call("GET", "/api/users", { token: ENG })).status, 403);

// ---------- projects and roles
const P = (await call("POST", "/api/projects", { token: A, body: { name: "Tower A" } })).body.project; assert.ok(P.id);
assert.equal((await call("GET", `/api/projects/${P.id}`, { token: OUT })).status, 404, "non-members cannot even see the project");
assert.equal((await call("GET", "/api/projects", { token: OUT })).body.projects.length, 0);
for (const [email, role] of [["eng@example.com", "editor"], ["site@example.com", "field"], ["client@example.com", "viewer"]]) assert.equal((await call("POST", `/api/projects/${P.id}/members`, { token: A, body: { email, role } })).status, 200);
assert.equal((await call("POST", `/api/projects/${P.id}/members`, { token: ENG, body: { email: "outsider@example.com", role: "viewer" } })).status, 403, "editors do not manage members");
assert.equal((await call("POST", `/api/projects/${P.id}/members`, { token: A, body: { email: "admin@example.com", role: "viewer" } })).status, 409, "the last owner stays");
assert.equal((await call("GET", "/api/projects", { token: CLI })).body.projects[0].role, "viewer");

// ---------- live events: subscribe as the client before changes
const events = []; const ac = new AbortController();
const evs = fetch(`${base}/api/projects/${P.id}/events`, { headers: { authorization: `Bearer ${CLI}` }, signal: ac.signal }).then(async (r) => { const rd = r.body.getReader(); let buf = "";
  for (;;) { const { value, done } = await rd.read().catch(() => ({ done: true })); if (done) break; buf += new TextDecoder().decode(value); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6))); } } });
await new Promise((r) => setTimeout(r, 100));

// ---------- commands run on the server, attributed to the person
const cmd = (token, name, args = {}, extra = {}) => call("POST", `/api/projects/${P.id}/commands`, { token, body: { name, args, ...extra }, headers: extra.headers || {} });
let r = await cmd(ENG, "walls", { points: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], closed: true }); assert.equal(r.status, 200); assert.ok(r.body.ok); assert.equal(r.body.rev, 1);
r = await cmd(CLI, "walls", { points: [[0, 0], [1000, 0]] }); assert.equal(r.status, 403); assert.match(r.body.error, /editor role \(you are viewer\)/);
r = await cmd(CLI, "describe"); assert.equal(r.status, 200); assert.ok(r.body.ok, "viewers read");
r = await cmd(SITE, "door", { at: [3000, 0] }); assert.equal(r.status, 403, "field users do not change the model");
r = await cmd(SITE, "field_record", { type: "rfi", title: "Door head height at grid A", by: "Site" }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.ok);
r = await cmd(SITE, "script", { commands: [{ name: "field_record", args: { type: "ncr", title: "Honeycombing", by: "Site" } }, { name: "wall", args: { start: [0, 0], end: [1, 0] } }] }); assert.equal(r.status, 403, "a script needs the highest role of its steps");
r = await cmd(ENG, "walls", { points: [[0, 0], [1000, 0]] }, { rev: 0 }); assert.equal(r.body.ok, false); assert.equal(r.body.refusals[0].code, "stale_rev");
assert.equal(roleFor("progress"), "field"); assert.equal(roleFor("load_project"), "manager"); assert.equal(roleFor("cpm"), "viewer");
// undo: only your own last change (managers and owners may undo anyone's)
r = await cmd(ENG, "undo"); assert.equal(r.status, 409); assert.match(r.body.error, /user:site@example.com/);
r = await cmd(SITE, "undo"); assert.equal(r.status, 403, "undo needs the editor role");
r = await cmd(A, "undo"); assert.equal(r.status, 200); assert.ok(r.body.ok); // removes the site RFI
r = await cmd(SITE, "field_record", { type: "rfi", title: "Door head height at grid A", by: "Site" }); assert.ok(r.body.ok);
// agents through the server propose; people apply
r = await cmd(ENG, "level", { name: "Level 3", elevation: 6000 }, { headers: { "x-bimja-agent": "architect" } }); assert.ok(r.body.proposal, JSON.stringify(r.body));
const before = (await call("GET", `/api/projects/${P.id}`, { token: ENG })).body.project.rev;
r = await cmd(ENG, "apply_proposal", { id: r.body.proposal }); assert.ok(r.body.ok); assert.equal((await call("GET", `/api/projects/${P.id}`, { token: ENG })).body.project.rev, before + 1);

// ---------- audit log
const audit = (await call("GET", `/api/projects/${P.id}/audit`, { token: CLI })).body.entries;
assert.deepEqual(audit.map((e) => e.name), ["walls", "field_record", "undo", "field_record", "level"]); assert.equal(audit[2].actor, "user:admin@example.com");
assert.equal(audit[0].actor, "user:eng@example.com"); assert.equal(audit[1].actor, "user:site@example.com"); assert.equal(audit[4].actor, "agent:architect");
for (let i = 0; i < 60 && !events.some((e) => e.type === "proposal"); i++) await new Promise((r) => setTimeout(r, 50)); ac.abort(); await evs.catch(() => {});
assert.equal(events[0].type, "hello"); assert.ok(events.some((e) => e.type === "command" && e.entry.name === "walls" && e.by === "eng@example.com")); assert.ok(events.some((e) => e.type === "proposal"));

// ---------- Power BI: read-only key per project
assert.equal((await call("POST", `/api/projects/${P.id}/keys`, { token: ENG, body: { label: "BI" } })).status, 403);
const key = (await call("POST", `/api/projects/${P.id}/keys`, { token: A, body: { label: "Power BI" } })).body.key; assert.match(key, /^bjk_/);
const tables = (await call("GET", `/api/projects/${P.id}/analytics`, { token: key })).body.tables; assert.ok(tables.find((t) => t.name === "fact_site_record").rows >= 1);
const csv = await call("GET", `/api/projects/${P.id}/analytics/fact_site_record.csv`, { token: key }); assert.equal(csv.status, 200); assert.match(csv.headers.get("content-type"), /text\/csv/); assert.match(csv.body, /Door head height/);
assert.equal((await call("POST", `/api/projects/${P.id}/commands`, { token: key, body: { name: "describe" } })).status, 401, "a key cannot run commands");
const P2 = (await call("POST", "/api/projects", { token: ENG, body: { name: "Other" } })).body.project;
assert.equal((await call("GET", `/api/projects/${P2.id}/analytics`, { token: key })).status, 403, "a key reads only its own project");

// ---------- photos
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
r = await fetch(`${base}/api/projects/${P.id}/blobs/abcdef0123456789`, { method: "PUT", headers: { authorization: `Bearer ${SITE}`, "content-type": "image/png" }, body: png }); assert.equal(r.status, 200);
r = await fetch(`${base}/api/projects/${P.id}/blobs/abcdef0123456789`, { headers: { authorization: `Bearer ${CLI}` } }); assert.equal(r.status, 200); assert.equal(r.headers.get("cache-control"), "no-store"); assert.match(r.headers.get("content-security-policy"), /sandbox/); assert.equal(r.headers.get("content-disposition"), "attachment"); assert.equal(Buffer.from(await r.arrayBuffer()).length, png.length);
assert.equal((await fetch(`${base}/api/projects/${P.id}/blobs/abcdef0123456789`, { headers: { authorization: `Bearer ${OUT}` } })).status, 404);

// Proposal approval must retain the underlying command's authorization.
const replacement = (await call("GET", `/api/projects/${P.id}`, {token:A})).body.snapshot;
const elevated = await cmd(A, "load_project", {project:replacement}, {headers:{"x-bimja-agent":"manager"}});
assert.ok(elevated.body.proposal, JSON.stringify(elevated.body));
{
  assert.equal((await cmd(ENG, "apply_proposal", {id:elevated.body.proposal})).status,403);
}

// ---------- guards
assert.equal((await call("POST", `/api/projects/${P.id}/commands`, { token: ENG, body: { name: "describe" }, headers: { origin: "https://evil.example" } })).status, 403, "cross-site writes refused");
assert.equal((await fetch(`${base}/api/projects/${P.id}/commands`, { method: "POST", headers: { authorization: `Bearer ${ENG}`, "content-type": "text/plain" }, body: "{}" })).status, 415);
for (let i = 0; i < 10; i++) await call("POST", "/api/login", { body: { email: "eng@example.com", password: "nope-nope-nope" } });
assert.equal((await call("POST", "/api/login", { body: { email: "eng@example.com", password: "engineer-pass-123" } })).status, 429, "login is rate-limited");
assert.equal((await call("POST", "/api/me/password", { token: CLI, body: { current: "client-pass-123", next: "client-pass-456" } })).status, 200);
assert.equal((await call("GET", "/api/me", { token: CLI })).status, 401, "changing the password ends sessions");

// ---------- review fixes: undo groups, undo ownership, revoked live listeners
{ assert.equal((await call("POST", "/api/users", { token: A, body: { email: "eng2@example.com", name: "Eng2", password: "engineer2-pass-123" } })).status, 200);
  const E2 = await login("eng2@example.com", "engineer2-pass-123"); await call("POST", `/api/projects/${P.id}/members`, { token: A, body: { email: "eng2@example.com", role: "editor" } });
  const walls = async () => Object.values((await call("GET", `/api/projects/${P.id}`, { token: A })).body.snapshot.model.elements).filter((e) => e.kind === "wall").length;
  const w0 = await walls();
  await cmd(ENG, "walls", { points: [[0, 9000], [1000, 9000]] }, { session: "s-eng-1" });
  await cmd(E2, "walls", { points: [[0, 9500], [1000, 9500]] }, { session: "s-e2-1" }); await cmd(E2, "walls", { points: [[0, 9800], [1000, 9800]] }, { session: "s-e2-2" });
  assert.equal(await walls(), w0 + 3);
  r = await cmd(E2, "undo"); assert.ok(r.body.ok); assert.equal(await walls(), w0 + 2, "one undo reverses one change (each change keeps its own session)");
  r = await cmd(E2, "undo"); assert.ok(r.body.ok); assert.equal(await walls(), w0 + 1);
  r = await cmd(E2, "undo"); assert.equal(r.status, 409, "a third undo would remove the other editor's change"); assert.match(r.body.error, /eng@example.com/);
  assert.equal(await walls(), w0 + 1);
  // a member removed from the project stops receiving live changes at once
  const got = []; const ac2 = new AbortController(); let ended = false;
  const st = fetch(`${base}/api/projects/${P.id}/events`, { headers: { authorization: `Bearer ${E2}` }, signal: ac2.signal }).then(async (res) => { const rd = res.body.getReader();
    for (;;) { const { value, done } = await rd.read().catch(() => ({ done: true })); if (done) { ended = true; break; } got.push(new TextDecoder().decode(value)); } });
  await new Promise((r) => setTimeout(r, 150));
  await call("POST", `/api/projects/${P.id}/members`, { token: A, body: { email: "eng2@example.com", role: "none" } });
  await cmd(ENG, "field_record", { type: "rfi", title: "Confidential after removal", by: "Eng" });
  for (let i = 0; i < 40 && !ended; i++) await new Promise((r) => setTimeout(r, 50)); ac2.abort(); await st.catch(() => {});
  assert.ok(ended, "the removed member's stream is closed"); assert.ok(!got.join("").includes("Confidential after removal"), "and gets no further changes"); }
// ---------- persistence across a restart
const revNow = (await call("GET", `/api/projects/${P.id}`, { token: A })).body.project.rev;
await new Promise((r) => server.close(r)); server = await createServer({ db }); await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`;
const A2 = await login("admin@example.com", "admin-pass-123"); const g = (await call("GET", `/api/projects/${P.id}`, { token: A2 })).body;
assert.equal(g.project.rev, revNow); assert.equal(g.snapshot.rev, revNow); assert.ok(g.snapshot.model.levels.some((l) => l.name === "Level 3"), "the agent's approved level persists");
assert.equal(Object.keys(g.snapshot.extra.field.records).length, 2, "site records persist");
r = await cmd(A2, "walls", { points: [[0, 0], [2000, 0]] }); assert.equal(r.body.rev, revNow + 1, "revs continue after a restart");
await new Promise((r) => server.close(r)); rmSync(dir, { recursive: true, force: true });
console.log(`ok server: accounts (scrypt, HttpOnly cookies, rate limit), roles viewer/field/editor/manager/owner with row-level access, ${audit.length} audited commands, live events, undo rule, agent proposals, Power BI key (CSV), photos, cross-site guard, restart keeps rev ${revNow}`);
{ // hardening: path traversal to a sibling folder, malformed URL and Origin do not crash the server
  const { mkdirSync, writeFileSync } = await import("node:fs"); const d = mkdtempSync(join(tmpdir(), "bimja-st-")); mkdirSync(join(d, "dist")); mkdirSync(join(d, "dist-secret"));
  writeFileSync(join(d, "dist", "index.html"), "<!doctype html>app"); writeFileSync(join(d, "dist-secret", "x.txt"), "secret");
  const s2 = await createServer({ dist: join(d, "dist") }); await new Promise((r) => s2.listen(0, r)); const u = `http://127.0.0.1:${s2.address().port}`;
  const { request } = await import("node:http"); const raw = (path, { method, body, ...headers } = {}) => new Promise((ok) => { const q = request({ host: "127.0.0.1", port: s2.address().port, path, method: method || "GET", headers }, (res) => { let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => ok({ status: res.statusCode, body: b })); }); q.end(body || ""); });
  const t1 = await raw("/../dist-secret/x.txt"); assert.ok(!t1.body.includes("secret"), "no sibling folder reads");
  const t1b = await raw("/%2e%2e/dist-secret/x.txt"); assert.ok(!t1b.body.includes("secret"));
  assert.equal((await raw("/%E0%A4%A")).status, 400);
  assert.equal((await raw("/api/login", { method: "POST", origin: "null", "content-type": "application/json", body: "{}" })).status, 403);
  assert.equal((await raw("/")).status, 200);
  await new Promise((r) => s2.close(r)); rmSync(d, { recursive: true, force: true });
  console.log("ok server hardening: no sibling-folder reads, malformed URL and Origin refused without crashing");
}
