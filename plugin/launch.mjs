#!/usr/bin/env node
// BIMja plugin launcher for Claude Code (no dependencies, so it runs from the plugin cache).
// The plugin is small: the app and its MCP server live in the person's own copy of the BIMja repository. This file
// finds that copy and hands the conversation to its mcp/bimja-mcp.mjs. Until a copy is known it answers MCP itself
// with one tool, bimja_setup, which records where the copy is (it only reads that folder) and then switches over
// without a restart.
//   Looked for, in order: BIMJA_HOME · ~/.bimja/home.json · the folder Claude Code runs in · common places.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const HOME_FILE = process.env.BIMJA_HOME_FILE || join(homedir(), ".bimja", "home.json");
const log = (m) => process.stderr.write(`[bimja-plugin] ${m}\n`);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");

const isRepo = (d) => !!d && existsSync(join(d, "mcp", "bimja-mcp.mjs"));
const hasDeps = (d) => existsSync(join(d, "node_modules", "ws"));
function candidates() {
  let saved = null; try { saved = JSON.parse(readFileSync(HOME_FILE, "utf8")).path; } catch { /* none yet */ }
  const h = homedir(), cwd = process.cwd();
  return [process.env.BIMJA_HOME, saved, dirname(HERE), cwd, join(cwd, "BIMja-platform"), join(h, "BIMja-platform"), join(h, "Documents", "BIMja-platform"), join(h, "source", "repos", "BIMja-platform")]
    .filter(Boolean).map((d) => resolve(d)).filter((d, i, a) => a.indexOf(d) === i);
}
const findHome = () => candidates().find((d) => isRepo(d) && hasDeps(d)) || null;

const STEPS = (where) => [
  "BIMja's folder was not found on this computer, or it has no dependencies installed yet.",
  `Looked in: ${where.join(" · ")}`,
  "If the person has a copy: call bimja_setup with its path, for example {\"path\":\"G:\\\\BIMja-platform\"}. This only reads the folder and remembers the path.",
  "If that copy has never had `npm ci` run in it, the person runs that once in the folder (it downloads the app's packages; ask before running it for them).",
  "If they have no copy: Git and Node.js 20 or later are needed, then in PowerShell:",
  "  git clone https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git",
  "  cd BIMja-platform",
  "  npm ci",
  "Then call bimja_setup with that folder's path.",
].join("\n");

let child = null, home = null, init = null, hidden = new Set(), childInitId = null;
const pass = process.argv.slice(2);

function start(dir, replay) {
  home = dir;
  child = spawn(process.execPath, [join(dir, "mcp", "bimja-mcp.mjs"), ...pass], { cwd: dir, stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  child.on("exit", (code) => process.exit(code ?? 0));
  child.on("error", (e) => { log(`could not start BIMja: ${e.message}`); process.exit(1); });
  child.stdin.on("error", () => {});
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.id != null && hidden.delete(m.id)) return; // the answer to our own replayed handshake
    if (m.id != null && m.id === childInitId && m.result) { childInitId = null; m.result.instructions = `${m.result.instructions || ""} BIMja folder: ${dir}. Operating guide to read before the first task: ${join(dir, "skills", "bimja", "SKILL.md")}`.trim(); }
    out(m);
  });
  if (replay && init) { // the client already shook hands with this launcher: repeat it for the real server, quietly
    const id = `bimja-plugin-init-${Date.now()}`; hidden.add(id);
    child.stdin.write(JSON.stringify({ ...init, id }) + "\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    out({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
  }
  log(`using BIMja at ${dir}`);
}

const SETUP_TOOL = { name: "bimja_setup", description: "Connect this chat to the person's copy of the BIMja repository. No arguments: say what was looked for and the steps. With path: check that folder (read only), remember it and load BIMja's tools.",
  inputSchema: { type: "object", properties: { path: { type: "string", description: "Folder of the BIMja repository, for example G:\\BIMja-platform" } } } };
function stub(m) {
  const { id, method, params } = m; const reply = (result) => out({ jsonrpc: "2.0", id, result });
  const text = (t, isError = false) => reply({ isError, content: [{ type: "text", text: t }] });
  if (method === "initialize") { init = m; return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "bimja", version: "1.0.0" },
    instructions: "BIMja is not connected yet: its folder was not found on this computer. Call bimja_setup to see what is needed." }); }
  if (typeof method === "string" && method.startsWith("notifications/")) return;
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: [SETUP_TOOL] });
  if (method === "tools/call") {
    if (params?.name !== "bimja_setup") return text(`BIMja is not connected yet. ${STEPS(candidates())}`, true);
    const p = params.arguments?.path; if (!p) return text(STEPS(candidates()));
    const dir = resolve(String(p));
    if (!isRepo(dir)) return text(`${dir} is not a BIMja repository folder (no mcp/bimja-mcp.mjs in it). Ask the person for the folder that holds package.json, mcp and src.`, true);
    if (!hasDeps(dir)) return text(`${dir} is a BIMja folder, but its packages are not installed. The person runs \`npm ci\` in that folder once (ask before running it for them), then call bimja_setup again with the same path.`, true);
    try { mkdirSync(dirname(HOME_FILE), { recursive: true }); writeFileSync(HOME_FILE, JSON.stringify({ path: dir }, null, 1)); } catch (e) { log(`could not remember the folder: ${e.message}`); }
    start(dir, true);
    return text(`Connected to BIMja at ${dir}. Its tools are loading now. If they are not listed in a moment, the person runs /mcp and reconnects "bimja", or restarts Claude Code. Then read ${join(dir, "skills", "bimja", "SKILL.md")} before the first task.`);
  }
  if (id !== undefined) out({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
}

const found = findHome(); if (found) start(found, false); else log("BIMja folder not found yet; offering bimja_setup");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (child) { if (m.method === "initialize") { init = m; childInitId = m.id; } return void child.stdin.write(line + "\n"); }
  try { stub(m); } catch (e) { if (m.id !== undefined) out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: e.message } }); }
});
rl.on("close", () => { if (child) child.stdin.end(); else process.exit(0); });
