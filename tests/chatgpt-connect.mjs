// Connect ChatGPT gate (plugin/chatgpt/connect.mjs): the app's panel hands the tunnel ID and key to the local
// companion. Checks: only the app's own page with the private link gets in, the tunnel program is run in OpenAI's
// order with the key in its environment only, the ID is remembered and the key is not, the key never appears in what
// the panel is shown, and Disconnect stops it.
import { spawn } from "node:child_process"; import assert from "assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
import WebSocket from "ws";
if (process.platform === "win32") { console.log("ok chatgpt-connect: skipped on Windows (the stand-in tunnel program is a script)"); process.exit(0); }
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-cg-")), cfg = join(tmp, "chatgpt.json"), rec = join(tmp, "calls.txt"), KEY = "sk-test-NOT-A-REAL-KEY-123";
const fake = join(tmp, "tunnel-client");
writeFileSync(fake, `#!/usr/bin/env node
const a = process.argv.slice(2), k = process.env.CONTROL_PLANE_API_KEY || "";
require("fs").appendFileSync(${JSON.stringify(rec)}, JSON.stringify({ a, k: !!k }) + "\\n");
if (a[0] === "doctor" && k === "bad") { console.error("401 unauthorized for key " + k); process.exit(1); }
if (a[0] === "run") { const half = Math.floor(k.length / 2); process.stdout.write("connected with " + k.slice(0, half)); setTimeout(() => { process.stdout.write(k.slice(half) + "\\n"); }, 300); setInterval(() => {}, 1000); }
`, { mode: 0o755 });
const p = spawn(process.execPath, [join(REPO, "plugin", "chatgpt", "connect.mjs"), "--no-open", "--port", "0"], { env: { ...process.env, BIMJA_CHATGPT_CONFIG: cfg, BIMJA_TUNNEL_CLIENT: fake }, stdio: ["ignore", "ignore", "pipe"] });
let err = ""; p.stderr.on("data", (d) => { err += d; });
const until = async (f, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}\n${err}`); await new Promise((r) => setTimeout(r, 50)); } };
try {
  const link = await until(() => /#chatgpt=(ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)/.exec(err)?.[1], "the private link");
  const refused = (url, origin) => new Promise((r) => { const w = new WebSocket(url, { origin }); w.on("open", () => { w.close(); r(false); }); w.on("error", () => r(true)); });
  assert.equal(await refused(link, "https://evil.example"), true, "another site is refused");
  assert.equal(await refused(link.replace(/[\w-]+$/, "wrongtoken"), "http://localhost:5173"), true, "a wrong token is refused");
  const pair = link.replace(/[\w-]+$/, "pair");
  assert.equal(await refused(pair, "https://evil.example"), true, "another site is refused on the usual address too");
  assert.equal(await refused(pair, "http://localhost:5274"), false, "BIMja served on another local port gets in (Settings in an app that is already open)");
  const ws = new WebSocket(link, { origin: "http://localhost:5173" }); let st = null; const seen = [];
  ws.on("message", (b) => { seen.push(String(b)); st = JSON.parse(b).status; });
  await until(() => st, "first status"); assert.equal(st.state, "idle"); assert.equal(st.tunnelClient, true);
  const say = (o) => ws.send(JSON.stringify(o));
  say({ type: "cg.connect", tunnelId: "nonsense", key: KEY }); await until(() => st.state === "failed", "a wrong ID is refused"); assert.ok(!existsSync(rec), "nothing was run for a wrong ID");
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: "bad" }); await until(() => st.state === "failed" && /401|403/.test(st.log.join(" ")), "a failed check is reported");
  assert.ok(!st.log.join(" ").includes("key bad"), "the key is blanked out of the program's output");
  writeFileSync(rec, "");
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: KEY }); await until(() => st.state === "running", "running");
  await until(() => st.log.some((l) => l.includes("connected with")), "the program's output reaches the panel");
  assert.ok(!seen.join("").includes(KEY.slice(0, 8)) && !seen.join("").includes(KEY.slice(-8)), "a key printed in two pieces is blanked too");
  const calls = readFileSync(rec, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(calls.map((c) => c.a[0]), ["init", "doctor", "run"]); assert.ok(calls.every((c) => c.k)); assert.deepEqual(calls[2].a, ["run", "--profile", "bimja-agent"]);
  assert.ok(calls[0].a.some((x) => x.includes("gateway.mjs")) && !JSON.stringify(calls).includes(KEY), "the key is never an argument");
  const kept = readFileSync(cfg, "utf8"); assert.ok(kept.includes("tunnel_0123456789abcdef") && !kept.includes(KEY), "the ID is remembered, the key is not");
  assert.ok(!seen.join("").includes(KEY), "the key never comes back to the page");
  say({ type: "cg.stop" }); await until(() => st.state === "idle", "disconnected");
  ws.close();
  const page = readFileSync(join(REPO, "src", "app", "chatgpt-connect.js"), "utf8");
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(page.replace(/\/\/.*$/gm, "")), "the section stores nothing in the browser");
  assert.match(readFileSync(join(REPO, "src", "app", "layout-ui.js"), "utf8"), /import\("\.\/chatgpt-connect\.js"\)/, "the section is loaded on demand only");
  assert.ok(!/^import .*chatgpt-connect/m.test(readFileSync(join(REPO, "src", "main.js"), "utf8") + readFileSync(join(REPO, "src", "app", "layout-ui.js"), "utf8")), "never part of the first load");
  assert.match(readFileSync(join(REPO, "index.html"), "utf8"), /<h4>ChatGPT connection<\/h4>\s*<div id="setChatgpt">/, "Settings has the ChatGPT connection section");
  console.log("ok chatgpt-connect: private link only, tunnel program run in order, ID remembered, key never saved, shown or passed as an argument, disconnect stops it");
} finally { p.kill(); }
