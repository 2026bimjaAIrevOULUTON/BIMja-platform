// Makes a folder of BIMja that runs on a Windows PC with nothing installed and no GitHub: unzip, double-click
// START-BIMJA-FOR-CHATGPT.cmd. Zip the folder yourself to pass it on.
//   node scripts/pack-office.mjs --out <folder> [--node [node.exe]] [--tunnel-client <folder>] [--dist <folder>]
// What goes in: the built app (dist, built here unless --dist names one), the ChatGPT connection (plugin/chatgpt, mcp, src
// and the ws package), the licences, and a README-FIRST.txt.
//   --node            also copies Node.js into tools/node (with no path: the node.exe running this script, on Windows).
//   --tunnel-client   also copies OpenAI's tunnel-client from the unzipped release archive in that folder, with its
//                     LICENSE and NOTICE (Apache 2.0). Refused without a LICENSE file: it may only be passed on with it.
//                     cloudflared, which that archive also carries, is left out: BIMja's route never starts it.
// What never goes in: a tunnel key, a tunnel ID, settings from this PC (~/.bimja), projects. Each person types their own.
// The folder must be outside the repository: OpenAI's program and Node.js are not committed here.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packPlugin } from "./pack-chatgpt-plugin.mjs";

const REPO = fileURLToPath(new URL("..", import.meta.url)), argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const fail = (m) => { console.error(m); process.exit(1); };
const out = opt("out"); if (!out || out === true) fail("Name the folder to write: --out <folder>");
const OUT = resolve(out); { const rel = relative(REPO, OUT); if (!rel.startsWith("..") && !isAbsolute(rel)) fail("The folder must be outside the repository."); } // on Windows a folder on another drive has no relative path: it is outside
if (existsSync(OUT) && readdirSync(OUT).length) fail(`${OUT} is not empty. Name a new folder.`);

let dist = opt("dist");
if (!dist || dist === true) { console.log("Building the app…"); execFileSync(process.execPath, [join(REPO, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: REPO, stdio: "inherit" }); dist = join(REPO, "dist"); }
if (!existsSync(join(dist, "index.html"))) fail(`${dist} has no index.html.`);

mkdirSync(OUT, { recursive: true });
const copy = (from, to, filter) => cpSync(from, join(OUT, to), { recursive: true, filter });
copy(resolve(dist), "dist");
copy(join(REPO, "plugin", "chatgpt"), join("plugin", "chatgpt"), (f) => !/tunnel-client(\.exe)?$/.test(f));
copy(join(REPO, "mcp"), "mcp"); copy(join(REPO, "src"), "src");
// The npm packages the connection loads at start: found by following its static imports, then each package's own dependencies.
const seen = new Set(), wanted = new Set(["ws"]); // ws is loaded with import()
(function follow(file) {
  if (seen.has(file)) return; seen.add(file);
  for (const m of readFileSync(file, "utf8").matchAll(/^\s*(?:import|export)\s(?:[^"'`;]*?\sfrom\s*)?["']([^"']+)["']/gm)) {
    const x = m[1]; if (x.startsWith("node:")) continue;
    if (x.startsWith(".")) { const t = resolve(dirname(file), x); if (existsSync(t)) follow(t); } else wanted.add(x.startsWith("@") ? x.split("/").slice(0, 2).join("/") : x.split("/")[0]);
  }
})(join(REPO, "mcp", "bimja-mcp.mjs"));
const packed = new Set();
for (const n of wanted) (function take(name) {
  if (packed.has(name)) return; const dir = join(REPO, "node_modules", name); if (!existsSync(dir)) fail(`node_modules/${name} is missing: run npm ci first.`);
  packed.add(name); copy(dir, join("node_modules", name));
  for (const d of Object.keys(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies || {})) take(d);
})(n);
// The packed copy gets its own short text (README-FIRST.txt, below) and the request to the admins as plain text; docs/CHATGPT.md with its terminal and npm routes stays in the repository.
for (const f of ["START-BIMJA-FOR-CHATGPT.cmd", "INSTALL-BIMJA-IN-CHATGPT.cmd", "LICENSE", "NOTICE", "licenses"]) if (existsSync(join(REPO, f))) copy(join(REPO, f), f);
writeFileSync(join(OUT, "ADMIN-REQUEST.txt"), readFileSync(join(REPO, "plugin", "chatgpt", "ADMIN-REQUEST.txt"), "utf8").replace(/\r?\n/g, "\r\n"));
packPlugin(join(OUT, "chatgpt-plugin")); // the plugin for ChatGPT as a folder of its own: skills, name, icon; no MCP entry (scripts/pack-chatgpt-plugin.mjs)
const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
writeFileSync(join(OUT, "package.json"), JSON.stringify({ name: pkg.name, version: pkg.version, private: true, type: "module" }, null, 1));
const has = [];

const node = opt("node");
if (node) {
  const exe = node === true ? process.execPath : resolve(node);
  if (!/node\.exe$/i.test(exe) || !existsSync(exe)) fail("--node needs a Windows node.exe (run this on Windows, or give its path).");
  mkdirSync(join(OUT, "tools", "node"), { recursive: true }); cpSync(exe, join(OUT, "tools", "node", "node.exe"));
  const lic = ["LICENSE", "LICENSE.txt"].map((n) => join(dirname(exe), n)).find(existsSync);
  if (lic) cpSync(lic, join(OUT, "tools", "node", "LICENSE")); else writeFileSync(join(OUT, "tools", "node", "LICENSE.txt"), "Node.js is distributed under the MIT licence and the licences of its bundled parts: https://github.com/nodejs/node/blob/main/LICENSE\n");
  has.push(`Node.js ${node === true ? process.version : ""} (tools\\node)`.replace("  ", " "));
}
const tc = opt("tunnel-client");
if (tc) {
  const dir = resolve(String(tc)), files = existsSync(dir) ? readdirSync(dir) : [];
  if (!files.includes("tunnel-client.exe")) fail(`${dir} has no tunnel-client.exe. Unzip OpenAI's Windows release archive there (the download on the OpenAI Tunnels page), not the source code.`);
  if (!files.some((f) => /^LICENSE/i.test(f))) fail(`${dir} has no LICENSE file. tunnel-client (Apache 2.0) may be passed on only together with its LICENSE and NOTICE: unzip the whole release archive.`);
  // The release archive also carries cloudflared. BIMja's route (a stdio command, long polling to api.openai.com) never starts it:
  // tunnel-client 0.0.23 reports it as disabled and runs without the file. It is left out: one unsigned program fewer on the PC.
  copy(dir, "tunnel-client", (f) => !/^cloudflared/i.test(basename(f)));
  has.push("OpenAI's tunnel-client with its licence files (tunnel-client)");
}

writeFileSync(join(OUT, "README-FIRST.txt"), [
  `BIMja ${pkg.version} with the ChatGPT connection`, "",
  "WHERE TO PUT IT", "",
  "Unzip the zip anywhere, for example in Downloads. Inside is one folder named BIMja. Move that folder to the place",
  "where it should stay, for example D:\\BIMja. Any drive and any folder you can write to works; nothing is installed",
  "into Windows. Windows may ask before it starts a file, because the folder came from the internet.",
  node ? "" : "Node.js 20 or later must be installed on the PC (https://nodejs.org), or put node.exe into tools\\node.", "",
  "There are two ways to connect ChatGPT. Use one.", "",
  "A. THE CHATGPT DESKTOP APP ON THIS PC (a local server: no tunnel, no key, no admin)", "",
  "1. Double-click INSTALL-BIMJA-IN-CHATGPT.cmd. It shows the values for the folder it is in, writes them to",
  "   CHATGPT-DESKTOP-VALUES.txt and opens that file. It then asks whether to add BIMja-agent to the desktop app by",
  "   itself: press only Enter to change nothing and fill in the form yourself.",
  "2. In the ChatGPT desktop app open the form \"Connect to a custom MCP\" (in Settings, where local MCP servers are",
  "   added). Name: BIMja-agent. Type: STDIO. Copy \"Command to launch\", \"Arguments\" and \"Working directory\" from",
  "   CHATGPT-DESKTOP-VALUES.txt. Leave both environment variable fields empty. Press Save and restart the desktop app.",
  "3. In a chat write: Use BIMja-agent and list what BIMja can do.",
  "4. BIMja opens in the browser in a new, empty window when ChatGPT first uses it. To let ChatGPT work in a BIMja",
  "   window that is already open: in that window, Settings, ChatGPT connection, ChatGPT desktop app, \"Let the",
  "   desktop app work in this window\".",
  "Nothing has to be started first: the desktop app starts BIMja-agent, and BIMja's local server runs unseen while it",
  "does. If the folder is moved or renamed, do step 1 again: the values change with the folder.", "",
  "The plugin (name, icon, sample prompts and skills that tell ChatGPT how to use BIMja) is the folder",
  "chatgpt-plugin\\bimja-agent. It holds no MCP entry, so BIMja is not listed twice: the tools come from the entry of",
  "step 1 or 2. Its README.md gives the texts for the plugin's Details page.",
  "If a chat shows the plugin but none of its tools, make the plugin with the server inside, in this folder:",
  "   tools\\node\\node.exe plugin\\chatgpt\\plugin-server.mjs --out <new folder>",
  "Zip the folder bimja-agent it writes, upload that in the ChatGPT desktop app, and switch off the BIMja-agent entry",
  "of step 1 or 2, so BIMja is listed once. That plugin works on this PC only and is made again when the folder moves.", "",
  "B. CHATGPT IN THE BROWSER, THROUGH OPENAI'S TUNNEL (needs a tunnel ID and a tunnel key)", "",
  tc ? "" : "   OpenAI's tunnel-client is not in this folder: download the Windows release from https://platform.openai.com/settings/organization/tunnels and unzip it into a folder named tunnel-client next to this file.",
  "1. Double-click START-BIMJA-FOR-CHATGPT.cmd and leave its window open. BIMja opens in the browser on",
  "   Settings, ChatGPT connection.",
  "2. Your tunnel ID: open https://platform.openai.com/settings/organization/tunnels and copy the ID of your",
  "   tunnel. It starts with tunnel_. If there is no tunnel yet, create one there if the page lets you.",
  "3. Your tunnel key (OpenAI calls it a runtime API key): open",
  "   https://platform.openai.com/settings/organization/api-keys in the same organisation, create a new secret key,",
  "   choose Restricted, set Tunnels to Read and Use (not All, and not an admin key), and copy the key. It is shown once.",
  "4. In BIMja: paste the tunnel ID and the tunnel key, choose where ChatGPT works (This window, or A new, empty",
  "   BIMja window) and press Connect. Wait for \"Connected\". If it says \"Started, but not connected to OpenAI\",",
  "   the line under it says why (for example a wrong key, or a proxy).",
  "5. In ChatGPT: open https://chatgpt.com/plugins, press +, Add custom MCP server. Name: BIMja-agent.",
  "   Connection: Tunnel, then pick your tunnel or paste the tunnel ID. Authentication: No authentication.",
  "   Tick \"I understand and want to continue\", press Create as a plugin, then install the plugin.",
  "6. In a chat, type @, choose BIMja-agent and ask, for example: List what BIMja can do.", "",
  "IF SOMETHING IS MISSING IN A", "",
  "- BIMja-agent is not offered in the chat after a restart: the desktop app lists local servers in its settings; if it",
  "  is listed there but a chat does not use it, that is decided by the desktop app and the workspace, not by BIMja.",
  "- The form or local servers are switched off: a workspace admin can do that for an office account. BIMja does not",
  "  go around it.", "",
  "IF SOMETHING IS MISSING IN B", "",
  "- The tunnel is not offered in ChatGPT, the Tunnels page shows no associated workspace for it, or",
  "  \"Add custom MCP server\" is not there: that needs an admin. ADMIN-REQUEST.txt is the text to send, in three",
  "  parts: for the owner of the OpenAI organisation, for the ChatGPT workspace admin, and for IT.",
  "- Windows blocks tunnel-client.exe: it is OpenAI's program and is not signed. BIMja says so on screen; IT can allow it.",
  "- The office uses a proxy: BIMja hands the proxy that Windows uses to the tunnel program. A proxy that asks for a",
  "  separate sign-in cannot be passed; BIMja says so on screen.",
  "- Next time: start the start file again and type the key again. The tunnel ID is remembered on this PC.",
  "- Start at sign-in (a tick box in Settings, ChatGPT connection) starts the start window minimised, with no browser",
  "  tab. To remove it by hand: Windows key + R, shell:startup, delete \"BIMja ChatGPT connection.cmd\".", "",
  "GOOD TO KNOW", "",
  `In this folder: the BIMja app${has.length ? `, ${has.join(", ")}` : ""}.`,
  "Not in this folder: any tunnel key or tunnel ID. Each person types their own; the key is never saved.",
  "One tunnel can be connected from one PC at a time, so each PC in use needs its own tunnel ID.",
  "On both ways, what ChatGPT asks and what BIMja answers passes through OpenAI. When ChatGPT works in an open window,",
  "that includes the project open there.", "",
].filter((l, i, a) => l || a[i - 1]).join("\r\n"));
rmSync(join(OUT, "plugin", "chatgpt", "download"), { recursive: true, force: true });
console.log(`Written: ${OUT}\nIncluded: the BIMja app${has.length ? `, ${has.join(", ")}` : ""}.${node ? "" : " Node.js is NOT included."}${tc ? "" : " tunnel-client is NOT included."}`);
