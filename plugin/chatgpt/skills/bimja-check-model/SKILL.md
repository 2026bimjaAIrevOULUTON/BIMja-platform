---
name: bimja-check-model
description: Use when the person asks what is in the BIMja model, for quantities, areas or schedules, for a clash check, or for a check against building code rules.
---
# Check and measure the BIMja model

Tools: `bimja_commands` and `bimja_batch` of the MCP server `bimja-agent`. Everything here only reads the model, so no `apply` is needed.

## What to use

| Question | Command | Arguments |
|---|---|---|
| What is in the model | `describe` | none |
| Find elements | `query` | `kind`, `level` or `type` |
| Doors, windows, rooms, walls, floors, roofs, columns, beams, stairs as a list | `schedule` | `kind`: wall, door, window, room, floor, roof, column, beam or stair |
| Do solids run through each other | `clash_model` | `a`, `b`: a discipline letter, an IFC class, an id or `all`; `min_volume_m3` |
| Rules that can be measured (room sizes, door and corridor widths, stairs) | `code_check` | `code`: `dbc-2021` |

Look up any other check with `bimja_commands` and `{"search": "<word>"}` before using it.

## Example

```json
{"commands": [
  {"name": "describe"},
  {"name": "schedule", "args": {"kind": "room"}},
  {"name": "schedule", "args": {"kind": "door"}},
  {"name": "clash_model", "args": {"a": "all", "b": "all", "min_volume_m3": 0.01}}
]}
```

## How to report

- Give the numbers the commands returned, with their units. Do not round areas into a claim the result does not carry.
- `code_check` answers pass, fail or cannot check for each rule, with the clause. Pass on "cannot check" as it is: it means the model lacks the data, not that the rule is met. It is not an approval.
- A clash list is a list of intersecting solids. Say how many and where; whether each one matters is for the person to judge.
- Say plainly what was not checked.
