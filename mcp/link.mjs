// The direct link between an agent on this computer and the BIMja app in the browser.
//
// A page cannot listen for connections, so the agent's side does, always at the same address (127.0.0.1, port 47615).
// The first time, BIMja is opened with a link that pairs it; the browser remembers the pairing, and from then on any open
// BIMja tab connects by itself as soon as an agent is there. ensure() is the "ping": it returns at once when a tab is
// connected, gives an open tab a moment to answer, and otherwise starts the app and opens it.
//
// Several agents can run at once: the first holds the port (the hub), the others join it, and one of them takes over
// when it ends. Safety: loopback only; browser pages are checked by origin; both sides prove they hold the pairing key
// (HMAC over a fresh nonce) before a command passes. The key is kept in a file only this user can read and handed to the
// tab over the loopback connection; a link carries a one-time token instead, good only while this agent runs.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

export const DEFAULT_PORT = 47615;
export const HOSTED_APP = "https://2026bimjaairevouluton.github.io/BIMja-platform/";
export const LOCAL_APP = "http://localhost:5173/";
const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sign = (key, text) => createHmac("sha256", key).update(text).digest("hex");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const unavailable = (message) => ({ ok: false, rev: null, changed: [], refusals: [{ code: "unavailable", message }] });

/** The pairing key, made once per user and kept in ~/.bimja/link.json (readable by this user only). */
export function pairingKey(file = process.env.BIMJA_LINK_FILE || join(homedir(), ".bimja", "link.json")) {
  try { const k = JSON.parse(readFileSync(file, "utf8")).key; if (/^[\w-]{24,}$/.test(k)) return k; } catch { /* first run */ }
  const key = randomBytes(24).toString("base64url");
  mkdirSync(dirname(file), { recursive: true });
  try { writeFileSync(file, JSON.stringify({ key }), { mode: 0o600, flag: existsSync(file) ? "w" : "wx" }); }
  catch (e) { if (e.code === "EEXIST") return pairingKey(file); throw e; } // another agent started at the same moment
  try { chmodSync(file, 0o600); } catch { /* Windows keeps it under the user's profile */ }
  return key;
}

export function openInBrowser(url, log = () => {}) {
  const [cmd, args] = process.env.BIMJA_BROWSER ? [process.env.BIMJA_BROWSER, [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", (e) => log(`could not open a browser: ${e.message}`)).unref(); } catch (e) { log(`could not open a browser: ${e.message}`); }
}

const reachable = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
/** The app's address, started first when it is this copy's own dev server and nothing answers there. */
async function startApp(app, explicit, log) {
  const u = new URL(app);
  // An unzipped package has no dev server: its start window (plugin/chatgpt/connect.mjs) serves the built app, at an address of
  // its own choosing, and is started unseen when it is not running. It lives as long as BIMJA_KEEPER (the program that started
  // this agent) or this process does.
  if (!explicit) try { const { packed, ensureStart } = await import("../plugin/chatgpt/local.mjs"); if (packed()) { const s = await ensureStart({ keeper: Number(process.env.BIMJA_KEEPER) || process.pid, log }); if (s) return s.app; log("BIMja's local server did not start in 40 s"); } } catch (e) { log(e.message); }
  if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || await reachable(app)) return app;
  const vite = join(REPO, "node_modules", "vite", "bin", "vite.js");
  if (existsSync(vite)) {
    log(`starting BIMja at ${app}`);
    // Detached, so the app stays open when the agent ends; no live reload, so an edit to the code never reloads a tab with work in it.
    spawn(process.execPath, [vite, "--port", u.port || "80", "--strictPort", "--host", u.hostname], { cwd: REPO, env: { ...process.env, BIMJA_NO_RELOAD: "1" }, stdio: "ignore", detached: true, windowsHide: true }).on("error", (e) => log(e.message)).unref();
    for (let i = 0; i < 60; i++) { await sleep(500); if (await reachable(app)) return app; }
    log("the local app did not start in 30 s");
  }
  return explicit ? app : HOSTED_APP;
}

/**
 * Opens the link. `name()` is the agent's name. Returns { ensure, execute, status, url, close }.
 *   port 0: a private port and a one-time key (no pairing), for tests and side by side runs.
 *   token: a one-time key chosen by the caller, on the given port (no pairing): for a window the person picked, which is
 *   handed the address by the program that started this agent. Only that window can connect.
 */
export async function openLink({ app, port = DEFAULT_PORT, token: given = "", name = () => "agent", log = () => {}, openBrowser = openInBrowser, answerMs = 120000, helloMs = 8000, launchMs = 45000 } = {}) {
  const explicit = !!app; app ||= LOCAL_APP;
  const origins = new Set([new URL(app).origin, new URL(HOSTED_APP).origin, "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8099"]);
  let paired = port !== 0 && !given; const key = paired ? pairingKey() : "";
  let hub = null, peer = null, closed = false, launching = null, realPort = port, token = given || randomBytes(18).toString("base64url");
  const url = (base = app) => `${base}#bimja=ws://127.0.0.1:${realPort}/${token}${paired ? "~pair" : ""}`;
  const actor = () => `agent:${name()}`;

  // ---------- this process holds the port ----------
  function serve(p) {
    return new Promise((resolve, reject) => {
      const tabs = new Set(), agents = new Set(), pending = new Map(), waiters = new Set(); let active = null, seq = 1;
      const http = createServer((req, res) => {
        // A signed answer to a ping, so another agent knows this is BIMja before it sends anything. Never for a web page.
        const m = /^\/ping\?n=([\w-]{8,64})$/.exec(req.url || "");
        if (req.headers.origin || !m || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host))) { res.writeHead(403); return res.end(); }
        res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ app: "bimja", proof: sign(key, `hub:${m[1]}`), tabs: tabs.size }));
      });
      const wss = new WebSocketServer({ server: http, maxPayload: 512 * 1024 * 1024, verifyClient: ({ origin, req }) => {
        if (req.url === "/agent") return !origin; // another agent process; proves the key below
        return origins.has(origin) && (req.url === "/link" || same(req.url.slice(1), token));
      } });
      wss.on("error", () => {}); // it repeats the http server's errors, which are handled below
      const send = (s, o) => { if (s?.readyState === 1) s.send(JSON.stringify(o)); };
      const names = () => [...new Set([actor(), ...[...agents].map((a) => a.actor)])];
      const roles = () => { for (const t of tabs) send(t, { type: "role", active: t === active, agents: names() }); };
      const choose = (t) => { active = t; roles(); if (t) { for (const w of waiters) w(true); waiters.clear(); } };
      const execute = (cmd) => new Promise((done) => {
        const tab = active; if (!tab) return done(unavailable("No BIMja tab is connected."));
        const id = seq++; const timer = setTimeout(() => { if (pending.delete(id)) done(unavailable(`BIMja has not answered in ${answerMs / 1000} s. It may still be working on this command: read "describe" and check the rev before sending it again.`)); }, answerMs);
        pending.set(id, { tab, done: (r) => { clearTimeout(timer); done(r); } }); send(tab, { id, type: "execute", cmd });
      });
      const wait = (ms) => active ? Promise.resolve(true) : new Promise((r) => { const w = (v) => { clearTimeout(t); waiters.delete(w); r(v); }; const t = setTimeout(() => w(false), ms); waiters.add(w); });
      const info = () => ({ connected: !!active, tabs: tabs.size, agents: names() });

      function asTab(sock) {
        tabs.add(sock); log("BIMja tab connected");
        send(sock, { type: "hello", actor: actor(), ...(paired ? { pair: { port: realPort, key } } : {}) });
        sock.on("message", (buf) => { let m; try { m = JSON.parse(buf); } catch { return; }
          if (m.id != null && "result" in m) { const w = pending.get(m.id); if (w?.tab === sock) { pending.delete(m.id); w.done(m.result); } }
          else if (m.type === "use") choose(sock); });
        sock.on("close", () => { tabs.delete(sock); log("BIMja tab disconnected");
          for (const [id, w] of pending) if (w.tab === sock) { pending.delete(id); w.done(unavailable("The BIMja tab closed or reloaded while it was working. Read \"describe\" and check the rev before sending this again.")); }
          if (active === sock) choose([...tabs].at(-1) || null); });
        if (active) roles(); else choose(sock); // the tab in use keeps the agent; another one waits its turn
      }
      function asAgent(sock) {
        sock.actor = "agent:peer"; agents.add(sock);
        sock.on("message", async (buf) => { let m; try { m = JSON.parse(buf); } catch { return; }
          if (m.type === "name") { sock.actor = `agent:${String(m.name).replace(/[^\w.-]/g, "").slice(0, 32) || "agent"}`; return roles(); }
          const r = m.type === "execute" ? await execute({ ...m.cmd, actor: sock.actor }) : m.type === "wait" ? await wait(Math.min(60000, +m.ms || 0)) : m.type === "status" ? info() : null;
          send(sock, { id: m.id, result: r }); });
        sock.on("close", () => { agents.delete(sock); roles(); }); send(sock, { type: "welcome", token });
      }
      // Both sides prove the key: the caller sends a nonce, the hub signs it and sends its own, the caller signs that.
      wss.on("connection", (sock, req) => {
        sock.on("error", () => {});
        if (req.url !== "/link" && req.url !== "/agent") return asTab(sock); // came by a link
        const role = req.url === "/agent" ? "agent" : "tab", nonce = randomBytes(16).toString("base64url"); let step = 0;
        const late = setTimeout(() => sock.close(4001, "no proof"), 10000);
        const onProof = (buf) => { let m; try { m = JSON.parse(buf); } catch { m = {}; }
          if (step++ === 0 && /^[\w-]{8,64}$/.test(m.nonce || "")) return sock.send(JSON.stringify({ type: "challenge", nonce, proof: sign(key, `hub:${m.nonce}`) }));
          clearTimeout(late); sock.off("message", onProof);
          if (!same(m.proof || "", sign(key, `${role}:${nonce}`))) return sock.close(4003, "wrong pairing");
          role === "agent" ? asAgent(sock) : asTab(sock); };
        sock.on("message", onProof);
      });
      http.once("error", reject);
      http.listen(p, "127.0.0.1", () => { http.off("error", reject); realPort = http.address().port;
        resolve({ execute, wait, info, roles, close: () => { for (const s of wss.clients) s.terminate(); wss.close(); http.close(); } }); });
    });
  }

  // ---------- another agent holds the port: join it ----------
  async function joinHub(p) {
    const n = randomBytes(12).toString("base64url"); let ping;
    try { ping = await (await fetch(`http://127.0.0.1:${p}/ping?n=${n}`, { signal: AbortSignal.timeout(2000) })).json(); } catch { return null; }
    if (!same(ping?.proof || "", sign(key, `hub:${n}`))) return null;
    return new Promise((resolve) => {
      const s = new WebSocket(`ws://127.0.0.1:${p}/agent`, { maxPayload: 512 * 1024 * 1024 }); const pending = new Map(); let seq = 1, up = false;
      const ask = (o) => new Promise((r) => { if (s.readyState !== 1) return r(null); const id = seq++; pending.set(id, r); s.send(JSON.stringify({ id, ...o })); });
      s.on("open", () => s.send(JSON.stringify({ nonce: n })));
      s.on("message", (buf) => { const m = JSON.parse(buf);
        if (m.type === "challenge") return s.send(JSON.stringify({ proof: sign(key, `agent:${m.nonce}`) }));
        if (m.type === "welcome") { up = true; realPort = p; token = m.token; s.send(JSON.stringify({ type: "name", name: name() }));
          return resolve({ execute: async (cmd) => (await ask({ type: "execute", cmd })) || unavailable("The connection to BIMja was interrupted. Try again."), wait: (ms) => ask({ type: "wait", ms }), info: () => ask({ type: "status" }), rename: () => s.send(JSON.stringify({ type: "name", name: name() })), close: () => s.terminate() }); }
        const w = pending.get(m.id); if (w) { pending.delete(m.id); w(m.result); } });
      s.on("error", () => {});
      s.on("close", () => { for (const w of pending.values()) w(null); pending.clear(); if (!up) return resolve(null); peer = null; if (!closed) connect().catch((e) => log(e.message)); });
    });
  }

  let connecting = null;
  const connect = () => (connecting ||= (async () => {
    for (let i = 0; i < 6 && !closed; i++) {
      try { hub = await serve(port); return; } catch (e) { if (e.code !== "EADDRINUSE") throw e; }
      peer = await joinHub(port); if (peer) { log("joined the BIMja link another agent already holds"); return; }
      await sleep(150 * (i + 1));
    }
    if (closed) return;
    log(`port ${port} is used by another program: using a private one, so an open tab cannot connect by itself`); paired = false; hub = await serve(0);
  })().finally(() => { connecting = null; }));
  await connect();
  const line = async () => { if (!hub && !peer) await connect(); return hub || peer; };

  return {
    get url() { return url(); },
    rename() { hub ? hub.roles() : peer?.rename(); },
    /** Connected tab, or null after trying: wait for an open tab, then (unless launch is false) open the app. */
    async ensure({ launch = true } = {}) {
      let l = await line(); if ((await l.info())?.connected) return { how: "already connected" };
      if ((paired || given) && await l.wait(helloMs)) return { how: "an open BIMja tab answered" };
      if (!launch) return null;
      launching ||= (async () => { const base = await startApp(app, explicit, log); try { origins.add(new URL(base).origin); } catch { /* not an address */ } l = await line(); if ((await l.info())?.connected) return { how: "an open BIMja tab answered" };
        log("opening BIMja"); openBrowser(url(base), log); return (await l.wait(launchMs)) ? { how: "BIMja was opened" } : null; })().finally(() => { launching = null; });
      return launching;
    },
    async execute(cmd) { return (await line()).execute({ ...cmd, actor: actor() }); },
    async status() { return { ...((await (await line()).info()) || { connected: false }), holds_port: !!hub, port: realPort }; },
    close() { closed = true; hub?.close(); peer?.close(); },
  };
}
