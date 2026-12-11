# Agent evaluation

`npm run eval:agents` runs scripted briefs through the headless MCP server, as an agent client would, and scores each one. `npm test` runs the same briefs as a gate (`tests/agent-eval.mjs`), and CI saves the score report as `artifacts/agent-eval.json`.

The "agent" is a script, so this measures the platform, not a language model: commands, typed refusals, step counts and determinism. Use it to see whether a change to commands or the MCP surface alters agent behaviour.

## What is scored

| Score | Meaning |
|---|---|
| checks | Acceptance checks that must hold at the end. A check is a read command plus an assertion on its result. |
| refusals | Each step must succeed, or be expected to be refused with a named code (for example `no_such_element`, `stale_rev`). An unexpected refusal, or an expected refusal that did not happen, fails the brief. |
| steps | Tool calls used against the brief's budget. |
| replay | The brief runs twice on fresh servers. The results, with timestamps removed, must hash identically. |

A brief passes only when all four hold.

## Writing a brief

Add a JSON file to `evals/briefs/`:

```json
{
 "id": "house-handover",
 "goal": "One line on what the agent must achieve.",
 "plan": "examples/capabilities/00-house.json",
 "steps": [{ "name": "door", "args": { "wall": "nope", "offset": 1 }, "expect": { "refusal": "no_such_element" } }],
 "checks": [{ "id": "handover-clean", "tool": "check_handover", "path": "data.score", "op": "==", "value": 100 }],
 "budget": { "steps": 10 }
}
```

- `plan` is one or more existing example plan files, run first and in order. `steps` are extra steps. Both use `{name, args}`.
- `op` is one of `==`, `!=`, `>=`, `<=`. `path` is a dotted path into the command result, for example `data.total`.
- Keep budgets close to the steps used, so a change that makes agents take more steps shows up.

## Limits

- The briefs are scripted, so they do not test how well a model plans. They are the fixed baseline a model run can be compared against later.
- Commands that need the 3D view are not covered (the headless server does not expose them).
- Role permissions and the task queue are not enforced yet (see STATUS.md, next development 1), so no brief tests them.
