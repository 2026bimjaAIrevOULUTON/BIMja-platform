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
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { systemProxy } from "./win-proxy.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..", "..");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const FILE = process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
let APP = String(opt("app", process.env.BIMJA_APP || "http://localhost:5173/")); // moved to a free port below when another program already answers there
const PORT = Number(opt("port", process.env.BIMJA_CHATGPT_PORT || 47616)), WIN = process.platform === "win32";
// Who may connect: BIMja opened from this PC (localhost, any port) or from the BIMja website. A browser sets Origin itself, so another site cannot pass.
const allowed = (origin) => { try { const u = new URL(origin); return (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) || origin === "https://2026bimjaairevouluton.github.io" || origin === new URL(APP).origin; } catch { return false; } };
const log = (m) => process.stderr.write(`[bimja-chatgpt] ${m}\n`);
const ID = /^tunnel_([0-9a-z]{4}_)?[0-9a-z]{32}$/, PROFILE = "bimja-agent"; // the shape tunnel-client itself accepts
const LINK_FILE = join(dirname(FILE), "chatgpt-link.json");
// The ChatGPT desktop app runs the gateway itself, as a local server, with no tunnel. The window chosen for it is written here,
// in a file of its own, and the gateway reads it while it runs (local.mjs).
const LOCAL_LINK = join(dirname(FILE), "chatgpt-local-link.json");
const TC_FOLDER = join(REPO, "tunnel-client"); // where the person is told to put OpenAI's program: next to the start file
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
// The file counts as "on" only when it names this folder: a moved folder or a second copy leaves a file that points elsewhere.
const autoFile = () => { try { return readFileSync(AUTO, "utf8"); } catch { return ""; } };
const autostart = () => !!AUTO && autoFile().includes(`"${START_FILE}"`);
const autostartOther = () => { if (!AUTO || autostart()) return ""; const t = autoFile(); return t ? (/\/min "([^"]+)"/.exec(t) || [])[1] || "another folder" : ""; };
// A start file is plain text read by cmd.exe: a percent sign, an ampersand, a caret, an exclamation mark or a letter outside plain English in the path is read wrongly there.
const awkward = (path) => /[%&^!]|[^\x20-\x7e]/.test(path);
function setAutostart(on) {
  if (!AUTO) return note("Starting at sign-in is available on Windows only.");
  try { if (!on) rmSync(AUTO, { force: true }); else { if (!existsSync(START_FILE)) return note(`${START_FILE} was not found.`);
      if (awkward(START_FILE)) return note("Start at sign-in was not set: this folder's path has a character that a Windows start file cannot carry (%, &, ^, ! or a letter outside plain English). Move the BIMja folder to a plain path such as C:\\BIMja and tick again.");
      mkdirSync(STARTUP, { recursive: true });
      writeFileSync(AUTO, `@echo off\r\nrem BIMja: starts the ChatGPT connection's start window at sign-in. Untick it in BIMja (Settings, ChatGPT connection) or delete this file.\r\nif exist "${START_FILE}" start "BIMja" /min "${START_FILE}" --no-open\r\n`); }
    note(on ? `At your next Windows sign-in BIMja's start window starts by itself, minimised and with no browser tab: open ${APP} then. The tunnel key is still typed at each Connect.` : "BIMja's start window no longer starts at sign-in."); }
  catch (e) { note(`Could not change the start at sign-in: ${e.message}`); }
}

const tabs = new Set(); // every BIMja window with Settings open: each sees the state and each can disconnect
let child = null, state = "idle", lines = [], secret = "", target = "", chosen = null; // chosen: { sock, origin, url } for "window"
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once("error", rej); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const forget = () => { chosen = null; target = ""; try { rmSync(LINK_FILE, { force: true }); } catch { /* gone */ } };
// The desktop app's window: { sock, origin, url }. One window at a time, and never together with a tunnel that works in a window.
let local = null;
const forgetLocal = () => { const was = local; local = null; try { rmSync(LOCAL_LINK, { force: true }); } catch { /* gone */ } return was; };
async function chooseLocal(on, sock) {
  if (!on) { const was = forgetLocal(); if (was && tabs.has(was.sock)) try { was.sock.send(JSON.stringify({ type: "cg.unlink", local: true })); } catch { /* closed */ } return push(); }
  if (target === "window" && (child || state === "checking")) return note("ChatGPT already works in a BIMja window through the tunnel. Disconnect the tunnel first, then choose this window for the desktop app.");
  const before = forgetLocal(); if (before && before.sock !== sock && tabs.has(before.sock)) try { before.sock.send(JSON.stringify({ type: "cg.unlink", local: true })); } catch { /* closed */ }
  const port = await freePort(), one = randomBytes(18).toString("base64url");
  mkdirSync(dirname(LOCAL_LINK), { recursive: true }); writeFileSync(LOCAL_LINK, JSON.stringify({ port, token: one, app: `${sock.origin}/` }), { mode: 0o600 }); try { chmodSync(LOCAL_LINK, 0o600); } catch { /* Windows keeps it under the user's profile */ }
  local = { sock, origin: sock.origin, url: `ws://127.0.0.1:${port}/${one}` };
  try { sock.send(JSON.stringify({ type: "cg.link", url: local.url, local: true })); } catch { /* closed */ }
  push();
}
// What the ChatGPT desktop app's form takes for this folder ("Connect to a custom MCP", STDIO): this folder's own Node.js and gateway.
const DESKTOP = { name: "BIMja-agent", command: process.execPath, args: [join(HERE, "gateway.mjs")], cwd: REPO };
const hand = () => { if (chosen && state === "running" && tabs.has(chosen.sock)) try { chosen.sock.send(JSON.stringify({ type: "cg.link", url: chosen.url })); } catch { /* closed */ } };
// Never shown or kept: the key, and a name and password inside any address (a proxy set by hand can carry them).
// Also anything that looks like an OpenAI key, whole or masked: OpenAI's own error text quotes the first and last characters of a refused key.
const clean = (s) => (secret ? String(s).split(secret).join("•••") : String(s)).replace(/\bsk-[\w*.…-]{4,}/g, "•••").replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi, "$1•••@").replace(/("proxy_url":")[^"]*/g, "$1•••");
const note = (s) => { for (const l of clean(s).split(/\r?\n/)) if (l.trim() && l !== lines[lines.length - 1]) { lines.push(l.slice(0, 400)); if (lines.length > 60) lines.shift(); } push(); };
// A started tunnel program is not yet a working tunnel. What it reports about its own link to OpenAI (its local health page and its
// log) is passed on in plain words: { state: "wait" | "ok" | "bad" | "unchecked", text }. "unchecked": its health page did not answer, so nothing is known either way. The panel says Connected for "ok" only.
let reach = null, watch = null, proxyAuth = false, lastWords = []; // lastWords: its latest lines of any level, shown if it stops by itself
const setReach = (r) => { if (r && reach && r.state === reach.state && r.text === reach.text) return; if (r?.state === "wait" && reach?.state === "ok") return; reach = r; if (r?.text) note(r.text); else push(); };
function judge(cp) {
  const d = cp.details || {}, code = Number(d.http_status) || 0;
  if (cp.status === "ok") return { state: "ok", text: "The tunnel program is connected to OpenAI." };
  if (cp.status !== "degraded" && !(d.consecutive_failures > 0)) return { state: "wait", text: "" };
  if (code === 401) return { state: "bad", text: "OpenAI refused the tunnel key (401). Check that the whole key was pasted and that it was made in the OpenAI organisation that owns this tunnel. Press Disconnect, then connect again with the right key." };
  if (code === 403) return { state: "bad", text: "OpenAI refused this key for this tunnel (403). The key must be a Restricted key with Tunnels set to Read and Use, and your account needs Read and Use on this tunnel." };
  if (code === 404) return { state: "bad", text: "OpenAI does not know this tunnel ID for this key (404). Check the tunnel ID, and that the key was made in the organisation that owns the tunnel." };
  if (code === 407 || proxyAuth) return { state: "bad", text: "The company proxy asks for a sign-in that the tunnel program cannot give. Ask IT to let this PC reach api.openai.com (port 443) through the proxy without a separate sign-in." };
  if (code) return { state: "bad", text: `OpenAI answered the tunnel program with an error (${code}). It keeps trying.` };
  return { state: "bad", text: "The tunnel program cannot reach api.openai.com. It keeps trying. If the office uses a proxy or a firewall, ask IT to allow api.openai.com (port 443) for this PC." };
}
function watchHealth(port) {
  let misses = 0; clearInterval(watch);
  watch = setInterval(async () => {
    if (!child) return clearInterval(watch);
    let d = null; try { d = await (await fetch(`http://127.0.0.1:${port}/health?details=true`, { signal: AbortSignal.timeout(2000) })).json(); } catch { /* not up yet */ }
    const cp = d?.components?.["control-plane"]; if (cp) setReach(judge(cp)); else if (++misses === 6 && reach?.state === "wait") setReach({ state: "unchecked", text: "The tunnel program is started, but it does not report whether it reached OpenAI. If ChatGPT cannot use BIMja-agent, press Disconnect and connect again." });
  }, 2500); watch.unref?.();
}
// tunnel-client writes one JSON object per line, most of it start-up detail. Shown: warnings and errors, in short. Other programs' lines pass as they are.
function brief(line) {
  let j = null; try { j = JSON.parse(line); } catch { /* plain text */ }
  if (/Proxy Authentication Required/.test(line)) proxyAuth = true;
  if (!j || typeof j !== "object" || typeof j.msg !== "string") return line;
  if (j.msg === "tunnel metadata fetched") setReach({ state: "ok", text: "OpenAI accepted the tunnel ID and the key." });
  const said = `${j.msg}${j.error ? `: ${j.error}` : ""}`; lastWords.push(said); if (lastWords.length > 6) lastWords.shift();
  return /^(warn|warning|error|fatal|panic|dpanic)$/i.test(String(j.level || "")) ? said : "";
}
// The program says the same thing again at every retry: each of its lines is shown once per Connect.
let told = new Set();
const tell = (text) => note(String(text).split(/\r?\n/).map(brief).filter((l) => l && !told.has(l) && told.add(l)).join("\n"));
const ADMIN = existsSync(join(REPO, "ADMIN-REQUEST.txt")) ? "ADMIN-REQUEST.txt" : "plugin/chatgpt/ADMIN-REQUEST.txt"; // where the request to the admins is, in a package and in a clone
const status = (sock) => ({ desktop: DESKTOP, local: { on: !!local, here: !!local && local.sock === sock, window: local?.origin || "" }, adminFile: ADMIN, autostart: autostart(), autostartOther: autostartOther(), canAutostart: !!AUTO, app: APP, reach, state, target, window: chosen?.origin || "", here: !!chosen && chosen.sock === sock, tunnelId: settings().tunnelId || "", tunnelClient: !!findTunnel(), tunnelClientFolder: TC_FOLDER, packages: existsSync(join(REPO, "node_modules", "ws")), log: lines.slice(-12) });
function push() { for (const t of tabs) try { t.send(JSON.stringify({ type: "cg.status", status: status(t) })); } catch { /* closed */ } }
const set = (s, line) => { state = s; if (line) note(line); else push(); };

async function connect({ tunnelId, key, target: where }, sock) {
  if (child || state === "checking") return note("Already connecting or connected.");
  tunnelId = String(tunnelId || "").trim(); key = String(key || "").trim(); lines = [];
  if (where !== "window" && where !== "empty") return set("failed", "Choose where ChatGPT works: this window, or a new, empty one.");
  if (!ID.test(tunnelId)) return set("failed", "That is not a tunnel ID. It is tunnel_ followed by 32 small letters and digits, as shown on the OpenAI Tunnels page.");
  if (!key) return set("failed", "The tunnel key is missing.");
  const tunnel = findTunnel(); if (!tunnel) return set("failed", `OpenAI's tunnel-client was not found. Download the Windows release from the OpenAI Tunnels page and unzip it into ${TC_FOLDER} (a folder named tunnel-client next to the start file).`);
  if (where === "window" && local) { const was = forgetLocal(); if (was && tabs.has(was.sock)) try { was.sock.send(JSON.stringify({ type: "cg.unlink", local: true })); } catch { /* closed */ } } // one way into a window at a time
  save({ tunnelId }); secret = key; forget(); target = where; reach = null; proxyAuth = false; told = new Set(); set("checking", "Checking the tunnel…");
  // tunnel-client splits this command itself; forward slashes keep a Windows path whole whichever way it reads a backslash.
  const fwd = (path) => (WIN ? path.replace(/\\/g, "/") : path);
  let mcp = `"${fwd(process.execPath)}" "${fwd(join(HERE, "gateway.mjs"))}" --app "${APP}"`; // a new, empty window opens at this copy's own address
  if (where === "window") {
    const port = await freePort(), one = randomBytes(18).toString("base64url");
    writeFileSync(LINK_FILE, JSON.stringify({ port, token: one, app: `${sock.origin}/` }), { mode: 0o600 }); try { chmodSync(LINK_FILE, 0o600); } catch { /* Windows keeps it under the user's profile */ }
    chosen = { sock, origin: sock.origin, url: `ws://127.0.0.1:${port}/${one}` }; mcp += ` --link-file "${fwd(LINK_FILE)}"`;
  }
  // tunnel-client serves a small health page of its own, by default on 127.0.0.1:8080, and stops when that port is taken: it gets a free one.
  const health = await freePort(), env = { ...process.env, CONTROL_PLANE_API_KEY: key, BIMJA_CHATGPT_CONFIG: FILE, HEALTH_LISTEN_ADDR: `127.0.0.1:${health}` };
  // It does not read the Windows proxy settings either. The proxy Windows uses for this user is handed to that program alone; the address is never shown.
  const proxy = systemProxy();
  if (proxy.url) { env.TUNNEL_CLIENT_HTTP_PROXY = proxy.url; note("The tunnel program goes out through the proxy that Windows uses for this account."); }
  else if (proxy.script) note("Windows uses an automatic proxy script here, and the proxy could not be read from it. If the tunnel program cannot reach OpenAI, ask IT for the proxy address and set HTTPS_PROXY to it before starting.");
  else if (proxy.source === "environment") note("The tunnel program goes out through the proxy set for this window (HTTPS_PROXY).");
  const step = (args) => new Promise((done) => { const c = spawn(tunnel, args, { env, windowsHide: true }); let out = ""; c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { out += d; }); c.on("error", (e) => done({ code: 1, out: e.message, refused: e.code || "error" })); c.on("close", (code) => done({ code, out })); });
  // The program could not be started at all: that is Windows (or an antivirus), not the key.
  const refused = (r) => { secret = ""; forget(); set("failed", r.refused === "ENOENT" ? `tunnel-client was there a moment ago and is gone (${tunnel}). An antivirus may have removed it. Nothing was connected and the key was not used.`
    : `Windows did not let tunnel-client start (${r.refused}). The program is not signed, so a company PC can block it: ask IT to allow ${tunnel}. Nothing was connected and the key was not used.`); };
  (async () => {
    // --force: a profile from an earlier Connect (another tunnel ID, or another window choice) is replaced, not reused.
    const made = await step(["init", "--force", "--sample", "sample_mcp_stdio_local", "--profile", PROFILE, "--tunnel-id", tunnelId, "--health-listen-addr", `127.0.0.1:${health}`, "--mcp-command", mcp]);
    if (made.refused) return refused(made);
    if (made.code) { tell(made.out.split(/\r?\n/).slice(-6).join("\n")); secret = ""; forget(); return set("failed", "The tunnel program could not write its settings, so nothing was connected. The key was not used."); }
    const check = await step(["doctor", "--profile", PROFILE, "--explain"]);
    if (check.refused) return refused(check);
    // This check is the program's own, on this PC (settings, the BIMja command, its port). It does not ask OpenAI, so it says nothing about the key.
    if (check.code) { const failed = check.out.split(/\r?\n/).filter((l) => /\bFAIL\b|FAILED_CHECKS/.test(l)); tell((failed.length ? failed : check.out.split(/\r?\n/).slice(-8)).join("\n")); secret = ""; forget(); return set("failed", "The tunnel program's own check on this PC failed, so nothing was connected. The key was not used."); }
    lastWords = []; reach = { state: "wait", text: "" }; // nothing is known yet: the panel says Connected only once the program reports it
    child = spawn(tunnel, ["run", "--profile", PROFILE], { env, windowsHide: true }); const mine = child;
    // Whole lines only: a chunk can end in the middle of the key, and a half key would pass the blanking.
    for (const stream of [child.stdout, child.stderr]) { let held = ""; stream.on("data", (d) => { held += d; const cut = held.lastIndexOf("\n"); if (cut >= 0) { tell(held.slice(0, cut)); held = held.slice(cut + 1); } }); stream.on("end", () => { if (held) tell(held); held = ""; }); }
    child.on("error", (e) => { if (child === mine) child = null; refused({ refused: e.code || "error" }); });
    child.on("close", (code) => { if (child === mine) child = null; setImmediate(() => { if (!child) secret = ""; }); if (!child) { forget(); reach = null; } if (state === "failed") return; if (state !== "stopping" && code) note(lastWords.join("\n")); set(state === "stopping" ? "idle" : code ? "failed" : "idle", state === "stopping" ? "Disconnected." : `The tunnel stopped (exit ${code}).`); });
    set("running", where === "window" ? "The tunnel program is started. ChatGPT works in the BIMja window where Connect was pressed. Leave the start window open." : "The tunnel program is started. ChatGPT works in a new, empty BIMja window that opens at its first request. Leave the start window open.");
    watchHealth(health);
    hand();
  })();
}
function stop() { if (!child) { forget(); return set("idle"); } state = "stopping"; try { child.kill(); } catch { /* gone */ } }

const token = randomBytes(18).toString("base64url");
// One start window per folder. A running one is found through a file that only this user can read (~/.bimja/chatgpt-start.json:
// its port and a random secret, per folder), and it must prove that it holds that secret: /who answers a challenge with a keyed
// hash. So another program on this computer, or another user of it, cannot pose as this user's start window and name an address to open.
const FOLDER = createHash("sha256").update(WIN ? REPO.toLowerCase() : REPO).digest("hex").slice(0, 16), STARTS = join(dirname(FILE), "chatgpt-start.json");
const starts = () => { try { const j = JSON.parse(readFileSync(STARTS, "utf8")); return j && typeof j === "object" ? j : {}; } catch { return {}; } };
const nonce = randomBytes(24).toString("base64url"), proof = (key, challenge, app) => createHmac("sha256", key).update(`${challenge}|${app}`).digest("hex");
let settled = false; // the app's address is final: until then a second start waits
const KEEPER = Number(opt("keeper", 0)), keepers = new Set(Number.isInteger(KEEPER) && KEEPER > 0 ? [KEEPER] : []); // --keeper: see the end of this file
const http = createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1"), c = u.searchParams.get("c") || "";
  if (req.method === "GET" && u.pathname === "/who" && /^[\w-]{16,64}$/.test(c)) { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); return res.end(JSON.stringify({ ready: settled, app: settled ? APP : "", proof: settled ? proof(nonce, c, APP) : "" })); }
  // Another gateway of the desktop app found this unseen server and uses it too: it stays for as long as any of them lives.
  // Only a program that can read this user's chatgpt-start.json can ask (the keyed hash), and only an unseen server keeps a list.
  if (req.method === "GET" && u.pathname === "/keep" && /^[\w-]{16,64}$/.test(c)) { const pid = Number(u.searchParams.get("pid")), want = Buffer.from(proof(nonce, c, `keep|${pid}`), "hex"), have = Buffer.from(String(u.searchParams.get("p") || ""), "hex");
    const ok = Number.isInteger(pid) && pid > 0 && have.length === want.length && timingSafeEqual(have, want); if (ok && keepers.size) keepers.add(pid);
    res.writeHead(ok ? 204 : 403, { "cache-control": "no-store" }); return res.end(); }
  res.writeHead(404); res.end();
});
const OPEN = !opt("no-open", false); // --no-open: started at sign-in, or by a test; the app is served or started all the same
function browse(url) {
  const [cmd, args] = process.env.BIMJA_BROWSER ? [process.env.BIMJA_BROWSER, [url]] : WIN ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the link is printed */ }
}
{
  const mine = starts()[FOLDER];
  if (mine && Number.isInteger(mine.port) && mine.port > 0 && mine.port < 65536 && typeof mine.nonce === "string") {
    let first = null;
    for (let i = 0; i < 80 && !first; i++) { // a first start that is still finding its address is waited for (it may be starting the app)
      const c = randomBytes(18).toString("base64url"); let got = null;
      try { got = await (await fetch(`http://127.0.0.1:${mine.port}/who?c=${c}`, { signal: AbortSignal.timeout(1500) })).json(); } catch { break; } // nothing there: the file is from a start window that is gone
      if (!got || typeof got !== "object") break;
      if (!got.ready) { await new Promise((r) => setTimeout(r, 500)); continue; }
      const want = Buffer.from(proof(mine.nonce, c, String(got.app)), "hex"), have = Buffer.from(String(got.proof || ""), "hex");
      if (have.length !== want.length || !timingSafeEqual(have, want)) break; // not this user's start window
      first = got;
    }
    // Only a local http address is opened, written out again from its parts: nothing an answer could smuggle in reaches the command line.
    let u = null; try { u = new URL(first?.app); } catch { /* not an address */ }
    if (u && u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) {
      const app = `http://${u.hostname}${/^\d+$/.test(u.port) ? `:${u.port}` : ""}/`;
      if (OPEN) browse(`${app}#chatgpt=ws://127.0.0.1:${mine.port}/pair`);
      log(`BIMja's start window for this folder is already running (it may be minimised on the taskbar), so no second one was started.\n${OPEN ? "BIMja was opened in the browser" : "BIMja is"} at ${app} (Settings, ChatGPT connection). This window can be closed.`);
      process.exit(0);
    }
  }
}
const { WebSocketServer } = await import("ws");
const wss = new WebSocketServer({ server: http, verifyClient: ({ origin, req }) => allowed(origin) && (req.url === `/${token}` || req.url === "/pair") });
wss.on("error", () => {}); // a taken port is handled below
// The usual port lets Settings in an already open BIMja find this window; if it is taken, the private link still works.
await new Promise((r) => { http.once("error", () => { log(`port ${PORT} is in use (is another start window open?), using a free one`); http.listen(0, "127.0.0.1", r); }); http.listen(PORT, "127.0.0.1", r); });
const remember = (on) => { try { const all = starts(); if (on) all[FOLDER] = { port: http.address().port, nonce, pid: process.pid }; else if (all[FOLDER]?.nonce === nonce) delete all[FOLDER]; else return;
  mkdirSync(dirname(STARTS), { recursive: true }); writeFileSync(STARTS, JSON.stringify(all), { mode: 0o600 }); try { chmodSync(STARTS, 0o600); } catch { /* Windows keeps it under the user's profile */ } } catch { /* a second start then opens a second window, as before */ } };
remember(true);
wss.on("connection", (sock, req) => {
  tabs.add(sock); sock.origin = String(req.headers.origin || ""); push();
  sock.on("message", (buf) => { let m; try { m = JSON.parse(buf); } catch { return; } if (m.type === "cg.connect") connect(m, sock).catch((e) => set("failed", e.message)); else if (m.type === "cg.stop") stop(); else if (m.type === "cg.autostart") setAutostart(m.on === true); else if (m.type === "cg.local") chooseLocal(m.on === true, sock).catch((e) => note(e.message));
    // A reloaded window asks whether the address it still holds is the desktop app's: if so it is that window again.
    else if (m.type === "cg.local.have") { if (local && typeof m.url === "string" && m.url === local.url) { local.sock = sock; sock.send(JSON.stringify({ type: "cg.link", url: local.url, local: true })); push(); } else sock.send(JSON.stringify({ type: "cg.local.none" })); } else if (m.type === "cg.status") push(); });
  sock.on("close", () => { tabs.delete(sock); });
});

// The app: this copy's own. Another program, or another copy of BIMja, may already sit at the address: that is never used
// silently. An unzipped package (no node_modules/vite) serves its built app from dist, to this computer only, for as long as
// this window is open, and knows its own build by dist/version.txt. A clone starts its dev server.
const vite = join(REPO, "node_modules", "vite", "bin", "vite.js"), dist = join(REPO, "dist"), packed = !existsSync(vite) && existsSync(join(dist, "index.html"));
const read = async (u) => { try { const r = await fetch(u, { signal: AbortSignal.timeout(1500) }); return r.ok ? await r.text() : ""; } catch { return null; } };
/** What answers there: "none", "ours" (this folder's own app and build), "bimja" (BIMja, which copy cannot be told) or "other". */
async function whoAt(base) {
  const page = await read(base); if (page === null) return "none"; if (!/<title>BIMja\b/.test(page)) return "other";
  if (!packed) return "bimja";
  let mine = null; try { mine = readFileSync(join(dist, "version.txt"), "utf8"); } catch { /* an old build */ }
  return mine && (await read(new URL("version.txt", base))) === mine ? "ours" : "other";
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json", ".bin": "application/octet-stream" };
const serve = (port) => new Promise((done) => {
  const site = createServer((req, res) => {
    let rel; try { rel = decodeURIComponent(new URL(req.url, APP).pathname); } catch { res.writeHead(400); return res.end(); }
    let file = resolve(dist, `.${rel}`); if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403); return res.end(); }
    try { if (statSync(file).isDirectory()) file = join(file, "index.html"); statSync(file); } catch { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "x-content-type-options": "nosniff" });
    if (req.method === "HEAD") return res.end(); createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });
  site.once("error", () => done(false)); site.listen(port, "127.0.0.1", () => done(true));
});
{
  const u = new URL(APP), near = /^(localhost|127\.0\.0\.1)$/.test(u.hostname), first = Number(u.port || 80), at = (p) => `${u.protocol}//${u.hostname}:${p}/`;
  let who = near ? await whoAt(APP) : "bimja";
  if (who === "other") { // never use what is there: take the next address where nothing answers
    const was = APP; let moved = false;
    for (let p = first + 1; p <= first + 20 && !moved; p++) { const there = await whoAt(at(p)); if (there === "none" || there === "ours") { APP = at(p); moved = true; who = there; } }
    if (!moved) { log(`${was} is used by another program or another copy of BIMja, and no address near it is free. Close that program, or start with --app http://localhost:<port>/.`); process.exit(1); }
    log(`${was} is used by another program or another copy of BIMja. It is not used: this BIMja is at ${APP} instead.`);
  }
  if (who === "bimja" && near) log(`BIMja already answers at ${APP} and is used. If that is another copy of BIMja, close it and start again.`);
  if (who === "ours") log(`This folder's BIMja is already served at ${APP}.`);
  if (who === "none" && packed) { if (await serve(Number(new URL(APP).port || 80))) log(`BIMja is served from this folder at ${APP}`); else { log(`Could not serve BIMja at ${APP}. Start with --app http://localhost:<port>/ to use another port.`); process.exit(1); } }
  else if (who === "none" && existsSync(vite)) {
    log(`starting BIMja at ${APP}`); const v = new URL(APP);
    spawn(process.execPath, [vite, "--port", v.port || "80", "--strictPort", "--host", v.hostname], { cwd: REPO, env: { ...process.env, BIMJA_NO_RELOAD: "1" }, stdio: "ignore", detached: true, windowsHide: true }).on("error", (e) => log(e.message)).unref();
    for (let i = 0; i < 60 && (await read(APP)) === null; i++) await new Promise((r) => setTimeout(r, 500));
  }
}
settled = true;
const url = `${APP}#chatgpt=ws://127.0.0.1:${http.address().port}/${token}`;
if (OPEN) browse(url);
log(OPEN ? `BIMja opens on Settings, ChatGPT connection. In a BIMja that is already open: Settings, ChatGPT connection, Look again.\nIf nothing opened, use this link (private, this computer only):\n  ${url}`
  : `Started without opening a browser tab. Open ${APP} in the browser, then Settings, ChatGPT connection.\nOr use this link (private, this computer only):\n  ${url}`);
log("Leave this window open while ChatGPT is connected. Close it to disconnect.");
const bye = () => { try { child?.kill(); } catch { /* gone */ } forget(); forgetLocal(); remember(false); process.exit(0); };
process.on("SIGINT", bye); process.on("SIGTERM", bye); process.on("SIGHUP", bye); // SIGHUP: the window was closed with its X
// --keeper <process id>: started unseen by the gateway for the ChatGPT desktop app (local.mjs). It ends when that program has
// ended, so nothing is left running that the person cannot see. A tunnel that the person connected from here is not cut off.
if (keepers.size) setInterval(() => { for (const k of keepers) try { process.kill(k, 0); } catch (e) { if (e.code === "ESRCH") keepers.delete(k); } if (!keepers.size && !child) bye(); }, 3000);
