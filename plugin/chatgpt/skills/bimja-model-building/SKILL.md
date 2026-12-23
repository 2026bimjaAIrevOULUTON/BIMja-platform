---
name: bimja-model-building
description: Use when the person asks to draw or change a building in BIMja, such as rooms, walls, doors, windows, floors, levels, roofs, columns, beams or stairs, or to move, copy, rotate or delete elements.
---
# Model a building in BIMja

Tools: `bimja_commands` and `bimja_batch` of the MCP server `bimja-agent`.

## Order of work

1. Read first: `bimja_batch` with `{"commands":[{"name":"describe"}]}`. It gives the levels, counts and the size of what exists.
2. Look up what you need: `bimja_commands` with `{"domain":"author"}` lists the modelling commands with arguments and an example. Do this before the first use of a command in a chat.
3. Send the whole step as one `bimja_batch` with `"apply": true`, and end it with a read so the result can be reported.
4. Tell the person what was added (ids, counts, areas) and what you did not check.

## Rules that keep the model right

- Units are millimetres, x east, y north. Wall points are centre lines: for an outside size of 6 × 4 m with 230 mm walls, move the points in by 115 mm.
- A new project already has two levels, "Level 1" at 0 and "Level 2" at 3000. `describe` lists them. Add further levels above; do not add a second level at 0, and give each level a new name.
- `walls` with `"closed": true` draws a room outline and returns the wall ids. Place a door or window by position with `at`, a point on the wall line.
- `floor` with `"from_walls": true` fills the outline. `room` needs a `name` and a point inside the walls.
- Columns and beams reach the level above by default.
- To change something, find it with `query` (by `kind`, `level` or `type`), then `set`, `move`, `copy`, `rotate` or `delete` by id.
- Without `"apply": true` each write waits as a proposal for the person. Say so.

## Example: one room

```json
{"apply": true, "commands": [
  {"name": "walls", "args": {"points": [[0,0],[6000,0],[6000,4000],[0,4000]], "closed": true}},
  {"name": "door", "args": {"at": [3000,0]}},
  {"name": "window", "args": {"at": [6000,2000]}},
  {"name": "floor", "args": {"from_walls": true}},
  {"name": "room", "args": {"name": "Office", "at": [3000,2000]}},
  {"name": "schedule", "args": {"kind": "room"}}
]}
```

## Example: structure and a further level

```json
{"apply": true, "commands": [
  {"name": "level", "args": {"name": "Level 3", "elevation": 6000}},
  {"name": "column", "args": {"at": [0,0]}},
  {"name": "column", "args": {"at": [6000,0]}},
  {"name": "beam", "args": {"start": [0,0], "end": [6000,0]}},
  {"name": "schedule", "args": {"kind": "column"}}
]}
```

A call stops at the first refusal: the steps before it stay in the model, the steps after it were not run. Read the reason, correct the arguments, and send only the steps that are still missing.
