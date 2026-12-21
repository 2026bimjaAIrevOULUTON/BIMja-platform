// A stand-in for the Claude Code command line program, for tests/agent-chat.mjs: same flags in, same JSON lines out.
// It reads the MCP config it was given, calls the BIMja tools like the real program would, and never calls a model.
import { readFileSync } from "node:fs";
const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("9.9.9 (fake)"); process.exit(0); }
const val = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1]; };
const cfg = JSON.parse(readFileSync(val("--mcp-config"), "utf8")).mcpServers.bimja;
const system = readFileSync(val("--append-system-prompt-file"), "utf8");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
let n = 0; const rpc = async (method, params) => (await (await fetch(cfg.url, { method: "POST", headers: { "content-type": "application/json", ...cfg.headers }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) })).json()).result;
let prompt = ""; for await (const d of process.stdin) prompt += d;
const session = val("--resume") || "sess-1";
out({ type: "system", subtype: "init", session_id: session });
if (/not signed in/.test(prompt)) { out({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login", session_id: session }); process.exit(1); }
await rpc("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "fake" } });
const tools = (await rpc("tools/list", {})).tools.map((t) => t.name);
const call = async (id, name, input) => {
  out({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `mcp__bimja__${name}`, input }] } });
  const r = await rpc("tools/call", { name, arguments: input });
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: r.content, is_error: !!r.isError }] } });
  return r;
};
if (/remember/.test(prompt)) await call("t0", "bimja_memory_save", { note: "Storeys are 3.2 m" });
await call("t1", "bimja_commands", { search: "walls" });
await call("t2", "bimja_run", { name: "walls", args: { points: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]], closed: true } });
await call("t3", "bimja_run", { name: "door", args: { wall: "nope", offset: 1 } });
const text = `Done. tools=${tools.join(",")} resumed=${!!val("--resume")} memory=${/Storeys are 3\.2 m/.test(system)} mode=${/review mode/.test(system) ? "ask" : "apply"}`;
for (const part of [text.slice(0, 5), text.slice(5)]) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: part } } });
out({ type: "assistant", message: { content: [{ type: "text", text }] } });
out({ type: "result", subtype: "success", is_error: false, result: text, session_id: session, total_cost_usd: 0 });
