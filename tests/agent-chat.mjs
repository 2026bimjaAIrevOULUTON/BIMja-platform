// Agent chat gate: the companion (mcp/bimja-agent.mjs) end to end with a stand-in command line agent and a stand-in
// tab. Checks: the chat turn streams, the agent's commands run on the tab's bus as agent:chat (proposals in review
// mode, applied in direct mode), refusals come back typed, the conversation resumes, notes are remembered, the MCP
// endpoint refuses callers without the token or from a web page, and the parsers read both programs' JSON lines.
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process"; import assert from "assert/strict"; import { mkdtempSync, readFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import WebSocket from "ws";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js";
import { makeParser, turnArgs, turnInput, findCommands, handleMcp, memoryFor, systemPrompt, MCP_TOOLS } from "../mcp/agent-core.mjs";

// ---- pure parts ----
const cp = makeParser("codex");
assert.deepEqual(cp({ type: "thread.started", thread_id: "th1" }), [{ type: "session", id: "th1" }]);
const started = cp({ type: "item.started", item: { id: "i1", type: "mcp_tool_call", server: "bimja", tool: "bimja_run", arguments: { name: "describe" }, status: "in_progress" } });
assert.equal(started[0].type, "tool"); assert.equal(started[0].name, "bimja_run");
const completed = cp({ type: "item.completed", item: { id: "i1", type: "mcp_tool_call", tool: "bimja_run", arguments: { name: "describe" }, status: "completed", result: { content: [{ type: "text", text: '{"ok":true,"rev":3}' }] } } });
assert.equal(completed.length, 1); assert.equal(completed[0].type, "tool_result"); assert.equal(completed[0].ok, true); assert.equal(completed[0].result.rev, 3);
assert.equal(cp({ type: "item.completed", item: { id: "i2", type: "agent_message", text: "hi" } })[0].text, "hi");
assert.equal(cp({ type: "turn.failed", error: { message: "401 Unauthorized: run `codex login`" } })[0].login, true);
const ca = turnArgs("codex", { mcpUrl: "http://127.0.0.1:1/mcp", sessionId: "th1" });
assert.deepEqual(ca.slice(-3), ["resume", "th1", "-"]); assert.equal(ca[0], "exec"); assert.ok(ca.includes("read-only"));
for (const off of ["--ignore-user-config", "features.shell_tool=false", "features.apps=false", 'web_search="disabled"']) assert.ok(ca.includes(off), `codex runs with only the BIMja tools: ${off}`);
assert.ok(!ca.join(" ").includes("Bearer"), "the token is passed by environment variable name, not on the command line");
assert.ok(turnInput("codex", { system: "SYS", text: "go" }).startsWith("SYS")); const resumed = turnInput("codex", { system: "SYS", text: "go", sessionId: "x", mode: "apply", memory: [{ text: "Storeys are 3.2 m" }] });
assert.ok(!resumed.includes("SYS") && /direct mode/.test(resumed) && /Storeys are 3\.2 m/.test(resumed) && resumed.endsWith("go"), "a resumed Codex turn carries the current mode and notes");
assert.equal(turnInput("claude", { system: "SYS", text: "go" }), "go");
const cl = turnArgs("claude", { mcpConfigPath: "/x/mcp.json", systemFile: "/x/s.txt" });
assert.ok(cl.includes("--strict-mcp-config") && cl[cl.indexOf("--tools") + 1] === "" && cl[cl.indexOf("--allowedTools") + 1] === "mcp__bimja", "only the BIMja tools: no shell, no files");
assert.ok(findCommands({}).domains.author.includes("walls")); assert.ok(findCommands({ search: "clash" }).count > 0);
assert.equal(MCP_TOOLS.length, 4);
const store = {}; const mem = memoryFor(store, "p"); mem.add("A"); mem.add("a"); mem.add("B"); assert.equal(mem.list().length, 2); assert.equal(mem.forget("b"), 1);
assert.ok(systemPrompt({ mode: "apply", memory: mem.list() }).includes("1. A"));
assert.equal((await handleMcp({ id: 1, method: "tools/call", params: { name: "bimja_run", arguments: { name: "nope" } } }, { run: () => assert.fail("must not run"), memory: mem })).result.isError, true);

// ---- end to end ----
const state = mkdtempSync(join(tmpdir(), "bimja-agent-"));
const fake = fileURLToPath(new URL("./fixtures/fake-agent-cli.mjs", import.meta.url));
const p = spawn(process.execPath, [fileURLToPath(new URL("../mcp/bimja-agent.mjs", import.meta.url)), "--app", "http://localhost:5173/", "--state", state, "--provider", "claude"],
  { env: { ...process.env, BIMJA_AGENT_CLAUDE_BIN: fake, BIMJA_AGENT_CODEX_BIN: "bimja-no-such-program" }, stdio: ["ignore", "ignore", "pipe"] });
const link = await new Promise((res, rej) => { let s = ""; p.stderr.on("data", (d) => { s += d; const m = s.match(/#bimja=(ws:\/\/127\.0\.0\.1:(\d+)\/[\w-]+)/); if (m) res({ url: m[1], port: +m[2] }); }); p.on("exit", () => rej(new Error("companion exited: " + s))); });
try {
  // the MCP endpoint: token required, never from a web page
  const post = (headers) => fetch(`http://127.0.0.1:${link.port}/mcp`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  assert.equal((await post({})).status, 401); assert.equal((await post({ authorization: "Bearer wrong" })).status, 401);
  assert.equal((await post({ origin: "https://evil.example" })).status, 403);
  await assert.rejects(new Promise((res, rej) => { const w = new WebSocket(link.url, { origin: "https://evil.example" }); w.on("open", res); w.on("error", rej); }), "a page from another site cannot attach");

  // the tab: a real bus behind the same message shapes session-ui.js uses
  const bus = installCore(new Bus()); await bus.scanReady;
  const ws = new WebSocket(link.url, { origin: "http://localhost:5173" });
  const events = []; let hello = null, statusWait = null; const waiters = [];
  ws.on("message", (buf) => { const m = JSON.parse(buf);
    if (m.type === "hello") hello = m;
    else if (m.type === "execute") { const c = m.cmd; ws.send(JSON.stringify({ id: m.id, result: bus.execute({ name: c.name, args: c.args, actor: hello.actor, dry_run: c.dry_run, apply: c.apply, session: c.session }) })); }
    else if (m.type === "chat") { events.push(m.ev); if (m.ev.type === "done") waiters.shift()?.(m.ev); }
    else if (m.type === "chat.status") statusWait?.(m.status); });
  await new Promise((r) => ws.on("open", r)); while (!hello) await new Promise((r) => setTimeout(r, 10));
  assert.equal(hello.actor, "agent:chat"); assert.equal(hello.chat.provider, "claude");
  assert.equal(hello.chat.providers.find((x) => x.id === "claude").installed, true); assert.equal(hello.chat.providers.find((x) => x.id === "codex").installed, false);
  const turn = (text) => new Promise((r) => { events.length = 0; waiters.push(r); ws.send(JSON.stringify({ type: "chat.send", text, project: "Test House", context: { rev: bus.rev } })); });
  const set = (o) => new Promise((r) => { statusWait = r; ws.send(JSON.stringify(o)); });

  // review mode: the change is a proposal, nothing is written
  let done = await turn("please remember storeys and draw walls");
  assert.equal(done.ok, true, done.error);
  const results = events.filter((e) => e.type === "tool_result");
  assert.equal(events.filter((e) => e.type === "tool").map((e) => e.name).join(), "bimja_memory_save,bimja_commands,bimja_run,bimja_run");
  assert.ok(results[2].result.proposal, "agent write is a proposal in review mode"); assert.equal(bus.rev, 0); assert.equal(bus.proposals.size, 1);
  assert.equal(results[3].ok, false); assert.equal(results[3].result.refusals[0].code, "no_such_element");
  assert.equal(events.filter((e) => e.type === "delta").map((e) => e.text).join(""), events.find((e) => e.type === "text").text);
  assert.match(events.find((e) => e.type === "text").text, /resumed=false memory=false mode=ask/);
  assert.match(events.find((e) => e.type === "text").text, /tools=bimja_commands,bimja_run,bimja_memory_save,bimja_memory_forget/);

  // direct mode, second turn: applied as agent:chat, the conversation resumed, the note is in the prompt
  const s = await set({ type: "chat.set", mode: "apply" }); assert.equal(s.mode, "apply"); assert.equal(s.has_session, true); assert.equal(s.memory[0].text, "Storeys are 3.2 m");
  done = await turn("now apply");
  assert.equal(done.ok, true); assert.equal(bus.rev, 1); assert.equal(bus.log.at(-1).actor, "agent:chat"); assert.equal(Object.keys(bus.model.data.elements).length, 4);
  assert.match(events.find((e) => e.type === "text").text, /resumed=true memory=true mode=apply/);
  bus.execute({ name: "undo", args: {} }); assert.equal(Object.keys(bus.model.data.elements).length, 0, "one undo takes the agent's turn back");

  // not signed in: the chat is told to sign in, in the program's own flow
  done = await turn("not signed in"); assert.equal(done.ok, false); assert.equal(done.login, true);
  // new chat forgets the conversation and keeps the notes; an agent that is not installed says so
  const n = await set({ type: "chat.new" }); assert.equal(n.has_session, false); assert.equal(n.memory.length, 1);
  await set({ type: "chat.set", provider: "codex" }); done = await turn("hello"); assert.equal(done.ok, false); assert.equal(done.setup, true);
  const saved = JSON.parse(readFileSync(join(state, "state.json"), "utf8")); assert.equal(saved.memory["Test House"][0].text, "Storeys are 3.2 m");
  assert.ok(!JSON.stringify(saved).match(/token|Bearer|sk-/i), "no credential is ever written to the state file");
  ws.close();
  console.log("ok agent-chat: chat turn streams, commands run in the tab as agent:chat (proposal, then applied and undone as one step), resume, memory, sign-in prompt, endpoint locked");
} finally { p.kill(); }
