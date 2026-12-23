#!/usr/bin/env node
// BIMja in the ChatGPT desktop app, without a tunnel: registers one local MCP server, bimja-agent (plugin/chatgpt/gateway.mjs,
// which serves the BIMja platform) in the app's configuration file,
// ~/.codex/config.toml, and installs the platform's packages on first run. No dependencies.
//   node plugin/chatgpt/install-local.mjs            (Windows: double-click INSTALL-BIMJA-IN-CHATGPT.cmd)
//   options: --check (say what would be done)  --remove (take the entry out again)  --render <folder>
// It first shows the values the app's own form takes for this folder ("Connect to a custom MCP": command, argument,
// working directory) and, in an unzipped package or with --values, writes them to CHATGPT-DESKTOP-VALUES.txt next to the
// start file. Started by a double-click it then asks before it changes the configuration file; --yes does not ask.
// Nothing is sent anywhere by this script.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { packed } from "./local.mjs";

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

export const VALUES_FILE = "CHATGPT-DESKTOP-VALUES.txt";
/** What the ChatGPT desktop app's form takes for a BIMja folder, as plain text. `node` is the Node.js that runs BIMja there. */
export function values(node = process.execPath, repo = REPO) {
  const pad = (k) => `${k}:`.padEnd(34);
  return ["BIMja-agent in the ChatGPT desktop app: a local server (STDIO), no tunnel and no key", "",
    `These values are for the BIMja folder where it is now: ${repo}`, "If the folder is moved or renamed, start INSTALL-BIMJA-IN-CHATGPT.cmd again: the values change with it.", "",
    "In the ChatGPT desktop app, open the form \"Connect to a custom MCP\" (in Settings, where local MCP servers are added). Fill in:", "",
    `${pad("Name")}BIMja-agent`, `${pad("Type")}STDIO`, `${pad("Command to launch")}${node}`, `${pad("Arguments (one line)")}${join(repo, "plugin", "chatgpt", "gateway.mjs")}`,
    `${pad("Environment variables")}none`, `${pad("Environment variable passthrough")}none`, `${pad("Working directory")}${repo}`, "",
    "Press Save, restart the desktop app, then write in a chat:  Use BIMja-agent and list what BIMja can do.", "",
    "WHAT HAPPENS", "",
    "- The desktop app starts BIMja-agent on this PC itself. Nothing has to be started first, and no tunnel ID or key is typed.",
    "- At its first request BIMja opens in the browser in a new, empty window. To let ChatGPT work in a BIMja window that is",
    "  already open instead: in that window, Settings, ChatGPT connection, ChatGPT desktop app, \"Let the desktop app work in",
    "  this window\". What ChatGPT reads there passes through OpenAI.",
    "- BIMja's own local server runs unseen while the desktop app runs BIMja-agent, and stops with it. To keep BIMja open by",
    "  itself, double-click START-BIMJA-FOR-CHATGPT.cmd.", "",
    "ARGUMENTS AND VARIABLES", "",
    "- BIMja needs one argument (the gateway file above) and no variable. It has no tool path or export folder to be told:",
    "  the model lives in the BIMja window, and files it exports are saved by the browser (its Downloads folder).",
    "- One variable is optional:  BIMJA_BROWSER  with the full path of a browser (for example chrome.exe), when BIMja should",
    "  open in a browser other than the default one.",
    "- Use the form or the automatic entry (the question INSTALL-BIMJA-IN-CHATGPT.cmd asks), not both: both would list BIMja twice.", ""].join("\r\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  say("BIMja in the ChatGPT desktop app\n--------------------------------");
  const old = existsSync(TOML) ? readFileSync(TOML, "utf8") : "";
  if (has("--remove")) { if (/\[mcp_servers\.bimja(-agent)?\]/.test(old)) { copyFileSync(TOML, TOML + ".bimja-backup"); writeFileSync(TOML, without(old) + "\n"); say(`Removed the BIMja entry from ${TOML}. Restart the app.`); } else say("No BIMja entry found."); process.exit(0); }
  if (!existsSync(join(REPO, "mcp", "bimja-mcp.mjs"))) { say(`This script must stay inside the BIMja platform folder (not found: ${join(REPO, "mcp", "bimja-mcp.mjs")}).`); process.exit(1); }
  const render = val("--render") ? resolve(val("--render")) : null; // the rendering app is not part of the plugin; --render adds it on request
  if (render && !existsSync(join(render, "bin", "bimja-render.mjs"))) { say(`Not a rendering app folder: ${render}`); process.exit(1); }
  const need = !existsSync(join(REPO, "node_modules", "ws"));
  const asked = process.stdin.isTTY && process.stdout.isTTY && !has("--yes") && !has("--check"); // a double-click: show first, ask before changing a file
  if (asked || has("--values")) say(`\n${values().replace(/\r\n/g, "\n")}`);
  if ((packed() || has("--values")) && !has("--check")) try { writeFileSync(join(REPO, VALUES_FILE), values()); say(`These values are also in ${join(REPO, VALUES_FILE)}, to copy from.`);
    if (asked && process.platform === "win32") spawn("notepad.exe", [join(REPO, VALUES_FILE)], { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); } catch (e) { say(`Could not write ${VALUES_FILE}: ${e.message}`); }
  if (has("--values")) process.exit(0);
  say(`\nPlatform:      ${REPO}`);
  say(`Packages:      ${need ? 'not installed yet, "npm ci" will run once (needs internet, a few minutes)' : "installed"}`);
  say(`Config file:   ${TOML}${old.includes(MARK) ? " (BIMja entry will be replaced)" : ""}`);
  if (has("--check")) process.exit(0);
  if (asked) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const a = await new Promise((r) => rl.question(`\nAdd BIMja-agent to the desktop app automatically? That writes one entry into ${TOML}${old ? " (the file as it is now is kept as config.toml.bimja-backup)" : ""}.\nType Y and press Enter to add it. Press only Enter to change nothing and use the values above in the app's form: `, r)); rl.close();
    if (!/^y(es)?$/i.test(String(a).trim())) { say("\nNothing was changed. Fill the values above into the desktop app's form."); process.exit(0); }
  }
  if (need) { say('\nInstalling the platform\'s packages ("npm ci") ...'); const r = spawnSync("npm", ["ci"], { cwd: REPO, stdio: "inherit", shell: process.platform === "win32" }); if (r.status !== 0) { say('\n"npm ci" failed. Fix that first, then start this again. Nothing was changed.'); process.exit(1); } }
  { let s = {}; try { s = JSON.parse(readFileSync(SETTINGS, "utf8")); } catch { /* new */ } mkdirSync(dirname(SETTINGS), { recursive: true }); // the installed plugin copy finds the apps through this file
    writeFileSync(SETTINGS, JSON.stringify({ ...s, platform: REPO, ...(render ? { render } : {}) }, null, 1)); }
  mkdirSync(dirname(TOML), { recursive: true }); if (old) copyFileSync(TOML, TOML + ".bimja-backup");
  writeFileSync(TOML, (without(old) ? without(old) + "\n\n" : "") + entry(process.execPath, GATE));
  say(`\nDone. The entry "bimja-agent" is in ${TOML}${old ? " (the earlier file is kept as config.toml.bimja-backup)" : ""}.`);
  say("Restart the ChatGPT desktop app, then look in its settings, where local MCP servers are listed, for bimja-agent.");
  say("BIMja opens its own new tab when the chat first uses it. To remove the entry again, in a terminal in the BIMja folder:  INSTALL-BIMJA-IN-CHATGPT.cmd --remove   (or: node plugin/chatgpt/install-local.mjs --remove)");
}
