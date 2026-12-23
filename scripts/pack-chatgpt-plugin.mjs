#!/usr/bin/env node
// Writes the BIMja-agent plugin for ChatGPT as a folder of its own: manifest, compatibility manifest, skills, icon and
// README, and nothing else. The MCP entry (mcp.json) and the programs stay out: the server bimja-agent is added once in
// the desktop app with the values for the BIMja folder on that PC, so the plugin never lists BIMja a second time and
// names no path.
//   node scripts/pack-chatgpt-plugin.mjs --out <new folder>      writes <new folder>/bimja-agent
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), ".."), SRC = join(REPO, "plugin", "chatgpt");
export const PARTS = ["plugin.json", ".codex-plugin", "skills", "assets", "README.md"];
/** Copies the plugin into `<out>/bimja-agent` and returns that folder with its files (relative paths, sorted). */
export function packPlugin(out) {
  const root = join(resolve(out), "bimja-agent"); if (existsSync(root)) throw new Error(`${root} exists already. Name a new folder.`);
  mkdirSync(root, { recursive: true }); for (const p of PARTS) cpSync(join(SRC, p), join(root, p), { recursive: true });
  const files = []; (function walk(d) { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else files.push(relative(root, f).split("\\").join("/")); } })(root);
  JSON.parse(readFileSync(join(root, "plugin.json"), "utf8")); // a broken manifest is not handed on
  return { root, files: files.sort() };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--out"); if (i < 0 || !process.argv[i + 1]) { console.error("Name the folder to write: --out <folder>"); process.exit(1); }
  try { const r = packPlugin(process.argv[i + 1]); console.log(`Written: ${r.root}\n${r.files.join("\n")}`); } catch (e) { console.error(e.message); process.exit(1); }
}
