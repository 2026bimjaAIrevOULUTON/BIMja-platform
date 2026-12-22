---
name: bimja-agent
description: Use when the person asks to model, check, measure, document or export a building with the BIMja platform on their PC (walls, floors, levels, families, clashes, schedules, drawings, IFC).
---
# BIMja-agent

The BIMja platform runs on the person's PC. Two tools reach every one of its commands.

1. `bimja_commands` finds a command. With no arguments it lists the domains and names; with `search` or `domain` it gives the arguments and an example. Never guess a command name or argument.
2. `bimja_batch` runs commands in order in the BIMja tab the person watches. Lengths are millimetres. Steps that build on each other go in one call with `apply: true`; all writes of one call undo as one step.
3. Without `apply`, a change is a proposal the person applies on screen. Say that it is waiting; do not say it is done.
4. Reads (describe, measure, list, check) and view commands also go through `bimja_batch`.
5. Report what the result returned (ids, counts, areas, refusals). After a refusal, read the reason and correct the arguments instead of repeating the call.
6. State what was verified and what was not.
