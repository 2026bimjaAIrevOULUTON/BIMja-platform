#!/usr/bin/env node
// BIMja gateway for ChatGPT: one MCP server (stdio) in front of the BIMja platform and the BIMja rendering app, so a
// single tunnel serves both. No dependencies. Started by OpenAI's tunnel-client (see start.mjs), never listening on
// a port itself.
//
// What it keeps away from the chat, because everything that passes here goes through OpenAI:
//   - the platform runs on a private link (--port 0): it opens its own new, empty BIMja tab and never attaches to a
//     tab that is already open with another project;
//   - the rendering app works in a separate workspace folder (its projects folder and working folder), and a call
//     that names a file or folder outside that workspace is refused here, before it reaches the app;
//   - the Navisworks tools (they act on whatever model is open in Navisworks) are left out unless asked for.
// Settings: ~/.bimja/chatgpt.json  {platform, render?, workspace, navisworks?, platformArgs?}  (or --config <file>)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path, { isAbsolute, join, relative, resolve } from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const cfgFile = argv.includes("--config") ? argv[argv.indexOf("--config") + 1] : process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
let cfg = {}; try { cfg = JSON.parse(readFileSync(cfgFile, "utf8")); } catch (e) { process.stderr.write(`[bimja-gateway] no settings at ${cfgFile}: ${e.message}\n`); }
const WORK = resolve(cfg.workspace || join(homedir(), "BIMja-ChatGPT"));
mkdirSync(join(WORK, "projects"), { recursive: true });
const log = (m) => process.stderr.write(`[bimja-gateway] ${m}\n`);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");

/** A path the chat may name: inside the workspace. Web addresses and plain words are not paths. */
export function outside(value, work = WORK) {
  if (typeof value !== "string" || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  const looksAbsolute = isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\") || value.startsWith("~");
  const climbs = /(^|[\\/])\.\.([\\/]|$)/.test(value);
  if (!looksAbsolute && !climbs) return false;
  if (value.startsWith("~") || value.startsWith("\\\\")) return true;
  const drive = /^[a-zA-Z]:[\\/]/.test(value), P = drive ? path.win32 : path; // a Windows path is judged as one on any system
  const v = drive || P === path.win32 ? value : value.replace(/\\/g, "/");
  const rel = P.relative(work, P.resolve(work, v));
  return rel.startsWith("..") || P.isAbsolute(rel);
}
const firstOutside = (v) => (v && typeof v === "object" ? Object.values(v).map(firstOutside).find(Boolean) : outside(v) ? v : null);

const servers = [];
function add(name, dir, script, args, opts = {}) {
  if (!dir) return; if (!existsSync(join(dir, script))) return log(`${name}: ${join(dir, script)} not found, left out`);
  servers.push({ name, dir, cmd: [join(dir, script), ...args], ...opts, child: null, waiting: new Map(), tools: null, n: 0 });
}
const HERE = fileURLToPath(new URL(".", import.meta.url)), REPO = resolve(HERE, "..", "..");
// With no settings file the gateway serves the repository it sits in, and the rendering app when it is the folder next to it.
if (!cfg.platform && existsSync(join(REPO, "mcp", "bimja-mcp.mjs"))) cfg.platform = REPO;
if (cfg.render === undefined && cfg.platform) cfg.render = ["BIMja-Rendering-And-viz-platform-", "BIMja-Rendering-And-viz-platform--main", "BIMja-Rendering-And-viz-platform"].map((n) => join(resolve(cfg.platform, ".."), n)).find((d) => existsSync(join(d, "bin", "bimja-render.mjs")));
add("platform", cfg.platform, join("mcp", "bimja-mcp.mjs"), cfg.platformArgs || ["--compact", "--port", "0"]);
add("render", cfg.render, join("bin", "bimja-render.mjs"), ["mcp"], { guarded: true, cwd: WORK, env: { BIMJA_PROJECTS: join(WORK, "projects") }, hide: cfg.navisworks ? null : /^navisworks_/ });

let init = null;
function start(s) {
  if (s.child) return;
  s.child = spawn(process.execPath, s.cmd, { cwd: s.cwd || s.dir, env: { ...process.env, ...(s.env || {}) }, stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  s.child.stdin.on("error", () => {});
  s.child.on("exit", (c) => { log(`${s.name} stopped (${c})`); s.child = null; s.tools = null; for (const [, r] of s.waiting) r({ error: { code: -32000, message: `${s.name} stopped` } }); s.waiting.clear(); });
  readline.createInterface({ input: s.child.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } const r = s.waiting.get(m.id); if (r) { s.waiting.delete(m.id); r(m); } });
  s.ready = ask(s, "initialize", { protocolVersion: init?.protocolVersion || "2025-06-18", capabilities: {}, clientInfo: { name: "chatgpt" } }, true)
    .then(() => s.child?.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n"));
}
function ask(s, method, params, raw = false) {
  const go = () => new Promise((res) => { const id = `g${++s.n}`; s.waiting.set(id, res); s.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  if (raw) return go(); start(s); return s.ready.then(go);
}
async function toolsOf(s) {
  if (!s.tools) { const r = await ask(s, "tools/list", {}); s.tools = (r.result?.tools || []).filter((t) => !s.hide?.test(t.name)); }
  return s.tools;
}

async function handle(m) {
  const { id, method, params } = m; const reply = (result) => out({ jsonrpc: "2.0", id, result });
  const text = (t, isError = true) => reply({ isError, content: [{ type: "text", text: t }] });
  if (method === "initialize") { init = params; return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja", version: "1.0.0" },
    instructions: `BIMja on the person's computer: the BIMja platform (${servers.some((s) => s.name === "platform") ? "bimja_commands finds a command, bimja_batch or the command tools run it in the BIMja tab the person watches" : "not connected"}) and the BIMja rendering app (${servers.some((s) => s.name === "render") ? "render_*, viz_* and related tools" : "not connected"}). Files and projects are only reachable inside the workspace folder ${WORK}. Lengths are millimetres in the platform unless a command says otherwise. A platform change may wait for the person to apply it on screen.` }); }
  if (typeof method === "string" && method.startsWith("notifications/")) return;
  if (method === "ping") return reply({});
  if (method === "tools/list") { const all = []; for (const s of servers) try { all.push(...await toolsOf(s)); } catch (e) { log(`${s.name}: ${e.message}`); } return reply({ tools: all }); }
  if (method === "tools/call") {
    let owner = null; for (const s of servers) if ((await toolsOf(s).catch(() => [])).some((t) => t.name === params?.name)) { owner = s; break; }
    if (!owner) return text(`unknown tool ${params?.name}`);
    if (owner.guarded) { const bad = firstOutside(params.arguments); if (bad) return text(`Refused: "${bad}" is outside the ChatGPT workspace folder ${WORK}. Only files and projects inside that folder can be used from this chat. The person can copy what is needed into it.`); }
    const r = await ask(owner, "tools/call", params);
    return r.error ? out({ jsonrpc: "2.0", id, error: r.error }) : reply(r.result);
  }
  if (id !== undefined) out({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  log(`workspace ${WORK}; serving ${servers.map((s) => s.name).join(" and ") || "nothing (check the settings file)"}`);
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => { let m; try { m = JSON.parse(line); } catch { return; } handle(m).catch((e) => { if (m.id !== undefined) out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: e.message } }); }); });
  rl.on("close", () => { for (const s of servers) try { s.child?.kill(); } catch { /* gone */ } process.exit(0); });
}
