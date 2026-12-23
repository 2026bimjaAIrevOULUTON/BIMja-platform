// Makes a folder of BIMja that runs on a Windows PC with nothing installed and no GitHub: unzip, double-click
// START-BIMJA-FOR-CHATGPT.cmd. Zip the folder yourself to pass it on.
//   node scripts/pack-office.mjs --out <folder> [--node [node.exe]] [--tunnel-client <folder>] [--dist <folder>]
// What goes in: the built app (dist, built here unless --dist names one), the ChatGPT connection (plugin/chatgpt, mcp, src
// and the ws package), the licences, and a README-FIRST.txt.
//   --node            also copies Node.js into tools/node (with no path: the node.exe running this script, on Windows).
//   --tunnel-client   also copies OpenAI's tunnel-client from the unzipped release archive in that folder, with its
//                     LICENSE and NOTICE (Apache 2.0). Refused without a LICENSE file: it may only be passed on with it.
// What never goes in: a tunnel key, a tunnel ID, settings from this PC (~/.bimja), projects. Each person types their own.
// The folder must be outside the repository: OpenAI's program and Node.js are not committed here.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url)), argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const fail = (m) => { console.error(m); process.exit(1); };
const out = opt("out"); if (!out || out === true) fail("Name the folder to write: --out <folder>");
const OUT = resolve(out); if (!relative(REPO, OUT).startsWith("..")) fail("The folder must be outside the repository.");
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
for (const f of ["START-BIMJA-FOR-CHATGPT.cmd", "LICENSE", "NOTICE", "licenses", join("docs", "CHATGPT.md")]) if (existsSync(join(REPO, f))) copy(join(REPO, f), f);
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
  copy(dir, "tunnel-client");
  // The release archive also carries cloudflared. When it brings no licence file of its own, say what it is under, next to the Apache 2.0 text.
  if (files.some((f) => /^cloudflared/i.test(f) && /\.exe$/i.test(f)) && !files.some((f) => /cloudflared.*(licen[cs]e|notice)/i.test(f)) && /Apache License/.test(readFileSync(join(dir, files.find((f) => /^LICENSE/i.test(f))), "utf8")))
    writeFileSync(join(OUT, "tunnel-client", "cloudflared-LICENSE-NOTE.txt"), "cloudflared (Cloudflare, Inc.) is included in OpenAI's tunnel-client release and is licensed under the Apache License, Version 2.0.\r\nThe full text of that licence is the LICENSE file in this folder. Source: https://github.com/cloudflare/cloudflared\r\n");
  has.push("OpenAI's tunnel-client with its licence files (tunnel-client)");
}

writeFileSync(join(OUT, "README-FIRST.txt"), [
  `BIMja ${pkg.version} with the ChatGPT connection`, "",
  "1. Unzip the whole folder to a place you can write to, for example Documents.",
  "2. Double-click START-BIMJA-FOR-CHATGPT.cmd and leave its window open. BIMja opens in the browser.",
  "   Before the first use, your ChatGPT Enterprise admin sets up once: a tunnel in the company's OpenAI organisation",
  "   associated with the Enterprise workspace, Tunnels Read and Use for your account, a runtime key for you, and",
  "   custom MCP servers allowed for your role. docs\\CHATGPT.md has the text to send them.",
  "3. In BIMja: Settings, ChatGPT connection. Enter your own Tunnel ID and Tunnel key, choose where ChatGPT works",
  "   (This window, or A new, empty BIMja window) and press Connect.",
  "4. The rest is in docs\\CHATGPT.md.", "",
  `In this folder: the BIMja app${has.length ? `, ${has.join(", ")}` : ""}.`,
  node ? "" : "Node.js 20 or later must be installed on the PC (https://nodejs.org), or put node.exe into tools\\node.",
  tc ? "" : "OpenAI's tunnel-client is not included: download it from https://platform.openai.com/settings/organization/tunnels and unzip it into a folder named tunnel-client next to this file.",
  "Not in this folder: any tunnel key or tunnel ID. Each person types their own; the key is never saved.",
  "One tunnel can be connected from one PC at a time, so each PC in use needs its own tunnel ID.",
  tc ? "tunnel-client.exe and cloudflared.exe come from OpenAI's release and are not signed: Windows SmartScreen may warn, and a PC that allows only signed programs blocks them until the admin allows them." : "",
  "What ChatGPT asks and what BIMja answers passes through OpenAI.", "",
].filter((l, i, a) => l || a[i - 1]).join("\r\n"));
rmSync(join(OUT, "plugin", "chatgpt", "download"), { recursive: true, force: true });
console.log(`Written: ${OUT}\nIncluded: the BIMja app${has.length ? `, ${has.join(", ")}` : ""}.${node ? "" : " Node.js is NOT included."}${tc ? "" : " tunnel-client is NOT included."}`);
