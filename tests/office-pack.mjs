// The folder for a PC with nothing installed (scripts/pack-office.mjs). Checks: it runs away from the repository (the
// gateway lists its tools, the start window serves the built app to this computer only), it holds no key, tunnel ID or
// settings, OpenAI's tunnel-client goes in only together with its licence files, and the start window finds that copy.
import { execFileSync, spawn, spawnSync } from "node:child_process"; import assert from "assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"; import { createServer } from "node:http"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-office-")), dist = join(tmp, "dist"), out = join(tmp, "BIMja");
mkdirSync(dist); writeFileSync(join(dist, "index.html"), "<!doctype html><title>BIMja: stand-in app</title>"); writeFileSync(join(dist, "version.txt"), "version 0\nsha stand-in\n");
const pack = (...a) => spawnSync(process.execPath, [join(REPO, "scripts", "pack-office.mjs"), "--dist", dist, ...a], { encoding: "utf8" });
assert.notEqual(pack("--out", join(REPO, "office")).status, 0, "a folder inside the repository is refused");
const tc = join(tmp, "release"); mkdirSync(tc); writeFileSync(join(tc, "tunnel-client.exe"), "stand-in"); writeFileSync(join(tc, "cloudflared.exe"), "stand-in"); writeFileSync(join(tc, "cloudflared-manifest.json"), "{}");
const noLicence = pack("--out", join(tmp, "x"), "--tunnel-client", tc); assert.notEqual(noLicence.status, 0); assert.match(noLicence.stderr, /LICENSE/, "tunnel-client without its licence file is refused");
writeFileSync(join(tc, "LICENSE"), "Apache License 2.0"); writeFileSync(join(tc, "NOTICE"), "notice");
const r = pack("--out", out, "--tunnel-client", tc); assert.equal(r.status, 0, r.stderr);
assert.deepEqual(readdirSync(join(out, "tunnel-client")).sort(), ["LICENSE", "NOTICE", "tunnel-client.exe"], "the program travels with its licence texts; cloudflared, which BIMja's route never starts, is left out");
for (const f of ["START-BIMJA-FOR-CHATGPT.cmd", "README-FIRST.txt", "ADMIN-REQUEST.txt", "LICENSE", join("dist", "index.html"), join("plugin", "chatgpt", "connect.mjs"), join("mcp", "bimja-mcp.mjs"), join("node_modules", "ws", "package.json")]) assert.ok(existsSync(join(out, f)), `${f} is in the folder`);
const all = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? all(p) : [p]; });
const files = all(out); assert.ok(!files.some((f) => /chatgpt(-link)?\.json$|link\.json$|\.env$/.test(f)), "no settings, address or key file is packed");
assert.ok(!files.filter((f) => !f.includes("node_modules") && /\.(json|txt|cmd|md)$/.test(f)).some((f) => /tunnel_[0-9a-f]{16,}|sk-[A-Za-z0-9]{20,}/.test(readFileSync(f, "utf8"))), "no tunnel ID and no key in the folder");
assert.ok(existsSync(join(out, "chatgpt-plugin", "bimja-agent", "plugin.json")) && existsSync(join(out, "chatgpt-plugin", "bimja-agent", "skills", "bimja-agent", "SKILL.md")) && !existsSync(join(out, "chatgpt-plugin", "bimja-agent", "mcp.json")), "the plugin for ChatGPT is in the folder, without an MCP entry");
{ // the plugin with the server inside is made in the folder itself, for that folder
  const to = mkdtempSync(join(tmpdir(), "bimja-own-plugin-")); execFileSync(process.execPath, [join(out, "plugin", "chatgpt", "plugin-server.mjs"), "--out", to], { stdio: "pipe" });
  const e = JSON.parse(readFileSync(join(to, "bimja-agent", "mcp.json"), "utf8")).mcpServers["bimja-agent"];
  assert.ok(e.type === "stdio" && e.args.length === 1 && e.args[0] === join(out, "plugin", "chatgpt", "gateway.mjs") && e.cwd === out && existsSync(e.command), `the plugin made in the folder starts that folder's gateway: ${JSON.stringify(e)}`);
  assert.ok(existsSync(join(to, "bimja-agent", "skills", "bimja-agent", "SKILL.md")) && existsSync(join(to, "bimja-agent", ".mcp.json")));
}
const first = readFileSync(join(out, "README-FIRST.txt"), "utf8"); assert.match(first, /Each person types their own/);
for (const need of [/api-keys/, /Restricted/, /Tunnels to Read and Use/, /No authentication/, /Create as a plugin/, /ADMIN-REQUEST\.txt/, /shell:startup/]) assert.match(first, need, `README-FIRST has ${need}`);
assert.ok(!/npm|docs\\CHATGPT|cloudflared/.test(first) && !existsSync(join(out, "docs")), "the packed copy has one path: no npm steps, no terminal route");
assert.match(readFileSync(join(out, "ADMIN-REQUEST.txt"), "utf8"), /OpenAI Platform organisation[\s\S]*ChatGPT workspace \(chatgpt\.com\)[\s\S]*To IT/, "the request names who does what: the organisation's owner, the workspace admin, IT");
assert.match(readFileSync(join(REPO, "START-BIMJA-FOR-CHATGPT.cmd"), "utf8"), /tools\\node\\node\.exe/, "the start file uses the Node.js in the folder first");
assert.ok(!spawnSync("git", ["ls-files", "*tunnel-client.exe", "*node.exe"], { cwd: REPO, encoding: "utf8" }).stdout.trim(), "neither program is in the repository");

// Away from the repository: the gateway starts and lists the tools (every package it loads at start is in the folder).
const env = { ...process.env, BIMJA_CHATGPT_CONFIG: join(tmp, "chatgpt.json"), BIMJA_LINK_FILE: join(tmp, "link.json"), BIMJA_BROWSER: process.platform === "win32" ? "cmd" : "true", HOME: tmp, USERPROFILE: tmp };
const g = spawn(process.execPath, [join(out, "plugin", "chatgpt", "gateway.mjs")], { cwd: tmp, env, stdio: ["pipe", "pipe", "pipe"] }); let got = "", gerr = ""; g.stdout.on("data", (d) => { got += d; }); g.stderr.on("data", (d) => { gerr += d; });
const until = async (f, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}\n${gerr}`); await new Promise((r) => setTimeout(r, 50)); } };
g.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
try { await until(() => /"id":2/.test(got), "the packed gateway lists its tools"); assert.match(got, /bimja_batch/); } finally { g.kill(); }

// The start window serves the built app from the folder, to this computer only (--no-open is how it starts at sign-in: no
// browser tab). Another program, or another copy of BIMja, already at its address is never used: it takes the next free one.
const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
// Each start here has settings of its own: with shared settings a second start of this folder finds the first and only opens BIMja (tests/chatgpt-connect.mjs).
let nth = 0; const start = (port) => { const c = spawn(process.execPath, [join(out, "plugin", "chatgpt", "connect.mjs"), "--app", `http://127.0.0.1:${port}/`, "--port", "0", "--no-open"], { cwd: tmp, env: { ...env, BIMJA_CHATGPT_CONFIG: join(tmp, `start-${++nth}`, "chatgpt.json") }, stdio: ["ignore", "ignore", "pipe"] }); c.err = ""; c.stderr.on("data", (d) => { c.err += d; }); return c; };
const port = await freePort(), c = start(port);
// another copy of BIMja (same title, another build) sits where a second start window is told to go
const taken = await freePort(), other = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(req.url === "/version.txt" ? "version 9\nsha another-copy\n" : "<!doctype html><title>BIMja: another copy</title>"); });
await new Promise((r) => other.listen(taken, "127.0.0.1", r)); let c2 = null, c3 = null, c4 = null;
try {
  await until(() => /Leave this window open/.test(c.err), "the start window is up"); assert.match(c.err, /served from this folder/);
  const page = await fetch(`http://127.0.0.1:${port}/`); assert.equal(page.status, 200); assert.match(await page.text(), /stand-in app/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/%2e%2e/package.json`)).status, 404, "nothing outside dist is served");
  assert.equal((await fetch(`http://127.0.0.1:${port}/..%2f..%2fREADME-FIRST.txt`)).status, 403, "a path that climbs out is refused");
  c2 = start(taken); await until(() => /Leave this window open/.test(c2.err), "the second start window is up");
  const moved = /It is not used: this BIMja is at (http:\/\/127\.0\.0\.1:(\d+)\/) instead/.exec(c2.err); assert.ok(moved && +moved[2] !== taken, `another copy at the address is not used:\n${c2.err}`);
  assert.match(await (await fetch(moved[1])).text(), /stand-in app/, "its own app is served at the address it says"); assert.ok(c2.err.includes(`${moved[1]}#chatgpt=`), "and its link points there");
  c3 = start(port); await until(() => /Leave this window open/.test(c3.err), "a start window at its own folder's address is up"); assert.match(c3.err, /This folder's BIMja is already served/, "its own app and build is recognised and used");
  // Its own app already served at the address after a taken one is recognised too, not served a second time one further on.
  c4 = start(taken); await until(() => /Leave this window open/.test(c4.err), "a third start window is up"); assert.ok(c4.err.includes(`this BIMja is at ${moved[1]} instead`) && /already served/.test(c4.err) && !/served from this folder/.test(c4.err), `its own app next to a taken address is recognised:\n${c4.err}`);
  if (process.platform === "win32") { const { WebSocket } = await import("ws"); const link = /#chatgpt=(ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)/.exec(c.err)[1];
    const st = await new Promise((res, rej) => { const w = new WebSocket(link, { origin: `http://127.0.0.1:${port}` }); w.on("message", (b) => { res(JSON.parse(b).status); w.close(); }); w.on("error", rej); }); assert.equal(st.tunnelClient, true, "the packed tunnel program is found"); }
} finally { c.kill(); c2?.kill(); c3?.kill(); c4?.kill(); other.close(); }
console.log("ok office-pack: runs away from the repository, serves its own app locally and never another program at its address, no key, ID or settings inside, tunnel-client only with its licence files");
