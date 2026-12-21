#!/usr/bin/env node
// BIMja Agent companion: puts a chat with a coding agent inside the BIMja tab, with no API key.
// It runs on the person's own computer and drives the command line agent they installed and signed in to themselves
// (Claude Code or Codex, unmodified). Sign-in happens in that program's own flow; this file never reads a credential.
//
//   node mcp/bimja-agent.mjs --open            start, and open BIMja with a one-time link
//   options: --app <url>  --port <n>  --provider claude|codex  --model <name>  --state <dir>
//
// Three local channels, all on 127.0.0.1 and token-protected:
//   tab  <-> companion   WebSocket /<token>      chat messages out, commands in (the same bridge bimja-mcp uses)
//   agent -> companion   POST /mcp (Bearer)      the agent's four tools (see agent-core.mjs)
//   companion -> agent   a child process per turn, JSON lines on stdout
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import readline from "node:readline";
import { PROVIDERS, MODES, systemPrompt, turnArgs, turnInput, makeParser, handleMcp, memoryFor, looksLikeLogin } from "./agent-core.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const APP = String(opt("app", process.env.BIMJA_APP || "https://2026bimjaairevouluton.github.io/BIMja-platform/"));
const PORT = Number(opt("port", process.env.BIMJA_AGENT_PORT || 0));
const STATE = String(opt("state", process.env.BIMJA_AGENT_STATE || join(homedir(), ".bimja", "agent")));
const MODEL = opt("model", process.env.BIMJA_AGENT_MODEL || "") === true ? "" : String(opt("model", process.env.BIMJA_AGENT_MODEL || ""));
const ALLOWED_ORIGINS = new Set([new URL(APP).origin, "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8080", "http://127.0.0.1:8080"]);
const log = (...a) => process.stderr.write(`[bimja-agent] ${a.join(" ")}\n`);
const WIN = process.platform === "win32";

mkdirSync(join(STATE, "work"), { recursive: true });
const stateFile = join(STATE, "state.json");
let saved = { sessions: {}, memory: {} };
try { saved = { sessions: {}, memory: {}, ...JSON.parse(readFileSync(stateFile, "utf8")) }; } catch { /* first run */ }
const persist = () => { try { writeFileSync(stateFile, JSON.stringify(saved, null, 1), { mode: 0o600 }); } catch (e) { log(`could not save state: ${e.message}`); } };

// ---------- which agents are installed ----------
const binOf = (p) => process.env[PROVIDERS[p].env] || PROVIDERS[p].bin;
// A .mjs/.js path (tests, wrappers) runs with this Node; anything else is the program itself.
const launch = (p, args) => { const b = binOf(p); return /\.(mjs|js)$/.test(b) ? [process.execPath, [b, ...args]] : [b, args]; };
function detect() {
  return Object.values(PROVIDERS).map((p) => {
    const [cmd, args] = launch(p.id, p.version);
    let version = null; try { const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 8000, shell: WIN && !cmd.endsWith(".exe") && cmd !== process.execPath }); if (r.status === 0) version = (r.stdout || "").trim().split("\n")[0].slice(0, 60); } catch { /* not installed */ }
    return { id: p.id, label: p.label, installed: version != null, version, install: p.install, login_hint: p.loginHint };
  });
}
let providers = detect();
const wanted = opt("provider", process.env.BIMJA_AGENT_PROVIDER || "");
let provider = PROVIDERS[wanted] ? wanted : (providers.find((p) => p.installed)?.id || "claude");
let mode = "ask";

// ---------- the tab ----------
const tabToken = randomBytes(18).toString("base64url"), mcpToken = randomBytes(24).toString("base64url");
let tab = null, pending = new Map(), nextId = 1, turn = null, project = "default";
const ACTOR = "agent:chat";
const sendTab = (o) => { if (tab && tab.readyState === 1) tab.send(JSON.stringify(o)); };
const chat = (ev) => sendTab({ type: "chat", ev });
const projectKey = () => String(project || "default").slice(0, 120);
const sessionKey = () => `${provider}:${projectKey()}`;
const memory = () => memoryFor(saved.memory, projectKey(), persist);
const status = () => ({ providers, provider, mode, modes: MODES, model: MODEL || null, busy: !!turn, has_session: !!saved.sessions[sessionKey()], memory: memory().list() });

function runInTab(name, args, { dry_run } = {}) {
  if (!tab) return Promise.resolve({ ok: false, rev: null, changed: [], refusals: [{ code: "unavailable", message: "The BIMja tab is not connected." }] });
  const id = nextId++;
  const cmd = { name, args, dry_run, apply: mode === "apply", session: turn?.session || `chat-${Date.now().toString(36)}`, actor: ACTOR };
  return new Promise((resolve) => {
    pending.set(id, resolve); sendTab({ id, type: "execute", cmd });
    setTimeout(() => { if (pending.delete(id)) resolve({ ok: false, refusals: [{ code: "unavailable", message: "the tab did not answer in 60 s" }] }); }, 60000);
  });
}

// ---------- one chat turn ----------
function startTurn(text) {
  if (turn) return chat({ type: "done", ok: false, error: "The agent is still working on the last message. Stop it first." });
  const info = providers.find((p) => p.id === provider);
  if (!info?.installed) return chat({ type: "done", ok: false, setup: true, error: `${PROVIDERS[provider].label} is not installed on this computer. Install it (${PROVIDERS[provider].install}), sign in with \`${PROVIDERS[provider].loginHint}\`, then press Check again.` });
  const sessionId = saved.sessions[sessionKey()] || null;
  const system = systemPrompt({ mode, memory: memory().list(), project: projectKey() === "default" ? "" : projectKey() });
  const cfg = join(STATE, "mcp.json");
  writeFileSync(cfg, JSON.stringify({ mcpServers: { bimja: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${mcpToken}` } } } }), { mode: 0o600 });
  try { chmodSync(cfg, 0o600); } catch { /* Windows */ }
  const systemFile = join(STATE, "system.txt"); writeFileSync(systemFile, system, { mode: 0o600 });
  const [cmd, args] = launch(provider, turnArgs(provider, { mcpConfigPath: cfg, mcpUrl, systemFile, sessionId, model: MODEL }));
  let child;
  try { child = spawn(cmd, args, { cwd: join(STATE, "work"), env: { ...process.env, BIMJA_AGENT_MCP_TOKEN: mcpToken }, stdio: ["pipe", "pipe", "pipe"], shell: WIN && cmd !== process.execPath && !cmd.endsWith(".exe") }); }
  catch (e) { return chat({ type: "done", ok: false, error: `Could not start ${PROVIDERS[provider].label}: ${e.message}` }); }
  const t = (turn = { child, session: `chat-${Date.now().toString(36)}`, done: false, stderr: "", provider, key: sessionKey(), resumed: !!sessionId });
  const parse = makeParser(provider);
  const finish = (ev) => { if (t.done) return; t.done = true; if (turn === t) turn = null; chat(ev); };
  chat({ type: "start", provider, resumed: t.resumed });
  child.on("error", (e) => finish({ type: "done", ok: false, setup: e.code === "ENOENT", error: e.code === "ENOENT" ? `${PROVIDERS[provider].label} was not found on this computer.` : `Could not run ${PROVIDERS[provider].label}: ${e.message}` }));
  child.stderr.on("data", (d) => { t.stderr = (t.stderr + d).slice(-4000); });
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    for (const ev of parse(m)) {
      if (ev.type === "session") { saved.sessions[t.key] = ev.id; persist(); continue; }
      if (ev.type === "done") { if (!ev.ok && t.resumed && /no conversation found|session.*not found|no rollout found/i.test(ev.error || "")) { delete saved.sessions[t.key]; persist(); ev.error = "The earlier conversation could not be reopened, so a new one will start. Send the message again."; } finish(ev); continue; }
      chat(ev);
    }
  });
  child.on("close", (code) => {
    if (t.stopped) return finish({ type: "done", ok: false, stopped: true, error: "Stopped." });
    const err = t.stderr.trim().split("\n").slice(-3).join(" ").slice(0, 500);
    finish({ type: "done", ok: false, login: looksLikeLogin(err), error: err || `${PROVIDERS[provider].label} ended without an answer (exit ${code}).` });
  });
  child.stdin.on("error", () => {});
  child.stdin.end(turnInput(provider, { system, text, sessionId, mode, memory: memory().list() }));
}
function stopTurn() { if (!turn) return; turn.stopped = true; try { turn.child.kill(WIN ? undefined : "SIGINT"); } catch { /* gone */ } const t = turn; setTimeout(() => { try { if (!t.done) t.child.kill("SIGKILL"); } catch { /* gone */ } }, 3000); }

function onTabMessage(m) {
  if (m.id != null && "result" in m) { const p = pending.get(m.id); if (p) { pending.delete(m.id); p(m.result); } return; }
  if (m.type === "chat.status") { if (m.project != null) project = String(m.project).replace(/[\u0000-\u001f]/g, " ").trim() || "default"; if (m.refresh) providers = detect(); return sendTab({ type: "chat.status", status: status() }); }
  if (m.type === "chat.set") {
    if (turn) return sendTab({ type: "chat.status", status: status() });
    if (PROVIDERS[m.provider]) provider = m.provider; if (MODES[m.mode]) mode = m.mode;
    return sendTab({ type: "chat.status", status: status() });
  }
  if (m.type === "chat.send") {
    if (m.project != null) project = String(m.project).replace(/[\u0000-\u001f]/g, " ").trim() || "default";
    const text = String(m.text || "").slice(0, 20000).trim(); if (!text) return;
    const ctx = m.context && typeof m.context === "object" ? `\n\n[App state: ${JSON.stringify(m.context).slice(0, 600)}]` : "";
    return startTurn(text + ctx);
  }
  if (m.type === "chat.stop") return stopTurn();
  if (m.type === "chat.new") { if (turn) stopTurn(); delete saved.sessions[sessionKey()]; persist(); return sendTab({ type: "chat.status", status: status() }); }
  if (m.type === "chat.forget") { m.all ? memory().clear() : memory().forget(String(m.match || "")); return sendTab({ type: "chat.status", status: status() }); }
  if (m.type === "chat.login") {
    // The program's own sign-in, in its own browser window. Nothing about the account passes through here.
    if (!PROVIDERS[m.provider]) return;
    const [cmd, args] = launch(m.provider, PROVIDERS[m.provider].login);
    try { const c = spawn(cmd, args, { stdio: "inherit", shell: WIN && cmd !== process.execPath && !cmd.endsWith(".exe") }); c.on("error", (e) => chat({ type: "note", text: `Could not start sign-in: ${e.message}. Run \`${PROVIDERS[m.provider].loginHint}\` in a terminal.` })); c.on("close", () => chat({ type: "note", text: "Sign-in window closed. Send your message again." })); }
    catch (e) { chat({ type: "note", text: `Could not start sign-in: ${e.message}` }); }
    return chat({ type: "note", text: `Sign-in for ${PROVIDERS[m.provider].label} opened in your browser. If nothing opened, run \`${PROVIDERS[m.provider].loginHint}\` in a terminal.` });
  }
}

// ---------- HTTP (the agent's MCP endpoint) and WebSocket (the tab) on one loopback port ----------
const http = createServer((req, res) => {
  const end = (code, body, type = "application/json") => { res.writeHead(code, { "content-type": type }); res.end(body); };
  const host = String(req.headers.host || "");
  // Loopback only, by name as well as by socket; a browser page (which sends Origin) is never the agent.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || req.headers.origin) return end(403, '{"error":"forbidden"}');
  if (req.url !== "/mcp") return end(404, '{"error":"not found"}');
  if (req.headers.authorization !== `Bearer ${mcpToken}`) return end(401, '{"error":"unauthorized"}');
  if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }); return res.end(); }
  let body = "", size = 0;
  req.on("data", (d) => { size += d.length; if (size > 8e6) req.destroy(); else body += d; });
  req.on("end", async () => {
    let msg; try { msg = JSON.parse(body); } catch { return end(400, JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })); }
    try {
      const ctx = { run: runInTab, memory: memory() };
      const out = Array.isArray(msg) ? (await Promise.all(msg.map((m) => handleMcp(m, ctx)))).filter(Boolean) : await handleMcp(msg, ctx);
      if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
      end(200, JSON.stringify(out));
    } catch (e) { end(200, JSON.stringify({ jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32603, message: e.message } })); }
  });
});
const { WebSocketServer } = await import("ws");
const wss = new WebSocketServer({ server: http, verifyClient: ({ origin, req }) => ALLOWED_ORIGINS.has(origin) && req.url === `/${tabToken}` });
await new Promise((r) => http.listen(PORT, "127.0.0.1", r));
const port = http.address().port;
const mcpUrl = `http://127.0.0.1:${port}/mcp`;
const connectUrl = `${APP}#bimja=ws://127.0.0.1:${port}/${tabToken}`;
wss.on("connection", (sock) => {
  if (tab) tab.close(4000, "another tab connected");
  tab = sock; log("BIMja tab connected");
  sock.send(JSON.stringify({ type: "hello", actor: ACTOR, chat: status() }));
  sock.on("message", (buf) => { let m; try { m = JSON.parse(buf); } catch { return; } try { onTabMessage(m); } catch (e) { log(`message error: ${e.message}`); } });
  sock.on("close", () => { if (tab === sock) { tab = null; for (const [, p] of pending) p({ ok: false, refusals: [{ code: "unavailable", message: "the BIMja tab closed" }] }); pending.clear(); } log("BIMja tab disconnected"); });
});

const found = providers.filter((p) => p.installed).map((p) => `${p.label} ${p.version}`).join(", ");
log(found ? `found: ${found}` : "no agent found yet: install Claude Code or Codex and sign in, then press Check again in the chat");
log(`open BIMja with this link (it carries a one-time token, keep it to yourself):\n  ${connectUrl}`);
if (opt("open", false)) {
  const c = WIN ? ["cmd", ["/c", "start", "", connectUrl]] : process.platform === "darwin" ? ["open", [connectUrl]] : ["xdg-open", [connectUrl]];
  try { spawn(c[0], c[1], { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch (e) { log("could not open a browser:", e.message); }
}
const bye = () => { if (turn) try { turn.child.kill(); } catch { /* gone */ } process.exit(0); };
process.on("SIGINT", bye); process.on("SIGTERM", bye);
