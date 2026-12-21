// BIMja team server: accounts, shared projects with roles, the same command engine as the app (server-authoritative),
// an audit log of who ran what, live updates (server-sent events), photo storage, read-only keys for Power BI,
// a usage log (who signed in and used the server on which day) and feature requests with the name of who asked.
// Node 22, no framework. Start it with server/index.mjs (or Docker); tests use createServer() directly.
import { createServer as httpServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname, normalize, resolve, sep } from "node:path";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { REGISTRY } from "../src/commands/registry.js";
import { buildTables, toCsv } from "../src/analytics/export.js";
import { checkRequest } from "../src/app/feedback.js";
import { openStore, checkPassword, hashPassword, ROLES } from "./store.js";
const DUMMY = hashPassword("not-a-real-password-0000");

const REG = new Map(REGISTRY.map((r) => [r.name, r]));
const rank = (role) => ROLES.indexOf(role);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8", ".ifc": "text/plain", ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".xml": "application/xml" };
class HttpError extends Error { constructor(status, msg, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); } }
const E = (status, msg, extra) => { throw new HttpError(status, msg, extra); };

/** Least role a command needs. Reads: viewer. Site records and progress: field. Model changes: editor. Admin: manager. */
export function roleFor(name, args = {}) {
  const r = REG.get(name); if (!r) return "editor";
  if (r.kind === "read" || r.kind === "view") return "viewer";
  if (name === "pause_agents" || name === "load_project") return "manager";
  if (r.kind === "control") return "editor";
  if (name === "script") { const inner = (args.commands || []).map((c) => roleFor(c.name, c.args)); return inner.reduce((m, x) => (rank(x) > rank(m) ? x : m), "field"); }
  if (r.domain === "site" || name === "progress") return "field";
  return "editor";
}

export async function createServer({ db = ":memory:", dist = null, secureCookies = false, allowSignup = false, log = () => {} } = {}) {
  const S = openStore(db);
  const hot = new Map(); // projectId -> { bus, clients:Set, blobsSaved:Set }
  const attempts = new Map(); // login rate limit: key -> [timestamps]

  // one engine per project: the promise is cached at once, so concurrent requests share it (no duplicate buses)
  function busFor(projectId) {
    if (!hot.has(projectId)) hot.set(projectId, (async () => {
      const bus = installCore(new Bus()); await bus.scanReady;
      for (const r of REGISTRY) if (r.needs === "viewer") bus.register(r.name, () => { throw Object.assign(new Error(`${r.name} needs the browser view`), { code: "unavailable" }); }, { kind: "read" });
      const snap = S.snapshot(projectId);
      if (snap?.model) { bus.model.data = JSON.parse(JSON.stringify(snap.model)); bus.extra = JSON.parse(JSON.stringify(snap.extra || {})); bus.rev = snap.rev || 0; bus.log = snap.log || []; }
      return { pid: projectId, bus, clients: new Set(), blobsSaved: new Set() };
    })().catch((e) => { hot.delete(projectId); throw e; }));
    return hot.get(projectId);
  }
  const send = (res, status, body, headers = {}) => { const b = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body); res.writeHead(status, { "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : Buffer.isBuffer(body) ? "application/octet-stream" : "application/json", "cache-control": "no-store", ...headers }); res.end(b); };
  const readBody = (req, limit = 16e6) => new Promise((ok, no) => { const chunks = []; let n = 0; req.on("data", (c) => { n += c.length; if (n > limit) { no(new HttpError(413, `request larger than ${Math.round(limit / 1e6)} MB`)); req.destroy(); } else chunks.push(c); }); req.on("end", () => ok(Buffer.concat(chunks))); req.on("error", no); });
  const json = async (req) => { const ct = req.headers["content-type"] || ""; if (!ct.startsWith("application/json")) E(415, "send JSON (content-type: application/json)"); const b = await readBody(req); try { return b.length ? JSON.parse(b) : {}; } catch { E(400, "body is not valid JSON"); } };
  const cookie = (req, name) => (req.headers.cookie || "").split(";").map((s) => s.trim().split("=")).find(([k]) => k === name)?.[1];
  const bearer = (req) => { const h = req.headers.authorization || ""; return h.startsWith("Bearer ") ? h.slice(7).trim() : null; };
  const seen = new Map(); // usage log: write at most once a minute per person
  const who = (req) => { const u = S.sessionUser(cookie(req, "bimja_session") || (bearer(req)?.startsWith("bjk_") ? null : bearer(req)));
    if (u) { const t = Date.now(); if (t - (seen.get(u.id) || 0) > 60e3) { seen.set(u.id, t); try { S.touch(u.id); } catch (e) { log(`usage log: ${e.message}`); } } }
    return u; };
  const need = (req) => who(req) || E(401, "sign in first");
  const member = (u, pid, min = "viewer") => { if (!S.project(pid)) E(404, "no such project"); const role = S.role(pid, u.id); if (!role) E(404, "no such project"); if (rank(role) < rank(min)) E(403, `needs the ${min} role (you are ${role})`); return role; };
  // live listeners: each remembers its user and session; a listener whose session ended or who left the project is
  // cut off before the next event (and checked again on every keep-alive and after member or password changes)
  const stillAllowed = (h, c) => { const u = S.sessionUser(c.token); return !!(u && u.id === c.uid && S.role(h.pid, c.uid)); };
  const prune = (h) => { for (const c of h.clients) if (!stillAllowed(h, c)) { h.clients.delete(c); try { c.res.end(); } catch {} } };
  const pruneAll = async () => { for (const hp of hot.values()) { try { prune(await hp); } catch {} } };
  const sse = (h, ev) => { prune(h); const line = `data: ${JSON.stringify(ev)}\n\n`; for (const c of h.clients) c.res.write(line); };
  const persistBlobs = (pid, h) => { for (const [hash, data] of h.bus.blobs || []) if (!h.blobsSaved.has(hash)) { const m = /^data:([^;]+);base64,/.exec(data); S.putBlob(pid, hash, m?.[1] || "application/octet-stream", Buffer.from(String(data).replace(/^data:[^,]+,/, ""), "base64")); h.blobsSaved.add(hash); } };

  const routes = [];
  const on = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), fn });

  on("GET", "/api/health", () => ({ ok: true, version: 1 }));
  on("POST", "/api/login", async (req, res) => {
    const b = await json(req); const ip = req.socket.remoteAddress || ""; const key = `${ip}|${String(b.email || "").toLowerCase()}`; const t = Date.now();
    const recent = (attempts.get(key) || []).filter((x) => t - x < 15 * 60e3); if (recent.length >= 10) E(429, "too many attempts: wait 15 minutes");
    if (attempts.size > 10000) for (const [k, v] of attempts) if (!v.some((x) => t - x < 15 * 60e3)) attempts.delete(k);
    const u = S.userByEmail(b.email); const good = checkPassword(b.password, u?.pass || DUMMY); // same work whether or not the account exists
    if (!u || u.disabled || !good) { recent.push(t); attempts.set(key, recent); E(401, "email or password is wrong"); }
    attempts.delete(key); const token = S.newSession(u.id); const cli = req.headers["x-bimja-client"] === "cli";
    S.recordLogin(u.id, cli ? "cli" : "web"); S.touch(u.id); seen.set(u.id, t);
    res.setHeader("set-cookie", `bimja_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${14 * 86400}${secureCookies ? "; Secure" : ""}`);
    return { user: S.user(u.id), ...(req.headers["x-bimja-client"] === "cli" ? { token } : {}) };
  });
  on("POST", "/api/logout", async (req, res) => { S.endSession(cookie(req, "bimja_session") || bearer(req)); await pruneAll(); res.setHeader("set-cookie", "bimja_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"); return { ok: true }; });
  on("GET", "/api/me", (req) => ({ user: need(req) }));
  on("POST", "/api/me/password", async (req) => { const u = need(req); const b = await json(req); if (!checkPassword(b.current, S.userByEmail(u.email).pass)) E(403, "current password is wrong"); S.setPassword(u.id, b.next); await pruneAll(); return { ok: true, note: "signed out everywhere: sign in again" }; });
  on("GET", "/api/users", (req) => { const u = need(req); if (!u.admin) E(403, "admins only"); return { users: S.users() }; });
  on("POST", "/api/users", async (req) => { const u = who(req); const b = await json(req); if (!(u?.admin || allowSignup)) E(403, "admins create accounts"); return { user: S.createUser({ ...b, admin: u?.admin ? !!b.admin : false }) }; });

  // usage log and feature requests. Admins see everyone; other people see only their own requests.
  const FEEDBACK_STATUS = ["new", "planned", "done", "declined"];
  on("GET", "/api/admin/usage", (req, res, p, url) => { const u = need(req); if (!u.admin) E(403, "admins only"); return S.usage({ days: +url.searchParams.get("days") || 30 }); });
  on("GET", "/api/feedback", (req) => { const u = need(req); return { requests: S.feedback(u.admin ? {} : { userId: u.id }), all: !!u.admin }; });
  on("POST", "/api/feedback", async (req) => { const u = need(req); const c = checkRequest(await json(req)); if (!c.ok) E(400, c.error);
    if (S.feedbackSince(u.id, new Date(Date.now() - 3600e3).toISOString()) >= 20) E(429, "too many requests in one hour: try again later");
    return { request: S.addFeedback(u.id, c.request) }; });
  on("PATCH", "/api/feedback/:id", async (req, res, p) => { const u = need(req); if (!u.admin) E(403, "admins only"); if (!S.feedbackById(p.id)) E(404, "no such request"); const b = await json(req); const set = {};
    if (b.status !== undefined) set.status = FEEDBACK_STATUS.includes(b.status) ? b.status : E(400, `status is one of ${FEEDBACK_STATUS.join(", ")}`);
    if (b.issue_url !== undefined) set.issue_url = b.issue_url === "" || /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/.test(String(b.issue_url)) ? String(b.issue_url) : E(400, "issue_url is a GitHub issue address");
    return { request: S.setFeedback(p.id, set) }; });

  on("GET", "/api/projects", (req) => ({ projects: S.projectsFor(need(req).id) }));
  on("POST", "/api/projects", async (req) => { const u = need(req); const b = await json(req); const name = String(b.name || "").trim() || E(400, "give the project a name");
    const snap = b.project ? (b.project.format === "bimja-project" ? b.project : E(400, "project must be a .bimja.json (format bimja-project)")) : null; return { project: S.createProject({ name, userId: u.id, snapshot: snap }) }; });
  on("GET", "/api/projects/:id", async (req, res, p) => { const u = need(req); const role = member(u, p.id); const h = await busFor(p.id); return { project: S.project(p.id), role, snapshot: h.bus.saveProject() }; });
  on("DELETE", "/api/projects/:id", async (req, res, p) => { const u = need(req); member(u, p.id, "owner"); const hp = hot.get(p.id); hot.delete(p.id); if (hp) (await hp).clients.forEach((c) => c.res.end()); S.deleteProject(p.id); return { deleted: p.id }; });
  on("GET", "/api/projects/:id/members", (req, res, p) => { member(need(req), p.id); return { members: S.members(p.id) }; });
  on("POST", "/api/projects/:id/members", async (req, res, p) => {
    const u = need(req); const mine = member(u, p.id, "manager"); const b = await json(req); const target = S.userByEmail(b.email) || E(404, `no account for ${b.email}: an admin creates it first`);
    const role = b.role === null || b.role === "none" ? null : ROLES.includes(b.role) ? b.role : E(400, `role is one of ${ROLES.join(", ")} or none`);
    const cur = S.role(p.id, target.id);
    if ((role === "owner" || cur === "owner") && mine !== "owner") E(403, "only an owner grants or removes the owner role");
    if (cur === "owner" && role !== "owner" && S.owners(p.id) <= 1) E(409, "a project keeps at least one owner");
    S.setMember(p.id, target.id, role); await pruneAll(); return { members: S.members(p.id) };
  });
  on("POST", "/api/projects/:id/commands", async (req, res, p) => {
    const u = need(req); const role = member(u, p.id); const b = await json(req); const name = String(b.name || "");
    if (!REG.has(name)) E(400, `unknown command ${name}`);
    const min = roleFor(name, b.args || {}); if (rank(role) < rank(min)) E(403, `${name} needs the ${min} role (you are ${role})`);
    const h = await busFor(p.id); const bus = h.bus;
    const agent = typeof req.headers["x-bimja-agent"] === "string" && /^[a-z0-9_-]{1,40}$/i.test(req.headers["x-bimja-agent"]) ? `agent:${req.headers["x-bimja-agent"]}` : null;
    const actor = agent || `user:${u.email}`;
    // undo and redo reverse whole session groups: every person in the group must be you (agents' changes count as
    // nobody's), unless you are a manager
    if ((name === "undo" || name === "redo") && rank(role) < rank("manager")) { const other = (name === "undo" ? bus.undoActors() : bus.redoActors()).find((a) => a !== actor && !String(a).startsWith("agent:"));
      if (other) E(409, `the change to ${name} is ${other}'s: ${name} your own changes, or ask a manager`); }
    if ((name === "apply_proposal" || name === "reject_proposal") && agent) E(403, "people apply proposals");
    if (name === "apply_proposal") {
      const proposal = bus.proposals.get(b.args?.id);
      if (proposal && rank(role) < rank(roleFor(proposal.cmd.name, proposal.cmd.args))) E(403, "approval requires the proposed command's role");
    }
    const before = bus.rev;
    const r = bus.execute({ id: b.id, name, args: b.args || {}, rev: b.rev, actor, session: b.session, apply: agent ? false : true });
    const origin = typeof b.origin === "string" ? b.origin.slice(0, 40) : null;
    if (r.ok && bus.rev !== before) {
      persistBlobs(p.id, h); const entry = bus.log[bus.log.length - 1];
      // the audit records what changed: for apply_proposal that is the agent's command, approved by this person
      const rec = { name: entry?.name ?? name, args: entry?.args ?? b.args ?? {}, actor: name === "undo" || name === "redo" ? actor : entry?.actor ?? actor };
      S.commit(p.id, { rev: bus.rev, snapshot: bus.saveProject(), entry: { user_id: u.id, ...rec } });
      sse(h, { type: "command", rev: bus.rev, entry: { id: entry?.id, ...rec, session: b.session || null, origin }, by: u.email });
    } else if (r.ok && r.proposal) sse(h, { type: "proposal", id: r.proposal, name, actor });
    const { diff, ...rest } = r; return rest;
  });
  on("GET", "/api/projects/:id/events", async (req, res, p) => {
    const u = need(req); member(u, p.id); const h = await busFor(p.id);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    const c = { res, uid: u.id, token: cookie(req, "bimja_session") || bearer(req) };
    res.write(`data: ${JSON.stringify({ type: "hello", rev: h.bus.rev })}\n\n`); h.clients.add(c);
    const ping = setInterval(() => { if (!stillAllowed(h, c)) { h.clients.delete(c); res.end(); } else res.write(": ping\n\n"); }, 25000); req.on("close", () => { clearInterval(ping); h.clients.delete(c); });
    return undefined; // streaming
  });
  on("GET", "/api/projects/:id/audit", (req, res, p, url) => { member(need(req), p.id); return { entries: S.audit(p.id, { after: +url.searchParams.get("after") || 0, limit: +url.searchParams.get("limit") || 200 }) }; });
  on("GET", "/api/projects/:id/keys", (req, res, p) => { member(need(req), p.id, "manager"); return { keys: S.keys(p.id) }; });
  on("POST", "/api/projects/:id/keys", async (req, res, p) => { const u = need(req); member(u, p.id, "manager"); const b = await json(req); return { key: S.newKey(p.id, u.id, b.label), note: "shown once: store it in Power BI (Web connector, header Authorization: Bearer <key>). It can only read this project's reporting tables." }; });
  on("DELETE", "/api/projects/:id/keys/:key", (req, res, p) => { member(need(req), p.id, "manager"); S.dropKey(p.id, p.key); return { ok: true }; });
  // reporting tables for Power BI: session (any member) or a read-only project key
  const reportAccess = (req, pid) => { const k = bearer(req); if (k?.startsWith("bjk_")) { if (S.keyProject(k) !== pid) E(403, "this key is for another project"); return; } member(need(req), pid); };
  on("GET", "/api/projects/:id/analytics", async (req, res, p) => { reportAccess(req, p.id); const T = buildTables((await busFor(p.id)).bus); return { tables: Object.entries(T).map(([name, t]) => ({ name, rows: t.rows.length, key: t.key, describe: t.describe, url: `/api/projects/${p.id}/analytics/${name}.csv` })) }; });
  on("GET", "/api/projects/:id/analytics/:table", async (req, res, p) => { reportAccess(req, p.id); const name = p.table.replace(/\.(csv|json)$/, ""); const T = buildTables((await busFor(p.id)).bus); const t = T[name] || E(404, `no table ${name}`);
    if (p.table.endsWith(".json")) return { table: name, rows: t.rows }; send(res, 200, toCsv(t.cols, t.rows), { "content-type": "text/csv; charset=utf-8" }); });
  on("PUT", "/api/projects/:id/blobs/:hash", async (req, res, p) => { member(need(req), p.id, "field"); const bytes = await readBody(req, 12e6); if (!/^[a-f0-9]{8,64}$/.test(p.hash)) E(400, "bad hash"); S.putBlob(p.id, p.hash, String(req.headers["content-type"] || "application/octet-stream").slice(0, 60), bytes); return { stored: p.hash, bytes: bytes.length }; });
  on("GET", "/api/projects/:id/blobs/:hash", (req, res, p) => { member(need(req), p.id); const b = S.getBlob(p.id, p.hash) || E(404, "no such file"); send(res, 200, Buffer.from(b.bytes), { "content-type": b.mime, "cache-control": "no-store", "content-security-policy": "sandbox; default-src 'none'", "content-disposition": "attachment" }); });

  const securityHeaders = { "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "SAMEORIGIN", "permissions-policy": "geolocation=(self), camera=(self)" };
  async function serveStatic(req, res, url) {
    if (!dist) return send(res, 404, { error: "not found" });
    const root = resolve(dist); let rel; try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: "bad path" }); }
    let path = normalize(join(root, rel)); if (path !== root && !path.startsWith(root + sep)) return send(res, 403, { error: "forbidden" });
    try { if ((await stat(path)).isDirectory()) path = join(path, "index.html"); } catch { path = join(root, "index.html"); }
    try { const body = await readFile(path); res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream", "cache-control": /\/assets\//.test(path) ? "public, max-age=31536000, immutable" : "no-cache", ...securityHeaders }); res.end(body); }
    catch { send(res, 404, { error: "not found" }); }
  }

  const server = httpServer((req, res) => handle(req, res).catch((e) => { log(`error ${req.method} ${req.url}: ${e.stack || e.message}`); if (!res.headersSent) send(res, 500, { error: "server error" }); else res.end(); }));
  async function handle(req, res) {
    const url = new URL(req.url, "http://x");
    for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
    if (!url.pathname.startsWith("/api/")) return serveStatic(req, res, url);
    // cross-site writes are refused: SameSite=Strict cookies, JSON-only bodies, and the Origin must match the host
    if (req.method !== "GET" && req.headers.origin) { let host = null; try { host = new URL(req.headers.origin).host; } catch {} if (host !== req.headers.host) return send(res, 403, { error: "cross-site request refused" }); }
    for (const r of routes) { if (r.method !== req.method) continue; const m = r.re.exec(url.pathname); if (!m) continue;
      try { const out = await r.fn(req, res, m.groups || {}, url); if (out !== undefined && !res.headersSent) send(res, 200, out); }
      catch (e) { const status = e.status || 500; if (status === 500) log(`error ${req.method} ${url.pathname}: ${e.stack || e.message}`); if (!res.headersSent) send(res, status, { error: status === 500 ? "server error" : e.message }); }
      return; }
    send(res, 404, { error: "no such endpoint" });
  }
  server.store = S; server.hot = hot;
  server.on("close", async () => { for (const hp of hot.values()) { try { for (const c of (await hp).clients) c.res.end(); } catch {} } S.close(); });
  return server;
}
