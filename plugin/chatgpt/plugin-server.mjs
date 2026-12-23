// The plugin BIMja-agent with its local server inside: for a ChatGPT desktop app that offers a plugin's own tools in a
// chat, but not those of a server added by hand. The entry names the BIMja folder on one PC (the Node.js that runs it,
// the gateway file, the working directory), so such a plugin is made for a folder and works on that PC only.
// Written twice, with the same content: `mcp.json` (the portable layout: type "stdio", as OpenAI's page on desktop-only
// plugins shows it) and `.mcp.json`, named by `mcpServers` in `.codex-plugin/plugin.json` (the earlier layout).
//   node plugin/chatgpt/plugin-server.mjs --out <new folder>     writes <new folder>/bimja-agent for the BIMja folder this file is in
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path, { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SERVER = "bimja-agent", PARTS = ["plugin.json", ".codex-plugin", "skills", "assets", "README.md"];
/** The three values for a BIMja folder. A folder written the Windows way (D:\BIMja) gets Windows paths wherever this runs. */
export function valuesFor(folder, node) {
  const win = /^[A-Za-z]:[\\/]/.test(folder) || folder.startsWith("\\\\"), p = win ? path.win32 : path, cwd = p.normalize(folder).replace(/[\\/]+$/, "");
  return { command: node || p.join(cwd, "tools", "node", win ? "node.exe" : "node"), args: [p.join(cwd, "plugin", "chatgpt", "gateway.mjs")], cwd };
}
/** Copies the plugin's own files from `src` (a folder that holds PARTS) to `root`. */
export function copyPlugin(src, root) { mkdirSync(root, { recursive: true }); for (const part of PARTS) cpSync(join(src, part), join(root, part), { recursive: true }); return root; }
/** Adds the server entry to a plugin folder. `at`: { command, args, cwd }. */
export function addServer(root, at) {
  const entry = { type: "stdio", command: at.command, args: at.args, cwd: at.cwd }, json = (o) => `${JSON.stringify(o, null, 1)}\n`;
  writeFileSync(join(root, "mcp.json"), json({ $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", mcpServers: { [SERVER]: entry } }));
  writeFileSync(join(root, ".mcp.json"), json({ mcpServers: { [SERVER]: entry } }));
  const f = join(root, ".codex-plugin", "plugin.json"), m = JSON.parse(readFileSync(f, "utf8")); m.mcpServers = "./.mcp.json"; writeFileSync(f, json(m));
  const r = join(root, "README.md"); if (existsSync(r)) { const t = readFileSync(r, "utf8"), a = t.indexOf("## What it needs"), b = t.indexOf("| Tool |"); if (a >= 0 && b > a) writeFileSync(r, `${t.slice(0, a)}## What it needs\n\nThis copy of the plugin carries the local MCP server \`${SERVER}\` itself (\`mcp.json\`), made for the BIMja folder\n\`${at.cwd}\` on one PC. It runs in the ChatGPT desktop app on that PC only. If the folder is moved, make the plugin again\nin the BIMja folder: \`tools\\node\\node.exe plugin\\chatgpt\\plugin-server.mjs --out <new folder>\`. A server entry with the\nsame name that was added by hand in the desktop app is switched off, so that BIMja is not listed twice.\n\n${t.slice(b)}`); }
  return entry;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const HERE = dirname(fileURLToPath(import.meta.url)), i = process.argv.indexOf("--out"), out = i >= 0 ? process.argv[i + 1] : "";
  if (!out) { console.error("Name the folder to write: --out <new folder>"); process.exit(1); }
  const root = join(resolve(out), "bimja-agent"); if (existsSync(root)) { console.error(`${root} exists already. Name a new folder.`); process.exit(1); }
  const own = join(resolve(HERE, "..", ".."), "tools", "node", process.platform === "win32" ? "node.exe" : "node");
  const at = valuesFor(resolve(HERE, "..", ".."), existsSync(own) ? own : process.execPath); copyPlugin(HERE, root); addServer(root, at);
  console.log(`Written: ${root}\nIt starts ${at.command} with ${at.args[0]} in ${at.cwd}.\nMake a zip of the folder bimja-agent and upload it in the ChatGPT desktop app, then switch off a bimja-agent entry that was added by hand.`);
}
