// The BIMja-agent plugin for ChatGPT as a package of its own (scripts/pack-chatgpt-plugin.mjs): manifest, compatibility
// manifest, skills, icon, README. Checks: it carries no MCP entry, no program and no path of a PC; both manifests say
// the same; every skill has front matter that a strict YAML reader takes (a plain value with ": " in it is what ChatGPT
// refused) and names only tools the gateway serves; every example in a skill is a bimja_batch call made of commands that
// exist; summary and icon fit ChatGPT's form (30 characters, 10 KB); the second form of the plugin carries the server
// entry for one BIMja folder, in both layouts, and nothing else differs.
import assert from "assert/strict"; import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
import { packPlugin } from "../scripts/pack-chatgpt-plugin.mjs"; import { valuesFor } from "../plugin/chatgpt/plugin-server.mjs"; import { execFileSync, spawn } from "node:child_process";
/**
 * Front matter read strictly: `key: value` lines only, each value one plain YAML scalar. Refused: a value that holds ": " or
 * " #", ends with ":", starts with a character YAML gives a meaning to, or spans lines. Quoted values must close and hold no quote of their kind.
 */
export function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text); if (!m) throw new Error("no front matter between --- lines"); const out = {};
  for (const line of m[1].split("\n")) { const kv = /^([A-Za-z][A-Za-z0-9_-]*): (.*)$/.exec(line); if (!kv) throw new Error(`not a "key: value" line: ${line}`);
    let [, k, v] = kv; if (k in out) throw new Error(`${k} is given twice`); if (!v.trim() || v !== v.trim()) throw new Error(`${k}: empty value or spaces around it`);
    const q = v[0]; if (q === '"' || q === "'") { if (v.length < 2 || !v.endsWith(q) || v.slice(1, -1).includes(q) || (q === '"' && v.includes("\\"))) throw new Error(`${k}: a quoted value that does not close cleanly`); v = v.slice(1, -1); }
    else if (/: |:$| #|\t/.test(v) || /^[-?:,\[\]{}#&*!|>%@`]/.test(v)) throw new Error(`${k}: a plain value with a colon, a comment sign or a leading special character`);
    out[k] = v; }
  return out;
}
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-plugin-"));
const { root, files } = packPlugin(tmp); const read = (f) => readFileSync(join(root, f), "utf8");
assert.throws(() => packPlugin(tmp), /exists already/, "an existing folder is not written over");
assert.ok(files.includes("plugin.json") && files.includes(".codex-plugin/plugin.json") && files.includes("assets/bimja-icon.png") && files.includes("README.md"));
assert.ok(!files.some((f) => /mcp\.json$|\.mjs$|\.cmd$|\.exe$/.test(f)), `no MCP entry and no program in the plugin: ${files}`);
const man = JSON.parse(read("plugin.json")), compat = JSON.parse(read(".codex-plugin/plugin.json")), ui = man.extensions["com.openai"].interface;
assert.equal(man.name, "bimja-agent"); assert.match(man.version, /^\d+\.\d+\.\d+$/); assert.equal(ui.displayName, "BIMja-agent");
for (const k of ["name", "version", "description"]) assert.equal(compat[k], man[k], `both manifests give the same ${k}`);
assert.deepEqual(compat.interface, ui, "both manifests give the same interface"); assert.equal(compat.skills, "./skills/");
assert.ok(ui.shortDescription.length <= 30 && ui.longDescription.length > 100 && ui.defaultPrompt.length >= 1 && ui.defaultPrompt.every((p) => p.length <= 128), "a summary of 30 characters or less, a description and short sample prompts");
for (const icon of [ui.logo, ui.composerIcon]) { const f = join(root, icon); assert.ok(icon.startsWith("./assets/") && existsSync(f), `${icon} is in the plugin`); const b = readFileSync(f); assert.equal(b.subarray(1, 4).toString(), "PNG"); assert.ok(b.readUInt32BE(16) >= 256 && b.readUInt32BE(16) === b.readUInt32BE(20) && statSync(f).size < 10240, "a square PNG of 256 px or more, under 10 KB"); }
const text = files.filter((f) => !f.endsWith(".png")).map(read).join("\n");
assert.ok(!/[A-Za-z]:\\(?!BIMja)|\/home\/|\/Users\/|tunnel_[0-9a-f]{8}|sk-[A-Za-z0-9]{12}/.test(text), "no path of a PC, no tunnel ID and no key in the plugin");
// the commands BIMja has (the generated reference) and the tools the gateway serves
const known = new Set([...readFileSync(join(REPO, "skills", "bimja", "references", "commands.md"), "utf8").matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]));
assert.ok(known.size > 200 && known.has("walls") && known.has("describe"));
const TOOLS = ["bimja_commands", "bimja_batch", "bimja_connect"], gate = readFileSync(join(REPO, "plugin", "chatgpt", "gateway.mjs"), "utf8") + readFileSync(join(REPO, "mcp", "bimja-mcp.mjs"), "utf8");
for (const t of TOOLS) assert.ok(gate.includes(t), `${t} is a tool of the server`);
const skills = files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f)); assert.ok(skills.length >= 4); let examples = 0;
assert.throws(() => frontMatter("---\nname: a\ndescription: Use when asked to draw: rooms, walls.\n---\n"), /colon/, "the front matter ChatGPT refused is refused here");
for (const bad of ["---\nname: a\ndescription: ends with a colon:\n---\n", "---\nname: a\ndescription: text # note\n---\n", "---\nname: a\ndescription: [x]\n---\n", "---\nname: a\n  more\n---\n", "---\nname: a\nname: b\n---\n", "---\nname: \"a\n---\n", "name: a\n"]) assert.throws(() => frontMatter(bad));
assert.deepEqual(frontMatter("---\nname: a-b\ndescription: \"Use when: this\"\n---\nbody"), { name: "a-b", description: "Use when: this" });
for (const f of skills) { const dir = f.split("/")[1], t = read(f), fm = frontMatter(t);
  assert.deepEqual(Object.keys(fm), ["name", "description"], `${f}: front matter is name and description`);
  assert.ok(fm.name === dir && /^[a-z0-9-]+$/.test(dir) && /^Use when /.test(fm.description) && fm.description.length <= 400, `${f}: front matter with its folder's name and when to use it`);
  for (const m of t.matchAll(/`(bimja_[a-z_]+)`/g)) assert.ok(TOOLS.includes(m[1]), `${f}: ${m[1]} is not a tool`);
  for (const m of t.matchAll(/`(bimja-[a-z-]+)`/g)) assert.ok(m[1] === "bimja-agent" || skills.includes(`skills/${m[1]}/SKILL.md`), `${f}: ${m[1]} is not a skill of this plugin`);
  for (const m of t.matchAll(/```json\n([\s\S]*?)```/g)) { const call = JSON.parse(m[1]); examples++; assert.ok(Array.isArray(call.commands) && call.commands.length, `${f}: an example is a bimja_batch call`);
    for (const c of call.commands) assert.ok(known.has(c.name), `${f}: the example names ${c.name}, which BIMja does not have`); }
  const y = read(`skills/${dir}/agents/openai.yaml`); assert.ok(/^interface:\n  display_name: ".+"\n  short_description: ".+"\n/.test(y), `${dir}: a display name and a short description`); }
assert.ok(examples >= 4, "the skills carry examples");
assert.match(read("README.md"), /does not\s+add the server a second time/);

// The second form: the same plugin with the server entry for one BIMja folder.
const D = packPlugin(mkdtempSync(join(tmpdir(), "bimja-plugin-d-")), { server: "D:\\BIMja\\" }), readD = (f) => readFileSync(join(D.root, f), "utf8");
assert.deepEqual(D.files, [...files, ".mcp.json", "mcp.json"].sort(), "the same files and the two forms of the server entry");
const entry = { type: "stdio", command: "D:\\BIMja\\tools\\node\\node.exe", args: ["D:\\BIMja\\plugin\\chatgpt\\gateway.mjs"], cwd: "D:\\BIMja" };
assert.deepEqual(JSON.parse(readD("mcp.json")).mcpServers, { "bimja-agent": entry }, "mcp.json: one stdio server, the folder's own Node.js, the gateway, the folder as working directory");
assert.deepEqual(JSON.parse(readD(".mcp.json")), { mcpServers: { "bimja-agent": entry } }, ".mcp.json says the same");
const compatD = JSON.parse(readD(".codex-plugin/plugin.json")); assert.equal(compatD.mcpServers, "./.mcp.json"); delete compatD.mcpServers; assert.deepEqual(compatD, compat, "the compatibility manifest differs only by naming the entry");
assert.equal(readD("plugin.json"), read("plugin.json")); for (const f of skills) assert.equal(readD(f), read(f));
assert.ok(/carries the local MCP server `bimja-agent`/.test(readD("README.md")) && readD("README.md").includes("`D:\\BIMja`") && /switched off/.test(readD("README.md")) && !/does not\s+add the server a second time/.test(readD("README.md")) && readD("README.md").includes("| Tool |"), "its README says that it carries the server, for which folder, and what happens to an entry added by hand");
assert.ok(!/env|token|key|tunnel_/i.test(readD("mcp.json")), "the entry passes on no variable and holds no key");
assert.deepEqual(valuesFor("/opt/bimja/"), { command: "/opt/bimja/tools/node/node", args: ["/opt/bimja/plugin/chatgpt/gateway.mjs"], cwd: "/opt/bimja" });
assert.deepEqual(valuesFor("C:/Apps/BIMja", "C:\\node\\node.exe"), { command: "C:\\node\\node.exe", args: ["C:\\Apps\\BIMja\\plugin\\chatgpt\\gateway.mjs"], cwd: "C:\\Apps\\BIMja" });
// made on the PC itself, for the folder the file is in: the entry as written starts a server that lists the three tools
const own = mkdtempSync(join(tmpdir(), "bimja-plugin-own-")); execFileSync(process.execPath, [join(REPO, "plugin", "chatgpt", "plugin-server.mjs"), "--out", own], { stdio: "pipe" });
assert.throws(() => execFileSync(process.execPath, [join(REPO, "plugin", "chatgpt", "plugin-server.mjs"), "--out", own], { stdio: "pipe" }), "an existing folder is not written over");
const mine = JSON.parse(readFileSync(join(own, "bimja-agent", "mcp.json"), "utf8")).mcpServers["bimja-agent"];
assert.ok(mine.args[0] === join(REPO, "plugin", "chatgpt", "gateway.mjs") && mine.cwd === REPO.replace(/[\\/]+$/, "") && existsSync(mine.command), "the entry names this folder");
const listed = await new Promise((done, fail) => { const c = spawn(mine.command, mine.args, { cwd: mine.cwd, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, BIMJA_CHATGPT_CONFIG: join(own, "none.json"), HOME: own, USERPROFILE: own } }); let buf = "";
  const send = (o) => c.stdin.write(`${JSON.stringify(o)}\n`), t = setTimeout(() => { c.kill(); fail(new Error("the server named by the entry did not answer in 30 s")); }, 30000);
  c.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue; const m = JSON.parse(l);
    if (m.id === 1) { send({ jsonrpc: "2.0", method: "notifications/initialized" }); send({ jsonrpc: "2.0", id: 2, method: "tools/list" }); }
    if (m.id === 2) { clearTimeout(t); c.kill(); done(m.result.tools.map((x) => x.name).sort()); } } });
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } } }); });
assert.deepEqual(listed, [...TOOLS].sort(), "started as the entry says, the server lists the three tools");
console.log(`ok chatgpt-plugin: ${files.length} files, ${skills.length} skills, ${examples} examples made of existing commands, no MCP entry, program, path or key inside; with the server entry for a folder: ${D.files.length} files, ${listed.length} tools listed`);
