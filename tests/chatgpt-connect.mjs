// Connect ChatGPT gate (plugin/chatgpt/connect.mjs): the app's panel hands the tunnel ID and key to the local
// companion. Checks: only the app's own page with the private link gets in, the tunnel program is run in OpenAI's
// order with the key in its environment only, the ID is remembered and the key is not, the key never appears in what
// the panel is shown, and Disconnect stops it. Then the choice of window: with "This window" the gateway behind the
// tunnel works in the window where Connect was pressed and in no other, opens no browser, and the address file is removed.
import { spawn } from "node:child_process"; import assert from "assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
import WebSocket from "ws";
if (process.platform === "win32") { console.log("ok chatgpt-connect: skipped on Windows (the stand-in tunnel program is a script)"); process.exit(0); }
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-cg-")), cfg = join(tmp, "chatgpt.json"), rec = join(tmp, "calls.txt"), KEY = "sk-test-NOT-A-REAL-KEY-123";
const fake = join(tmp, "tunnel-client"), opened = join(tmp, "browser"), linkFile = join(tmp, "chatgpt-link.json");
writeFileSync(opened, `#!/bin/sh\necho "$1" >> ${join(tmp, "opened.txt")}\n`, { mode: 0o755 }); // stands in for the browser: nothing may be opened
writeFileSync(fake, `#!/usr/bin/env node
const a = process.argv.slice(2), k = process.env.CONTROL_PLANE_API_KEY || "";
require("fs").appendFileSync(${JSON.stringify(rec)}, JSON.stringify({ a, k: !!k }) + "\\n");
if (a[0] === "doctor" && k === "bad") { console.error("401 unauthorized for key " + k); process.exit(1); }
if (a[0] === "init") require("fs").writeFileSync(${JSON.stringify(join(tmp, "mcp-command.txt"))}, a[a.indexOf("--mcp-command") + 1]);
if (a[0] === "run" && process.env.FAKE_RUN_MCP) { // plays ChatGPT's side: starts the MCP command and calls a tool when asked to
  const fs = require("fs"), c = require("child_process").spawn(fs.readFileSync(${JSON.stringify(join(tmp, "mcp-command.txt"))}, "utf8"), { shell: true, stdio: ["pipe", "pipe", "inherit"] });
  const send = (o) => c.stdin.write(JSON.stringify(o) + "\\n"); let buf = "";
  c.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.id === 2) fs.writeFileSync(${JSON.stringify(join(tmp, "answer.json"))}, l); } catch {} } });
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t" } } });
  const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(join(tmp, "ask"))})) { clearInterval(t); send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "bimja_batch", arguments: { commands: [{ name: "describe" }] } } }); } }, 100);
  process.on("SIGTERM", () => { c.kill(); process.exit(0); });
}
if (a[0] === "run") { const half = Math.floor(k.length / 2); process.stdout.write("connected with " + k.slice(0, half)); setTimeout(() => { process.stdout.write(k.slice(half) + "\\n"); }, 300); setInterval(() => {}, 1000); }
`, { mode: 0o755 });
// The app's address in this test: a stand-in page, so nothing is started and a new, empty window has somewhere to open.
const { createServer } = await import("node:http"); const appServer = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>BIMja: stand-in</title>"); });
await new Promise((r) => appServer.listen(0, "127.0.0.1", r)); const APP = `http://127.0.0.1:${appServer.address().port}`;
const p = spawn(process.execPath, [join(REPO, "plugin", "chatgpt", "connect.mjs"), "--no-open", "--port", "0", "--app", `${APP}/`], { env: { ...process.env, BIMJA_CHATGPT_CONFIG: cfg, BIMJA_TUNNEL_CLIENT: fake, FAKE_RUN_MCP: "1", BIMJA_BROWSER: opened, BIMJA_STARTUP_DIR: join(tmp, "Startup") }, stdio: ["ignore", "ignore", "pipe"] });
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
  let handed = null; ws.on("message", (b) => { seen.push(String(b)); const m = JSON.parse(b); if (m.type === "cg.link") handed = m.url; else st = m.status; });
  await until(() => st, "first status"); assert.equal(st.state, "idle"); assert.equal(st.tunnelClient, true);
  const say = (o) => ws.send(JSON.stringify(o));
  // Start at sign-in: off until asked for, one small file in the user's Startup folder, gone again when unticked; no key in it.
  const auto = join(tmp, "Startup", "BIMja ChatGPT connection.cmd"); assert.equal(st.autostart, false); assert.equal(st.canAutostart, true); assert.ok(!existsSync(auto), "nothing starts at sign-in by default");
  say({ type: "cg.autostart", on: true }); await until(() => st.autostart, "start at sign-in on");
  const autoText = readFileSync(auto, "utf8"); assert.match(autoText, /start "BIMja" \/min ".*START-BIMJA-FOR-CHATGPT\.cmd" --no-open/); assert.ok(!/tunnel_|sk-|KEY/i.test(autoText), "no key or tunnel ID in it");
  say({ type: "cg.autostart", on: false }); await until(() => !st.autostart, "start at sign-in off"); assert.ok(!existsSync(auto));
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: KEY }); await until(() => st.state === "failed" && /Choose where/.test(st.log.join(" ")), "no window chosen is refused"); assert.ok(!existsSync(rec), "nothing was run without a choice of window");
  say({ type: "cg.connect", tunnelId: "nonsense", key: KEY, target: "empty" }); await until(() => st.state === "failed", "a wrong ID is refused"); assert.ok(!existsSync(rec), "nothing was run for a wrong ID");
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: "bad", target: "window" }); await until(() => st.state === "failed" && /401|403/.test(st.log.join(" ")), "a failed check is reported");
  assert.ok(!st.log.join(" ").includes("key bad"), "the key is blanked out of the program's output");
  assert.ok(!existsSync(linkFile) && !handed, "a failed check leaves no address behind and hands none out");
  writeFileSync(rec, "");
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: KEY, target: "empty" }); await until(() => st.state === "running", "running");
  assert.equal(st.target, "empty"); assert.ok(!existsSync(linkFile) && !handed, "a new, empty window: no address is handed to this one");
  await until(() => st.log.some((l) => l.includes("connected with")), "the program's output reaches the panel");
  // A new, empty window: at ChatGPT's first call the gateway opens BIMja at this copy's own address with a one-time link, and works there.
  writeFileSync(join(tmp, "ask"), "");
  const openedUrl = await until(() => existsSync(join(tmp, "opened.txt")) && readFileSync(join(tmp, "opened.txt"), "utf8").trim(), "a new window is opened");
  assert.ok(openedUrl.startsWith(`${APP}/#bimja=ws://127.0.0.1:`) && !openedUrl.includes("~pair"), `it opens at this copy's own address, with no lasting pairing: ${openedUrl}`);
  const emptyTab = new WebSocket(openedUrl.split("#bimja=")[1], { origin: APP }); emptyTab.on("message", (b) => { const m = JSON.parse(b); if (m.type === "execute") emptyTab.send(JSON.stringify({ id: m.id, result: { ok: true, rev: 0, changed: [], data: { project: "new empty window" } } })); });
  assert.ok((await until(() => existsSync(join(tmp, "answer.json")) && readFileSync(join(tmp, "answer.json"), "utf8"), "the call is answered from the new window")).includes("new empty window"));
  emptyTab.close(); for (const f of ["ask", "answer.json", "opened.txt"]) rmSync(join(tmp, f), { force: true });
  assert.ok(!seen.join("").includes(KEY.slice(0, 8)) && !seen.join("").includes(KEY.slice(-8)), "a key printed in two pieces is blanked too");
  const calls = readFileSync(rec, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(calls.map((c) => c.a[0]), ["init", "doctor", "run"]); assert.ok(calls.every((c) => c.k)); assert.deepEqual(calls[2].a, ["run", "--profile", "bimja-agent"]);
  assert.ok(calls[0].a.some((x) => x.includes("gateway.mjs")) && !JSON.stringify(calls).includes(KEY), "the key is never an argument");
  const kept = readFileSync(cfg, "utf8"); assert.ok(kept.includes("tunnel_0123456789abcdef") && !kept.includes(KEY), "the ID is remembered, the key is not");
  assert.ok(!seen.join("").includes(KEY), "the key never comes back to the page");
  say({ type: "cg.stop" }); await until(() => st.state === "idle", "disconnected");

  // ---------- "This window": the gateway works in the window where Connect was pressed ----------
  writeFileSync(rec, "");
  say({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef", key: KEY, target: "window" }); await until(() => st.state === "running" && handed, "running, address handed to the window");
  assert.equal(st.target, "window"); assert.equal(st.window, "http://localhost:5173"); assert.equal(st.here, true);
  // Settings open in a second BIMja window: the first keeps its connection to the start window, and both see the state.
  const ws2 = new WebSocket(pair, { origin: "http://localhost:5274" }); let st2 = null, handed2 = false; ws2.on("message", (b) => { const m = JSON.parse(b); if (m.type === "cg.link") handed2 = true; else st2 = m.status; });
  await until(() => st2, "the second window sees the state"); assert.equal(st2.state, "running"); assert.equal(st2.here, false, "it is told ChatGPT works in another window"); assert.equal(handed2, false, "and is not handed the address");
  assert.equal(ws.readyState, 1, "the first window's Settings stays connected"); say({ type: "cg.status" }); await until(() => st.here === true, "the first window is still the chosen one");
  assert.ok(!JSON.stringify(st).includes(handed.split("/").pop()), "the status never carries the one-time key");
  const file = JSON.parse(readFileSync(linkFile, "utf8")); assert.equal(`ws://127.0.0.1:${file.port}/${file.token}`, handed); assert.equal(file.app, "http://localhost:5173/");
  assert.equal(statSync(linkFile).mode & 0o077, 0, "the address file is readable by this user only");
  assert.ok(readFileSync(rec, "utf8").includes("--link-file"), "the gateway is told about the chosen window");
  // The window's side, played here: it connects with the address, answers "describe" with what it has open.
  let hello = null;
  const tabAt = (origin) => new Promise((r) => { const w = new WebSocket(handed, { origin }); w.on("open", () => r(w)); w.on("error", () => r(null));
    w.on("message", (b) => { const m = JSON.parse(b); if (m.type === "hello") hello = m; if (m.type === "execute") w.send(JSON.stringify({ id: m.id, result: { ok: true, rev: 7, changed: [], data: { project: "made-up office block", cmd: m.cmd.name, actor: m.cmd.actor } } })); }); });
  const window1 = await until(async () => await tabAt("http://localhost:5173"), "the chosen window reaches the agent behind the tunnel");
  assert.equal(await tabAt("http://localhost:5274"), null, "a BIMja window at another address is refused");
  assert.equal(await tabAt("https://evil.example"), null, "another site is refused, even with the address");
  await until(() => hello, "hello"); assert.equal(hello.actor, "agent:chatgpt"); assert.ok(!hello.pair, "no lasting pairing is handed out");
  writeFileSync(join(tmp, "ask"), "");
  const answer = await until(() => existsSync(join(tmp, "answer.json")) && readFileSync(join(tmp, "answer.json"), "utf8"), "ChatGPT's call is answered from the chosen window");
  assert.ok(answer.includes("made-up office block") && answer.includes("agent:chatgpt"), "the answer comes from the chosen window");
  assert.ok(!existsSync(join(tmp, "opened.txt")), "no other BIMja window was opened");
  ws2.send(JSON.stringify({ type: "cg.stop" })); await until(() => st.state === "idle" && st2.state === "idle", "Disconnect from the other window stops the tunnel, and both windows see it"); ws2.close();
  assert.ok(!existsSync(linkFile), "the address file is removed on disconnect");
  await until(() => window1.readyState === 3, "the window loses the agent when the tunnel stops");
  ws.close();
  const page = readFileSync(join(REPO, "src", "app", "chatgpt-connect.js"), "utf8");
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(page.replace(/\/\/.*$/gm, "")), "the section stores nothing in the browser");
  assert.match(readFileSync(join(REPO, "src", "app", "layout-ui.js"), "utf8"), /import\("\.\/chatgpt-connect\.js"\)/, "the section is loaded on demand only");
  assert.ok(!/^import .*chatgpt-connect/m.test(readFileSync(join(REPO, "src", "main.js"), "utf8") + readFileSync(join(REPO, "src", "app", "layout-ui.js"), "utf8")), "never part of the first load");
  assert.match(readFileSync(join(REPO, "index.html"), "utf8"), /<h4>ChatGPT connection<\/h4>\s*<div id="setChatgpt">/, "Settings has the ChatGPT connection section");
  console.log("ok chatgpt-connect: private link only, tunnel program run in order, ID remembered, key never saved, shown or passed as an argument, disconnect stops it; a chosen window alone is driven, no other is opened; a new, empty window opens at this copy's address; Settings in two windows both work");
} finally { p.kill(); appServer.close(); appServer.closeAllConnections?.(); }
