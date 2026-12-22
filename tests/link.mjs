// Agent link gate: an agent finds the open tab, opens the app only when there is none, two agents share one tab, the port
// passes on when its holder ends, and nothing gets in without the pairing key. Plus the bus rules the link relies on:
// waiting changes stay applicable while they still do what was shown, and redraws are batched.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict"; import { createHmac } from "node:crypto"; import { createServer } from "node:net"; import { spawn } from "node:child_process"; import readline from "node:readline";
import { mkdtempSync, rmSync, statSync, readFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import WebSocket from "ws";
import { openLink } from "../mcp/link.mjs"; import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js";
const dir = mkdtempSync(join(tmpdir(), "bimja-link-")); process.env.BIMJA_LINK_FILE = join(dir, "link.json");
const freePort = () => new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const until = async (f, ms = 5000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error("timed out: " + f); await new Promise((r) => setTimeout(r, 20)); } };
const origin = "http://localhost:5173", port = await freePort(); const sign = (k, t) => createHmac("sha256", k).update(t).digest("hex");
/** A stand-in tab, by link (url) or by the remembered pairing (key). */
function tab({ url, key, port: p = port, from = origin }) {
  const t = { got: [], hello: null, role: null, code: null, answer: true }; const s = (t.s = new WebSocket(url || `ws://127.0.0.1:${p}/link`, { origin: from })); const n = "n".repeat(16);
  s.on("error", () => { t.failed = true; }); s.on("close", (c) => { t.code = c; }); if (!url) s.on("open", () => s.send(JSON.stringify({ nonce: n })));
  s.on("message", (b) => { const m = JSON.parse(b); if (m.type === "challenge") { t.hubProof = m.proof; s.send(JSON.stringify({ proof: sign(key, `tab:${m.nonce}`) })); }
    if (m.type === "hello") t.hello = m; if (m.type === "role") t.role = m;
    if (m.type === "execute") { t.got.push(m.cmd); if (t.answer) s.send(JSON.stringify({ id: m.id, result: { ok: true, rev: 1, changed: [], data: m.cmd.name } })); } });
  return t;
}
const opened = []; const mk = (name, extra = {}) => openLink({ app: "http://intranet.example/", port, name: () => name, helloMs: 150, launchMs: 3000, openBrowser: (u) => opened.push(u), ...extra });
try {
  // nothing open: the app is opened, once, with a one-time link; the tab that comes in is paired
  const a = await mk("claude-code"); assert.equal(await a.ensure({ launch: false }), null); assert.equal(opened.length, 0);
  const both = Promise.all([a.ensure(), a.ensure()]); await until(() => opened.length); assert.equal(opened.length, 1);
  const m = opened[0].match(/^http:\/\/intranet\.example\/#bimja=(ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)~pair$/); assert.ok(m, opened[0]);
  const t1 = tab({ url: m[1], from: "http://intranet.example" }); assert.equal((await both)[0].how, "BIMja was opened"); await until(() => t1.hello?.pair);
  const key = t1.hello.pair.key; assert.ok(!opened[0].includes(key), "the lasting key never travels in a link");
  if (process.platform !== "win32") assert.equal(statSync(process.env.BIMJA_LINK_FILE).mode & 0o77, 0); assert.equal(JSON.parse(readFileSync(process.env.BIMJA_LINK_FILE)).key, key);
  assert.equal((await a.execute({ name: "describe", args: {}, actor: "human" })).data, "describe"); assert.equal(t1.got[0].actor, "agent:claude-code", "always an agent");
  assert.equal((await a.ensure()).how, "already connected"); assert.equal(opened.length, 1);
  // the tab reloads: it comes back by its pairing and no second window opens
  t1.s.close(); await until(async () => !(await a.status()).connected); const back = a.ensure(); const t2 = tab({ key }); assert.equal((await back).how, "an open BIMja tab answered"); assert.equal(opened.length, 1);
  assert.equal(t2.hubProof, sign(key, `hub:${"n".repeat(16)}`), "the tab can check the other side too");
  // refused: wrong key, other site, no origin, old or made-up token, a page reading the ping
  const bad = tab({ key: "x".repeat(32) }); await until(() => bad.code); assert.equal(bad.code, 4003);
  for (const o of [{ key, from: "https://evil.example" }, { key, from: "" }, { url: `ws://127.0.0.1:${port}/${key}` }]) { const b = tab(o); await until(() => b.failed); assert.equal(b.hello, null); }
  assert.equal((await fetch(`http://127.0.0.1:${port}/ping?n=12345678`, { headers: { origin } })).status, 403);
  // a second tab waits its turn and can take over
  const t3 = tab({ key }); await until(() => t3.role); assert.equal(t3.role.active, false); await a.execute({ name: "one" }); assert.equal(t3.got.length, 0);
  t3.s.send(JSON.stringify({ type: "use" })); await until(() => t3.role.active); await a.execute({ name: "two" }); assert.equal(t3.got[0].name, "two");
  // a second agent joins, under its own name; when the first ends it takes the port and the tab comes back
  const b = await mk("codex"); assert.equal((await b.ensure()).how, "already connected"); await b.execute({ name: "three", actor: "human" }); assert.equal(t3.got.at(-1).actor, "agent:codex");
  await until(() => t3.role.agents.length === 2); assert.deepEqual(t3.role.agents, ["agent:claude-code", "agent:codex"]);
  // a tab that closes mid-command says so
  t3.answer = false; const lost = a.execute({ name: "slow" }); await until(() => t3.got.at(-1).name === "slow"); t3.s.close(); assert.match((await lost).refusals[0].message, /closed or reloaded/);
  a.close(); await until(async () => (await b.status()).holds_port); const t4 = tab({ key }); await until(() => t4.hello); assert.equal(t4.hello.actor, "agent:codex"); b.close();
  // another program on the port: still works, by link
  const p2 = await freePort(); const squat = createServer((s) => s.destroy()).listen(p2, "127.0.0.1"); await new Promise((r) => squat.once("listening", r));
  const c = await mk("agent", { port: p2 }); assert.ok(!c.url.includes("~pair")); const t5 = tab({ url: c.url.match(/ws:.*$/)[0] }); await until(() => t5.hello); assert.equal(t5.hello.pair, undefined); c.close(); squat.close();

  // the MCP server: compact tools, a batch in one call, short replies, and it leaves when its client does
  const srv = spawn(process.execPath, [fileURLToPath(new URL("../mcp/bimja-mcp.mjs", import.meta.url)), "--port", String(await freePort()), "--no-launch", "--compact"], { stdio: ["pipe", "pipe", "ignore"] });
  const w = new Map(); let n = 0; readline.createInterface({ input: srv.stdout }).on("line", (l) => { const x = JSON.parse(l); w.get(x.id)?.(x.result); }); const rpc = (method, params = {}) => new Promise((r) => { w.set(++n, r); srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  await rpc("initialize", { clientInfo: { name: "t" } }); assert.deepEqual((await rpc("tools/list")).tools.map((x) => x.name), ["bimja_connect", "bimja_batch", "bimja_commands"]);
  assert.match((await rpc("tools/call", { name: "bimja_connect", arguments: { launch: false } })).content[0].text, /No BIMja tab is open/);
  const gone = new Promise((r) => srv.on("exit", r)); srv.stdin.end(); await gone;
} finally { rmSync(dir, { recursive: true, force: true }); }

const bus = installCore(new Bus()); await bus.scanReady; const run = (name, args, o = {}) => bus.execute({ name, args, ...o }); const ag = { actor: "agent:t" };
const wall = (y) => ({ start: [0, y], end: [5000, y] });
// three waiting changes, applied one after another (the second and third used to be refused in silence)
const ps = [0, 3000, 6000].map((y) => run("wall", wall(y), ag).proposal); for (const id of ps) { const r = run("apply_proposal", { id }); assert.ok(r.ok, JSON.stringify(r.refusals)); } assert.equal(bus.model.elements.length, 3);
// also when what they add is not an element: each gets the next id, which is not a different change
for (const [name, list] of [["level", [{ name: "Up 1", elevation: 7000 }, { name: "Up 2", elevation: 10000 }, { name: "Up 3", elevation: 13000 }]], ["column", [{ at: [0, 0] }, { at: [3000, 0] }]], ["sheet", [{ kind: "plan", level: "L1", title: "One" }, { kind: "plan", level: "L2", title: "Two" }]], ["im_risk", [{ text: "One" }, { text: "Two" }]], ["im_hs", [{ hazard: "Edge" }, { hazard: "Dust" }]]]) {
  const b = installCore(new Bus()), ids = list.map((a) => b.execute({ name, args: a, ...ag })); for (const p of ids) { assert.ok(p.proposal, name + JSON.stringify(p.refusals)); const r = b.execute({ name: "apply_proposal", args: { id: p.proposal } }); assert.ok(r.ok, name + JSON.stringify(r.refusals)); } }
// a change to something touched since is refused, and the refusal reaches the person
const p1 = run("set", { id: "W1", name: "A" }, ag).proposal; run("set", { id: "W1", name: "B" }); const r1 = run("apply_proposal", { id: p1 }); assert.equal(r1.ok, false); assert.equal(r1.refusals[0].code, "stale_rev"); assert.equal(bus.model.data.elements.W1.name, "B");
// so is one that would now do something else
const p2 = run("delete", { ids: ["W2"] }, ag).proposal; run("door", { wall: "W2", offset: 2500 }); assert.equal(run("apply_proposal", { id: p2 }).refusals[0].code, "stale_rev");
// and one that keeps its ids and counts but would come out elsewhere
{ const b = installCore(new Bus()); await b.scanReady; const go = (name, a, o = {}) => b.execute({ name, args: a, ...o }); for (const [start, end] of [[[0, 0], [6000, 0]], [[6000, 0], [6000, 4000]], [[6000, 4000], [0, 4000]], [[0, 4000], [0, 0]]]) go("wall", { start, end });
  const f = go("floor", { from_walls: true }, ag), g = go("floor", { from_walls: true }, ag); assert.ok(f.proposal && g.proposal, JSON.stringify(f.refusals)); go("level", { name: "Roof", elevation: 9000 }); assert.ok(go("apply_proposal", { id: f.proposal }).ok, "an unrelated change does not matter");
  go("move", { ids: b.model.elements.filter((e) => e.kind === "wall").map((e) => e.id), by: [20000, 0] }); const r = go("apply_proposal", { id: g.proposal }); assert.equal(r.refusals?.[0].code, "stale_rev"); assert.equal(b.model.elements.filter((e) => e.kind !== "wall").length, 1); }
// nothing in the project is shared with a command's arguments, and an untouched element keeps its object
const args = wall(9000), w1 = bus.model.data.elements.W1; run("wall", args); args.start[0] = 777; assert.ok(!JSON.stringify(bus.model.data).includes("777")); assert.equal(bus.model.data.elements.W1, w1);
const snap = bus.snapshot(); run("wall", wall(12000), { dry_run: true }); assert.equal(run("wall", { start: [0, 0] }).ok, false); assert.equal(bus.snapshot(), snap, "dry runs and refusals leave the same bytes");
run("delete", { ids: ["W3"] }); bus.undo(); assert.equal(bus.snapshot(), snap); bus.redo(); bus.undo(); assert.equal(bus.snapshot(), snap, "undo restores the same bytes");
// redraws: once for a burst, at once on flush
let later; bus.schedule = (f) => { later = f; }; const seen = []; bus.onSettled((evs) => seen.push(evs.length)); for (let i = 0; i < 5; i++) run("wall", wall(20000 + i * 1000)); assert.deepEqual(seen, []); bus.flush(); later(); assert.deepEqual(seen, [5]);
// wall joins read through the lookups match the plain scan
for (const [s, e] of [[[0, 30000], [40000, 30000]], [[20000, 30000], [20000, 36000]], [[40000, 30000], [40000, 36000]], [[-3000, 33000], [2400000, 33000]]]) run("wall", { start: s, end: e });
const md = bus.model, plain = md.wallsOn("L1").map((x) => md.wallExtents(x)); assert.deepEqual(md.indexed(() => md.wallsOn("L1").map((x) => md.wallExtents(x))), plain); assert.ok(plain.some((x) => x.ea || x.eb));
console.log("ok link: finds or opens the app once, pairing proof, two agents, takeover; waiting changes, shared state, batched redraws");
