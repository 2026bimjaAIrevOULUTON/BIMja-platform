---
name: bimja-drawings-ifc
description: Use when the person asks for drawings, sheets, a drawing register, a standards check of the sheets, an issue of the set, or an IFC export from the BIMja model.
---
# Drawings and IFC from BIMja

Tools: `bimja_commands` and `bimja_batch` of the MCP server `bimja-agent`. Look up the drawing commands with `bimja_commands` and `{"domain": "docs"}`.

## Order of work

1. `describe`, so that there is a model to draw.
2. `drawing_setup` once, when the person gives a standard, project code, client or paper size. It is a write.
3. `sheets_auto` makes the standard sheet set from the model (register, plans, elevations, sections, schedules). It is a write.
4. `register` lists the sheets with their ids and container names.
5. `standards_check` checks the sheets against the drafting standard. Report its findings as they are.
6. `drawing` with a sheet id and `"format": "svg"` gives one sheet to look at.
7. `publish` issues sheets with a status and raises the revisions. Do this only when the person asks to issue, and name the status they gave.

## Example

```json
{"apply": true, "commands": [
  {"name": "sheets_auto", "args": {}},
  {"name": "register"},
  {"name": "standards_check"}
]}
```

## Files

- `drawing` with `pdf` returns the file as base64 and `export_ifc` returns the IFC text. Both can be long. Ask for one sheet at a time, and save a file only with a tool you have for that.
- When no such tool is there, say so, and point the person to **Drawings** (its PDF, DXF and Publish buttons) and **Export IFC4** in the BIMja window, which save the same files through the browser.
- Never describe a sheet you did not read back. The register and `standards_check` say what exists and what is wrong with it.
- Drawings from BIMja are for review until a qualified person has checked them.
