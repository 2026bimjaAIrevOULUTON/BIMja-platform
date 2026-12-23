---
name: bimja-agent
description: Use when the person asks to model, check, measure, document or export a building with the BIMja platform on their PC, such as walls, floors, levels, families, clashes, schedules, drawings or IFC. Start here for any BIMja request.
---
# BIMja-agent

The BIMja platform runs on the person's PC. The MCP server named `bimja-agent` reaches every one of its commands with three tools. If these tools are not available, use the skill `bimja-connection`.

1. `bimja_commands` finds a command. With no arguments it lists the domains and names; with `search` or `domain` it gives the arguments and an example. Never guess a command name or argument.
2. `bimja_batch` runs commands in order in the BIMja window the person watches. Lengths are millimetres. Steps that build on each other go in one call with `apply: true`; all writes of one call undo as one step.
3. Without `apply`, a change is a proposal the person applies on screen. Say that it is waiting; do not say it is done.
4. Reads (`describe`, `query`, `schedule`, checks) and view commands also go through `bimja_batch`.
5. Start with `describe`: a new project already has two levels (0 and 3000). Read the model again after writing.
6. Report what the result returned (ids, counts, areas, refusals). A call stops at the first refusal and keeps the steps before it: read the reason, correct the arguments, and send only what is still missing.
7. State what was verified and what was not. BIMja output is concept design until a qualified person checks it.

For the task in hand, use the matching skill: `bimja-model-building`, `bimja-check-model`, `bimja-drawings-ifc`.
