#!/usr/bin/env node
// Start BIMja for ChatGPT: one command on the PC that puts the BIMja platform and the BIMja rendering app behind
// OpenAI's Secure MCP Tunnel, so ChatGPT's chat on the web can use them. No dependencies.
//   node plugin/chatgpt/start.mjs            (Windows: double-click START-BIMJA-FOR-CHATGPT.cmd)
//   options: --check (say what is found and stop)  --reset (ask the questions again)  --navisworks (include the Navisworks tools)
// It asks once for the tunnel ID and the folders and keeps them in ~/.bimja/chatgpt.json. The tunnel key is asked for
// at every start and is never written to disk; set CONTROL_PLANE_API_KEY yourself to skip the question.
// Nothing here listens on a port: OpenAI's tunnel-client makes outbound connections only.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..", "..");
const FILE = process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
const argv = process.argv.slice(2), has = (f) => argv.includes(f), WIN = process.platform === "win32";
const say = (m = "") => process.stdout.write(m + "\n");
let cfg = {}; if (!has("--reset")) try { cfg = JSON.parse(readFileSync(FILE, "utf8")); } catch { /* first start */ }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, def = "") => new Promise((r) => rl.question(`${q}${def ? ` [${def}]` : ""}: `, (a) => r(a.trim().replace(/^"|"$/g, "") || def)));
function askHidden(q) { // the key is typed without being shown
  return new Promise((r) => { const w = rl._writeToOutput; rl.question(`${q}: `, (a) => { rl._writeToOutput = w; say(); r(a.trim()); }); rl._writeToOutput = (s) => { if (s.includes(q)) w.call(rl, s); }; });
}
const isPlatform = (d) => existsSync(join(d, "mcp", "bimja-mcp.mjs")), isRender = (d) => existsSync(join(d, "bin", "bimja-render.mjs"));
function findTunnel() {
  const exe = WIN ? "tunnel-client.exe" : "tunnel-client";
  for (const p of [cfg.tunnelClient, process.env.BIMJA_TUNNEL_CLIENT, join(homedir(), ".bimja", "tunnel-client", exe), join(HERE, exe)]) if (p && existsSync(p)) return p;
  const r = spawnSync(WIN ? "where" : "which", ["tunnel-client"], { encoding: "utf8" }); const hit = r.status === 0 && r.stdout.split(/\r?\n/)[0].trim();
  return hit || null;
}

say("BIMja for ChatGPT\n-----------------");
// 1. the two apps
if (!cfg.platform || !isPlatform(cfg.platform)) cfg.platform = isPlatform(REPO) ? REPO : await ask("Folder of the BIMja platform repository");
if (!isPlatform(cfg.platform)) { say(`Not a BIMja platform folder: ${cfg.platform}`); process.exit(1); }
if (!existsSync(join(cfg.platform, "node_modules", "ws"))) { say(`The platform's packages are not installed. Run "npm ci" once in ${cfg.platform}, then start this again.`); process.exit(1); }
if (cfg.render === undefined || (cfg.render && !isRender(cfg.render))) {
  const guess = [join(dirname(cfg.platform), "BIMja-Rendering-And-viz-platform-"), join(dirname(cfg.platform), "BIMja-Rendering-And-viz-platform")].find(isRender) || "";
  const a = await ask("Folder of the BIMja rendering app (leave empty to connect the platform only)", guess);
  cfg.render = a && isRender(a) ? resolve(a) : ""; if (a && !cfg.render) say(`  not a rendering app folder, left out: ${a}`);
}
// 2. the workspace: the only folder the chat can reach through the rendering app
cfg.workspace = resolve(cfg.workspace || await ask("Workspace folder for ChatGPT (new and separate; nothing from other projects)", join(homedir(), "BIMja-ChatGPT")));
mkdirSync(join(cfg.workspace, "projects"), { recursive: true });
cfg.navisworks = has("--navisworks") || !!cfg.navisworks && !has("--no-navisworks");
// 3. the tunnel
const tunnel = findTunnel();
if (tunnel) cfg.tunnelClient = tunnel;
if (!cfg.tunnelId || !/^tunnel_[0-9a-f]{8,}$/i.test(cfg.tunnelId)) { const t = await ask("Tunnel ID from platform.openai.com (starts with tunnel_)"); if (t) cfg.tunnelId = t; }
mkdirSync(dirname(FILE), { recursive: true });
writeFileSync(FILE, JSON.stringify({ platform: cfg.platform, render: cfg.render, workspace: cfg.workspace, navisworks: cfg.navisworks, tunnelId: cfg.tunnelId, tunnelClient: cfg.tunnelClient }, null, 1));

const mcpCommand = `"${process.execPath}" "${join(HERE, "gateway.mjs")}"`;
say(`\nPlatform:      ${cfg.platform}`);
say(`Rendering app: ${cfg.render || "(not connected)"}`);
say(`Workspace:     ${cfg.workspace}`);
say(`Navisworks tools: ${cfg.navisworks ? "included (they act on the model open in Navisworks)" : "left out"}`);
say(`Tunnel ID:     ${cfg.tunnelId || "(missing)"}`);
say(`tunnel-client: ${tunnel || "(not found)"}`);
say(`Settings kept in ${FILE} (no key in it).`);
if (!tunnel) say(`\nOpenAI's tunnel-client was not found. Download the Windows release from https://github.com/openai/tunnel-client/releases, unzip it into ${join(homedir(), ".bimja", "tunnel-client")} and start this again.`);
if (!cfg.tunnelId) say("\nNo tunnel ID yet. A workspace admin creates one at https://platform.openai.com/settings/organization/tunnels and links it to the ChatGPT workspace.");
if (has("--check") || !tunnel || !cfg.tunnelId) { rl.close(); process.exit(has("--check") ? 0 : 1); }

say("\nBefore you go on: everything ChatGPT asks BIMja and everything BIMja answers passes through OpenAI.");
say("The platform opens a new, empty BIMja tab for this chat. Do not open a confidential project in that tab,");
say("and put only files you are free to share into the workspace folder.");
if ((await ask('Type "yes" to connect')).toLowerCase() !== "yes") { say("Not connected."); rl.close(); process.exit(0); }
const key = process.env.CONTROL_PLANE_API_KEY || await askHidden("Tunnel runtime API key (typed hidden, not saved)");
rl.close();
if (!key) { say("No key given. Not connected."); process.exit(1); }

say("\nStarting the tunnel. Leave this window open while you use ChatGPT; close it to disconnect.\n");
const env = { ...process.env, CONTROL_PLANE_API_KEY: key, CONTROL_PLANE_TUNNEL_ID: cfg.tunnelId, MCP_COMMAND: mcpCommand, BIMJA_CHATGPT_CONFIG: FILE };
const child = spawn(tunnel, ["run", "--control-plane.tunnel-id", cfg.tunnelId, "--mcp.command", mcpCommand], { env, stdio: "inherit" });
const started = Date.now();
child.on("error", (e) => { say(`Could not start tunnel-client: ${e.message}`); process.exit(1); });
child.on("exit", (code) => {
  if (code && Date.now() - started < 15000) {
    say("\nThe tunnel program stopped at once. If it asks for a profile, make one with these two commands and start this again:");
    say(`  "${tunnel}" init --sample sample_mcp_stdio_local --profile bimja --tunnel-id ${cfg.tunnelId} --mcp-command ${JSON.stringify(mcpCommand)}`);
    say(`  "${tunnel}" doctor --profile bimja --explain`);
    say(`Then run it with:  "${tunnel}" run --profile bimja   (with CONTROL_PLANE_API_KEY set in that window)`);
  }
  process.exit(code ?? 0);
});
