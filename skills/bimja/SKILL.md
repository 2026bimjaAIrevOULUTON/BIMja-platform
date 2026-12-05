---
name: bimja
description: Operate the BIMja platform (open-source web BIM) end to end from any agent app — Claude, Codex, Cursor or GitHub Copilot — through its MCP server, its headless runner or window.bimja. Covers connecting, authoring buildings and families, zones and grids, coordination and clash, 4D schedules, 5D cost, assets and COBie, geolocation, site, city context and digital twin, agent teams, and drawing sets (drafted plans, sections, single lines, ISO 19650 numbering, PDF/DXF/IFC export) with label QA. Use this whenever the user mentions BIMja, wants a BIM model, IFC, drawings, a drawing register, clash check, schedule, cost plan or handover data produced by an agent, or asks to drive, script, automate or test BIMja — even if they don't say "skill".
---

# Operating BIMja

BIMja is a static web app that runs locally (`npm run dev` → http://localhost:5173; private repo `2026bimjaAIrevOULUTON/BIMja-platform`, setup in `docs/SETUP.md`) with one command layer. People (UI), agents (MCP) and scripts call **the same commands with the same arguments**, and every change lands in an attributed, undoable command log. If you can describe the work as commands, BIMja can do it; this skill is how to do that well.

Read `references/commands.md` (all ~105 commands, args, examples, generated from the code) before your first call, and `references/workflows.md` for the recipe that matches the task. For drawings, also read `references/drawings.md`.

## 1. Pick how to connect

| Situation | Use | Writes |
|---|---|---|
| User has BIMja open and wants to watch / approve | MCP **attached**: `node mcp/bimja-mcp.mjs --open` | Proposals the person applies |
| Agent in an IDE/CLI (Codex, Cursor, Claude Code) without a browser, or CI / GitHub Copilot cloud agent | MCP **headless**: `node mcp/bimja-mcp.mjs --headless --apply` | Applied (without `--apply`, or `apply:true` per call, writes stay proposals nobody can approve) |
| No MCP client, batch job, tests, or you just need files | **Runner**: `node skills/bimja/scripts/bimja.mjs plan.json --out dir` | Applied; files written |
| In the browser console | `await bimja.run("describe")` | Proposals unless `{apply:true}` |

Setup and per-app config snippets (Claude, Codex `config.toml`, Cursor `.cursor/mcp.json`, Copilot repo settings): `references/connect.md`. Needs Node 20+, `git clone` the repo, `npm ci`.

Commands marked *needs viewer* (render, camera, isolate, clash, BCF, sensors, basemap…) only work **attached**. Everything else — authoring, families, schedules, cost, IFC, drawings, clash_model — works headless.

## 2. How to work (the habits that make results correct)

1. **Start with `describe`** (and `commands` if your client doesn't list tools). A new project already has a ground level; don't add another level at elevation 0 — walls would get zero height. Add levels above it.
2. **Units are millimetres** in local project coordinates (x east, y north, z up). Levels and plan cut heights are mm; `geolocate` maps the local origin to lat/lon. Wall points are **centre lines**: for a 6 × 4 m outside size with 230 mm walls, inset the points by 115 mm.
3. **Batch with `script`**: `{commands:[...], atomic:true}` runs as one step and one undo, all-or-nothing. Tag a step `{"as":"core"}` and refer to its id later as `"$core"` (works for `place`, `wall`, `mass`, `family`…; `walls` returns `ids`, so host doors by position with `door {at:[x,y]}`). Group large builds in packages of ~25–50 commands so a refusal is easy to locate.
4. **Respect the human loop.** In attached mode your writes become proposals; tell the user what to approve or ask before `--apply`. Typed refusals never change anything: on `stale_rev` re-read and retry (≤3 times); on `locked` work elsewhere; on `paused` stop and say so; on `bad_arg`/`out_of_bounds`/`would_overlap` fix the arguments — the message says what is wrong.
5. **Check your own work.** `query`/`describe` after writes; `clash_model` before calling a model coordinated; `render` (attached) to look at it; for drawings read the `qa` returned by `drawing` (see §4).
6. **Be honest about data.** Families carry `parameters`; mark anything not verified (vendor, rating, as-built status) as assumed, and say so in the drawing notes. BIMja output is concept design unless a qualified engineer checks it.
7. **Files and persistence.** Over MCP, commands return content (IFC text, base64 PDF/XLSX/zip, DXF text) — write it to disk yourself; the runner does this automatically. Only write commands go inside `script` (reads like `export_ifc`, `drawing`, `register` run on their own). A headless session lives in memory: **save** before it ends.
8. **Save.** `save` returns the whole project JSON (model, coordination, schedule, twin, log); `load_project` restores it. The runner's `--save out.bimja.json` does this for you.

## 3. Command families (what to reach for)

- **Model**: `level`, `walls`/`wall`, `door`, `window`, `floor`, `room`, `roof`, `type`, `set`, `move`, `delete`, `query`, `schedule`.
- **Free-form geometry**: `mass` (extrude with taper, shift, twist, lean), `revolve`, `sweep` (profiles along paths: pipes, busways, trays, kerbs, mouldings), `boolean`, `opening` (arches), `array`.
- **Families (equipment, furniture, anything repeated)**: `family {name, ifc_class, uniclass, parameters, parts}` then `place {family, at:[x,y,z], rotation_deg, mark}`. Parts are `{shape:"box", min:[x,y,z], max:[x,y,z]}` or `{shape:"revolve", center:[x,y], profile:[[r,z],...]}`. Give equipment a `mark` (its tag) — drawings, schedules and assets use it. `connect {from, to, medium, rating}` links equipment into systems (feeds single lines).
- **Organisation**: `project_brief` (type sets the team and stages), `zone` (code = ISO 19650 volume; `parent` makes sheet parts), `grid` (with `zone`).
- **Coordination**: `federation` (discipline models), `export_ifc {discipline}`, `clash_model {a, b}` headless; attached: `federate`, `clash`, `issue`, `viewpoint`, BCF import/export.
- **Time (4D)**: `activity`, `link`, `auto_sequence`, `schedule_import` (P6/MSPDI), `timeline`, `animate`.
- **Project controls**: `schedule_baseline`, `progress` (data date, % complete, actuals), `budget {from_estimate}` (cost-load from 5D), `cpm` (float, driving path), `schedule_check` (DCMA 14-point), `evm` (SPI/CPI, earned schedule, S-curve), `delay_risk` (Monte Carlo P50/P80, explainable scores), `controls_report {format: html|xlsx}`. Calendar days; results are for the planner to review.
- **Site workflows**: `field_setup {contract: fidic2017|nec4}`, `field_record` (rfi, submittal, inspection, ncr, permit), `field_transition` (approvals by someone other than the raiser), `field_draft {from: clash|deviation|inspection|elements}`, `field_register` (KPIs, overdue, xlsx), `field_get`, `contract_refs`, `permit_check`. Pass `by` with the person's name or role.
- **Quantity surveying**: `boq {format: json|xlsx}` (NRM2 work sections, priced from 5D), `valuation {date, retention_percent, retention_limit_percent, materials_on_site, overrides}` (interim certificates from progress, variations from RFIs with a Scope change and cost impact), `valuations`. Measured drafts for a QS to check.
- **Sheets in 3D**: `sheet_transform` (sheet-to-model matrix per viewport), `sheet_locate {element|point}` (which sheets show it, where on paper), `sheet_overlay {sheet}` (attached: draw the sheet in the model), `revit_sheets` (Revit sheet transforms via the bridge, imported as a proposal). Isometrics are not anchored. PDFs from other tools: read pages (size, scale text, texts) with pdf.js, `sheet_import`, then `sheet_align {mode: grids, level}` (grid bubbles matched to model grids) or `{picks:[{paper, model}]}` (least squares, check the residual).
- **Code check**: `code_check {code: "dbc-2021", uses, corridor_width_m, slab_mm, format}` and `code_raise` (RFIs per failure). Name rooms by use (Bedroom, Corridor, Kitchen, WC) or pass `uses`; give stair/railing/ramp families riser, tread, width, height, slope parameters, or they report "cannot check". Not an approval.
- **Cost (5D) and handover**: `cost {rates|sample}`, `estimate`, `asset`, `cobie`, `check_handover`, `quantity`.
- **Place**: `geolocate`, `location`, `site_pin`, `survey_import`, `site_grade`, `site_report`, `city_plan` (OSM → layered commands), `sun`, `solar_study`, `live_data`; attached: `map_context`, `basemap`, `overlay`, `crs`, `anchor`.
- **Digital twin** (attached): `sensor`, `bind`, `feed`, `history`.
- **Team of agents**: `project_brief` → `team_assemble` → `team`, `responsibility_matrix`, `delivery_status`, `handover_mark`.
- **Working calendars**: `calendar {id, preset: 5x8|6x8|6x10|24x7 | work_days+hours | week, holidays, exceptions, uae_midday_break: year, default:true}`, `calendar_assign {calendar, activities|wbs|match|all}` (e.g. curing on 24x7), `calendars {id, from, to}` (working hours between dates). CPM, float, DCMA, risk and EVM then count working time; P6/MS Project imports bring their calendars. Holidays are never assumed: add the dates the project observes (Islamic holidays move each year).
- **On site and reporting**: `photo {action: attach|list|get, record, data, gps}` (bytes stay on the device), `qr {action: generate|resolve, kind: room|element|record|sheet, id}`, `offline {action: download|status}` (attached), `analytics_schema`, `analytics_export {mode: full|delta}` (zip of CSVs for Power BI), `analytics_log`.
- **Documents**: `drawing_setup`, `sheets_auto`, `sheet`, `drawing_pack`, `drawing`, `publish`, `register`, `bwic`, `spools`.
- **Revit** (through the BIMja Bridge add-in; BIMja stays the source of truth, you never write to Revit directly): `revit_sync {discipline?, ids?}` sends the model; `revit_create` (any `category` × `placement`, or `from` a BIMja id), `revit_modify`, `revit_param` (instance, type, builtin, global, shared, project), `revit_family` (load, duplicate_type, set_type, place), `revit_family_build {family, types, connectors}` (native parametric family from a BIMja family), `revit_view`, `revit_sheet`, `revit_system` (duct/pipe/tray/conduit runs), `revit_call` (named operations), and `revit_api` for anything else in the Revit API: steps like `{call: "Architecture.Railing.Create", args: ["$doc", {loop: [...]}, {type: {...}}, {level: "L1"}], tag: "RAIL-01"}`, typed args (`{mm}`, `{xyz}`, `{line}`, `{loop}`, `{id}`, `{level}`, `{type}`, `{enum}`, `{ref}`), one transaction per call; find routes first with `revit_api_search {query}`. Check `revit_bridge {combinations: "OST_..."}` before an unusual placement; read Revit with `revit_query`. Your revit_* writes are proposals a person applies; an applied operation reaches Revit only while the bridge is connected (`revit_bridge` shows connected, queued and failed). Details: `revit/README.md` in the repo.
- **Information management (ISO 19650)**: `im_setup {project_code, originator, heritage?, twin?, milestones}` (UK National Annex defaults, starter OIR/PIR/AIR/EIR), `im_standard` (naming fields, picklists, status codes), `im_requirement`, `im_milestone`, `im_team`, `im_matrix`, `im_tidp {rows}` → `im_midp` (checks names, milestones, predecessors), `im_naming {fix:true}`, `im_container`, `im_transition` (WIP → shared S1-S7 → published A/B with `approved_by`, P/C revisions), `im_loin` (ISO 7817-1 per object) → `im_ids` (buildingSMART IDS 1.0) and `im_check` (model vs LOIN), `im_props` (classification, provenance, heritage data on elements), `im_security` (ISO 19650-5 triage), `im_hs` (ISO 19650-6 register), `im_risk`, `im_bep {stage}`, `im_shared_parameters` (Revit file), `im_audit` (scored onboarding audit of an existing project, with the fix for each finding), `im_baseline`, `im_status`, `im_export` (XLSX). On a project you take over: `im_audit` first, fix the high findings, then `im_baseline`. Codes marked "verify" in the standard are common practice: confirm them in the project's information standard.
- **Scan to BIM**: `scan_import {path | stage, units, place}` reads E57, LAS, LAZ, PLY, PTS, PTX, XYZ/TXT/CSV (survey coordinates are moved to the project origin and the shift is recorded); Autodesk RCP/RCS go through Revit: `revit_pointcloud {action: "link", path}` then `{action: "sample"}` (the points come back as a `scan_import` to approve). `scan_detect {voxel}` finds levels, slabs (thickness when both sides are scanned), ceilings, walls (thickness from paired faces, corners joined, up to the ceiling), round/rectangular columns and pipes, each with fit RMS, an indicative USIBD LOA band and its assumptions; `scan_to_bim` models them with provenance on every element; `scan_deviation` reports the fit; then `revit_sync`. Scans see surfaces only: say what was assumed (single-face walls, slab thickness) and have a person check before issue. Points are held in memory, not saved with the project.
- **Session**: `log`, `proposals`, `apply_proposal`/`reject_proposal` (people), `undo`/`redo`, `pause_agents`, `save`/`load_project`.

## 4. Drawings that are worth issuing

BIMja has two kinds of sheet. Generic sheets (`plan`, `elevations`, `sections`, `schedule`, `register`, `sheets_auto`) are quick. **Drafted** sheets (`ga`, `elec`, `mech`, `roof`, `fire_plan`, `block_sld`, `hall_section`, `site_plan`) are composed on paper at a fixed scale — poché walls, door swings and marks, grids with bubbles, dimension chains, tagged equipment, single-line services with size and level, legend, general notes, key plan, north point, scale bar — and every label is placed by a collision-avoiding placer.

The rule: **a drafted sheet is only done when `drawing` returns `qa.overlaps: 0` and `qa.missing: []`.** If not, fix the cause (zone too big for 1:100 → split it with child zones and `parent`; too many labels → shorter marks; equipment hidden → check `cut_z`/levels) rather than accepting a crowded sheet. Details, the split/matchline pattern, notes and single-line inputs: `references/drawings.md`.

Numbering follows ISO 19650 (`Project-Originator-Volume-Level-Type-Role-Number`, e.g. `HSD-BJA-HA1-00-DR-E-5251`); `publish {status, date}` bumps revisions and zips PDF + DXF + XLSX register.

## 5. Delivering to the user

- Name files by their sheet number; send PDFs (and DXF when CAD is wanted), IFC per discipline, the XLSX register, COBie.
- Report what was assumed, what QA showed, and what is not yet drawn — briefly.
- Never put API keys in chats or commits; the MCP server binds 127.0.0.1 with a one-time token and sends no telemetry.
