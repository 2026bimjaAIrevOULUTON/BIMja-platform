// ChatGPT gateway gate (plugin/chatgpt/gateway.mjs): one MCP server in front of the platform and the rendering app.
// Checks: both apps' tools in one list, calls reach the right app, the Navisworks tools are left out, the rendering
// app works in the workspace folder only (a path outside it is refused before it reaches the app), and the start
// script reports what it found without a key on disk.
import { spawn, spawnSync } from "node:child_process"; import assert from "assert/strict"; import readline from "node:readline";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const REPO = fileURLToPath(new URL("..", import.meta.url)), GATE = join(REPO, "plugin", "chatgpt", "gateway.mjs");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "bimja-chatgpt-"))), work = join(tmp, "work"), cfgFile = join(tmp, "chatgpt.json");
writeFileSync(cfgFile, JSON.stringify({ platform: REPO, render: join(REPO, "tests", "fixtures", "fake-render-mcp"), workspace: work, platformArgs: ["--compact", "--headless"], tunnelId: "tunnel_0123456789abcdef" }));

const { outside, READ_ONLY } = await import("../plugin/chatgpt/gateway.mjs");
for (const n of READ_ONLY) assert.ok(!/(_start|_run|_set_|_update|_install|_cancel|_convert|_compile|_launch|_show|batch|_jobs|sketch)/.test(n), `${n} changes something and must not be marked read-only`);
// the plugin package: manifest, skill and the MCP connection, and the local marketplace that points at it
const pj = (f) => JSON.parse(readFileSync(join(REPO, f), "utf8")); const man = pj("plugin/chatgpt/plugin.json");
assert.equal(man.name, "bimja-agent"); assert.equal(man.extensions["com.openai"].interface.displayName, "BIMja-agent"); assert.ok(man.version && man.description); assert.deepEqual(pj("plugin/chatgpt/mcp.json").mcpServers["bimja-agent"].args, ["${PLUGIN_ROOT}/gateway.mjs"]); assert.equal(pj("plugin/chatgpt/mcp.json").mcpServers["bimja-agent"].type, "stdio"); assert.ok(pj("plugin/chatgpt/mcp.json").$schema);
assert.match(readFileSync(join(REPO, "plugin/chatgpt/skills/bimja-agent/SKILL.md"), "utf8"), /^---\nname: bimja-agent\ndescription: /); assert.equal(pj(".agents/plugins/marketplace.json").plugins[0].source.path, "./plugin/chatgpt");
for (const p of ["C:\\Users\\me\\secret.ifc", "/etc/passwd", "..\\other\\model.frag", "projects/../../x", "~/x", "\\\\server\\share\\a"]) assert.equal(outside(p, work), true, `${p} is outside`);
for (const p of ["projects/campus", "model.ifc", join(work, "projects", "a"), "https://example.com/a.glb", "concrete", "a..b"]) assert.equal(outside(p, work), false, `${p} is allowed`);

const p = spawn(process.execPath, [GATE, "--config", cfgFile], { stdio: ["pipe", "pipe", "ignore"] });
const waiting = new Map(); let n = 0;
readline.createInterface({ input: p.stdout }).on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
const call = (method, params) => new Promise((r) => { const id = ++n; waiting.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const tool = async (name, a) => (await call("tools/call", { name, arguments: a })).result;
try {
  const init = await call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "chatgpt" }, capabilities: {} });
  assert.match(init.result.instructions, /workspace folder/);
  const head = init.result.instructions.slice(0, 512); assert.equal(init.result.serverInfo.name, "bimja-agent"); assert.ok(init.result.instructions.indexOf("\n") <= 512 && /bimja_commands/.test(head) && /bimja_batch/.test(head) && /millimetres/.test(head), "the first 512 characters of the instructions stand alone");
  const listed = (await call("tools/list", {})).result.tools, names = listed.map((t) => t.name);
  for (const t of listed) { assert.equal(typeof t.annotations?.readOnlyHint, "boolean", `${t.name} says whether it only reads`); assert.ok(t.description.length > 20 && t.description.length < 4000, `${t.name} is described`); }
  const ro = (n) => listed.find((t) => t.name === n).annotations.readOnlyHint;
  assert.equal(ro("bimja_commands"), true); assert.equal(ro("bimja_batch"), false, "a tool that can change the model is never marked read-only"); assert.equal(ro("render_engines"), true);
  assert.match(listed.find((t) => t.name === "bimja_batch").description, /Use this when/);
  assert.ok(names.includes("bimja_commands") && names.includes("bimja_batch"), "the platform's tools are listed");
  assert.ok(names.includes("render_engines") && names.includes("viz_project"), "the rendering app's tools are listed");
  assert.ok(!names.some((x) => x.startsWith("navisworks_")), "Navisworks tools are left out unless asked for");
  assert.match((await tool("bimja_commands", { search: "walls" })).content[0].text, /walls/);
  const batch = await tool("bimja_batch", { commands: [{ name: "walls", args: { points: [[0, 0], [4000, 0]] } }], apply: true }); assert.ok(!batch.isError, batch.content[0].text);
  const r = JSON.parse((await tool("viz_project", { project: "projects/campus" })).content[0].text);
  assert.equal(r.tool, "viz_project"); assert.equal(realpathSync(r.cwd), work, "the rendering app works in the workspace folder"); assert.equal(r.projects, join(work, "projects"));
  const no = await tool("viz_project", { project: "G:\\Pier3\\model", nested: { from: ["ok.glb"] } }); assert.equal(no.isError, true); assert.match(no.content[0].text, /outside the ChatGPT workspace/);
  assert.equal((await tool("viz_project", { from: ["a.glb", "../../secret.glb"] })).isError, true, "a path that climbs out is refused, also inside a list");
  assert.equal((await tool("navisworks_status", {})).isError, true, "a hidden tool cannot be called");
} finally { p.kill(); }

// the plugin as installed: the platform only, under the name bimja-agent
{ const only = join(tmp, "only.json"); writeFileSync(only, JSON.stringify({ platform: REPO, workspace: work, platformArgs: ["--compact", "--headless"] }));
  const q = spawnSync(process.execPath, [GATE, "--config", only], { encoding: "utf8", input: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n', timeout: 60000 });
  const lines = q.stdout.trim().split("\n").map((l) => JSON.parse(l)), tl = lines.find((m) => m.id === 2).result.tools.map((t) => t.name);
  assert.ok(tl.includes("bimja_batch") && !tl.some((n) => /^(render_|viz_|studio_|usd_|gltf_)/.test(n)), "no rendering tools unless the settings name the rendering app");
  assert.ok(!/render/i.test(lines.find((m) => m.id === 1).result.instructions), "the instructions speak of the platform only"); }
// the start script: reports what it found and writes settings without a key
const env = { ...process.env, BIMJA_CHATGPT_CONFIG: cfgFile, CONTROL_PLANE_API_KEY: "sk-test-not-a-real-key", BIMJA_TUNNEL_CLIENT: "" };
const s = spawnSync(process.execPath, [join(REPO, "plugin", "chatgpt", "start.mjs"), "--check"], { env, encoding: "utf8", input: "\n\n\n" });
assert.equal(s.status, 0, s.stdout + s.stderr); assert.match(s.stdout, /Tunnel ID:\s+tunnel_0123456789abcdef/); 
assert.ok(!readFileSync(cfgFile, "utf8").includes("sk-test"), "the key is never written to the settings file");
// the tunnel start: profile made, checked and run in OpenAI's documented order, the key only in the environment
if (process.platform !== "win32") {
  const fake = join(tmp, "tunnel-client"), rec = join(tmp, "calls.txt");
  writeFileSync(fake, `#!/usr/bin/env node\nrequire("fs").appendFileSync(${JSON.stringify(rec)}, JSON.stringify({ a: process.argv.slice(2), k: !!process.env.CONTROL_PLANE_API_KEY }) + "\\n");\n`, { mode: 0o755 });
  const t = spawnSync(process.execPath, [join(REPO, "plugin", "chatgpt", "start.mjs")], { env: { ...env, BIMJA_TUNNEL_CLIENT: fake }, encoding: "utf8", input: "yes\n" });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  const calls = readFileSync(rec, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(calls.map((c) => c.a[0]), ["init", "doctor", "run"]); assert.ok(calls.every((c) => c.k), "the key is in the environment");
  assert.ok(calls[0].a.includes("tunnel_0123456789abcdef") && calls[0].a.some((x) => x.includes("gateway.mjs")) && !JSON.stringify(calls).includes("sk-test"), "the key is never an argument");
  assert.deepEqual(calls[2].a, ["run", "--profile", "bimja-agent"]);
}
// the local install: the entry replaces an earlier one, other settings stay, and it can be taken out again
const toml = join(tmp, "config.toml"); writeFileSync(toml, 'model = "x"\n\n[mcp_servers.bimja]\ncommand = "old"\n[mcp_servers.bimja.env]\nA = "1"\n\n[features]\nx = true\n');
const ienv = { ...process.env, BIMJA_CODEX_CONFIG: toml, BIMJA_CHATGPT_CONFIG: join(tmp, "s.json") }, INST = join(REPO, "plugin", "chatgpt", "install-local.mjs");
const i1 = spawnSync(process.execPath, [INST], { env: ienv, encoding: "utf8" }); assert.equal(i1.status, 0, i1.stdout + i1.stderr);
const after = readFileSync(toml, "utf8"); assert.equal(after.split("[mcp_servers.bimja-agent]").length, 2, "one entry"); assert.ok(!after.includes("[mcp_servers.bimja]"), "the earlier name is replaced"); assert.ok(!after.includes('"old"') && !after.includes("bimja.env") && after.includes("[features]") && after.includes("gateway.mjs"));
assert.ok(readFileSync(toml + ".bimja-backup", "utf8").includes('"old"'), "the earlier file is kept");
spawnSync(process.execPath, [INST, "--remove"], { env: ienv }); assert.ok(!readFileSync(toml, "utf8").includes("bimja") && readFileSync(toml, "utf8").includes("[features]"));
console.log("ok chatgpt-gateway: BIMja-agent serves the platform (the rendering app only when named), truthful read-only marks, plugin package, config entry, tunnel start, no key on disk");
