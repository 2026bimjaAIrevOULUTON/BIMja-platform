#!/usr/bin/env node
// Agent evaluation harness. Runs scripted briefs through the headless MCP server, exactly as an agent client would,
// and scores each brief on four things:
//   checks    acceptance checks that must hold at the end (a check is a read command plus an assertion on its result)
//   refusals  every step either succeeds or is expected to be refused with a named code; anything else is a failure
//   steps     tool calls used, against a budget
//   replay    the brief is run twice on fresh servers; the normalised results must hash identically
// Briefs are plain JSON in evals/briefs/. The "agent" is a script, so a run measures the platform (commands, refusals,
// determinism), not a language model. Use it to see whether a change to commands or the MCP surface alters behaviour.
// Usage: node scripts/agent-eval.mjs [--brief <id>] [--out artifacts/agent-eval.json]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VOLATILE = /^(ts|time|timestamp|created|modified|updated|session|generated|date)$/i;

class McpClient {
  static async start() {
    const c = new McpClient();
    c.p = spawn(process.execPath, [join(ROOT, "mcp/bimja-mcp.mjs"), "--headless"], { stdio: ["pipe", "pipe", "ignore"] });
    c.n = 0; c.waiting = new Map();
    c.rl = readline.createInterface({ input: c.p.stdout });
    c.rl.on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } c.waiting.get(m.id)?.(m); });
    await c.rpc("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "agent-eval" }, capabilities: {} });
    return c;
  }
  rpc(method, params) { return new Promise((res) => { const id = ++this.n; this.waiting.set(id, res); this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }); }
  async tool(name, args) {
    const m = await this.rpc("tools/call", { name, arguments: args });
    try { return JSON.parse(m.result.content[0].text); }
    catch { return { ok: false, refusals: [{ code: "unknown_command", message: String(m.result?.content?.[0]?.text) }] }; }
  }
  stop() { this.p.kill(); }
}

const strip = (v) => Array.isArray(v) ? v.map(strip) : v && typeof v === "object"
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.test(k)).map(([k, x]) => [k, strip(x)])) : v;
const getPath = (o, path) => path.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const OPS = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, ">=": (a, b) => a >= b, "<=": (a, b) => a <= b };
const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

const loadPlan = (file) => { const p = JSON.parse(readFileSync(join(ROOT, file), "utf8")); return Array.isArray(p) ? p : p.commands || []; };
const stepsOf = (brief) => [
  ...[].concat(brief.plan || []).flatMap(loadPlan),
  ...(brief.steps || []),
];

async function runOnce(brief) {
  const c = await McpClient.start(); const trace = []; const issues = []; let calls = 0;
  const call = async (name, args) => { calls++; const r = await c.tool(name, { ...args, apply: true });
    trace.push({ name, ok: !!r.ok, codes: (r.refusals || []).map((x) => x.code), data: strip(r.data) }); return r; };
  let expectedMatched = 0, expectedMissed = 0, unexpected = 0;
  try {
    for (const [i, s] of stepsOf(brief).entries()) {
      const r = await call(s.name, s.args || {}); const want = s.expect?.refusal;
      if (want) { if (!r.ok && (r.refusals || []).some((x) => x.code === want)) expectedMatched++; else { expectedMissed++; issues.push(`step ${i} ${s.name}: expected refusal ${want}, got ${r.ok ? "success" : r.refusals?.[0]?.code}`); } }
      else if (!r.ok) { unexpected++; issues.push(`step ${i} ${s.name}: unexpected refusal ${r.refusals?.[0]?.code}: ${r.refusals?.[0]?.message}`); }
    }
    const failed = []; let passed = 0;
    for (const k of brief.checks || []) {
      const r = await call(k.tool, k.args || {}); const got = getPath(r, k.path);
      if (r.ok && OPS[k.op]?.(got, k.value)) passed++; else { failed.push(k.id); issues.push(`check ${k.id}: ${k.path} ${k.op} ${k.value}, got ${JSON.stringify(got)}`); }
    }
    return { calls, checks: { passed, total: (brief.checks || []).length, failed }, refusals: { expectedMatched, expectedMissed, unexpected }, hash: sha(trace), issues };
  } finally { c.stop(); }
}

export async function evaluate(brief) {
  const a = await runOnce(brief); const b = await runOnce(brief);
  const budget = brief.budget?.steps ?? Infinity;
  const replay = { identical: a.hash === b.hash, hash: a.hash };
  const pass = a.checks.failed.length === 0 && a.refusals.expectedMissed === 0 && a.refusals.unexpected === 0 && a.calls <= budget && replay.identical;
  const issues = [...a.issues, ...(a.calls > budget ? [`used ${a.calls} calls, budget ${budget}`] : []), ...(replay.identical ? [] : [`replay differs: ${a.hash} vs ${b.hash}`])];
  return { id: brief.id, goal: brief.goal, pass, steps: { used: a.calls, budget: brief.budget?.steps ?? null }, checks: a.checks, refusals: a.refusals, replay, issues };
}

export const loadBriefs = (dir = join(ROOT, "evals/briefs")) =>
  readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));

export async function evaluateAll(briefs = loadBriefs()) {
  const results = []; for (const b of briefs) results.push(await evaluate(b)); return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2); const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : argv[i + 1]; };
  const only = opt("brief"); const briefs = loadBriefs().filter((b) => !only || b.id === only);
  const results = await evaluateAll(briefs);
  for (const r of results) {
    console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id.padEnd(18)} checks ${r.checks.passed}/${r.checks.total}  refusals ok ${r.refusals.expectedMatched}, unexpected ${r.refusals.unexpected}  steps ${r.steps.used}/${r.steps.budget ?? "-"}  replay ${r.replay.identical ? "identical" : "DIFFERS"}`);
    for (const i of r.issues) console.log(`      ${i}`);
  }
  const out = resolve(opt("out") || join(ROOT, "artifacts/agent-eval.json")); mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ results }, null, 1));
  process.exit(results.every((r) => r.pass) ? 0 : 1);
}
