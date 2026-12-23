// The ChatGPT desktop app's local server (STDIO): the app starts plugin/chatgpt/gateway.mjs with nothing but its path,
// from an unzipped package in any folder. Checks: nothing runs before ChatGPT first uses BIMja; then the folder's own
// local server is started unseen and a new, empty window is opened at its address; a window the person chooses in
// Settings is the only one worked in from then on, with its address in a file of this user only; letting go of it, or
// a file left behind, leads back to a new window; a tunnel and the desktop app never share a window; the unseen server
// stays while any BIMja-agent of the desktop app uses it and ends with the last; the form's values name the folder.
import { spawn, spawnSync } from "node:child_process"; import assert from "assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
import WebSocket from "ws";
const WIN = process.platform === "win32"; // there the stand-ins for the browser and the tunnel program (scripts) cannot be started: what was opened is read from the gateway's own notes
const REPO = fileURLToPath(new URL("..", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "bimja-desk-")), dist = join(tmp, "dist"), first = join(tmp, "Downloads", "BIMja"), out = join(tmp, "D", "BIMja");
mkdirSync(dist); writeFileSync(join(dist, "index.html"), "<!doctype html><title>BIMja: stand-in app</title>"); writeFileSync(join(dist, "version.txt"), "version 0\nsha stand-in\n");
const packed = spawnSync(process.execPath, [join(REPO, "scripts", "pack-office.mjs"), "--dist", dist, "--out", first], { encoding: "utf8" }); assert.equal(packed.status, 0, packed.stderr);
mkdirSync(join(tmp, "D")); renameSync(first, out); // unzipped in one place, then the folder is moved to where it stays

const home = join(tmp, "home"), cfg = join(home, ".bimja", "chatgpt.json"), startFile = join(home, ".bimja", "chatgpt-start.json"), linkFile = join(home, ".bimja", "chatgpt-local-link.json"), openedTxt = join(tmp, "opened.txt");
const tunnel = join(tmp, "tunnel-client"); writeFileSync(tunnel, `#!/usr/bin/env node\nif (process.argv[2] === "run") setInterval(() => {}, 1000);\n`, { mode: 0o755 }); // stands in for OpenAI's program: it only stays up
const browser = join(tmp, "browser"); writeFileSync(browser, `#!/bin/sh\necho "$1" >> ${openedTxt}\n`, { mode: 0o755 }); // stands in for the browser
const env = { ...process.env, HOME: home, USERPROFILE: home, BIMJA_CHATGPT_CONFIG: cfg, BIMJA_CHATGPT_PORT: "0", BIMJA_BROWSER: WIN ? "cmd" : browser, BIMJA_TUNNEL_CLIENT: tunnel, BIMJA_CODEX_CONFIG: join(home, ".codex", "config.toml") };
for (const k of ["BIMJA_APP", "BIMJA_LINK_FILE", "BIMJA_KEEPER"]) delete env[k];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 30000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}\n${gate?.err || ""}`); await sleep(60); } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
process.env.BIMJA_CHATGPT_CONFIG = cfg; const { findStart, localChoice } = await import(pathToFileURL(join(out, "plugin", "chatgpt", "local.mjs")).href); // the package's own way to find its local server, in this test's settings folder
const opens = () => (gate.err.match(/\] opening BIMja/g) || []).length, links = () => [...gate.err.matchAll(/#bimja=(ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)/g)].map((m) => m[1]);

// The form's values: for the folder the package is in now, not where it was unzipped, and nothing is changed without a yes.
const inst = spawnSync(process.execPath, [join(out, "plugin", "chatgpt", "install-local.mjs"), "--values"], { cwd: tmp, env, encoding: "utf8" }); assert.equal(inst.status, 0, inst.stderr);
const values = readFileSync(join(out, "CHATGPT-DESKTOP-VALUES.txt"), "utf8");
assert.ok(values.includes(`${process.execPath}\r\n`) && values.includes(`${join(out, "plugin", "chatgpt", "gateway.mjs")}\r\n`) && new RegExp(`Working directory:\\s+${out.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\r\\n`).test(values), "the values name this folder, with Windows line ends");
assert.ok(!values.includes(first) && /Type:\s+STDIO/.test(values) && /Environment variables:\s+none/.test(values) && /BIMJA_BROWSER/.test(values), "one argument, no variable needed, the one optional variable is named");
assert.ok(!existsSync(env.BIMJA_CODEX_CONFIG), "showing the values writes no configuration");
const noTty = spawnSync(process.execPath, [join(out, "plugin", "chatgpt", "install-local.mjs"), "--check"], { cwd: tmp, env, encoding: "utf8" }); assert.equal(noTty.status, 0); assert.ok(!existsSync(env.BIMJA_CODEX_CONFIG), "--check changes nothing");
for (const f of ["INSTALL-BIMJA-IN-CHATGPT.cmd", "START-BIMJA-FOR-CHATGPT.cmd"]) { const t = readFileSync(join(out, f), "utf8"); assert.ok(/tools\\node\\node\.exe/.test(t) && !/[^\r]\n/.test(t), `${f} uses the Node.js in the folder and has Windows line ends`); }
const readme = readFileSync(join(out, "README-FIRST.txt"), "utf8");
for (const need of [/one folder named BIMja/, /D:\\BIMja/, /INSTALL-BIMJA-IN-CHATGPT\.cmd/, /CHATGPT-DESKTOP-VALUES\.txt/, /Type: STDIO/, /Let the\s+desktop app work in this window/, /no tunnel, no key/]) assert.match(readme, need, `README-FIRST has ${need}`);

// The desktop app's side, played here: it starts the gateway with only its path, from another folder.
let gate = null; const all = [];
const desktop = () => { const g = spawn(process.execPath, [join(out, "plugin", "chatgpt", "gateway.mjs")], { cwd: tmp, env, stdio: ["pipe", "pipe", "pipe"] }); g.err = ""; g.got = new Map(); let buf = ""; all.push(g);
  g.stderr.on("data", (d) => { g.err += d; }); g.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); g.got.set(m.id, m); } catch { /* not a message */ } } });
  g.send = (id, method, params) => g.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  g.call = async (id, commands = [{ name: "describe" }]) => { g.send(id, "tools/call", { name: "bimja_batch", arguments: { commands } }); return JSON.stringify(await until(() => g.got.get(id), `call ${id} is answered`)); }; return g; };
// A BIMja window's side: it answers what the agent asks with the name of what it has open.
const windowAt = (address, origin, project) => new Promise((res) => { const w = new WebSocket(address, { origin }); w.on("open", () => res(w)); w.on("error", () => res(null));
  w.on("message", (b) => { const m = JSON.parse(b); if (m.type === "execute") w.send(JSON.stringify({ id: m.id, result: { ok: true, rev: 1, changed: [], data: { project, actor: m.cmd.actor } } })); }); });
const startOf = () => { try { return Object.values(JSON.parse(readFileSync(startFile, "utf8")))[0]; } catch { return null; } };
// Settings in a BIMja window: the section's socket to the start window.
const settings = (port, origin) => new Promise((res, rej) => { const w = new WebSocket(`ws://127.0.0.1:${port}/pair`, { origin }); w.seen = []; w.status = null; w.on("message", (b) => { const m = JSON.parse(b); w.seen.push(m); if (m.status) w.status = m.status; }); w.on("open", () => res(w)); w.on("error", rej); });

let server = 0;
try {
  gate = desktop(); gate.send(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "desktop" } }); gate.send(2, "tools/list");
  const tools = (await until(() => gate.got.get(2), "the tools are listed")).result.tools.map((t) => t.name); assert.deepEqual(tools.sort(), ["bimja_batch", "bimja_commands", "bimja_connect"]);
  await sleep(1500); assert.ok(!existsSync(startFile) && !existsSync(openedTxt) && !opens(), "listing the tools starts nothing and opens nothing");

  // First use: the folder's own local server is started unseen, and a new, empty window is opened at its address.
  gate.send(3, "tools/call", { name: "bimja_batch", arguments: { commands: [{ name: "describe" }] } });
  await until(() => opens() === 1, "BIMja is opened at the first use");
  const mine = startOf(); assert.ok(mine?.port, "the local server wrote where it is, for this user"); server = mine.pid;
  const at = await findStart(); assert.ok(at && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(at.app), "the local server proves itself and names a local address");
  const app = [null, at.app.slice(0, -1), links().at(-1)], opened = `${at.app}#bimja=${app[2]}`; assert.ok(!gate.err.includes("~pair"), "a private one-time link, no lasting pairing");
  if (!WIN) assert.equal(await until(() => existsSync(openedTxt) && readFileSync(openedTxt, "utf8").trim(), "the browser is asked"), opened, "the browser is asked for this folder's own address with the one-time link");
  assert.match(await (await fetch(`${app[1]}/`)).text(), /stand-in app/, "the address serves this folder's own app");
  const empty = await windowAt(app[2], app[1], "new empty window"); assert.ok(empty, "the new window reaches the agent");
  assert.ok((await until(() => gate.got.get(3), "the first call is answered")) && JSON.stringify(gate.got.get(3)).includes("new empty window"), "the first call is answered from the new window");
  assert.ok(Number.isInteger(server) && alive(server), "the local server runs");

  // The person opens Settings in a window with their project and lets the desktop app work there.
  const s1 = await settings(mine.port, app[1]); await until(() => s1.status, "Settings hears from the start window");
  assert.deepEqual(s1.status.desktop, { name: "BIMja-agent", command: process.execPath, args: [join(out, "plugin", "chatgpt", "gateway.mjs")], cwd: out }, "Settings shows the form's values for this folder");
  assert.equal(s1.status.local.on, false);
  s1.send(JSON.stringify({ type: "cg.local", on: true }));
  const handed = (await until(() => s1.seen.find((m) => m.type === "cg.link" && m.local), "the window is handed its address")).url;
  const file = JSON.parse(readFileSync(linkFile, "utf8")); assert.equal(`ws://127.0.0.1:${file.port}/${file.token}`, handed); assert.equal(file.app, `${app[1]}/`);
  if (!WIN) assert.equal(statSync(linkFile).mode & 0o077, 0, "the address file is readable by this user only");
  await until(() => s1.status.local.on && s1.status.local.here, "Settings says the desktop app works in this window");
  assert.ok(!JSON.stringify(s1.status).includes(file.token), "the status never carries the one-time key");
  const chosen = await until(async () => await windowAt(handed, app[1], "made-up office block"), "the chosen window reaches the agent");
  assert.equal(await windowAt(handed, "https://evil.example", "x"), null, "another site is refused, even with the address");
  await until(() => empty.readyState === 3, "the empty window is let go");
  const a4 = await gate.call(4); assert.ok(a4.includes("made-up office block") && a4.includes("agent:chatgpt"), `the next call is answered from the chosen window: ${a4}`);
  assert.equal(opens(), 1, "no other window was opened");

  // A second window sees that another window is chosen, and may take it over; the first is told.
  const s2 = await settings(mine.port, app[1]); await until(() => s2.status, "the second Settings hears"); assert.ok(s2.status.local.on && !s2.status.local.here, "another window sees that it is not the chosen one");
  // The chosen window is reloaded: its Settings asks with the address it kept, and is the chosen one again.
  s1.close(); const s1b = await settings(mine.port, app[1]); s1b.send(JSON.stringify({ type: "cg.local.have", url: handed }));
  await until(() => s1b.seen.some((m) => m.type === "cg.link" && m.local && m.url === handed) && s1b.status?.local.here, "a reloaded window is the chosen one again");
  s2.send(JSON.stringify({ type: "cg.local.have", url: "ws://127.0.0.1:1/not-the-address" })); await until(() => s2.seen.some((m) => m.type === "cg.local.none"), "a wrong address gets nothing");

  // Letting go: the file is removed, the window loses the agent, and the next call opens a new, empty window.
  s1b.send(JSON.stringify({ type: "cg.local", on: false }));
  await until(() => !existsSync(linkFile) && s1b.status.local.on === false, "the choice is taken back"); assert.ok(s1b.seen.some((m) => m.type === "cg.unlink" && m.local), "the window is told");
  await until(() => chosen.readyState === 3, "the window loses the agent");
  gate.send(5, "tools/call", { name: "bimja_batch", arguments: { commands: [{ name: "describe" }] } });
  await until(() => opens() === 2, "a new window is opened after letting go"); const again = links().at(-1);
  assert.ok(again !== app[2] && again !== handed, "with a fresh one-time link");
  if (!WIN) assert.equal(readFileSync(openedTxt, "utf8").trim().split("\n").at(-1), `${at.app}#bimja=${again}`, "at the same local address");
  const empty2 = await windowAt(again, app[1], "second empty window");
  assert.ok(JSON.stringify(await until(() => gate.got.get(5), "the call after letting go is answered")).includes("second empty window"));

  // A tunnel and the desktop app never share a window. The window is chosen for the desktop app again; a tunnel connected into
  // "this window" takes it over, and while that tunnel runs the desktop app cannot be given a window.
  empty2.close();
  if (!WIN) {
    s1b.send(JSON.stringify({ type: "cg.local", on: true })); await until(() => existsSync(linkFile) && s1b.status.local.here, "the window is chosen again");
    s2.send(JSON.stringify({ type: "cg.connect", tunnelId: "tunnel_0123456789abcdef0123456789abcdef", key: "sk-test-NOT-A-REAL-KEY", target: "window" }));
    await until(() => !existsSync(linkFile) && s2.status.state === "running" && s2.status.target === "window", "the tunnel takes the window; the desktop app's choice is dropped");
    assert.ok(s1b.seen.filter((m) => m.type === "cg.unlink" && m.local).length === 2 && s1b.status.local.on === false, "the window that had the desktop app is told");
    s1b.send(JSON.stringify({ type: "cg.local", on: true })); await until(() => JSON.stringify(s1b.seen.slice(-3)).includes("Disconnect the tunnel first"), "while the tunnel works in a window, the desktop app gets none");
    assert.ok(!existsSync(linkFile) && s1b.status.local.on === false);
    s2.send(JSON.stringify({ type: "cg.stop" })); await until(() => s2.status.state === "idle", "the tunnel is stopped");
  }

  // A file left behind by a start window that is gone is not a choice.
  s1b.close(); s2.close();
  // The desktop app may run BIMja-agent more than once. A second one uses the server that runs; it stays for as long as either lives.
  const first = gate, second = desktop(); second.send(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "desktop" } });
  second.send(7, "tools/call", { name: "bimja_batch", arguments: { commands: [{ name: "describe" }] } }); gate = second;
  await until(() => opens() === 1, "the second one opens its own window"); assert.equal(startOf().pid, server, "no second local server was started");
  const w2 = await windowAt(links().at(-1), app[1], "the second one's window"); assert.ok(JSON.stringify(await until(() => second.got.get(7), "its call is answered")).includes("the second one's window"));
  first.kill(); await sleep(7000); assert.ok(alive(server), "the local server stays while another BIMja-agent uses it");
  w2.close(); gate.kill(); await until(() => !alive(server), "the unseen local server ends with the last program that used it", 15000);
  assert.ok(!existsSync(linkFile) && !startOf(), "and leaves no address behind");
  mkdirSync(join(home, ".bimja"), { recursive: true }); writeFileSync(linkFile, JSON.stringify({ port: 1, token: "x".repeat(32), app: "http://localhost:5173/" }));
  assert.equal(await localChoice(), "", "a file left behind with no start window is ignored");
  rmSync(linkFile, { force: true });
} finally { for (const g of all) try { g.kill(); } catch { /* gone */ } if (server && alive(server)) { await sleep(4500); if (alive(server)) try { process.kill(server); } catch { /* gone */ } } }
console.log("ok chatgpt-desktop: the local server starts BIMja by itself from any folder, works in the window the person chose and in no other, falls back to a new window, ends with the desktop app, and the form's values name the folder");
