// Persistence for the BIMja team server: SQLite (node:sqlite, built into Node 22), one file. Tables:
//   users, sessions (hashed tokens), projects (latest snapshot + rev), members (role per project),
//   commands (append-only audit log: who ran what, when, at which rev), api_keys (hashed, read-only, per project),
//   blobs (photo bytes by hash, per project), activity (who used the server on which day, and how often),
//   logins (each sign-in), feedback (feature requests, with who asked).
// Every query that returns project data is scoped by project id, and the HTTP layer checks membership first.
import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

const now = () => new Date().toISOString();
export const sha256 = (s) => createHash("sha256").update(s).digest("hex");
export const newId = (p) => `${p}_${randomBytes(9).toString("base64url")}`;
export const ROLES = ["viewer", "field", "editor", "manager", "owner"];

export function hashPassword(pw) { const salt = randomBytes(16); const h = scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 }); return `scrypt$${salt.toString("base64")}$${h.toString("base64")}`; }
export function checkPassword(pw, stored) {
  const [k, s, h] = String(stored || "").split("$"); if (k !== "scrypt" || !s || !h) return false;
  const want = Buffer.from(h, "base64"); const got = scryptSync(String(pw), Buffer.from(s, "base64"), want.length, { N: 16384, r: 8, p: 1 });
  return got.length === want.length && timingSafeEqual(got, want);
}

export function openStore(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, pass TEXT NOT NULL, admin INTEGER DEFAULT 0, disabled INTEGER DEFAULT 0, created TEXT);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER DEFAULT 0, snapshot TEXT, created TEXT, updated TEXT, created_by TEXT);
    CREATE TABLE IF NOT EXISTS members (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (project_id, user_id));
    CREATE TABLE IF NOT EXISTS commands (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, seq INTEGER NOT NULL, rev INTEGER, user_id TEXT, actor TEXT, name TEXT, args TEXT, at TEXT, PRIMARY KEY (project_id, seq));
    CREATE TABLE IF NOT EXISTS api_keys (key TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id TEXT, label TEXT, created TEXT);
    CREATE TABLE IF NOT EXISTS blobs (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, hash TEXT NOT NULL, mime TEXT, bytes BLOB, PRIMARY KEY (project_id, hash));
    CREATE TABLE IF NOT EXISTS activity (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, first_at TEXT, last_at TEXT, hits INTEGER DEFAULT 0, PRIMARY KEY (user_id, day));
    CREATE TABLE IF NOT EXISTS logins (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at TEXT NOT NULL, client TEXT);
    CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE SET NULL, task TEXT NOT NULL, stage TEXT, idea TEXT, today TEXT, status TEXT DEFAULT 'new', issue_url TEXT, created TEXT, updated TEXT);`);
  const q = (sql) => db.prepare(sql);
  const S = {
    db,
    tx(fn) { db.exec("BEGIN"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } },
    // users and sessions
    createUser({ email, name = "", password, admin = false }) {
      email = String(email || "").trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Object.assign(new Error("a valid email is needed"), { status: 400 });
      if (String(password || "").length < 10) throw Object.assign(new Error("passwords need at least 10 characters"), { status: 400 });
      if (q("SELECT 1 FROM users WHERE email=?").get(email)) throw Object.assign(new Error("that email already has an account"), { status: 409 });
      const id = newId("u"); q("INSERT INTO users (id,email,name,pass,admin,created) VALUES (?,?,?,?,?,?)").run(id, email, String(name).slice(0, 80), hashPassword(password), admin ? 1 : 0, now()); return S.user(id);
    },
    user: (id) => { const u = q("SELECT id,email,name,admin,disabled,created FROM users WHERE id=?").get(id); return u ? { ...u, admin: !!u.admin, disabled: !!u.disabled } : null; },
    userByEmail: (email) => q("SELECT * FROM users WHERE email=?").get(String(email || "").trim().toLowerCase()),
    users: () => q("SELECT id,email,name,admin,disabled FROM users ORDER BY email").all(),
    setPassword(id, pw) { if (String(pw || "").length < 10) throw Object.assign(new Error("passwords need at least 10 characters"), { status: 400 }); q("UPDATE users SET pass=? WHERE id=?").run(hashPassword(pw), id); q("DELETE FROM sessions WHERE user_id=?").run(id); },
    newSession(userId, days = 14) { const t = randomBytes(32).toString("base64url"); q("INSERT INTO sessions VALUES (?,?,?)").run(sha256(t), userId, new Date(Date.now() + days * 864e5).toISOString()); return t; },
    sessionUser(token) { if (!token) return null; const s = q("SELECT * FROM sessions WHERE token=?").get(sha256(token)); if (!s) return null; if (s.expires < now()) { q("DELETE FROM sessions WHERE token=?").run(s.token); return null; } const u = S.user(s.user_id); return u && !u.disabled ? u : null; },
    endSession: (token) => q("DELETE FROM sessions WHERE token=?").run(sha256(token || "")),
    // projects and members
    createProject({ name, userId, snapshot }) { const id = newId("p"); S.tx(() => { q("INSERT INTO projects (id,name,rev,snapshot,created,updated,created_by) VALUES (?,?,?,?,?,?,?)").run(id, String(name).slice(0, 120), snapshot?.rev || 0, JSON.stringify(snapshot), now(), now(), userId); q("INSERT INTO members VALUES (?,?,?)").run(id, userId, "owner"); }); return S.project(id); },
    project: (id) => q("SELECT id,name,rev,created,updated FROM projects WHERE id=?").get(id),
    snapshot: (id) => { const r = q("SELECT snapshot FROM projects WHERE id=?").get(id); return r?.snapshot ? JSON.parse(r.snapshot) : null; },
    projectsFor: (userId) => q("SELECT p.id,p.name,p.rev,p.updated,m.role FROM projects p JOIN members m ON m.project_id=p.id WHERE m.user_id=? ORDER BY p.updated DESC").all(userId),
    role: (projectId, userId) => q("SELECT role FROM members WHERE project_id=? AND user_id=?").get(projectId, userId)?.role || null,
    members: (projectId) => q("SELECT u.id,u.email,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY u.email").all(projectId),
    setMember(projectId, userId, role) { if (role === null) return q("DELETE FROM members WHERE project_id=? AND user_id=?").run(projectId, userId); q("INSERT INTO members VALUES (?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role").run(projectId, userId, role); },
    owners: (projectId) => q("SELECT COUNT(*) n FROM members WHERE project_id=? AND role='owner'").get(projectId).n,
    deleteProject: (id) => q("DELETE FROM projects WHERE id=?").run(id),
    // the write path: snapshot + audit entry in one transaction
    commit(projectId, { rev, snapshot, entry }) { S.tx(() => {
      q("UPDATE projects SET rev=?, snapshot=?, updated=? WHERE id=?").run(rev, JSON.stringify(snapshot), now(), projectId);
      if (entry) { const seq = (q("SELECT MAX(seq) m FROM commands WHERE project_id=?").get(projectId).m || 0) + 1; q("INSERT INTO commands VALUES (?,?,?,?,?,?,?,?)").run(projectId, seq, rev, entry.user_id, entry.actor, entry.name, JSON.stringify(entry.args ?? {}), now()); }
    }); },
    audit: (projectId, { after = 0, limit = 200 } = {}) => q("SELECT seq,rev,user_id,actor,name,args,at FROM commands WHERE project_id=? AND seq>? ORDER BY seq LIMIT ?").all(projectId, after, Math.min(1000, limit)).map((r) => ({ ...r, args: JSON.parse(r.args) })),
    // read-only API keys (Power BI and other reporting tools)
    newKey(projectId, userId, label = "") { const k = `bjk_${randomBytes(24).toString("base64url")}`; q("INSERT INTO api_keys VALUES (?,?,?,?,?)").run(sha256(k), projectId, userId, String(label).slice(0, 60), now()); return k; },
    keyProject: (key) => (key ? q("SELECT project_id FROM api_keys WHERE key=?").get(sha256(key))?.project_id || null : null),
    keys: (projectId) => q("SELECT substr(key,1,8) id,label,created FROM api_keys WHERE project_id=?").all(projectId),
    dropKey: (projectId, idPrefix) => q("DELETE FROM api_keys WHERE project_id=? AND substr(key,1,8)=?").run(projectId, idPrefix),
    putBlob: (projectId, hash, mime, bytes) => q("INSERT OR IGNORE INTO blobs VALUES (?,?,?,?)").run(projectId, hash, mime, bytes),
    getBlob: (projectId, hash) => q("SELECT mime,bytes FROM blobs WHERE project_id=? AND hash=?").get(projectId, hash),
    // usage log: one row per person per day (UTC), with the first and last time seen and the number of requests
    touch(userId, at = now()) { q("INSERT INTO activity VALUES (?,?,?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET last_at=excluded.last_at, hits=hits+1").run(userId, at.slice(0, 10), at, at); },
    recordLogin(userId, client = "web") { q("INSERT INTO logins VALUES (?,?,?)").run(userId, now(), String(client).slice(0, 20)); },
    usage({ days = 30 } = {}) {
      days = Math.max(1, Math.min(366, Math.round(+days) || 30)); const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
      const people = q(`SELECT u.id,u.email,u.name,u.admin,u.disabled,u.created,
          (SELECT MAX(last_at) FROM activity a WHERE a.user_id=u.id) last_seen,
          (SELECT COUNT(*) FROM activity a WHERE a.user_id=u.id AND a.day>=?) active_days,
          (SELECT COUNT(*) FROM logins l WHERE l.user_id=u.id AND l.at>=?) sign_ins,
          (SELECT COUNT(*) FROM commands c WHERE c.user_id=u.id AND c.at>=?) changes,
          (SELECT COUNT(*) FROM members m WHERE m.user_id=u.id) projects,
          (SELECT COUNT(*) FROM feedback f WHERE f.user_id=u.id) requests
        FROM users u ORDER BY last_seen DESC NULLS LAST, u.email`).all(since, since, since).map((u) => ({ ...u, admin: !!u.admin, disabled: !!u.disabled }));
      const daily = q("SELECT day, COUNT(*) people, SUM(hits) requests FROM activity WHERE day>=? GROUP BY day ORDER BY day").all(since);
      const commands = q("SELECT name, COUNT(*) n, COUNT(DISTINCT user_id) people FROM commands WHERE at>=? GROUP BY name ORDER BY n DESC LIMIT 25").all(since);
      return { days, since, people, daily, commands };
    },
    // feature requests
    addFeedback(userId, { task, stage, idea, today = "" }) { const id = newId("f"); q("INSERT INTO feedback (id,user_id,task,stage,idea,today,status,created,updated) VALUES (?,?,?,?,?,?,'new',?,?)").run(id, userId, task, stage, idea, today, now(), now()); return S.feedbackById(id); },
    feedbackById: (id) => q("SELECT f.*, u.email, u.name FROM feedback f LEFT JOIN users u ON u.id=f.user_id WHERE f.id=?").get(id) || null,
    feedback: ({ userId = null } = {}) => (userId ? q("SELECT f.*, u.email, u.name FROM feedback f LEFT JOIN users u ON u.id=f.user_id WHERE f.user_id=? ORDER BY f.created DESC LIMIT 500").all(userId) : q("SELECT f.*, u.email, u.name FROM feedback f LEFT JOIN users u ON u.id=f.user_id ORDER BY f.created DESC LIMIT 500").all()),
    feedbackSince: (userId, since) => q("SELECT COUNT(*) n FROM feedback WHERE user_id=? AND created>=?").get(userId, since).n,
    setFeedback(id, { status, issue_url }) { if (status !== undefined) q("UPDATE feedback SET status=?, updated=? WHERE id=?").run(status, now(), id); if (issue_url !== undefined) q("UPDATE feedback SET issue_url=?, updated=? WHERE id=?").run(issue_url, now(), id); return S.feedbackById(id); },
    close: () => db.close(),
  };
  return S;
}
