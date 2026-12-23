#!/usr/bin/env node
// Start BIMja for ChatGPT: one command on the PC that puts the BIMja platform (the BIMja-agent plugin) behind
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
import { systemProxy } from "./win-proxy.mjs";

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
  for (const p of [cfg.tunnelClient, process.env.BIMJA_TUNNEL_CLIENT, join(HERE, "..", "..", "tunnel-client", exe), join(homedir(), ".bimja", "tunnel-client", exe), join(HERE, exe)]) if (p && existsSync(p)) return p;
  const r = spawnSync(WIN ? "where" : "which", ["tunnel-client"], { encoding: "utf8" }); const hit = r.status === 0 && r.stdout.split(/\r?\n/)[0].trim();
  return hit || null;
}

say("BIMja for ChatGPT\n-----------------");
// 1. the two apps
if (!cfg.platform || !isPlatform(cfg.platform)) cfg.platform = isPlatform(REPO) ? REPO : await ask("Folder of the BIMja platform repository");
if (!isPlatform(cfg.platform)) { say(`Not a BIMja platform folder: ${cfg.platform}`); process.exit(1); }
if (!existsSync(join(cfg.platform, "node_modules", "ws"))) { say(`The platform's packages are not installed. Run "npm ci" once in ${cfg.platform}, then start this again.`); process.exit(1); }
// 2. the workspace: the only folder the chat can reach through the rendering app
cfg.workspace = resolve(cfg.workspace || join(homedir(), "BIMja-ChatGPT"));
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
if (cfg.render) say(`Rendering app: ${cfg.render} (workspace ${cfg.workspace})`);
say(`Tunnel ID:     ${cfg.tunnelId || "(missing)"}`);
say(`tunnel-client: ${tunnel || "(not found)"}`);
say(`Settings kept in ${FILE} (no key in it).`);
if (!tunnel) say(`\nOpenAI's tunnel-client was not found. Download it from the link on https://platform.openai.com/settings/organization/tunnels (or the latest release at https://github.com/openai/tunnel-client/releases), unzip it into ${join(homedir(), ".bimja", "tunnel-client")} and start this again.`);
if (!cfg.tunnelId) say("\nNo tunnel ID yet. A workspace admin creates one at https://platform.openai.com/settings/organization/tunnels and links it to the ChatGPT workspace.");
if (has("--check") || !tunnel || !cfg.tunnelId) { rl.close(); process.exit(has("--check") ? 0 : 1); }

say("\nBefore you go on: everything ChatGPT asks BIMja and everything BIMja answers passes through OpenAI.");
say("The platform opens a new, empty BIMja tab for this chat. Do not open a confidential project in that tab.");
if ((await ask('Type "yes" to connect')).toLowerCase() !== "yes") { say("Not connected."); rl.close(); process.exit(0); }
const key = process.env.CONTROL_PLANE_API_KEY || await askHidden("Tunnel runtime API key (typed hidden, not saved)");
rl.close();
if (!key) { say("No key given. Not connected."); process.exit(1); }

say("\nStarting the tunnel. Leave this window open while you use ChatGPT; close it to disconnect.\n");
// OpenAI's documented order: make the profile, check it, run it. The key travels only in this window's environment.
// tunnel-client's own health page gets a free local port (its default, 8080, is often taken, and it stops then), and the proxy
// Windows uses for this user is handed to it alone: it does not read the Windows proxy settings itself.
const env = { ...process.env, CONTROL_PLANE_API_KEY: key, BIMJA_CHATGPT_CONFIG: FILE, HEALTH_LISTEN_ADDR: "127.0.0.1:0" }, PROFILE = cfg.profile || "bimja-agent";
const proxy = systemProxy(); if (proxy.url) { env.TUNNEL_CLIENT_HTTP_PROXY = proxy.url; say("The tunnel program goes out through the proxy that Windows uses for this account."); }
else if (proxy.script) say("Windows uses an automatic proxy script here, and the proxy could not be read from it. If the tunnel cannot reach OpenAI, set HTTPS_PROXY to the proxy address first.");
const step = (args) => spawnSync(tunnel, args, { env, stdio: "inherit" });
// --force replaces BIMja's own profile from an earlier start (another tunnel ID or command). A profile the person named themselves is never replaced.
const made = step(["init", ...(cfg.profile ? [] : ["--force"]), "--sample", "sample_mcp_stdio_local", "--profile", PROFILE, "--tunnel-id", cfg.tunnelId, "--health-listen-addr", "127.0.0.1:0", "--mcp-command", mcpCommand]);
if (made.error) { say(`Could not start tunnel-client: ${made.error.message}`); process.exit(1); }
if (made.status) say(cfg.profile ? `(Your own profile "${PROFILE}" is kept as it is. Going on to the check.)` : "(tunnel-client init reported a problem. Going on to the check.)");
const check = step(["doctor", "--profile", PROFILE, "--explain"]);
if (check.status) { say("\nThe tunnel program's own check on this PC failed (see FAIL above), so the tunnel was not started. This check does not ask OpenAI: it says nothing about the key."); process.exit(check.status); }
say("\nIf the lines below show status 401, OpenAI refused the key; 403, the key or account lacks Tunnels Read and Use on this tunnel; 404, the tunnel ID is not known for this key.");
const child = spawn(tunnel, ["run", "--profile", PROFILE], { env, stdio: "inherit" });
child.on("error", (e) => { say(`Could not start tunnel-client: ${e.message}`); process.exit(1); });
child.on("exit", (code) => process.exit(code ?? 0));
