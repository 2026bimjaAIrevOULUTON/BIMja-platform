// BIMja-agent's tools as the page itself serves them over the online link (chatgpt-online.js, relay/). The same three
// tools as the tunnel route (plugin/chatgpt/gateway.mjs in front of mcp/bimja-mcp.mjs --compact); tests/online-link.mjs
// holds the two lists against each other. No browser API here, so Node can load it (tests, scripts/relay-tools.mjs).
import { REGISTRY, byName } from "../commands/registry.js";

export const VERSION = "1.0.0";
export const INSTRUCTIONS = [
  "BIMja-agent: the BIMja platform in the person's browser. Call bimja_commands to find a command (with no arguments it lists the domains; with search or domain it gives arguments and an example), then bimja_batch to run it in the BIMja window the person connected and watches. Lengths are millimetres. A change may wait for the person to press Apply in BIMja unless they chose to apply directly; say so when a result is a proposal.",
  "Send steps that build on each other in one bimja_batch with apply: true. After a refusal, read the reason and fix the arguments instead of retrying the same call. Reads (describe, measure, list, check) and view commands go through bimja_batch too.",
  "When a call answers that no BIMja window is connected, ask the person to open BIMja, Settings, ChatGPT connection, Online link, and press Connect; you cannot open it for them.",
  "State what was verified and what was not.",
].join("\n");

const tool = (name, description, when, inputSchema, readOnlyHint) => ({ name, description: `${description} ${when}`, inputSchema, annotations: { readOnlyHint, openWorldHint: false } });
export const TOOLS = [
  tool("bimja_connect", "Check the BIMja window the person connected to this chat: says whether it answers and describes the project open in it.",
    "Use this when a call answered that BIMja is not connected, or to see what is open before the first change.", { type: "object", properties: {} }, true),
  tool("bimja_batch", "Run several BIMja commands in one call, in order: much faster than one call each. Reads and view commands may be mixed with writes. Stops at the first refusal unless keep_going. All writes undo as one step. Without apply, each write is its own proposal, checked against the model as it is now: for steps that build on each other pass apply:true, or use one \"script\" command.",
    "Use this when the person asks to create, change, check, measure, export or look at anything in the BIMja model (walls, floors, levels, families, clashes, schedules, drawings, views, IFC).",
    { type: "object", required: ["commands"], properties: { commands: { type: "array", items: { type: "object", required: ["name"], properties: { name: { type: "string" }, args: { type: "object", additionalProperties: true } } } }, apply: { type: "boolean" }, dry_run: { type: "boolean" }, keep_going: { type: "boolean" } } }, false),
  tool("bimja_commands", "Find BIMja commands: with no arguments the domains and names; with search or domain, matching commands with their arguments and an example.",
    "Use this when you need the name, arguments or an example of a BIMja modelling command before running it; always call it before bimja_batch for a command you have not used in this chat.",
    { type: "object", properties: { search: { type: "string" }, domain: { type: "string" } } }, true),
];

/** The same search as mcp/agent-core.mjs findCommands. */
export function findCommands({ search, domain } = {}) {
  const live = REGISTRY.filter((r) => r.status === "live");
  if (!search && !domain) { const by = {}; for (const r of live) (by[r.domain] ||= []).push(r.name); return { domains: by, hint: "Call again with search or domain to get arguments and examples." }; }
  const words = String(search || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const hit = live.filter((r) => (!domain || r.domain === domain) && (!words.length || words.every((w) => r.name.includes(w) || r.help.toLowerCase().includes(w) || r.domain.includes(w))));
  return { count: hit.length, commands: hit.slice(0, 40).map((r) => ({ name: r.name, domain: r.domain, kind: r.kind || "write", help: r.help, args: r.args, example: r.example, needs: r.needs })) };
}

const MAX = 400000; // characters of one answer; more than that is cut, with a note, so one call cannot flood the chat
const cut = (l) => (Array.isArray(l) && l.length > 100 ? [...l.slice(0, 20), `… ${l.length} in all`] : l);
const brief = (r) => (!r || typeof r !== "object" ? r : { ...r, ...(r.changed ? { changed: cut(r.changed) } : {}), ...(r.diff ? { diff: { added: cut(r.diff.added), removed: cut(r.diff.removed), modified: cut(r.diff.modified) } } : {}) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function result(r) {
  let s = JSON.stringify(r ?? { ok: false, refusals: [{ code: "unavailable", message: "no result" }] });
  if (s.length > MAX) s = JSON.stringify({ ok: !!r.ok, truncated: true, note: `The answer was ${s.length} characters, too long to return whole. Ask for less (a filter, a kind, one element) or use a narrower command.`, start: s.slice(0, 20000) });
  return { isError: !r?.ok, content: [{ type: "text", text: s }] };
}

/**
 * Runs one tool call. `run(name, args, {dry_run, apply, session})` runs a command in this window and resolves to its
 * result; `direct()` says whether the person chose that changes apply at once. Always resolves to an MCP tool result.
 */
export async function callTool(name, a, { run, direct = () => false, waitMs = 3000 } = {}) {
  a = a && typeof a === "object" ? a : {};
  // A part of the app that is still loading refuses without changing anything: wait for it instead of handing "try again" to the chat.
  const one = async (cmd, args, o) => { for (let i = 0; ; i++) { let r; try { r = await run(cmd, args, o); } catch (e) { r = { ok: false, rev: null, changed: [], refusals: [{ code: "bad_arg", message: e.message }] }; }
    const no = r?.refusals?.[0]; if (r?.ok || i >= 20 || no?.code !== "unavailable" || !/\b(is|are) loading\b/.test(no.message || "")) return r; await sleep(waitMs); } };
  try {
    if (name === "bimja_commands") return result({ ok: true, ...findCommands(a) });
    if (name === "bimja_connect") { const d = await one("describe", {}, {}); return result({ ok: !!d?.ok, connected: true, project: d?.data, ...(d?.ok ? {} : { refusals: d?.refusals }) }); }
    if (name === "bimja_batch") {
      const session = `online-${Date.now().toString(36)}`, list = Array.isArray(a.commands) ? a.commands : [], results = [];
      for (const c of list) {
        const r = byName[c?.name] ? await one(c.name, c.args && typeof c.args === "object" ? c.args : {}, { session, apply: !!a.apply || direct(), dry_run: !!a.dry_run })
          : { ok: false, refusals: [{ code: "unknown_command", message: `unknown command "${c?.name}"` }] };
        results.push({ name: c?.name, ...brief(r) }); if (!r?.ok && !a.keep_going) break;
      }
      return result({ ok: results.length === list.length && results.every((r) => r.ok), ran: results.length, of: list.length, results });
    }
    return { isError: true, content: [{ type: "text", text: `unknown tool ${name}` }] };
  } catch (e) { return result({ ok: false, refusals: [{ code: "bad_arg", message: e.message }] }); }
}
