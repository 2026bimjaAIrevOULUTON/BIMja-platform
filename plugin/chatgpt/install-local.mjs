#!/usr/bin/env node
// BIMja in the ChatGPT desktop app, without a tunnel: registers one local MCP server, bimja-agent (plugin/chatgpt/gateway.mjs,
// which serves the BIMja platform) in the app's configuration file,
// ~/.codex/config.toml, and installs the platform's packages on first run. No dependencies.
//   node plugin/chatgpt/install-local.mjs            (Windows: double-click INSTALL-BIMJA-IN-CHATGPT.cmd)
//   options: --check (say what would be done)  --remove (take the entry out again)  --render <folder>
// The same server can be added by hand: Settings > MCP servers > Add server > STDIO, command  node  with the
// gateway's path as the argument. Nothing is sent anywhere by this script.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..", "..");
const argv = process.argv.slice(2), has = (f) => argv.includes(f), val = (f) => (has(f) ? argv[argv.indexOf(f) + 1] : null);
const say = (m = "") => process.stdout.write(m + "\n");
const TOML = process.env.BIMJA_CODEX_CONFIG || join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml");
const SETTINGS = process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
const GATE = join(HERE, "gateway.mjs"), MARK = "[mcp_servers.bimja-agent]";
const lit = (s) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`); // a TOML literal string keeps Windows backslashes as they are

/** The config text without the bimja table (and its sub-tables), so the entry is replaced, never doubled. */
export function without(text) {
  const out = []; let skip = false;
  for (const line of text.split(/\r?\n/)) { const t = line.trim(); if (t.startsWith("[")) skip = /^\[mcp_servers\.bimja(-agent)?[.\]]/.test(t); if (!skip) out.push(line); }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}
export const entry = (node, gate) => `${MARK}\ncommand = ${lit(node)}\nargs = [${lit(gate)}]\nstartup_timeout_sec = 60\ntool_timeout_sec = 300\n`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  say("BIMja in the ChatGPT desktop app\n--------------------------------");
  const old = existsSync(TOML) ? readFileSync(TOML, "utf8") : "";
  if (has("--remove")) { if (/\[mcp_servers\.bimja(-agent)?\]/.test(old)) { copyFileSync(TOML, TOML + ".bimja-backup"); writeFileSync(TOML, without(old) + "\n"); say(`Removed the BIMja entry from ${TOML}. Restart the app.`); } else say("No BIMja entry found."); process.exit(0); }
  if (!existsSync(join(REPO, "mcp", "bimja-mcp.mjs"))) { say(`This script must stay inside the BIMja platform folder (not found: ${join(REPO, "mcp", "bimja-mcp.mjs")}).`); process.exit(1); }
  const render = val("--render") ? resolve(val("--render")) : null; // the rendering app is not part of the plugin; --render adds it on request
  if (render && !existsSync(join(render, "bin", "bimja-render.mjs"))) { say(`Not a rendering app folder: ${render}`); process.exit(1); }
  const need = !existsSync(join(REPO, "node_modules", "ws"));
  say(`Platform:      ${REPO}`);
  say(`Packages:      ${need ? 'not installed yet, "npm ci" will run once (needs internet, a few minutes)' : "installed"}`);
  say(`Config file:   ${TOML}${old.includes(MARK) ? " (BIMja entry will be replaced)" : ""}`);
  if (has("--check")) process.exit(0);
  if (need) { say('\nInstalling the platform\'s packages ("npm ci") ...'); const r = spawnSync("npm", ["ci"], { cwd: REPO, stdio: "inherit", shell: process.platform === "win32" }); if (r.status !== 0) { say('\n"npm ci" failed. Fix that first, then start this again. Nothing was changed.'); process.exit(1); } }
  { let s = {}; try { s = JSON.parse(readFileSync(SETTINGS, "utf8")); } catch { /* new */ } mkdirSync(dirname(SETTINGS), { recursive: true }); // the installed plugin copy finds the apps through this file
    writeFileSync(SETTINGS, JSON.stringify({ ...s, platform: REPO, ...(render ? { render } : {}) }, null, 1)); }
  mkdirSync(dirname(TOML), { recursive: true }); if (old) copyFileSync(TOML, TOML + ".bimja-backup");
  writeFileSync(TOML, (without(old) ? without(old) + "\n\n" : "") + entry(process.execPath, GATE));
  say(`\nDone. The entry "bimja-agent" is in ${TOML}${old ? " (the earlier file is kept as config.toml.bimja-backup)" : ""}.`);
  say("Restart the ChatGPT desktop app, then look under Settings > MCP servers for bimja-agent.");
  say("BIMja opens its own new tab when the chat first uses it. Remove the entry again with:  node plugin/chatgpt/install-local.mjs --remove");
}
