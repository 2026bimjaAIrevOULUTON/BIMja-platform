#!/usr/bin/env node
// Writes the BIMja-agent plugin for ChatGPT as a folder of its own: manifest, compatibility manifest, skills, icon and
// README, and nothing else. The MCP entry (mcp.json) and the programs stay out: the server bimja-agent is added once in
// the desktop app with the values for the BIMja folder on that PC, so the plugin never lists BIMja a second time and
// names no path.
//   node scripts/pack-chatgpt-plugin.mjs --out <new folder>      writes <new folder>/bimja-agent
//   ... --server D:\\BIMja      the same with the server entry inside, for the BIMja folder on one PC (plugin/chatgpt/plugin-server.mjs)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addServer, copyPlugin, PARTS, valuesFor } from "../plugin/chatgpt/plugin-server.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), ".."), SRC = join(REPO, "plugin", "chatgpt");
export { PARTS };
/**
 * Copies the plugin into `<out>/bimja-agent` and returns that folder with its files (relative paths, sorted).
 * `server`: the BIMja folder on the PC the plugin is for (for example D:\\BIMja); then the plugin carries the server entry too.
 */
export function packPlugin(out, { server = "", node = "" } = {}) {
  const root = join(resolve(out), "bimja-agent"); if (existsSync(root)) throw new Error(`${root} exists already. Name a new folder.`);
  copyPlugin(SRC, root); if (server) addServer(root, valuesFor(server, node));
  const files = []; (function walk(d) { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else files.push(relative(root, f).split("\\").join("/")); } })(root);
  JSON.parse(readFileSync(join(root, "plugin.json"), "utf8")); // a broken manifest is not handed on
  return { root, files: files.sort() };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const val = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : ""; };
  if (!val("--out")) { console.error("Name the folder to write: --out <folder>"); process.exit(1); }
  try { const r = packPlugin(val("--out"), { server: val("--server") }); console.log(`Written: ${r.root}\n${r.files.join("\n")}`); } catch (e) { console.error(e.message); process.exit(1); }
}
