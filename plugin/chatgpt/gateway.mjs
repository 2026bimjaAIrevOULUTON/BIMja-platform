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

// What ChatGPT reads to choose a tool. A tool without readOnlyHint is treated as a write and asks the person first, so
// only tools that change nothing (no file, no project, no running job) are listed here. When in doubt, leave it out.
export const READ_ONLY = new Set(["bimja_commands", "render_engines", "render_looks", "render_estimate", "render_status", "render_wait", "render_cloud_status",
  "render_hardware", "render_route", "render_frames_preview", "gltf_inspect", "usd_status", "bimja_inspect", "viz_project", "viz_find_elements",
  "render_studio_commands", "render_studio_check", "render_studio_context", "render_studio_diagnostics", "render_studio_receipt", "render_studio_setups",
  "studio_skills", "studio_skill", "studio_status", "studio_projects"]);
const WHEN = [
  [/^bimja_commands$/, "Use this when you need the name, arguments or an example of a BIMja modelling command before running it; always call it before bimja_batch for a command you have not used in this chat."],
  [/^bimja_batch$/, "Use this when the person asks to create, change, check, measure, export or look at anything in the BIMja model (walls, floors, levels, families, clashes, schedules, drawings, views). Do not use it for rendered pictures or films: those are the render_ and viz_ tools."],
  [/^render_studio_/, "Use this when the person works in the BIMja Rendering Studio page they have open (materials, views, camera paths, films from an exported model). Read render_studio_context first and show a dry run before a real run."],
  [/^render_/, "Use this when the person wants path-traced stills, videos or panoramas from a job file. Order: render_engines, render_estimate (tell the person frames and time), render_start, render_wait."],
  [/^viz_/, "Use this when preparing a model for pictures or a walkthrough in a viz project inside the workspace folder: read viz_project first, then set materials, visibility, viewpoints or paths, then viz_render_jobs."],
  [/^studio_/, "Use this when the person wants to open or steer the BIMja Render web app on their PC, or to read its role skills."],
  [/^(usd_|gltf_|bimja_compile|bimja_inspect)/, "Use this when the person brings a model file (OpenUSD, GLB or glTF, a .bimja file) from the workspace folder to check or convert before a viz project is made from it."],
];
/** A tool as ChatGPT should see it: the app's own description, when to use it, and a truthful read-only mark. */
export function dress(t) {
  const when = WHEN.find(([re]) => re.test(t.name))?.[1], ro = READ_ONLY.has(t.name);
  return { ...t, description: when && !t.description.includes("Use this when") ? `${t.description} ${when}` : t.description, annotations: { ...(t.annotations || {}), readOnlyHint: ro, openWorldHint: t.annotations?.openWorldHint ?? /cloud|skills_check|skills_install/.test(t.name) } };
}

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
add("render", cfg.render, join("bin", "bimja-render.mjs"), ["mcp"], { guarded: true, cwd: WORK, env: { BIMJA_PROJECTS: join(WORK, "projects") }, hide: cfg.navisworks ? null : /^(navisworks_|bimja_library$)/ });

// The first 512 characters stand alone (ChatGPT may read only those); the rest is the order of work in detail.
export const INSTRUCTIONS = [
  "BIMja on the person's PC, two apps. Modelling (the BIMja platform): call bimja_commands to find a command, then bimja_batch to run it in the BIMja tab the person watches; lengths are millimetres; a change may wait for the person to press Apply. Pictures and films (the BIMja rendering app): viz_project, then viz_set_* edits, then viz_render_jobs, render_estimate (tell the person frames and time) and render_start. Files are reachable only inside the workspace folder. Never guess a command name.",
  `Workspace folder: ${WORK}. A call that names a path outside it is refused; ask the person to copy the file in.`,
  "Modelling in detail: bimja_commands with no arguments lists the domains; with search or domain it gives arguments and an example. Send steps that build on each other in one bimja_batch with apply: true; report what the result says, not what you intended. After a refusal, read the reason and fix the arguments instead of retrying.",
  "Rendering in detail: a model file becomes a viz project with viz_project_update (check a GLB with gltf_inspect, OpenUSD with usd_status first). viz_find_elements checks a selector before a change. render_wait returns the outputs. render_cloud_start runs on GitHub under the person's account: ask first. The render_studio_ tools act on the studio page the person has open: read render_studio_context, show render_studio_run with dry_run: true, then run.",
  "Renders are presentation images of a model, not survey or engineering outputs. Say what was verified and what was not.",
].join("\n");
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
  if (!s.tools) { const r = await ask(s, "tools/list", {}); s.tools = (r.result?.tools || []).filter((t) => !s.hide?.test(t.name)).map(dress); }
  return s.tools;
}

async function handle(m) {
  const { id, method, params } = m; const reply = (result) => out({ jsonrpc: "2.0", id, result });
  const text = (t, isError = true) => reply({ isError, content: [{ type: "text", text: t }] });
  if (method === "initialize") { init = params; return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja", version: "1.0.0" },
    instructions: INSTRUCTIONS }); }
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
