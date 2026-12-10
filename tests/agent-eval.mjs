// Agent evaluation gate: every brief in evals/briefs/ must pass, and the harness must be able to fail.
import assert from "assert/strict";
import { evaluate, evaluateAll, loadBriefs } from "../scripts/agent-eval.mjs";

const briefs = loadBriefs();
assert.ok(briefs.length >= 3, "at least three briefs");
for (const r of await evaluateAll(briefs)) {
  assert.ok(r.pass, `brief ${r.id} failed: ${r.issues.join("; ")}`);
  assert.ok(r.replay.identical, `brief ${r.id} is not replay-identical`);
}

// Negative controls: a harness that cannot fail proves nothing.
const base = briefs.find((b) => b.id === "house-handover");
const clone = () => JSON.parse(JSON.stringify(base));

const impossible = clone(); impossible.checks.push({ id: "impossible", tool: "describe", path: "data.authored.counts.wall", op: "==", value: 999 });
let r = await evaluate(impossible);
assert.equal(r.pass, false); assert.deepEqual(r.checks.failed, ["impossible"]);

const wrongCode = clone(); wrongCode.steps[0].expect.refusal = "locked";
r = await evaluate(wrongCode);
assert.equal(r.pass, false); assert.equal(r.refusals.expectedMissed, 1);

const unexpectedRefusal = clone(); unexpectedRefusal.steps.push({ name: "door", args: { wall: "nope", offset: 1 } });
r = await evaluate(unexpectedRefusal);
assert.equal(r.pass, false); assert.equal(r.refusals.unexpected, 1);

const overBudget = clone(); overBudget.budget.steps = 3;
r = await evaluate(overBudget);
assert.equal(r.pass, false); assert.ok(r.issues.some((i) => i.includes("budget")));

console.log(`ok agent-eval: ${briefs.length} briefs pass (checks, typed refusals, step budget, replay identity); 4 negative controls fail as they should`);
