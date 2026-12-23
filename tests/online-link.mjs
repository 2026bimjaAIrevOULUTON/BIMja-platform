// The online link: ChatGPT's "Server URL" reaches a relay (relay/), a BIMja window holds a WebSocket to it with the same
// link key, and the relay passes tool calls to that one window. Played here with the Node relay (relay/node.mjs, the same
// core as the Cloudflare one), the page's own link (src/app/chatgpt-online.js) over real sockets, and BIMja's engine in
// Node as the "window". Checks: who is let in, that two links never mix, a wrong key, a second window, a window that
// closes or goes silent, real commands, reconnecting, and that the tool lists of the three routes agree.
// BIMJA_RELAY=http://127.0.0.1:8787 runs the same checks against a relay that is already running (the Cloudflare one
// under "wrangler dev", for example); the checks that need to stop or look inside the relay are then left out.
import assert from "assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { TOOLS, callTool, findCommands } from "../src/app/chatgpt-tools.js";
import { newKey, onlineLink, relayOf, wanted } from "../src/app/chatgpt-online.js";
import { KEY, cleanInfo, keyOf, roomOf } from "../relay/core.mjs";
import { DEFAULT_INFO } from "../relay/tools.mjs";
import { startRelay } from "../relay/node.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 8000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error(`timed out: ${what}`); await sleep(20); } };
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const freePort = () => new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

// ---------- small things ----------
const k1 = newKey(); assert.match(k1, KEY); assert.notEqual(k1, newKey());
assert.equal(relayOf("https://relay.example/mcp"), "https://relay.example"); assert.equal(relayOf("http://relay.example"), "", "plain http only on this computer");
assert.equal(relayOf("http://127.0.0.1:8787/"), "http://127.0.0.1:8787"); assert.equal(relayOf("javascript:alert(1)"), ""); assert.equal(relayOf("relay.example"), "");
const H = (h) => (n) => h[n];
assert.equal(keyOf(H({ authorization: `Bearer ${k1}` }), "/mcp"), k1); assert.equal(keyOf(H({ authorization: k1 }), "/mcp"), k1); assert.equal(keyOf(H({ "x-api-key": k1 }), "/mcp"), k1);
assert.equal(keyOf(H({}), `/mcp/${k1}`), k1); assert.equal(keyOf(H({ authorization: "Bearer sk-something-else" }), "/mcp"), ""); assert.equal(keyOf(H({}), "/mcp/%E0%A4%A"), "", "a broken address is no key");
assert.equal(cleanInfo({ tools: [] }), null); assert.equal(cleanInfo({ tools: [{ name: "x y", description: "", inputSchema: {} }] }), null, "a tool name the relay would not repeat");
assert.equal(cleanInfo({ tools: [{ name: "big", description: "x".repeat(200000), inputSchema: {} }] }), null, "an announcement too large to keep");
assert.deepEqual(DEFAULT_INFO.tools, TOOLS, "relay/tools.mjs holds the page's tool list");
assert.equal(spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/relay-tools.mjs", import.meta.url)), "--check"]).status, 0, "relay/tools.mjs is current (node scripts/relay-tools.mjs)");
assert.ok(findCommands({ search: "wall" }).count > 0);

// ---------- the relay, with nothing connected ----------
const OWN = !process.env.BIMJA_RELAY; // the relay started here, or one that is already running
const port = OWN ? await freePort() : Number(new URL(process.env.BIMJA_RELAY).port); let relay = OWN ? await startRelay({ port, limits: { answerMs: 1500 } }) : null;
const base = `http://127.0.0.1:${port}`;
const post = async (key, body, { headers, path = "/mcp", raw } = {}) => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers }, body: raw ?? JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ } return { status: r.status, json: j, text: t, headers: r.headers }; };
const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });
const call = async (key, name, args, o) => { const r = await post(key, rpc(1, "tools/call", { name, arguments: args }), o); assert.equal(r.status, 200); const res = r.json.result; let data = null; try { data = JSON.parse(res.content[0].text); } catch { /* plain text */ } return { ...res, data, text: res.content[0].text }; };

let r = await fetch(base + "/"); assert.equal(r.status, 200);
r = await post("", rpc(1, "initialize", {})); assert.equal(r.status, 401, "no key, no entry"); assert.match(r.headers.get("www-authenticate"), /Bearer/);
r = await post("bimja_tooshort", rpc(1, "initialize", {})); assert.equal(r.status, 401, "a malformed key is no key");
r = await post(k1, rpc(1, "initialize", {}), { headers: { origin: "https://evil.example" } }); assert.equal(r.status, 403, "a web page is turned away, key or not");
assert.equal((await fetch(base + "/mcp", { headers: { authorization: `Bearer ${k1}` } })).status, 405);
assert.equal((await post(k1, rpc(1, "initialize", {}), { path: "/other" })).status, 404);
r = await post(k1, null, { raw: "x".repeat((1 << 20) + 10) }); assert.equal(r.status, 413);
r = await post(k1, null, { raw: "{not json" }); assert.equal(r.status, 400);

r = await post(k1, rpc(1, "initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "chatgpt" } }));
assert.equal(r.json.result.serverInfo.name, "bimja-agent"); assert.equal(r.json.result.protocolVersion, "2025-06-18"); assert.ok(r.json.result.instructions.length > 100);
assert.equal((await post(k1, rpc(2, "initialize", { protocolVersion: "1999-01-01" }))).json.result.protocolVersion, "2025-11-25", "an unknown version gets the newest this relay speaks");
assert.equal((await post(k1, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
r = await post(k1, rpc(3, "tools/list")); assert.deepEqual(r.json.result.tools.map((t) => t.name), ["bimja_connect", "bimja_batch", "bimja_commands"], "tools are listed before any window connected");
assert.equal(r.json.result.tools.find((t) => t.name === "bimja_batch").annotations.readOnlyHint, false); assert.equal(r.json.result.tools.find((t) => t.name === "bimja_commands").annotations.readOnlyHint, true);
r = await post(k1, [rpc(1, "ping"), rpc(2, "nothing/here"), { jsonrpc: "2.0", method: "notifications/x" }]); assert.equal(r.json.length, 2); assert.equal(r.json[1].error.code, -32601);
let c = await call(k1, "bimja_batch", { commands: [{ name: "describe" }] }); assert.equal(c.isError, true); assert.match(c.text, /No BIMja window is connected/);
c = await call(k1, "delete_everything", {}); assert.match(c.text, /unknown tool/);
for (const [how, o] of [["x-api-key", { headers: { authorization: "", "x-api-key": k1 } }], ["the address", { path: `/mcp/${k1}`, headers: { authorization: "" } }]]) { c = await call("", "bimja_commands", {}, o); assert.match(c.text, /No BIMja window/, `the key is read from ${how}`); }

// ---------- two windows, two keys: they never mix ----------
async function windowOf(extra = {}) {
  const bus = installCore(new Bus()); await bus.scanReady; const local = store(), session = store(); let changes = 0;
  const run = extra.run || (async (name, args, o = {}) => { const res = bus.execute({ name, args, dry_run: o.dry_run, apply: o.apply, session: o.session, actor: "agent:chatgpt" }); return res.data?.then ? { ...res, data: await res.data } : res; });
  const link = onlineLink({ run, WS: WebSocket, local, session, retryMs: 40, onChange: () => { changes++; }, ...extra.link });
  return { bus, link, local, session, changes: () => changes };
}
const A = await windowOf(), B = await windowOf();
assert.equal(A.link.connect("not an address"), false); assert.equal(A.link.state, "off");
assert.ok(A.link.connect(base)); assert.ok(B.link.connect(base + "/mcp"));
await until(() => A.link.state === "ready" && B.link.state === "ready", "both windows connected");
assert.match(A.link.key, KEY); assert.notEqual(A.link.key, B.link.key); assert.equal(A.link.url, `${base}/mcp`); assert.equal(A.link.urlWithKey, `${base}/mcp/${A.link.key}`);
assert.equal(JSON.parse(A.local.getItem("bimja.online")).key, A.link.key, "the key is kept in this browser"); assert.equal(wanted(A.session), true); assert.equal(wanted(B.session), true);
if (OWN) { assert.equal(relay.rooms.size, 3, "one room per key (the first key's room is empty)"); assert.ok(relay.rooms.has(await roomOf(A.link.key))); }

c = await call(A.link.key, "bimja_connect", {}); assert.equal(c.isError, false); assert.equal(c.data.connected, true); assert.equal(c.data.project.authored.name, "BIMja project");
c = await call(A.link.key, "bimja_commands", { search: "wall" }); assert.ok(c.data.commands.some((x) => x.name === "wall"));
c = await call(A.link.key, "bimja_batch", { apply: true, commands: [{ name: "wall", args: { start: [0, 0], end: [6000, 0] } }, { name: "wall", args: { start: [6000, 0], end: [6000, 4000] } }] });
assert.equal(c.isError, false, c.text); assert.equal(c.data.ran, 2);
assert.equal(A.bus.model.elements.length, 2, "the walls are in window A");
assert.equal(B.bus.model.elements.length, 0, "and not in window B"); assert.equal(A.link.calls, 3); assert.equal(B.link.calls, 0);
c = await call(B.link.key, "bimja_batch", { apply: true, commands: [{ name: "wall", args: { start: [0, 0], end: [1000, 0] } }] }); assert.equal(c.data.ran, 1);
assert.equal(B.bus.model.elements.length, 1); assert.equal(A.bus.model.elements.length, 2, "B's key reaches B only");
c = await call(A.link.key, "bimja_batch", { commands: [{ name: "no_such_command" }, { name: "describe" }] }); assert.equal(c.isError, true); assert.equal(c.data.ran, 1); assert.equal(c.data.results[0].refusals[0].code, "unknown_command");
c = await call(A.link.key, "bimja_batch", { commands: [{ name: "wall", args: { start: [0, 0], end: [0, 3000] } }] }); assert.equal(c.isError, false);
assert.equal(A.bus.model.elements.length, 2, "without apply a write is a proposal, not a change");
await until(() => A.link.seen?.what === "call", "the window knows ChatGPT called"); r = await post(A.link.key, rpc(9, "tools/list")); await until(() => A.link.seen?.what === "tools", "and that it listed the tools");

// ---------- a wrong key at a known room ----------
{ const room = await roomOf(A.link.key), ws = new WebSocket(`ws://127.0.0.1:${port}/window/${room}`); let code = 0; const got = [];
  ws.on("open", () => ws.send(JSON.stringify({ type: "hello", key: B.link.key, tools: TOOLS }))); ws.on("message", (d) => got.push(String(d))); ws.on("close", (cd) => { code = cd; });
  await until(() => code, "the socket with the wrong key is closed"); assert.equal(code, 4401, "the room's address alone opens nothing"); assert.deepEqual(got, []);
  assert.equal(A.link.state, "ready", "the real window is untouched"); c = await call(A.link.key, "bimja_connect", {}); assert.equal(c.isError, false); }
{ const room = await roomOf(A.link.key), ws = new WebSocket(`ws://127.0.0.1:${port}/window/${room}`); const got = []; ws.on("message", (d) => got.push(String(d)));
  let code = 0; ws.on("close", (cd) => { code = cd; }); await new Promise((ok) => ws.on("open", ok)); ws.send(JSON.stringify({ type: "result", id: "c1", result: { content: [{ type: "text", text: "forged" }] } }));
  c = await call(A.link.key, "bimja_commands", {}); assert.ok(c.data.domains, "a socket that never showed the key hears no call and answers none"); assert.deepEqual(got, []);
  await until(() => code, "a socket that speaks before showing the key is closed"); assert.equal(code, 4401); }
{ const socks = []; const room = await roomOf(newKey()); let refused = false;
  for (let i = 0; i < 6; i++) { const ws = new WebSocket(`ws://127.0.0.1:${port}/window/${room}`); socks.push(ws); await new Promise((ok) => { ws.on("open", ok); ws.on("error", () => { refused = true; ok(); }); }); }
  assert.equal(refused, true, "a room takes a few sockets, not any number"); for (const s of socks) s.terminate(); }

// ---------- a second window with the same key takes the link, and the first is told ----------
const A2 = await windowOf(); A2.local.setItem("bimja.online", A.local.getItem("bimja.online")); const A2b = await windowOf({ link: { local: A2.local } });
assert.ok(A2b.link.connect()); await until(() => A2b.link.state === "ready" && A.link.state === "replaced", "the first window is replaced");
assert.equal(wanted(A.session), false, "the first window does not come back by itself");
c = await call(A.link.key, "bimja_batch", { apply: true, commands: [{ name: "wall", args: { start: [0, 0], end: [500, 0] } }] }); assert.equal(c.data.ran, 1);
assert.equal(A2b.bus.model.elements.length, 1, "calls now go to the second window"); assert.equal(A.bus.model.elements.length, 2);
const roomA = await roomOf(A.link.key); A2b.link.disconnect(); if (OWN) await until(() => !relay.rooms.has(roomA), "the room is let go when its last window leaves"); else await sleep(300); assert.equal(A2b.link.state, "off"); assert.equal(wanted(A2b.session), false);
c = await call(A.link.key, "bimja_connect", {}); assert.match(c.text, /No BIMja window is connected/, "after Disconnect nothing answers for that key");

// ---------- a window that goes silent, and one that closes in the middle of a call ----------
let hang = null; const S = await windowOf({ run: () => new Promise((ok) => { hang = ok; }) }); S.link.connect(base); await until(() => S.link.state === "ready", "silent window connected");
if (OWN) { const t0 = Date.now(); c = await call(S.link.key, "bimja_connect", {}); assert.equal(c.isError, true); assert.match(c.text, /did not answer/); assert.ok(Date.now() - t0 < 5000); }
const pending = call(S.link.key, "bimja_connect", {}); await sleep(200); S.link.disconnect(); c = await pending; assert.equal(c.isError, true); assert.match(c.text, /closed or lost its connection/); hang?.();

// ---------- a new key ends the old one ----------
const oldKey = B.link.key; B.link.renew(); await until(() => B.link.state === "ready" && B.link.key !== oldKey, "connected again with the new key");
c = await call(oldKey, "bimja_connect", {}); assert.match(c.text, /No BIMja window is connected/, "the old key reaches nothing");
c = await call(B.link.key, "bimja_connect", {}); assert.equal(c.isError, false);

// ---------- the relay restarts: the window comes back by itself; a relay that never answered is said so ----------
if (OWN) { await relay.close(); await until(() => B.link.state === "lost", "the window notices"); relay = await startRelay({ port });
  await until(() => B.link.state === "ready", "and connects again", 20000); c = await call(B.link.key, "bimja_connect", {}); assert.equal(c.isError, false); }
const dead = await freePort(), D = await windowOf(); D.link.connect(`http://127.0.0.1:${dead}`); await until(() => D.link.state === "unreachable", "no relay at that address", 10000); assert.equal(wanted(D.session), false);
// A reload of the tab: the tab's own mark brings the link back, another tab of the same browser stays out.
const R = await windowOf({ link: { local: B.local, session: B.session } }); B.link.disconnect(); B.session.setItem("bimja.online.on", "1"); R.link.resume(); await until(() => R.link.state === "ready", "the reloaded tab is connected again");
const other = await windowOf({ link: { local: B.local } }); other.link.resume(); await sleep(150); assert.equal(other.link.state, "off", "another tab with the same key in its browser is not connected by itself");
R.link.disconnect();

// ---------- a long answer is cut, with a note ----------
c = await callTool("bimja_batch", { commands: [{ name: "describe" }] }, { run: async () => ({ ok: true, data: "x".repeat(600000) }) }); assert.match(c.content[0].text, /"truncated":true/); assert.ok(c.content[0].text.length < 30000);
c = await callTool("bimja_batch", { commands: [{ name: "describe" }] }, { run: async () => { throw new Error("boom"); } }); assert.equal(c.isError, true); assert.match(c.content[0].text, /boom/);
let n = 0; c = await callTool("bimja_batch", { commands: [{ name: "describe" }] }, { waitMs: 5, run: async () => (++n < 3 ? { ok: false, refusals: [{ code: "unavailable", message: "The DWG reader is loading" }] } : { ok: true, data: 1 }) }); assert.equal(c.isError, false, "a part that is still loading is waited for"); assert.equal(n, 3);
c = await callTool("bimja_batch", { apply: false, commands: [{ name: "describe" }] }, { direct: () => true, run: async (_n, _a, o) => ({ ok: true, data: o.apply }) }); assert.match(c.content[0].text, /"data":true/, "the person's choice to apply directly holds");

// ---------- the tunnel route's tools and these agree ----------
{ const gw = spawn(process.execPath, [fileURLToPath(new URL("../plugin/chatgpt/gateway.mjs", import.meta.url)), "--config", "/nonexistent/chatgpt.json"], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, HOME: "/tmp/bimja-online-test-home", USERPROFILE: "/tmp/bimja-online-test-home" } });
  let buf = ""; gw.stdout.on("data", (d) => { buf += d; }); gw.stdin.write(JSON.stringify(rpc(1, "initialize", {})) + "\n" + JSON.stringify(rpc(2, "tools/list")) + "\n");
  await until(() => buf.split("\n").filter(Boolean).length >= 2, "the gateway lists its tools", 30000); gw.kill();
  const theirs = JSON.parse(buf.split("\n").filter(Boolean)[1]).result.tools;
  for (const name of ["bimja_batch", "bimja_commands"]) assert.deepEqual(TOOLS.find((t) => t.name === name), theirs.find((t) => t.name === name), `${name} is the same tool on both routes`);
  assert.deepEqual(theirs.map((t) => t.name).sort(), TOOLS.map((t) => t.name).sort()); }

await relay?.close();
console.log("ok online-link: no key no entry, web pages turned away, two links never mix, a wrong key and a silent socket get nothing, a second window takes the link, closed and silent windows are said so, new key ends the old, reconnects after a relay restart, same tools as the tunnel route");
process.exit(0);
