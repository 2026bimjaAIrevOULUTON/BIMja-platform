// Plugin gate: the Claude Code plugin (plugin/, listed by .claude-plugin/marketplace.json) is well formed, and its
// launcher works from a copy outside the repository, as the plugin cache is: with no BIMja folder known it offers
// bimja_setup, refuses a wrong folder, and after the right one it hands over to the real server without a restart.
import { spawn } from "node:child_process"; import assert from "assert/strict"; import readline from "node:readline";
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
import { REGISTRY } from "../src/commands/registry.js";
const REPO = fileURLToPath(new URL("..", import.meta.url));
const market = JSON.parse(readFileSync(join(REPO, ".claude-plugin", "marketplace.json"), "utf8"));
const entry = market.plugins.find((p) => p.name === "bimja"); assert.ok(entry, "the marketplace lists the bimja plugin");
const root = join(REPO, entry.source);
const manifest = JSON.parse(readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8"));
assert.equal(manifest.name, "bimja"); assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
const server = manifest.mcpServers.bimja; assert.equal(server.command, "node");
const script = server.args[0].replace("${CLAUDE_PLUGIN_ROOT}", root); assert.ok(existsSync(script), "the launcher the manifest names exists");
assert.match(readFileSync(join(root, "skills", "bimja", "SKILL.md"), "utf8"), /^---\nname: bimja\ndescription: /);
assert.ok(!/from "(?!node:)/.test(readFileSync(script, "utf8")), "the launcher imports nothing outside Node, so it runs from the plugin cache");

// the downloadable files in plugin/download are what scripts/pack-plugin.mjs makes from plugin/ today
const { packs } = await import("../scripts/pack-plugin.mjs");
for (const [name, data] of Object.entries(packs())) assert.ok(existsSync(join(root, "download", name)) && readFileSync(join(root, "download", name)).equals(data), `plugin/download/${name} is out of date: run node scripts/pack-plugin.mjs`);
const bundle = JSON.parse(readFileSync(join(root, "mcpb", "manifest.json"), "utf8"));
assert.equal(bundle.version, manifest.version, "the desktop bundle and the plugin carry the same version");
assert.equal(bundle.server.mcp_config.env.BIMJA_HOME, "${user_config.bimja_folder}"); assert.equal(bundle.user_config.bimja_folder.type, "directory");

function client(args, env, cwd) {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map(), notes = []; let n = 0;
  readline.createInterface({ input: p.stdout }).on("line", (l) => { const m = JSON.parse(l); if (m.id == null) notes.push(m.method); else waiting.get(m.id)?.(m); });
  const call = (method, params) => new Promise((r) => { const id = ++n; waiting.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  return { p, call, notes, tool: async (name, a) => (await call("tools/call", { name, arguments: a })).result };
}
// a copy outside the repository, an empty home: nothing to find
const cache = mkdtempSync(join(tmpdir(), "bimja-plugin-")), empty = mkdtempSync(join(tmpdir(), "bimja-home-"));
cpSync(root, join(cache, "bimja"), { recursive: true });
const env = { HOME: empty, USERPROFILE: empty, BIMJA_HOME: "", BIMJA_HOME_FILE: join(empty, "home.json") };
const c = client([join(cache, "bimja", "launch.mjs"), "--headless"], env, empty);
try {
  const init = await c.call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test-agent" }, capabilities: {} });
  assert.equal(init.result.serverInfo.name, "bimja"); assert.equal(init.result.capabilities.tools.listChanged, true);
  assert.deepEqual((await c.call("tools/list", {})).result.tools.map((t) => t.name), ["bimja_setup"]);
  assert.match((await c.tool("bimja_setup", {})).content[0].text, /git clone/);
  assert.equal((await c.tool("bimja_setup", { path: empty })).isError, true, "a folder that is not BIMja is refused");
  assert.equal((await c.tool("describe", {})).isError, true);
  const ok = await c.tool("bimja_setup", { path: REPO }); assert.ok(!ok.isError, ok.content[0].text);
  assert.equal(JSON.parse(readFileSync(env.BIMJA_HOME_FILE, "utf8")).path, REPO.replace(/[\\/]$/, ""));
  const tools = (await c.call("tools/list", {})).result.tools; // answered by the real server, same connection
  assert.ok(tools.length >= REGISTRY.filter((r) => r.needs !== "viewer").length && tools.some((t) => t.name === "describe"));
  assert.ok(c.notes.includes("notifications/tools/list_changed"), "the client is told the tools changed");
  const d = JSON.parse((await c.tool("describe", {})).content[0].text); assert.equal(d.ok, true);
  const logs = JSON.parse((await c.tool("walls", { points: [[0, 0], [4000, 0]], apply: true })).content[0].text); assert.equal(logs.ok, true);
  assert.equal(JSON.parse((await c.tool("log", {})).content[0].text).data[0].actor, "agent:test-agent", "the client's name reached the real server");
} finally { c.p.kill(); }
// second start: the folder is remembered, so the real server answers from the first message and names the guide
const c2 = client([join(cache, "bimja", "launch.mjs"), "--headless"], env, empty);
try {
  const init = await c2.call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test-agent" }, capabilities: {} });
  assert.match(init.result.instructions, /skills[\\/]bimja[\\/]SKILL\.md/);
  assert.ok((await c2.call("tools/list", {})).result.tools.length > 100);
} finally { c2.p.kill(); }
// the desktop bundle's way in: the folder comes from BIMJA_HOME, and --compact reaches the real server
const c3 = client([join(cache, "bimja", "launch.mjs"), "--headless", "--compact"], { ...env, BIMJA_HOME: REPO, BIMJA_HOME_FILE: join(empty, "none.json") }, empty);
try {
  await c3.call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test-agent" }, capabilities: {} });
  const names = (await c3.call("tools/list", {})).result.tools.map((t) => t.name); assert.ok(names.length < 10 && names.includes("bimja_commands"), names.join());
} finally { c3.p.kill(); }
console.log("ok plugin: manifests valid, launcher finds BIMja or offers bimja_setup, hands over without a restart, remembers the folder");
