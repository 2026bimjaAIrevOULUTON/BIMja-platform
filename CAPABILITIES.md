# BIMja capability stack

Everything BIMja can do is a **command**: 226 of them, each with typed arguments, typed refusals and an attributed, undoable log entry. The browser app is one way to run them. They also run without it:

| How | Use it for | Start with |
|---|---|---|
| **Runner** (no browser) | Batch jobs, your own pipelines, producing files | `node skills/bimja/scripts/bimja.mjs plan.json --out out/` |
| **MCP server** | Any AI agent (Claude, Codex, Copilot, Cursor) driving BIMja | `node mcp/bimja-mcp.mjs --headless --apply` (or `--open` to watch and approve in the app) |
| **Browser** | Working visually; approving agents' proposals | https://2026bimjaairevouluton.github.io/BIMja-platform/ or `npm run dev`; in the console, `await bimja.run("describe")` |

The 190 commands that do not need the 3D view work in all three. The other 36 (camera, render preview, live sensors and so on) need the browser.

This file maps each capability to a runnable example. All the examples are tested on every pull request (`tests/capabilities.mjs`).

- Current status and roadmap: [docs/STATUS.md](docs/STATUS.md).
- Every command, with arguments and refusals: [skills/bimja/references/commands.md](skills/bimja/references/commands.md).
- Step-by-step recipes: [skills/bimja/references/workflows.md](skills/bimja/references/workflows.md).
- How agents should operate BIMja: [skills/bimja/SKILL.md](skills/bimja/SKILL.md).

## Run the examples

Needs Node 22 or later. The examples share one base model: `00-house.json` builds a single-storey house and saves it, and every other example loads it.

```bash
git clone https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git && cd BIMja-platform && npm ci
node skills/bimja/scripts/bimja.mjs examples/capabilities/00-house.json --out out/00 --save out/house.bimja.json
node skills/bimja/scripts/bimja.mjs examples/capabilities/05-project-controls.json --project out/house.bimja.json --out out/05
```

Each run writes the files the commands produce, plus `results.json`, which records every step, its data and any refusal. A plan is a list of `{name, args}` steps, so copy an example and change the arguments to suit your project. To keep working on a result, add `--save` to any run and pass that file to the next with `--project`.

The figures below come from the sample house. They are illustrative and not engineering results.

## Capabilities by area

| Area | Example | Commands used | Output |
|---|---|---|---|
| Base model | `00-house.json` | `project_brief`, `script` (walls, doors, windows, floor, rooms, roof as one atomic step) | Saved project |
| Modelling and geometry | `01-modelling.json` | `family`, `place`, `mass`, `sweep`, `query`, `export_ifc` | IFC4 with a placed parametric family, canopy and kerb |
| Structure, stairs, pitched roof and presentation | `16-structure-and-presentation.json` | `column`, `beam`, `stair`, `pitched_roof`, `copy`, `rotate`, `schedule {kind: "column"}`, `scene`, `scenes`, `export_ifc` | IFC4 with IfcColumn, IfcBeam, IfcStair and IfcRoof; a column schedule; three presentation scenes saved in the project |
| Coordination | `02-coordination.json` | `mass` (discipline S), `federation`, `clash_model`, `export_ifc {discipline}` | One IFC per discipline; 3 column/wall clashes with locations and volumes |
| Construction documentation | `tests/cd.mjs` (G+2 frame building in `tests/fixtures/cd-house.js`) | `drawing_setup`, `drawing_pack {pack: "construction" \| "submission"}`, `standards_check`, `drawing` | Cover, general notes, plans, RCPs, sections, stairs, schedules, details, foundation, framing, column schedule, BBS, SLD, risers, per-line isometrics, spools; UP 2026 submission set; zero standards errors |
| Drawings | `03-drawings.json` | `drawing_setup`, `sheets_auto`, `register`, `@drawings`, `publish` | ISO 19650 numbered PDF and DXF sheets (plan, elevations, sections, schedules), published S2 |
| 4D and 5D | `04-4d-5d.json` | `auto_sequence`, `timeline`, `cost`, `estimate` | Linked sequence; estimate from model quantities (INR 766,751) |
| Project controls | `05-project-controls.json` | `calendar`, `schedule_baseline`, `progress`, `cpm`, `schedule_check`, `evm`, `delay_risk`, `controls_report` | Critical path on working time, DCMA 14-point (10/14), SPI 0.53 / CPI 0.96, P80 finish, HTML and Excel dashboard |
| Quantity surveying | `06-quantity-surveying.json` | `boq`, `progress`, `valuation` | NRM2 bill (Excel); interim valuation with 5% retention |
| Site workflows | `07-site-workflows.json` | `field_setup`, `field_record`, `field_register` | RFI and NCR with FIDIC 2017 references; register (Excel) |
| Code compliance | `08-code-check.json` | `code_check`, `code_raise` | Dubai Building Code 2021 screening (9 pass, 0 fail), report (Excel), failures as RFIs |
| Handover | `09-handover.json` | `check_handover`, `cobie` | COBie workbook; handover check 101/101 |
| Information management | `10-information-management.json` | `im_setup`, `im_naming`, `im_audit` | ISO 19650 standard, naming fix, audit with prioritised gaps |
| Analytics (Power BI) | `11-analytics.json` | `analytics_export` | Zip of 13 star-schema CSV tables and a README of the relationships |
| Place and sun | `12-place-and-sun.json` | `geolocate`, `sun`, `solar_study` | Project CRS (UTM 40N for Dubai), sun position, hourly solar study |
| Wind tunnel | `17-wind-tunnel.json` | `wind_study` | Simulated wall pressures, base shear, storey and cladding loads beside IS 875 (Part 3): 2015 |
| 4D logistics | `13-logistics.json` | `logistics_import`, `logistics_validate`, `logistics_state`, `logistics_export` | Equipment, routes, zones and material ledger screened; baked JSON for Blender or Unity |
| Agent team | `14-agent-team.json` | `team_assemble`, `team`, `responsibility_matrix`, `delivery_status` | Role agents for the project type, RACI, delivery status |
| Writing check | `15-writing-check.json` | `ste_check` | Plain-language findings per sentence (length, simpler words, passive voice, contractions, one instruction per step) and a score; `records: true` checks every RFI and NCR |

These capabilities have commands but no runnable example here, because they need inputs from outside the repo:

| Area | Commands | Where to see it working |
|---|---|---|
| Scan to BIM | `scan_import`, `scan_detect`, `scan_to_bim`, `scan_deviation` | `tests/scan.mjs` (E57, LAS, PLY, PTS, PTX, CSV readers; synthetic cloud) |
| Survey and site grading | `survey_import`, `site_grade`, `site_report` | `tests/site.mjs` (CSV, DXF, LandXML, LAS, PLY) |
| P6 and MS Project schedules | `schedule_import` | `tests/time.mjs`, `tests/calendars.mjs` |
| Sheets on the model, PDF alignment | `sheet_transform`, `sheet_locate`, `sheet_import`, `sheet_align` | `tests/sheets.mjs` |
| Revit | `revit_*` (17 commands) through the BIMja Bridge add-in | `revit/README.md`, `tests/revit.mjs` |
| Revit handover | `revit_handover_*` (6 commands): approve, plan, handover file, receipt; pyRevit buttons run it | `revit/pyrevit/README.md`, `tests/revit-handover.mjs` |
| Rendering and 4D video | `render_profile`, `material_assign`, `camera_path`, `render_4d`, `render_manifest` | `docs/RENDERING.md`, `tests/render.mjs` |
| City context, live sensors | `city_plan`, `sensor`, `feed`, `live_data` | `tests/city.mjs`, `tests/mqtt.mjs` |
| Large projects | a data hall (710 elements, 10 drafted sheets) | `tests/data-hall.mjs` |
| Team server | accounts, roles, audit, live updates, Power BI keys | `docs/SERVER.md`, `tests/server.mjs` |

## How agents work with these capabilities

- **Same commands for everyone.** People (UI), agents (MCP) and scripts call the same commands with the same arguments, and the log records who did what (`human`, `agent:architect`, `user:name@company`).
- **People approve.** In an attached session, an agent's write becomes a proposal that a person applies or rejects. Material and presentation changes always need a person, even with `apply`. Typed refusals (`stale_rev`, `locked`, `paused`, `bad_arg`, `would_overlap`) tell the agent exactly what to fix.
- **Roles.**
  - `team_assemble` creates the delivery team for the project type (8 types, up to 21 roles).
  - `responsibility_matrix` assigns deliverables to roles.
  - `blocker_dispatch`, `blocker_progress` and `blocker_verify` give a role an investigation with evidence and an independent check.
  - `delivery_review` turns delivery evidence into findings dispatched to the right discipline.
- **Batches.** `script {commands, atomic: true}` runs many steps as one undoable change, all or nothing. Tag a step `{"as": "core"}` and refer to it later as `"$core"`.
- **Checks.** Agents should check their own work: `describe` and `query` after writes, `clash_model` before calling a model coordinated, drawing QA (`overlaps: 0`, `missing: []`), `schedule_check`, `code_check` and `check_handover` before issuing.

The next step for agents (a work queue with acceptance checks, role permissions, proposal review with a 3D diff, and an evaluation suite) is planned in [docs/STATUS.md](docs/STATUS.md#next-development-capability-agents-and-platform).

## Adding a capability

1. Add the command to `src/commands/registry.js` and register its handler. The parity test checks that every command is reachable from the UI and from `window.bimja`.
2. Run `node scripts/gen-skill-commands.mjs` to update `skills/bimja/references/commands.md`.
3. Add an example plan here, with an `about` line, and add it to the table. `tests/capabilities.mjs` runs it.
4. Run `npm test` and open a pull request against `main`.

BIMja output is concept-level unless a qualified professional checks it.
