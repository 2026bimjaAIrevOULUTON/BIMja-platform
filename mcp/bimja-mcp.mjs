#!/usr/bin/env node
// BIMja MCP server (stdio). One command layer, two modes:
//   attached (default): works in the BIMja tab open in your browser, so you and the agent share one model, with
//                       attribution, proposals and locks. The first command finds the open tab, or starts and opens
//                       BIMja when there is none (mcp/link.mjs).
//   --headless:         runs the same engine in Node, no browser (authoring, schedules, scripts).
// Usage in an MCP client config:  { "command": "node", "args": ["mcp/bimja-mcp.mjs"] }
// Options: --headless  --app <url>  --port <n> (default 47615; 0: a private port and a one-time link)
//          --open (connect at start, not at the first command)  --no-launch (never open a browser)
//          --compact (a few general tools instead of one per command, for clients that load every tool up front)
//          --apply (agent writes apply directly, for headless batch runs)
//          --revit ws://127.0.0.1:<port>/<token>  (headless: drive Revit through the BIMja Bridge add-in; attached mode pairs in the tab)
import { readFileSync } from "node:fs";
import readline from "node:readline";
import { REGISTRY, byName } from "../src/commands/registry.js";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { findCommands } from "./agent-core.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const HEADLESS = !!opt("headless", false);
const APP = opt("app", process.env.BIMJA_APP || ""); // none given: this copy's local app, else the hosted one
const PORT = Number(opt("port", process.env.BIMJA_PORT || 47615));
const COMPACT = !!opt("compact", false);
// --link-file: the window the person chose (Settings, ChatGPT connection). The file names the port, a one-time key and that
// window's address; only that window connects, and no other tab is opened. A missing or broken file is ignored.
const CHOSEN = (() => { const f = opt("link-file", ""); if (!f || f === true) return null;
  try { const j = JSON.parse(readFileSync(String(f), "utf8")); if (Number.isInteger(j.port) && j.port > 0 && /^[\w-]{16,}$/.test(j.token || "") && new URL(j.app).origin) return j; } catch { /* below */ }
  process.stderr.write(`[bimja-mcp] ${f} does not name a window: using a new, empty BIMja tab\n`); return null; })();
const LAUNCH = !opt("no-launch", false) && !CHOSEN;
const APPLY = !!opt("apply", false);
const log = (...a) => process.stderr.write(`[bimja-mcp] ${a.join(" ")}\n`); // stdout is the MCP channel

let clientName = "agent";
let bus = null, link = null;

if (HEADLESS) {
  bus = installCore(new Bus()); await bus.scanReady;
  for (const r of REGISTRY) if (r.needs === "viewer") bus.register(r.name, () => { throw Object.assign(new Error(`${r.name} needs the browser view; run attached (without --headless) and open the BIMja tab`), { code: "unavailable" }); }, { kind: "read" });
  try { await (await import("../src/author/kernel.js")).loadKernel(); } catch (e) { log(`geometry kernel unavailable: ${e.message}`); }
  log("headless mode: engine running in Node");
  const revitUrl = opt("revit", process.env.BIMJA_REVIT || "");
  if (revitUrl && revitUrl !== true) {
    const { connectRevit } = await import("../src/revit/link.js"); const WS = globalThis.WebSocket || (await import("ws")).default;
    try { connectRevit(bus, String(revitUrl), { WS, client: "bimja-mcp", onStatus: (l) => log(l.connected ? `Revit bridge: ${l.revit || "connected"}${l.document ? ` · ${l.document}` : ""}` : "Revit bridge disconnected") }); }
    catch (e) { log(`Revit bridge: ${e.message}`); }
  }
} else {
  const { openLink } = await import("./link.mjs");
  link = await openLink(CHOSEN ? { app: CHOSEN.app, port: CHOSEN.port, token: CHOSEN.token, name: () => clientName, log } : { app: APP && APP !== true ? String(APP) : undefined, port: PORT, name: () => clientName, log });
  if (CHOSEN) log("attached mode. Works in the BIMja window the person chose in Settings, ChatGPT connection."); else
  log(`attached mode. BIMja opens by itself at the first command. To open it yourself, use this link (it carries a one-time token, keep it to yourself):\n  ${link.url}`);
  if (opt("open", false)) link.ensure().catch((e) => log(e.message));
}

const NO_TAB = () => CHOSEN ? "BIMja is not connected. The person chose one BIMja window for this chat and it is closed or disconnected: ask them to open BIMja, Settings, ChatGPT connection, and connect again." : `BIMja is not connected. ${LAUNCH ? "It was opened in the browser but did not answer: if the browser asks to allow local network access, the user should allow it" : "The user should open it"}. Link: ${link.url}`;
async function run(name, args) {
  const { dry_run, apply, rev, session, ...rest } = args || {};
  const cmd = { name, args: rest, dry_run, apply: apply ?? APPLY, rev, session: session || `mcp-${clientName}-${Date.now().toString(36)}`, actor: `agent:${clientName}` };
  if (HEADLESS) { try { for (const c of name === "script" ? rest.commands || [] : [{ name, args: rest }]) await bus.prepare?.[c?.name]?.(c.args); } catch { /* the command says what is missing */ } const r = bus.execute(cmd); try { return r.data?.then ? { ...r, data: await r.data } : r; } catch (e) { return { ok: false, rev: bus.rev, changed: [], refusals: [{ code: e.code || "bad_arg", message: e.message }] }; } }
  if (!await link.ensure({ launch: LAUNCH })) return { ok: false, rev: null, changed: [], refusals: [{ code: "unavailable", message: NO_TAB() }] };
  // A part of the app that is still loading (the DWG reader is about 10 MB) refuses without changing anything: wait for it instead of handing "try again" to the agent.
  for (let i = 0; ; i++) { const r = await link.execute(cmd), no = r.refusals?.[0]; if (r.ok || i >= 20 || no?.code !== "unavailable" || !/\b(is|are) loading\b/.test(no.message || "")) return r; await new Promise((d) => setTimeout(d, 3000)); }
}

/** Long id lists are cut in replies: the count says it all, and the agent does not wait for (or pay for) thousands of ids. */
function brief(r) {
  const cut = (l) => (Array.isArray(l) && l.length > 100 ? [...l.slice(0, 20), `… ${l.length} in all`] : l);
  return !r || typeof r !== "object" ? r : { ...r, ...(r.changed ? { changed: cut(r.changed) } : {}), ...(r.diff ? { diff: { added: cut(r.diff.added), removed: cut(r.diff.removed), modified: cut(r.diff.modified) } } : {}) };
}

// ---------- tools that are not commands ----------
const EXTRA = {
  bimja_connect: { attached: true, description: "Connect to the BIMja app on this computer: finds the tab that is already open, or starts and opens BIMja when there is none. Every other tool does this by itself; call this to check the connection or to open the app for the user.",
    inputSchema: { type: "object", properties: { launch: { type: "boolean", description: "false: only look for an open tab" } } },
    async run(a) { const r = await link.ensure({ launch: LAUNCH && a.launch !== false }); if (!r) return { ok: false, refusals: [{ code: "unavailable", message: a.launch === false ? "No BIMja tab is open." : NO_TAB() }] };
      const d = await run("describe", {}); return { ok: true, ...r, ...(await link.status()), project: d.data }; } },
  bimja_batch: { description: "Run several BIMja commands in one call, in order: much faster than one call each. Reads and view commands may be mixed with writes. Stops at the first refusal unless keep_going. All writes undo as one step. Without apply, each write is its own proposal, checked against the model as it is now: for steps that build on each other pass apply:true, or use one \"script\" command.",
    inputSchema: { type: "object", required: ["commands"], properties: { commands: { type: "array", items: { type: "object", required: ["name"], properties: { name: { type: "string" }, args: { type: "object", additionalProperties: true } } } }, apply: { type: "boolean" }, dry_run: { type: "boolean" }, keep_going: { type: "boolean" } } },
    async run(a) { const session = `mcp-${clientName}-${Date.now().toString(36)}`, results = []; const list = Array.isArray(a.commands) ? a.commands : [];
      for (const c of list) { const r = byName[c?.name] ? await run(c.name, { session, apply: a.apply, dry_run: a.dry_run, ...(c.args || {}) }) : { ok: false, refusals: [{ code: "unknown_command", message: `unknown command "${c?.name}"` }] };
        results.push({ name: c?.name, ...brief(r) }); if (!r.ok && !a.keep_going) break; }
      return { ok: results.length === list.length && results.every((r) => r.ok), ran: results.length, of: list.length, results }; } },
  bimja_commands: { compact: true, description: "Find BIMja commands: with no arguments the domains and names; with search or domain, matching commands with their arguments and an example.",
    inputSchema: { type: "object", properties: { search: { type: "string" }, domain: { type: "string" } } }, run: async (a) => ({ ok: true, ...findCommands(a) }) },
};
const extras = Object.entries(EXTRA).filter(([, t]) => !(t.attached && HEADLESS) && !(t.compact && !COMPACT));

const META = { dry_run: { type: "boolean", description: "Validate and return the diff without changing anything" },
  apply: { type: "boolean", description: "Apply directly instead of proposing (headless/batch runs; a person may still be asked)" },
  rev: { type: "number", description: "The model rev you read; a newer model refuses with stale_rev plus a diff" },
  session: { type: "string", description: "Group several calls so they undo as one step" } };
function tools() {
  const own = extras.map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema }));
  if (COMPACT) return own;
  return own.concat(REGISTRY.filter((r) => !(HEADLESS && r.needs === "viewer")).map((r) => ({
    name: r.name,
    description: `${r.help}${r.status === "stub" ? "" : ""}. Domain: ${r.domain}. Refusals: ${(r.refusals || []).join(", ")}.${r.example ? ` Example args: ${JSON.stringify(r.example)}` : ""}`,
    inputSchema: { type: "object", additionalProperties: true,
      properties: { ...Object.fromEntries(Object.entries(r.args || {}).map(([k, v]) => [k, { description: String(v) }])), ...(r.kind === "read" || r.kind === "view" ? {} : META) } },
  })));
}

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n"); }
function error(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n"); }

const rl = readline.createInterface({ input: process.stdin });
let busy = 0;
rl.on("line", async (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  busy++;
  try {
    if (method === "initialize") {
      clientName = String(params?.clientInfo?.name || "agent").replace(/[^\w.-]/g, "").slice(0, 32) || "agent"; link?.rename();
      reply(id, { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja", version: "0.3.0" },
        instructions: `BIMja: agentic BIM delivery in the browser, from brief to handover. Call "commands" to learn the surface and "describe" for the model. Your writes are proposals a person applies unless you pass apply:true. Units: mm.${HEADLESS ? " Headless mode." : " You connect to the app the user has open; if none is open, the first command opens it. Send work in batches: script for writes that belong together, bimja_batch for a mix. The user can set changes to apply directly in the bar at the top left of the view."}` });
    } else if (method === "notifications/initialized" || method?.startsWith("notifications/")) { /* no reply */ }
    else if (method === "ping") reply(id, {});
    else if (method === "tools/list") reply(id, { tools: tools() });
    else if (method === "tools/call") {
      const name = params?.name; const extra = extras.find(([n]) => n === name)?.[1];
      if (extra) { const r = await extra.run(params.arguments || {}); return reply(id, { isError: !r.ok, content: [{ type: "text", text: JSON.stringify(r) }] }); }
      if (!byName[name]) return reply(id, { isError: true, content: [{ type: "text", text: `unknown tool ${name}` }] });
      const r = await run(name, params.arguments || {});
      if (name === "render" && r.ok && typeof r.data === "string" && r.data.startsWith("data:image/png;base64,"))
        return reply(id, { content: [{ type: "image", data: r.data.split(",")[1], mimeType: "image/png" }, { type: "text", text: JSON.stringify({ ok: true, rev: r.rev }) }] });
      reply(id, { isError: !r.ok, content: [{ type: "text", text: JSON.stringify(brief(r)) }] });
    } else if (id !== undefined) error(id, -32601, `method not found: ${method}`);
  } catch (e) { if (id !== undefined) error(id, -32603, e.message); }
  finally { busy--; }
});
// The client has gone: let the port go too, so the next agent can hold it.
rl.on("close", async () => { while (busy) await new Promise((r) => setTimeout(r, 50)); if (link) { link.close(); process.exit(0); } });
