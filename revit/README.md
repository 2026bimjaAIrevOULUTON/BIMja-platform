# BIMja Bridge for Revit

BIMja stays the single source of truth. People and agents (Claude, Codex, Cursor) only ever write to BIMja, through its commands and MCP server, and a person approves each agent change there. The **BIMja Bridge** is a Revit add-in that receives the approved changes and rebuilds them as native Revit elements through the official Revit API. Revit saves the `.rvt` under your own licence; BIMja never reads or writes Autodesk's file format.

Works with Revit 2025, 2026 and 2027. Works with Revit; not made or endorsed by Autodesk.

```
Agent ──MCP──▶ BIMja (proposal → a person applies) ──ws://127.0.0.1 + one-time token──▶ BIMja Bridge ──Revit API──▶ Revit
                  ▲                                                                       │
                  └──────────── hand edits in Revit come back as proposals ◀──────────────┘
```

## Install
1. Download the zip for your Revit version from the repo's **Actions → Revit add-in** run (artifact `BIMja.Bridge-Revit2025`, `…2026` or `…2027`), or build it yourself (below).
2. Unzip, right-click `install.ps1` → **Run with PowerShell** (or `powershell -ExecutionPolicy Bypass -File install.ps1 -Revit 2025`). No admin rights needed. It copies the add-in to `%AppData%\Autodesk\Revit\Addins\<version>\`.
3. Start Revit. The first time, Revit asks whether to load BIMja Bridge: choose **Always Load**.

## Use
1. Open a Revit project (a template with door, window, MEP and titleblock content works best).
2. **BIMja tab → Open BIMja**. Your browser opens BIMja already paired. Or click **Connect**, copy the `ws://127.0.0.1:…` address and paste it in BIMja under **Coordinate → Revit → Connect**. If the browser asks to allow access to devices on your local network, allow it.
3. In BIMja, **Send model to Revit** (or `revit_sync`). Levels, grids, families, walls, floors, roofs, doors, windows, rooms, family instances, freeform solids and sheets arrive in Revit, each with its BIMja id stored on the element.
4. Keep working in BIMja. Every change you or an agent apply goes to Revit as one Revit transaction, so one Ctrl+Z in Revit undoes one BIMja change.
5. If you move or delete a BIMja element by hand in Revit, BIMja receives it as a proposal in Activity. Apply it to keep BIMja in step, or reject it.
6. Save the Revit model as usual (or `revit_call {name: "save"}`).

**Pause agents** in BIMja also pauses the bridge. **Status** on the ribbon shows what was applied and the last error.

From an agent without a browser: `node mcp/bimja-mcp.mjs --headless --revit ws://127.0.0.1:<port>/<token>`.

## What BIMja can do in Revit
Revit capability is treated as combinations of **category × placement × parameter scope × operation**. BIMja ships a catalogue of about 50 categories, and the add-in scans your Revit install when it connects (every built-in category, which can be DirectShapes, which have family templates) and sends what it finds. Every `revit_*` command is checked against that catalogue first, so a bad request is refused in BIMja (`invalid_host`, `invalid_combination`, `unknown_category`) before anything reaches Revit. `revit_bridge {combinations: "OST_DuctCurves"}` lists the valid combinations with the exact API route for each.

| Command | Revit API |
|---|---|
| `revit_sync` | everything below, for the whole model, a discipline, or some elements |
| `revit_create` | `Level.Create`, `Grid.Create`, `Wall.Create`, `Floor.Create`, `Ceiling.Create`, `NewFootPrintRoof`, `NewRoom`, `NewSpace`, `NewFamilyInstance` (point, line, wall-hosted, face-hosted, view-specific), `Duct/Pipe/CableTray/Conduit.Create`, `DirectShape`, `IndependentTag.Create` |
| `revit_modify` | `ElementTransformUtils` (move, copy, rotate, mirror), `LinearArray`, `JoinGeometryUtils`, `InstanceVoidCutUtils`, `SolidSolidCutUtils`, `ChangeTypeId`, locations, levels, `doc.Delete` |
| `revit_param` | instance, type and `BuiltInParameter` values; `GlobalParameter`; shared and project parameters bound to categories through `BindingMap` (a `BIMja` group in the shared parameter file) |
| `revit_family` | `LoadFamily`, `FamilySymbol.Duplicate`, type parameters, placing instances |
| `revit_family_build` | `NewFamilyDocument` from the category's template, `FamilyManager` parameters and types, `NewExtrusion`/`NewBlend`/`NewRevolution`/`NewSweep`, voids with `SolidSolidCutUtils`, `FreeFormElement`, reference planes + labelled dimensions + locked alignments (a single-box family flexes by Width, Depth, Height), MEP connectors, save `.rfa` and load |
| `revit_view` | `ViewPlan.Create` (floor, ceiling, structural, area), `ViewSection.CreateSection`, `ElevationMarker`, `View3D.CreateIsometric` + section box, `ViewDrafting`, legends (by duplicating one), `ViewSchedule` with fields, sorting and a filter; scale, detail level, template, hidden categories, `ParameterFilterElement` with colour overrides |
| `revit_sheet` | `ViewSheet.Create` with titleblock, `Viewport.Create`, `ScheduleSheetInstance.Create`, `Revision` |
| `revit_system` | routed runs with `NewElbowFitting` at turns, connected to equipment connectors; power circuits with `ElectricalSystem.Create` |
| `revit_call` | regenerate, purge unused, phase, workset, create workset, project information, survey point, link a model, shared parameter file, IFC export, save |
| `revit_query` | the Revit model as the bridge last reported it (category, name, type, level, location, BIMja id) |

## Building a Revit family from BIMja
Define the family in BIMja (`family {name, ifc_class, parameters, parts}`), check it there, then `revit_family_build {family, types, connectors}`. Each BIMja part becomes the closest native form:

| BIMja part | Revit family form |
|---|---|
| `box`, plain extrusion | extrusion (one box alone also flexes: Width, Depth, Height) |
| extrusion with taper or shift | blend |
| `revolve` | revolution |
| `sweep` on a flat path | sweep |
| `opening` | void extrusion |
| twist, lean, boolean, 3D path | freeform solid: looks right and schedules, but does not flex |

The command reports which kind each part becomes before anything is built. If Revit refuses a native form, the bridge uses the same shape as a freeform solid and says so. IFC class, Uniclass code and BIMja property sets travel as family parameters.

## Limits to know
- **Tested against the Revit API, not yet inside Revit.** The add-in compiles for 2025–2027 and its connection is tested end to end; the Revit calls themselves get their first real run on your PC. Report anything that fails with the Status text.
- Undo in BIMja does not undo in Revit. Use Revit's undo, or delete with `revit_modify`.
- Floors, ceilings, roofs, rooms, spaces, grids and views are replaced when BIMja sends them again, so hand edits to those (and tags on them) are lost.
- Doors and windows use a door or window family already loaded in the project and duplicate a type at BIMja's size.
- Hand edits that come back to BIMja: wall moves, family instance moves, deletions, room names and marks. Other edits are recorded but not mapped yet.
- Only single-box families flex. Freeform voids are skipped (the Revit API has no freeform void).

## Build it yourself
Needs the .NET 8 SDK (and .NET 10 for Revit 2027); any OS can build it, no Revit needed.
```bash
dotnet build revit/BIMja.Bridge -c Release -p:RevitVersion=2025    # or 2026, 2027
# → revit/BIMja.Bridge/bin/Release/2025/BIMja.Bridge.dll; then run revit/scripts/install.ps1 -Revit 2025 on Windows
```
Revit's API assemblies come from NuGet (`Nice3point.Revit.Api.*`) as compile-time references only and are never copied or shipped.

## Wire protocol (version 1)
JSON text frames over `ws://127.0.0.1:<port>/<token>`. The add-in listens on 127.0.0.1 only, accepts one client, checks the one-time token and, for browsers, the origin (the BIMja site and localhost; add more with the `BIMJA_ORIGINS` environment variable). `BIMJA_BRIDGE_PORT` fixes the port; `BIMJA_APP` sets the BIMja address Open BIMja uses.

| From | Message |
|---|---|
| BIMja | `hello {client, project, protocol, paused}` · `ops {batch, ops: [{seq, op, bimja_id, …}]}` · `pause {paused}` · `mirror {}` |
| Bridge | `hello {protocol, revit, document, catalogue}` · `ack {batch, results: [{seq, ok, bimja_id, unique_id, element_id, warnings, error}]}` · `mirror {document, elements}` · `change {changes: [{bimja_id, kind, start, end, at_point, name, mark, at}]}` · `status {paused, queue, busy}` |

Operation kinds: `upsert`, `build_family`, `modify`, `param`, `family`, `view`, `sheet`, `system`, `call`. Units are millimetres; the bridge converts to Revit's feet.
