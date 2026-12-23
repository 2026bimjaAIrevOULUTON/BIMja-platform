#!/usr/bin/env node
// ChatGPT connection, from inside the BIMja app: a small local companion for Settings > ChatGPT connection.
//   node plugin/chatgpt/connect.mjs        (Windows: double-click START-BIMJA-FOR-CHATGPT.cmd)
// It opens BIMja on Settings (ChatGPT connection). The section there takes the tunnel ID and the tunnel key and sends them to this
// process only, over 127.0.0.1. This process then runs OpenAI's tunnel-client (init, doctor, run) with the BIMja-agent
// gateway, and reports the state back to that section.
// The tunnel ID is remembered in ~/.bimja/chatgpt.json. The key is held in memory, handed to tunnel-client in its
// environment, and never written to disk, to the browser's storage or to a log line (it is blanked out of all output).
// Which BIMja window ChatGPT works in is the person's choice in that section, made at each Connect:
//   "window": the window where Connect was pressed. This process picks a port and a one-time key, writes them to
//             ~/.bimja/chatgpt-link.json (this user only; removed on disconnect) for the gateway, and hands the address
//             to that window alone. ChatGPT can then read and change the project open there, and nothing else.
//   "empty":  a new, empty BIMja window that the gateway opens itself.
// With no node_modules/vite (an unzipped package) the built app in dist/ is served from here, on 127.0.0.1 only.
// A web page cannot start a program, which is why this companion exists; the terminal route (start.mjs) still works.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..", "..");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const FILE = process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
const APP = String(opt("app", process.env.BIMJA_APP || "http://localhost:5173/")), PORT = Number(opt("port", process.env.BIMJA_CHATGPT_PORT || 47616)), WIN = process.platform === "win32";
// Who may connect: BIMja opened from this PC (localhost, any port) or from the BIMja website. A browser sets Origin itself, so another site cannot pass.
const allowed = (origin) => { try { const u = new URL(origin); return (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) || origin === "https://2026bimjaairevouluton.github.io" || origin === new URL(APP).origin; } catch { return false; } };
const log = (m) => process.stderr.write(`[bimja-chatgpt] ${m}\n`);
const ID = /^tunnel_[0-9a-zA-Z]{8,}$/, PROFILE = "bimja-agent";
const LINK_FILE = join(dirname(FILE), "chatgpt-link.json");
const settings = () => { try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return {}; } };
// The copy that makes the connection is the copy the gateway serves, also when another copy was used before.
const save = (patch) => { mkdirSync(dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify({ ...settings(), platform: REPO, ...patch }, null, 1)); };
function findTunnel() {
  const exe = WIN ? "tunnel-client.exe" : "tunnel-client";
  // A package carries the program in its own tunnel-client folder (with OpenAI's LICENSE and NOTICE); that copy comes first.
  for (const p of [process.env.BIMJA_TUNNEL_CLIENT, join(REPO, "tunnel-client", exe), join(HERE, exe), settings().tunnelClient, join(homedir(), ".bimja", "tunnel-client", exe)]) if (p && existsSync(p)) return p;
  const r = spawnSync(WIN ? "where" : "which", ["tunnel-client"], { encoding: "utf8" }); return (r.status === 0 && r.stdout.split(/\r?\n/)[0].trim()) || null;
}

// Start at Windows sign-in: the person's choice in Settings, off until they tick it. It is a small file in this user's own Startup
// folder (no admin) that starts the start file minimised, without opening a browser tab. The key is still typed at each Connect.
const STARTUP = process.env.BIMJA_STARTUP_DIR || (WIN && process.env.APPDATA ? join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup") : "");
const AUTO = STARTUP ? join(STARTUP, "BIMja ChatGPT connection.cmd") : "", START_FILE = join(REPO, "START-BIMJA-FOR-CHATGPT.cmd");
const autostart = () => !!AUTO && existsSync(AUTO);
function setAutostart(on) {
  if (!AUTO) return note("Starting at sign-in is available on Windows only.");
  try { if (!on) rmSync(AUTO, { force: true }); else { if (!existsSync(START_FILE)) return note(`${START_FILE} was not found.`); mkdirSync(STARTUP, { recursive: true });
      writeFileSync(AUTO, `@echo off\r\nrem BIMja: starts the ChatGPT connection's start window at sign-in. Untick it in BIMja (Settings, ChatGPT connection) or delete this file.\r\nif exist "${START_FILE}" start "BIMja" /min "${START_FILE}" --no-open\r\n`); }
    note(on ? "BIMja's start window will start when you sign in to Windows. The tunnel key is still typed at each Connect." : "BIMja's start window no longer starts at sign-in."); }
  catch (e) { note(`Could not change the start at sign-in: ${e.message}`); }
}

let tab = null, child = null, state = "idle", lines = [], secret = "", target = "", chosen = null; // chosen: { sock, origin, url } for "window"
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once("error", rej); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const forget = () => { chosen = null; target = ""; try { rmSync(LINK_FILE, { force: true }); } catch { /* gone */ } };
const hand = () => { if (chosen && state === "running" && chosen.sock === tab) try { tab.send(JSON.stringify({ type: "cg.link", url: chosen.url })); } catch { /* closed */ } };
const clean = (s) => (secret ? String(s).split(secret).join("•••") : String(s));
const note = (s) => { for (const l of clean(s).split(/\r?\n/)) if (l.trim()) { lines.push(l.slice(0, 400)); if (lines.length > 60) lines.shift(); } push(); };
const status = () => ({ autostart: autostart(), canAutostart: !!AUTO, state, target, window: chosen?.origin || "", here: !!chosen && chosen.sock === tab, tunnelId: settings().tunnelId || "", tunnelClient: !!findTunnel(), tunnelClientFolder: join(homedir(), ".bimja", "tunnel-client"), packages: existsSync(join(REPO, "node_modules", "ws")), log: lines.slice(-12) });
function push() { try { tab?.send(JSON.stringify({ type: "cg.status", status: status() })); } catch { /* closed */ } }
const set = (s, line) => { state = s; if (line) note(line); else push(); };

async function connect({ tunnelId, key, target: where }, sock) {
  if (child || state === "checking") return note("Already connecting or connected.");
  tunnelId = String(tunnelId || "").trim(); key = String(key || "").trim(); lines = [];
  if (where !== "window" && where !== "empty") return set("failed", "Choose where ChatGPT works: this window, or a new, empty one.");
  if (!ID.test(tunnelId)) return set("failed", "That is not a tunnel ID. It starts with tunnel_ and is shown on the OpenAI Tunnels page.");
  if (!key) return set("failed", "The tunnel key is missing.");
  const tunnel = findTunnel(); if (!tunnel) return set("failed", `OpenAI's tunnel-client was not found. Download it from the Tunnels page and unzip it into ${join(homedir(), ".bimja", "tunnel-client")}.`);
  save({ tunnelId }); secret = key; forget(); target = where; set("checking", "Checking the tunnel…");
  let mcp = `"${process.execPath}" "${join(HERE, "gateway.mjs")}"`;
  if (where === "window") {
    const port = await freePort(), one = randomBytes(18).toString("base64url");
    writeFileSync(LINK_FILE, JSON.stringify({ port, token: one, app: `${sock.origin}/` }), { mode: 0o600 }); try { chmodSync(LINK_FILE, 0o600); } catch { /* Windows keeps it under the user's profile */ }
    chosen = { sock, origin: sock.origin, url: `ws://127.0.0.1:${port}/${one}` }; mcp += ` --link-file "${LINK_FILE}"`;
  }
  const env = { ...process.env, CONTROL_PLANE_API_KEY: key, BIMJA_CHATGPT_CONFIG: FILE };
  const step = (args) => new Promise((done) => { const c = spawn(tunnel, args, { env, windowsHide: true }); let out = ""; c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { out += d; }); c.on("error", (e) => done({ code: 1, out: e.message })); c.on("close", (code) => done({ code, out })); });
  (async () => {
    await step(["init", "--sample", "sample_mcp_stdio_local", "--profile", PROFILE, "--tunnel-id", tunnelId, "--mcp-command", mcp]); // an existing profile is fine
    const check = await step(["doctor", "--profile", PROFILE, "--explain"]);
    if (check.code) { note(check.out.split(/\r?\n/).slice(-8).join("\n")); secret = ""; forget(); return set("failed", "The check failed, so nothing was connected. A 401 or 403 means the key lacks the Tunnels permission (Read and Use)."); }
    child = spawn(tunnel, ["run", "--profile", PROFILE], { env, windowsHide: true }); const mine = child;
    // Whole lines only: a chunk can end in the middle of the key, and a half key would pass the blanking.
    for (const stream of [child.stdout, child.stderr]) { let held = ""; stream.on("data", (d) => { held += d; const cut = held.lastIndexOf("\n"); if (cut >= 0) { note(held.slice(0, cut)); held = held.slice(cut + 1); } }); stream.on("end", () => { if (held) note(held); held = ""; }); }
    child.on("error", (e) => note(e.message));
    child.on("close", (code) => { if (child === mine) child = null; setImmediate(() => { if (!child) secret = ""; }); if (!child) forget(); set(state === "stopping" ? "idle" : code ? "failed" : "idle", state === "stopping" ? "Disconnected." : `The tunnel stopped (exit ${code}).`); });
    set("running", where === "window" ? "Tunnel running. ChatGPT works in the BIMja window where Connect was pressed. Leave the start window open." : "Tunnel running. ChatGPT works in a new, empty BIMja window that opens at its first request. Leave the start window open.");
    hand();
  })();
}
function stop() { if (!child) { forget(); return set("idle"); } state = "stopping"; try { child.kill(); } catch { /* gone */ } }

const token = randomBytes(18).toString("base64url");
const http = createServer((req, res) => { res.writeHead(404); res.end(); });
const { WebSocketServer } = await import("ws");
const wss = new WebSocketServer({ server: http, verifyClient: ({ origin, req }) => allowed(origin) && (req.url === `/${token}` || req.url === "/pair") });
wss.on("error", () => {}); // a taken port is handled below
// The usual port lets Settings in an already open BIMja find this window; if it is taken, the private link still works.
await new Promise((r) => { http.once("error", () => { log(`port ${PORT} is in use (is another start window open?), using a free one`); http.listen(0, "127.0.0.1", r); }); http.listen(PORT, "127.0.0.1", r); });
wss.on("connection", (sock, req) => {
  if (tab) tab.close(4000, "another tab connected"); tab = sock; sock.origin = String(req.headers.origin || ""); push();
  sock.on("message", (buf) => { let m; try { m = JSON.parse(buf); } catch { return; } if (m.type === "cg.connect") connect(m, sock).catch((e) => set("failed", e.message)); else if (m.type === "cg.stop") stop(); else if (m.type === "cg.autostart") setAutostart(m.on === true); else if (m.type === "cg.status") push(); });
  sock.on("close", () => { if (tab === sock) tab = null; });
});
const url = `${APP}#chatgpt=ws://127.0.0.1:${http.address().port}/${token}`;

// The app: this copy's own, started when nothing answers at its address.
const reachable = async () => { try { await fetch(APP, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
{
  const u = new URL(APP), vite = join(REPO, "node_modules", "vite", "bin", "vite.js"), dist = join(REPO, "dist"), OPEN = !opt("no-open", false); // --no-open: started at sign-in, or by a test
  if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !(await reachable()) && !existsSync(vite) && existsSync(join(dist, "index.html"))) {
    // An unzipped package: the built app, served to this computer only for as long as this window is open.
    const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json", ".bin": "application/octet-stream" };
    const site = createServer((req, res) => {
      let rel; try { rel = decodeURIComponent(new URL(req.url, APP).pathname); } catch { res.writeHead(400); return res.end(); }
      let file = resolve(dist, `.${rel}`); if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403); return res.end(); }
      try { if (statSync(file).isDirectory()) file = join(file, "index.html"); statSync(file); } catch { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "x-content-type-options": "nosniff" });
      if (req.method === "HEAD") return res.end(); createReadStream(file).on("error", () => res.destroy()).pipe(res);
    });
    await new Promise((r) => { site.once("error", (e) => { log(`could not serve BIMja at ${APP}: ${e.message}`); r(); }); site.listen(Number(u.port || 80), "127.0.0.1", () => { log(`BIMja is served from this folder at ${APP}`); r(); }); });
  }
  if (OPEN && /^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !(await reachable()) && existsSync(vite)) {
    log(`starting BIMja at ${APP}`);
    spawn(process.execPath, [vite, "--port", u.port || "80", "--strictPort", "--host", u.hostname], { cwd: REPO, env: { ...process.env, BIMJA_NO_RELOAD: "1" }, stdio: "ignore", detached: true, windowsHide: true }).on("error", (e) => log(e.message)).unref();
    for (let i = 0; i < 60 && !(await reachable()); i++) await new Promise((r) => setTimeout(r, 500));
  }
if (OPEN) { const [cmd, args] = process.env.BIMJA_BROWSER ? [process.env.BIMJA_BROWSER, [url]] : WIN ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the link is printed below */ } }
}
log(`BIMja opens on Settings, ChatGPT connection. In a BIMja that is already open: Settings, ChatGPT connection, Look again.\nIf nothing opened, use this link (private, this computer only):\n  ${url}`);
log("Leave this window open while ChatGPT is connected. Close it to disconnect.");
const bye = () => { try { child?.kill(); } catch { /* gone */ } forget(); process.exit(0); };
process.on("SIGINT", bye); process.on("SIGTERM", bye);
