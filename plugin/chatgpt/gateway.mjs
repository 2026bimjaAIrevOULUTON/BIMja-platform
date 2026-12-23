#!/usr/bin/env node
// BIMja-agent for ChatGPT: one MCP server (stdio) in front of the BIMja platform (and, only when the settings file
// names it, the BIMja rendering app). No dependencies. Started by OpenAI's tunnel-client (see start.mjs), never listening on
// a port itself.
//
// What it keeps away from the chat, because everything that passes here goes through OpenAI:
//   - the platform runs on a private link (--port 0): it opens its own new, empty BIMja tab and never attaches to a
//     tab that is already open with another project, unless the person chose that window themselves in Settings,
//     ChatGPT connection (--link-file): then it works in that window and in no other;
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
import { localChoice, localLinkFile } from "./local.mjs";

const argv = process.argv.slice(2);
const cfgFile = argv.includes("--config") ? argv[argv.indexOf("--config") + 1] : process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
let cfg = {}; try { cfg = JSON.parse(readFileSync(cfgFile, "utf8")); } catch (e) { process.stderr.write(`[bimja-gateway] no settings at ${cfgFile}: ${e.message}\n`); }
const WORK = resolve(cfg.workspace || join(homedir(), "BIMja-ChatGPT")); // the rendering app's folder; made only when that app is served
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
  [/^bimja_connect$/, "Use this when BIMja is not open yet, or a call answered that the app is not connected; it opens the BIMja tab on the person's PC."],
  [/^bimja_commands$/, "Use this when you need the name, arguments or an example of a BIMja modelling command before running it; always call it before bimja_batch for a command you have not used in this chat."],
  [/^bimja_batch$/, "Use this when the person asks to create, change, check, measure, export or look at anything in the BIMja model (walls, floors, levels, families, clashes, schedules, drawings, views, IFC)."],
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
  servers.push({ name, dir, cmd: () => [join(dir, script), ...(typeof args === "function" ? args() : args)], ...opts, child: null, waiting: new Map(), tools: null, n: 0 });
}
const HERE = fileURLToPath(new URL(".", import.meta.url)), REPO = resolve(HERE, "..", "..");
// With no settings file the gateway serves the repository it sits in, and the rendering app when it is the folder next to it.
// The folder it sits in comes first: a settings file written by an earlier copy (a folder since moved or deleted) must not win.
if (existsSync(join(REPO, "mcp", "bimja-mcp.mjs"))) cfg.platform = REPO;
// The rendering app is not part of the plugin; it is served only when the settings file names its folder (render).
// --link-file (set by connect.mjs when the person chose "this window" in Settings): the platform then works in that window only.
const LINK_FILE = argv.includes("--link-file") ? argv[argv.indexOf("--link-file") + 1] : "";
// --app (set by connect.mjs): the address of the BIMja this copy serves, where a new, empty window is opened.
const APP_AT = argv.includes("--app") ? argv[argv.indexOf("--app") + 1] : "";
// Started with nothing but its own path (the ChatGPT desktop app's local server, STDIO): then the window is the person's choice
// in Settings, ChatGPT connection, "ChatGPT desktop app", which the start window writes to a file of its own (local.mjs). Read
// again while this runs, so the choice can be made or taken back at any time; with no choice it is a new, empty BIMja window.
const BARE = !LINK_FILE && !APP_AT && !cfg.platformArgs;
let choice = ""; // the text of that file as it was when the platform was started
add("platform", cfg.platform, join("mcp", "bimja-mcp.mjs"), () => [...(cfg.platformArgs || ["--compact", "--port", "0"]), ...(APP_AT ? ["--app", APP_AT] : []), ...(LINK_FILE ? ["--link-file", LINK_FILE] : choice ? ["--link-file", localLinkFile()] : [])]);
add("render", cfg.render, join("bin", "bimja-render.mjs"), ["mcp"], { guarded: true, cwd: WORK, env: { BIMJA_PROJECTS: join(WORK, "projects") }, hide: cfg.navisworks ? null : /^(navisworks_|bimja_library$)/ });
if (cfg.render) mkdirSync(join(WORK, "projects"), { recursive: true });

// The first 512 characters stand alone (ChatGPT may read only those); the rest is the order of work in detail.
const PLATFORM_NOTES = [
  "BIMja-agent: the BIMja platform on the person's PC. Call bimja_commands to find a command (with no arguments it lists the domains; with search or domain it gives arguments and an example), then bimja_batch to run it in the BIMja tab the person watches. Lengths are millimetres. A change may wait for the person to press Apply: say it is waiting, not done. Never guess a command name or argument. Report what the result returned.",
  "Send steps that build on each other in one bimja_batch with apply: true. After a refusal, read the reason and fix the arguments instead of retrying the same call. Reads (describe, measure, list, check) and view commands go through bimja_batch too.",
  "State what was verified and what was not.",
];
const RENDER_NOTES = [
  `The BIMja rendering app is also connected. Its files are reachable only inside the workspace folder ${WORK}; a path outside it is refused.`,
  "Rendering order: viz_project, then viz_set_* edits, then viz_render_jobs, render_estimate (tell the person frames and time), render_start, render_wait. render_cloud_start runs on GitHub under the person's account: ask first. The render_studio_ tools act on the studio page the person has open: read render_studio_context and show a dry run before a real run. Renders are presentation images, not survey or engineering outputs.",
];
export const instructions = (withRender) => [...PLATFORM_NOTES, ...(withRender ? RENDER_NOTES : [])].join("\n");
let init = null;
function start(s) {
  if (s.child) return;
  // BIMJA_KEEPER: what this server starts for itself (BIMja's local server, in an unzipped package) lives as long as this gateway.
  s.child = spawn(process.execPath, s.cmd(), { cwd: s.cwd || s.dir, env: { ...process.env, BIMJA_KEEPER: String(process.pid), ...(s.env || {}) }, stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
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
const stop = (s) => new Promise((done) => { const c = s.child; if (!c) return done(); c.once("exit", () => done()); try { c.kill(); } catch { done(); } });
/** The person's choice of window, taken up when it changed: the platform is started again for the chosen window, or for a new one. */
let looking = null;
const follow = () => (looking ||= (async () => {
  const p = servers.find((x) => x.name === "platform"); if (!BARE || !p) return;
  const now = await localChoice(); if (now === choice) return;
  choice = now; log(now ? "the person chose a BIMja window for the desktop app: working in that window only" : "no BIMja window is chosen any more: a new, empty one opens at the next request");
  await stop(p); if (now) start(p); // a chosen window connects as soon as the platform listens
})().catch((e) => log(e.message)).finally(() => { looking = null; }));
async function toolsOf(s) {
  if (!s.tools) { const r = await ask(s, "tools/list", {}); s.tools = (r.result?.tools || []).filter((t) => !s.hide?.test(t.name)).map(dress); }
  return s.tools;
}

async function handle(m) {
  const { id, method, params } = m; const reply = (result) => out({ jsonrpc: "2.0", id, result });
  const text = (t, isError = true) => reply({ isError, content: [{ type: "text", text: t }] });
  if (method === "initialize") { init = params; return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja-agent", title: "BIMja-agent", version: "1.0.0" },
    instructions: instructions(servers.some((x) => x.name === "render")) }); }
  if (typeof method === "string" && method.startsWith("notifications/")) return;
  if (method === "ping") return reply({});
  if (method === "tools/list") { const all = []; for (const s of servers) try { all.push(...await toolsOf(s)); } catch (e) { log(`${s.name}: ${e.message}`); } return reply({ tools: all }); }
  if (method === "tools/call") {
    let owner = null; for (const s of servers) if ((await toolsOf(s).catch(() => [])).some((t) => t.name === params?.name)) { owner = s; break; }
    if (!owner) return text(`unknown tool ${params?.name}`);
    if (owner.name === "platform") await follow();
    if (owner.guarded) { const bad = firstOutside(params.arguments); if (bad) return text(`Refused: "${bad}" is outside the ChatGPT workspace folder ${WORK}. Only files and projects inside that folder can be used from this chat. The person can copy what is needed into it.`); }
    const r = await ask(owner, "tools/call", params);
    return r.error ? out({ jsonrpc: "2.0", id, error: r.error }) : reply(r.result);
  }
  if (id !== undefined) out({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  log(`workspace ${WORK}; serving ${servers.map((s) => s.name).join(" and ") || "nothing (check the settings file)"}`);
  // A chosen window connects as soon as the platform listens, so it is started now and not at the first request.
  if (LINK_FILE) for (const x of servers) if (x.name === "platform") try { start(x); } catch (e) { log(e.message); }
  if (BARE) { follow(); setInterval(follow, 3000).unref(); }
  const rl = readline.createInterface({ input: process.stdin }); const busy = new Set();
  rl.on("line", (line) => { let m; try { m = JSON.parse(line); } catch { return; } const job = handle(m).catch((e) => { if (m.id !== undefined) out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: e.message } }); }); busy.add(job); job.finally(() => busy.delete(job)); });
  rl.on("close", async () => { await Promise.allSettled([...busy]); for (const s of servers) try { s.child?.kill(); } catch { /* gone */ } process.exit(0); });
}
