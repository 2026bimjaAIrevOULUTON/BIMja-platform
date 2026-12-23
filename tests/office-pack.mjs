// The folder for a PC with nothing installed (scripts/pack-office.mjs). Checks: it runs away from the repository (the
// gateway lists its tools, the start window serves the built app to this computer only), it holds no key, tunnel ID or
// settings, OpenAI's tunnel-client goes in only together with its licence files, and the start window finds that copy.
import { spawn, spawnSync } from "node:child_process"; import assert from "assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"; import { createServer } from "node:http"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-office-")), dist = join(tmp, "dist"), out = join(tmp, "BIMja");
mkdirSync(dist); writeFileSync(join(dist, "index.html"), "<!doctype html><title>stand-in app</title>");
const pack = (...a) => spawnSync(process.execPath, [join(REPO, "scripts", "pack-office.mjs"), "--dist", dist, ...a], { encoding: "utf8" });
assert.notEqual(pack("--out", join(REPO, "office")).status, 0, "a folder inside the repository is refused");
const tc = join(tmp, "release"); mkdirSync(tc); writeFileSync(join(tc, "tunnel-client.exe"), "stand-in");
const noLicence = pack("--out", join(tmp, "x"), "--tunnel-client", tc); assert.notEqual(noLicence.status, 0); assert.match(noLicence.stderr, /LICENSE/, "tunnel-client without its licence file is refused");
writeFileSync(join(tc, "LICENSE"), "Apache License 2.0"); writeFileSync(join(tc, "NOTICE"), "notice");
const r = pack("--out", out, "--tunnel-client", tc); assert.equal(r.status, 0, r.stderr);
assert.deepEqual(readdirSync(join(out, "tunnel-client")).sort(), ["LICENSE", "NOTICE", "tunnel-client.exe"], "the program travels with its licence and notice");
for (const f of ["START-BIMJA-FOR-CHATGPT.cmd", "README-FIRST.txt", "LICENSE", join("dist", "index.html"), join("plugin", "chatgpt", "connect.mjs"), join("mcp", "bimja-mcp.mjs"), join("node_modules", "ws", "package.json")]) assert.ok(existsSync(join(out, f)), `${f} is in the folder`);
const all = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? all(p) : [p]; });
const files = all(out); assert.ok(!files.some((f) => /chatgpt(-link)?\.json$|link\.json$|\.env$/.test(f)), "no settings, address or key file is packed");
assert.ok(!files.filter((f) => !f.includes("node_modules") && /\.(json|txt|cmd|md)$/.test(f)).some((f) => /tunnel_[0-9a-f]{16,}|sk-[A-Za-z0-9]{20,}/.test(readFileSync(f, "utf8"))), "no tunnel ID and no key in the folder");
assert.match(readFileSync(join(out, "README-FIRST.txt"), "utf8"), /Each person types their own/);
assert.match(readFileSync(join(REPO, "START-BIMJA-FOR-CHATGPT.cmd"), "utf8"), /tools\\node\\node\.exe/, "the start file uses the Node.js in the folder first");
assert.ok(!existsSync(join(REPO, "tunnel-client")) && !spawnSync("git", ["ls-files", "*tunnel-client.exe", "*node.exe"], { cwd: REPO, encoding: "utf8" }).stdout.trim(), "neither program is in the repository");

// Away from the repository: the gateway starts and lists the tools (every package it loads at start is in the folder).
const env = { ...process.env, BIMJA_CHATGPT_CONFIG: join(tmp, "chatgpt.json"), BIMJA_LINK_FILE: join(tmp, "link.json"), BIMJA_BROWSER: process.platform === "win32" ? "cmd" : "true", HOME: tmp, USERPROFILE: tmp };
const g = spawn(process.execPath, [join(out, "plugin", "chatgpt", "gateway.mjs")], { cwd: tmp, env, stdio: ["pipe", "pipe", "pipe"] }); let got = "", gerr = ""; g.stdout.on("data", (d) => { got += d; }); g.stderr.on("data", (d) => { gerr += d; });
const until = async (f, what, ms = 20000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}\n${gerr}`); await new Promise((r) => setTimeout(r, 50)); } };
g.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
try { await until(() => /"id":2/.test(got), "the packed gateway lists its tools"); assert.match(got, /bimja_batch/); } finally { g.kill(); }

// The start window serves the built app from the folder, to this computer only, and finds the packed tunnel program.
// --no-open is how it starts at sign-in: the app is served all the same, and no browser tab is opened.
const port = await new Promise((res) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const c = spawn(process.execPath, [join(out, "plugin", "chatgpt", "connect.mjs"), "--app", `http://127.0.0.1:${port}/`, "--port", "0", "--no-open"], { cwd: tmp, env, stdio: ["ignore", "ignore", "pipe"] }); let cerr = ""; c.stderr.on("data", (d) => { cerr += d; });
try {
  await until(() => /Leave this window open/.test(cerr), "the start window is up"); assert.match(cerr, /served from this folder/);
  const page = await fetch(`http://127.0.0.1:${port}/`); assert.equal(page.status, 200); assert.match(await page.text(), /stand-in app/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/%2e%2e/package.json`)).status, 404, "nothing outside dist is served");
  assert.equal((await fetch(`http://127.0.0.1:${port}/..%2f..%2fREADME-FIRST.txt`)).status, 403, "a path that climbs out is refused");
  if (process.platform === "win32") { const { WebSocket } = await import("ws"); const link = /#chatgpt=(ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)/.exec(cerr)[1];
    const st = await new Promise((res, rej) => { const w = new WebSocket(link, { origin: `http://127.0.0.1:${port}` }); w.on("message", (b) => { res(JSON.parse(b).status); w.close(); }); w.on("error", rej); }); assert.equal(st.tunnelClient, true, "the packed tunnel program is found"); }
} finally { c.kill(); }
console.log("ok office-pack: runs away from the repository, serves the built app locally, no key, ID or settings inside, tunnel-client only with its licence files");
