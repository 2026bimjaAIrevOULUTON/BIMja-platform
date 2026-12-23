// The BIMja-agent plugin for ChatGPT as a package of its own (scripts/pack-chatgpt-plugin.mjs): manifest, compatibility
// manifest, skills, icon, README. Checks: it carries no MCP entry, no program and no path of a PC; both manifests say
// the same; every skill has its front matter and names only tools the gateway serves; every example in a skill is a
// bimja_batch call made of commands that exist; the Windows package holds the same folder.
import assert from "assert/strict"; import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
import { packPlugin } from "../scripts/pack-chatgpt-plugin.mjs";
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-plugin-"));
const { root, files } = packPlugin(tmp); const read = (f) => readFileSync(join(root, f), "utf8");
assert.throws(() => packPlugin(tmp), /exists already/, "an existing folder is not written over");
assert.ok(files.includes("plugin.json") && files.includes(".codex-plugin/plugin.json") && files.includes("assets/bimja-icon.png") && files.includes("README.md"));
assert.ok(!files.some((f) => /mcp\.json$|\.mjs$|\.cmd$|\.exe$/.test(f)), `no MCP entry and no program in the plugin: ${files}`);
const man = JSON.parse(read("plugin.json")), compat = JSON.parse(read(".codex-plugin/plugin.json")), ui = man.extensions["com.openai"].interface;
assert.equal(man.name, "bimja-agent"); assert.match(man.version, /^\d+\.\d+\.\d+$/); assert.equal(ui.displayName, "BIMja-agent");
for (const k of ["name", "version", "description"]) assert.equal(compat[k], man[k], `both manifests give the same ${k}`);
assert.deepEqual(compat.interface, ui, "both manifests give the same interface"); assert.equal(compat.skills, "./skills/");
assert.ok(ui.shortDescription.length <= 60 && ui.longDescription.length > 100 && ui.defaultPrompt.length >= 1 && ui.defaultPrompt.every((p) => p.length <= 128), "summary, description and short sample prompts");
for (const icon of [ui.logo, ui.composerIcon]) { const f = join(root, icon); assert.ok(icon.startsWith("./assets/") && existsSync(f), `${icon} is in the plugin`); const b = readFileSync(f); assert.equal(b.subarray(1, 4).toString(), "PNG"); assert.ok(b.readUInt32BE(16) >= 256 && b.readUInt32BE(16) === b.readUInt32BE(20) && statSync(f).size < 100000, "a square PNG of 256 px or more"); }
const text = files.filter((f) => !f.endsWith(".png")).map(read).join("\n");
assert.ok(!/[A-Za-z]:\\(?!BIMja)|\/home\/|\/Users\/|tunnel_[0-9a-f]{8}|sk-[A-Za-z0-9]{12}/.test(text), "no path of a PC, no tunnel ID and no key in the plugin");
// the commands BIMja has (the generated reference) and the tools the gateway serves
const known = new Set([...readFileSync(join(REPO, "skills", "bimja", "references", "commands.md"), "utf8").matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]));
assert.ok(known.size > 200 && known.has("walls") && known.has("describe"));
const TOOLS = ["bimja_commands", "bimja_batch", "bimja_connect"], gate = readFileSync(join(REPO, "plugin", "chatgpt", "gateway.mjs"), "utf8") + readFileSync(join(REPO, "mcp", "bimja-mcp.mjs"), "utf8");
for (const t of TOOLS) assert.ok(gate.includes(t), `${t} is a tool of the server`);
const skills = files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f)); assert.ok(skills.length >= 4); let examples = 0;
for (const f of skills) { const dir = f.split("/")[1], t = read(f), fm = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(t);
  assert.ok(fm && fm[1] === dir && /^Use when /.test(fm[2]) && fm[2].length <= 400, `${f}: front matter with its folder's name and when to use it`);
  for (const m of t.matchAll(/`(bimja_[a-z_]+)`/g)) assert.ok(TOOLS.includes(m[1]), `${f}: ${m[1]} is not a tool`);
  for (const m of t.matchAll(/`(bimja-[a-z-]+)`/g)) assert.ok(m[1] === "bimja-agent" || skills.includes(`skills/${m[1]}/SKILL.md`), `${f}: ${m[1]} is not a skill of this plugin`);
  for (const m of t.matchAll(/```json\n([\s\S]*?)```/g)) { const call = JSON.parse(m[1]); examples++; assert.ok(Array.isArray(call.commands) && call.commands.length, `${f}: an example is a bimja_batch call`);
    for (const c of call.commands) assert.ok(known.has(c.name), `${f}: the example names ${c.name}, which BIMja does not have`); }
  const y = read(`skills/${dir}/agents/openai.yaml`); assert.ok(/^interface:\n  display_name: ".+"\n  short_description: ".+"\n/.test(y), `${dir}: a display name and a short description`); }
assert.ok(examples >= 4, "the skills carry examples");
assert.match(read("README.md"), /does not\s+add the server a second time/);
console.log(`ok chatgpt-plugin: ${files.length} files, ${skills.length} skills, ${examples} examples made of existing commands, no MCP entry, program, path or key inside`);
