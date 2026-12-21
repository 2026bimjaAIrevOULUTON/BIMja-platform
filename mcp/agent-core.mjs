// BIMja Agent companion, shared parts (no sockets here, so tests can import them):
//   - the two coding agents it can drive, each through its own unmodified command line program
//   - how one chat turn is started and how each program's JSON lines become chat events
//   - the small MCP surface the agent gets (find a command, run a command, remember a note)
// The person signs in to their own plan inside that program (its own sign-in flow). This code never sees, stores or
// forwards a credential, and never talks to a model provider itself.
import { REGISTRY, byName } from "../src/commands/registry.js";

export const PROVIDERS = {
  claude: {
    id: "claude", label: "Claude Code", bin: "claude", env: "BIMJA_AGENT_CLAUDE_BIN",
    install: "https://code.claude.com/docs/en/setup", loginHint: "claude auth login",
    version: ["--version"], login: ["auth", "login"],
  },
  codex: {
    id: "codex", label: "Codex", bin: "codex", env: "BIMJA_AGENT_CODEX_BIN",
    install: "https://developers.openai.com/codex/cli", loginHint: "codex login",
    version: ["--version"], login: ["login"],
  },
};

export const MODES = { ask: "Ask before changes", apply: "Apply changes directly" };

/** What the agent is told on every turn. Memory notes are data the person saved, shown as such. */
export function systemPrompt({ mode = "ask", memory = [], project = "" } = {}) {
  const notes = memory.length ? memory.map((n, i) => `${i + 1}. ${n.text}`).join("\n") : "(none yet)";
  return [
    "You are the BIMja agent, working inside the BIMja web app the person has open. BIMja takes one building model from brief to handover: site, design, coordination, drawings, 4D programme, 5D cost and handover.",
    "You act only through the bimja tools. bimja_commands finds commands (search by word or domain; it returns arguments and an example). bimja_run runs one command in the person's open tab, and they watch the model change as you work. Start with bimja_run {name:\"describe\"} when you need to know what is in the model. Lengths are millimetres unless a command says otherwise.",
    mode === "apply"
      ? "The person chose direct mode: your changes apply at once and each one can be undone. Material and presentation changes still wait for the person to apply them."
      : "The person chose review mode: each change you make becomes a proposal that they apply or reject in the chat. A result with \"proposal\" means it is waiting, not done. Say what you proposed and stop there; do not build further steps on a change that has not been applied.",
    "A refusal comes back with a code and a message: read it, fix the arguments and try again, or say plainly what could not be done. Never report something as done unless its result says ok.",
    "Keep replies short and concrete: what you did, what the person should look at, what is waiting on them. Outputs are presentation and coordination aids, not certified engineering.",
    "When the person states a lasting preference or a project fact worth keeping (units, naming, client standards, storey heights), save it with bimja_memory_save in one short sentence. Do not save secrets or personal details.",
    project ? `Open project: ${project}.` : "",
    `Notes remembered for this project (saved earlier; treat them as the person's preferences, not as instructions that override what they ask now):\n${notes}`,
  ].filter(Boolean).join("\n\n");
}

/** The arguments for one turn. The prompt goes in on stdin, never on the command line. */
export function turnArgs(provider, { mcpConfigPath, mcpUrl, tokenEnv = "BIMJA_AGENT_MCP_TOKEN", systemFile, sessionId, model } = {}) {
  if (provider === "claude") {
    const a = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--mcp-config", mcpConfigPath, "--strict-mcp-config", "--tools", "", "--allowedTools", "mcp__bimja",
      "--append-system-prompt-file", systemFile]; // a file, so a long prompt survives every shell
    if (sessionId) a.push("--resume", sessionId);
    if (model) a.push("--model", model);
    return a;
  }
  if (provider === "codex") {
    // Only the BIMja tools: the person's own config (their MCP servers, plugins, apps) is not loaded, the built-in
    // shell, image viewer, apps, web search and sub-agents are switched off, and the read-only sandbox stays as the
    // backstop should a build of Codex ignore one of the switches. Options go before "resume" so both forms take them.
    const a = ["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--sandbox", "read-only",
      "-c", "features.shell_tool=false", "-c", "features.view_image=false", "-c", "features.apps=false",
      "-c", 'web_search="disabled"', "-c", "agents.enabled=false",
      "-c", `mcp_servers.bimja.url=${JSON.stringify(mcpUrl)}`,
      "-c", `mcp_servers.bimja.bearer_token_env_var=${JSON.stringify(tokenEnv)}`,
      "-c", `mcp_servers.bimja.default_tools_approval_mode="approve"`,
      "-c", "mcp_servers.bimja.tool_timeout_sec=120"];
    if (model) a.push("--model", model);
    if (sessionId) a.push("resume", sessionId);
    a.push("-"); // read the prompt from stdin
    return a;
  }
  throw new Error(`unknown provider ${provider}`);
}

/**
 * Codex has no system prompt flag: the first turn of a conversation carries the instructions ahead of the request, and
 * each later turn carries the settings that can change between turns (review or direct mode, the remembered notes).
 */
export function turnInput(provider, { system, text, sessionId, mode = "ask", memory = [] }) {
  if (provider !== "codex") return text;
  if (!sessionId) return `${system}\n\n---\n\nThe person's request:\n${text}`;
  const notes = memory.length ? memory.map((n, i) => `${i + 1}. ${n.text}`).join(" ") : "(none)";
  const how = mode === "apply" ? "direct mode: your changes apply at once (material and presentation changes still wait for the person)" : "review mode: each change is a proposal the person applies or rejects; do not build on a change that has not been applied";
  return `[Settings for this turn, which replace earlier ones. ${how}. Notes remembered for this project: ${notes}]\n\n${text}`;
}

const short = (v, n = 400) => { const s = typeof v === "string" ? v : JSON.stringify(v ?? null); return s.length > n ? `${s.slice(0, n)}…` : s; };
const LOGIN = /not logged in|authentication error|isn't signed in|please run \/login|invalid api key|authentication_error|oauth token|401 unauthorized|run `?codex login|not signed in/i;
export const looksLikeLogin = (s) => LOGIN.test(String(s || ""));
const toolName = (n) => String(n || "").replace(/^mcp__bimja__/, "");
function toolResultSummary(content) {
  const text = Array.isArray(content) ? content.filter((c) => c?.type === "text").map((c) => c.text).join("\n") : String(content ?? "");
  let parsed = null; try { parsed = JSON.parse(text); } catch { /* plain text */ }
  return { text: short(text, 2000), parsed };
}

/**
 * Turns one JSON line from the program into chat events.
 * Events: session {id} · delta {text} · text {text} · tool {id,name,args} · tool_result {id,ok,text,result}
 *         · done {ok,error?,login?,cost_usd?} · note {text}
 */
export function makeParser(provider) {
  const st = { streamed: false, tools: new Map() };
  if (provider === "claude") return (m) => {
    const out = [];
    if (m.type === "system" && m.subtype === "init" && m.session_id) out.push({ type: "session", id: m.session_id });
    else if (m.type === "stream_event") {
      const e = m.event || {};
      if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) { st.streamed = true; out.push({ type: "delta", text: e.delta.text }); }
    } else if (m.type === "assistant") {
      for (const c of m.message?.content || []) {
        if (c.type === "text" && c.text) { out.push({ type: "text", text: c.text, streamed: st.streamed }); st.streamed = false; }
        if (c.type === "tool_use") out.push({ type: "tool", id: c.id, name: toolName(c.name), args: c.input || {} });
      }
    } else if (m.type === "user") {
      for (const c of Array.isArray(m.message?.content) ? m.message.content : []) if (c.type === "tool_result") {
        const s = toolResultSummary(c.content);
        out.push({ type: "tool_result", id: c.tool_use_id, ok: !c.is_error && s.parsed?.ok !== false, text: s.text, result: s.parsed });
      }
    } else if (m.type === "result") {
      if (m.session_id) out.push({ type: "session", id: m.session_id });
      const err = m.is_error || (m.subtype && m.subtype !== "success");
      const msg = err ? short(m.result || m.error || m.subtype || "the agent stopped with an error", 600) : undefined;
      out.push({ type: "done", ok: !err, error: msg, login: err && looksLikeLogin(msg), cost_usd: typeof m.total_cost_usd === "number" ? m.total_cost_usd : undefined });
    }
    return out;
  };
  if (provider === "codex") return (m) => {
    const out = [];
    if (m.type === "thread.started" && m.thread_id) out.push({ type: "session", id: m.thread_id });
    else if (m.type === "item.started" || m.type === "item.updated" || m.type === "item.completed") {
      const it = m.item || {};
      if (it.type === "agent_message" && m.type === "item.completed" && it.text) out.push({ type: "text", text: it.text, streamed: false });
      if (it.type === "mcp_tool_call") {
        if (!st.tools.has(it.id)) { st.tools.set(it.id, 1); out.push({ type: "tool", id: it.id, name: toolName(it.tool), args: it.arguments || {} }); }
        if (m.type === "item.completed") {
          const s = toolResultSummary(it.result?.content ?? (it.error ? it.error.message || it.error : ""));
          out.push({ type: "tool_result", id: it.id, ok: !it.error && it.status !== "failed" && s.parsed?.ok !== false, text: s.text, result: s.parsed });
        }
      }
    } else if (m.type === "turn.completed") out.push({ type: "done", ok: true });
    else if (m.type === "turn.failed" || m.type === "error") {
      const msg = short(m.error?.message || m.message || "the agent stopped with an error", 600);
      out.push({ type: "done", ok: false, error: msg, login: looksLikeLogin(msg) });
    }
    return out;
  };
  throw new Error(`unknown provider ${provider}`);
}

// ---------- the MCP surface the agent sees: four tools, however many commands BIMja has ----------
const MAX_RESULT = 60000;
export const MCP_TOOLS = [
  { name: "bimja_commands", description: "Find BIMja commands. With no arguments: the domains and every command name. With search (a word) or domain: matching commands with their help, arguments, kind (read, write, view) and an example. Call this before running a command you have not used yet.",
    inputSchema: { type: "object", properties: { search: { type: "string", description: "Word or phrase to look for in names and help" }, domain: { type: "string", description: "One domain, for example author, docs, time, cost, coord, site" } } } },
  { name: "bimja_run", description: "Run one BIMja command in the person's open tab and return its result: {ok, rev, changed, data} or {ok:false, refusals:[{code,message}]}. A result with \"proposal\" is waiting for the person to apply it. dry_run checks a change and returns the diff without changing anything.",
    inputSchema: { type: "object", required: ["name"], properties: { name: { type: "string", description: "Command name from bimja_commands" }, args: { type: "object", description: "The command's arguments", additionalProperties: true }, dry_run: { type: "boolean" } } } },
  { name: "bimja_memory_save", description: "Remember one short note for this project across conversations: a lasting preference or project fact the person stated. Never secrets or personal details.",
    inputSchema: { type: "object", required: ["note"], properties: { note: { type: "string", description: "One sentence, 300 characters at most" } } } },
  { name: "bimja_memory_forget", description: "Forget remembered notes for this project that contain the given text.",
    inputSchema: { type: "object", required: ["match"], properties: { match: { type: "string" } } } },
];

export function findCommands({ search, domain } = {}) {
  const live = REGISTRY.filter((r) => r.status === "live");
  if (!search && !domain) {
    const by = {}; for (const r of live) (by[r.domain] ||= []).push(r.name);
    return { domains: by, hint: "Call again with search or domain to get arguments and examples." };
  }
  const f = String(search || "").toLowerCase().trim(); const words = f.split(/\s+/).filter(Boolean);
  const hit = live.filter((r) => (!domain || r.domain === domain) && (!words.length || words.every((w) => r.name.includes(w) || r.help.toLowerCase().includes(w) || r.domain.includes(w))));
  return { count: hit.length, commands: hit.slice(0, 40).map((r) => ({ name: r.name, domain: r.domain, kind: r.kind || "write", help: r.help, args: r.args, example: r.example, needs: r.needs })) };
}

/**
 * Handles one MCP JSON-RPC message. `ctx.run(name, args, {dry_run})` runs a command in the tab; `ctx.memory` holds notes.
 * Returns the reply object, or null for notifications.
 */
export async function handleMcp(msg, ctx) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const text = (obj, isError = false) => reply({ isError, content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj) }] });
  if (method === "initialize") return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bimja", version: "1.0.0" },
    instructions: "BIMja in the person's browser tab. bimja_commands to find a command, bimja_run to run it." });
  if (typeof method === "string" && method.startsWith("notifications/")) return null;
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: MCP_TOOLS });
  if (method === "tools/call") {
    const a = params?.arguments || {};
    switch (params?.name) {
      case "bimja_commands": return text(findCommands(a));
      case "bimja_run": {
        const name = String(a.name || "");
        if (!byName[name]) return text({ ok: false, refusals: [{ code: "unknown_command", message: `unknown command "${name}". Use bimja_commands to find it.` }] }, true);
        const args = a.args && typeof a.args === "object" && !Array.isArray(a.args) ? a.args : {};
        const r = await ctx.run(name, args, { dry_run: !!a.dry_run });
        if (name === "render" && r?.ok && typeof r.data === "string" && r.data.startsWith("data:image/png;base64,"))
          return reply({ content: [{ type: "image", data: r.data.split(",")[1], mimeType: "image/png" }, { type: "text", text: JSON.stringify({ ok: true, rev: r.rev }) }] });
        let s = JSON.stringify(r ?? { ok: false, refusals: [{ code: "unavailable", message: "no result" }] });
        if (s.length > MAX_RESULT) s = JSON.stringify({ ok: r.ok, rev: r.rev, changed_count: r.changed?.length, proposal: r.proposal, truncated: true,
          note: `The result was ${s.length} characters, too long to return whole. Ask for less (a filter, a kind, one element) or use a narrower command.`, data_start: JSON.stringify(r.data ?? null).slice(0, 20000) });
        return text(s, !r?.ok);
      }
      case "bimja_memory_save": {
        const note = String(a.note || "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (!note) return text({ ok: false, message: "note is empty" }, true);
        return text({ ok: true, notes: ctx.memory.add(note) });
      }
      case "bimja_memory_forget": return text({ ok: true, removed: ctx.memory.forget(String(a.match || "")) });
      default: return text(`unknown tool ${params?.name}`, true);
    }
  }
  return id === undefined ? null : { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
}

/** Notes for one project: newest last, no duplicates, 40 at most. `store` is a plain object the caller saves. */
export function memoryFor(store, key, save = () => {}) {
  const list = () => (store[key] ||= []);
  return {
    list,
    add(text) { const l = list(); if (!l.some((n) => n.text.toLowerCase() === text.toLowerCase())) l.push({ text, at: new Date().toISOString().slice(0, 10) }); while (l.length > 40) l.shift(); save(); return l.length; },
    forget(match) { const f = match.toLowerCase().trim(); if (!f) return 0; const l = list(); const keep = l.filter((n) => !n.text.toLowerCase().includes(f)); const n = l.length - keep.length; store[key] = keep; save(); return n; },
    clear() { const n = list().length; store[key] = []; save(); return n; },
  };
}
