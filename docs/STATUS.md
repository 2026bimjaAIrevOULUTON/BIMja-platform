# Status

## Update: 22 December 2026 (layout by phase)

- **Phases only on top.** The left rail is gone; the seven phases are the bar along the top. The row under it holds the workspaces of the phase, **Tools** (every tool of the phase in one menu) and the phase's own buttons: Wind under Site, Live render and Present under Document, 4D logistics under Construct. Drawings (linked DWGs) stays in every phase.
- **Model tree by discipline.** The left panel's Model tree lists opened IFC elements and modelled elements together: discipline, IFC class, elements. Elements of a class are listed only when the class is opened. **Data** on a class shows every property set and parameter the class carries, how many elements have each and the values seen (`src/app/layout-ui.js`, `tests/layout.mjs`).
- **View cube** top right turns with the camera; a face gives that view, **3D** the angled view. It replaces the 3D, Top, Front and Side buttons.
- **Import** is one button: IFC, BIMja project, DWG, DXF, survey files, point clouds, BCF, P6 or MS Project XML, PDF. It says that FBX, DWFx, SAT, SKP, Fragments and glTF are not read.
- **Settings** holds the ArcGIS key. With a key the ground is Esri's satellite picture; without one it is the OpenStreetMap street map (was: Sentinel-2). The free Sentinel-2 picture (10 m) and NASA's daily picture are choices under Site, Map context. A key Esri refuses falls back to the street map.
- Not tried on a real map service from the build container (blocked there); the map tests use stand-ins. Not tried with a very heavy IFC.

## Update: 22 December 2026 (the app rests when nothing changes)

- **Drawing.** The 3D view was drawn 60 times a second even when empty and untouched. It is now drawn only when the camera, the model or a setting changes (`src/draw-loop.js`), and not in a hidden tab. While the view moves, a graphics chip that cannot keep up gets a coarser picture, and the full one as it stops. Gates: `tests/draw-loop.mjs`, `tests/idle-browser.mjs`.
- **For code that changes the view:** call `viewer.touch()` (any command does it by itself; a change nobody told about is found within about a second). For an overlay that follows the camera use `viewer.onFrame(fn)`, not a loop of its own.
- **Usage stats** are sent without an analytics library (335 KB less to load on the live app): the same anonymous counts, in one request every ten seconds at most.

## Update: 21 December 2026 (faster agent work, direct connection)

- **Speed.** A single command from an agent took 3.8 s with 2,000 walls in the model (Chromium, 4-core container); it now takes 7 ms. The view, schedules and lists redraw once for a burst of commands; wall joins use lookups instead of rescanning the model; a command copies only what it changed; unchanged solids keep their geometry; a heavy view that is not moving is drawn now and then instead of on every frame. `tests/link.mjs` checks that results are byte-identical.
- **Direct connection.** `mcp/link.mjs` and `src/app/agent-link.js`: an agent attaches to the open tab, or starts and opens BIMja. See docs/SETUP.md, section 2.
- **Start screen** closes with ✕ or Esc, and by itself when anything changes the project or an agent starts working.
- **Apply.** With several changes waiting, applying one made the others fail without a message. They now apply as long as they still do what was shown; otherwise the reason appears. Waiting changes last 2 hours (were 10 minutes). **Apply all** added.
- **Reload.** The project comes back after a page reload (`src/app/recover.js`, kept in this browser only). An opened IFC file is not kept.
- **Never a bare page.** The page always checks with the server for its latest version, and if its style or code does not arrive it reloads once, then says what to do. The local app (`npm run dev`) no longer leaves an offline copy behind (`index.html`, `public/sw.js`, `src/app/offline-ui.js`; gate: `tests/shell-browser.mjs`).
- **Online ground.** Satellite is the default. With the person's own ArcGIS key (kept in this browser, never in a project or a command) it is Esri World Imagery, up to about 0.3 m per pixel around the site where Esri has it; without a key it is the newest clear Sentinel-2 picture at 10 m, with its date (`src/geo/sentinel.js`, loaded on demand). NASA's daily picture (250 m) gives a wide view; the street map is OpenStreetMap. The app shows source, date and pixel size, and no source is live or survey accurate. If one does not load, the next takes over. Site plan lines stay visible over the ground, `camera {site, center, radius, top}` frames a site that has no model yet, and a map turned off stays off (gates: `tests/sentinel.mjs`, `tests/context-browser.mjs`).
- **The site in every picture.** The ground comes back when a project is opened from a file or restored after a reload, unless the online map is off. The PNG button, `render`, 4D frames, the check report and issue snapshots draw the ground with its source credit; the credit stays on top while presenting. A drawn lawn (`environment {ground}`) and the grid step aside for a map picture. Storyboard thumbnails are too small to carry the credit, and an exported glTF or offline package holds the ground without it: name the source where those are used.
- **Local app and private files.** `npm run dev` serves only `index.html`, `src/`, `public/` and `node_modules/`. Other files in the repository folder, such as a saved key, are refused.
- **Linked DWGs.** Drawings (bottom of the 3D view; also Drawings list… under Site, Survey and terrain) is one list of linked DWGs: Add drawings… takes several files at once, and each has Hide or Show, Zoom, and under More: Reload, Unload, Remove, heights and layers; Show all and Hide all. Drawings are read off the page's thread and drawn in slices; an unloaded drawing holds no linework; one cut at 6 million lines says INCOMPLETE. Auto heights lie flat whenever the levels cannot be trusted (few, more than a site's range, more than a kilometre apart, scattered tails, or a mix of two groups). Each link attaches a DWG the way an xref does: read-only, at its own coordinates, with its layers, colours, blocks, text, dimensions and levels. The project keeps the reference (name, version, extents, units, placement, layers switched off), never the linework. In Chrome and Edge the link follows the file: a save in CAD shows within seconds, and a damaged or half-written save leaves the last good version on screen. After a refresh the drawing returns; the browser may ask for permission once more. A browser never learns the folder, so on another PC the file is chosen again; Firefox and Safari give no lasting link, so there a reload asks for the file. Heights: each link is either flat on the ground or keeps its drawn levels, with one drawn level (the base) standing at the model's zero. BIMja chooses (flat when fewer than half of the line ends carry a level or when most levels span more than 300 m; else drawn, with the project's level as base when the drawing's levels are within 100 m of it, otherwise the drawing's own low levels), says which is in use and why on the link, and the person can set both (`levels`, `base`). A level under 1 mm is no level, and levels more than 100 m and ten times the usual range away from the rest lie on the ground, with a note. The satellite ground gets a wider, coarser picture under drawings that reach beyond the chosen radius (up to 5 km). Extents leave out frozen layers as AutoCAD does, and the extents written in the file at its last save are given beside them (`saved_extents_m`; AutoCAD works them out again on opening, so they can be out of date). Commands: `dwg_link`, `dwg_link_set`, `dwg_unlink`, `dwg_links` (`find` gives text, blocks and points, also those inside other blocks, with the coordinate as drawn, as placed and in the model). Hatches are drawn as outlines, without their fill. Not drawn, and listed on the link: 3D solids, wipeouts, endless construction lines, and DWGs referred to inside the DWG (link those separately). Text is drawn with a simple stroke font, so its width differs from AutoCAD's. Line types are drawn solid. Linked drawings are not in sheets, IFC or glTF exports (`src/site/dwg-scene.js`, `src/site/dwg-links.js`, `src/app/dwg-link-ui.js`; gates: `tests/dwg-links.mjs`, `tests/dwg-links-browser.mjs`).
- **Real coordinates and fit.** On a located project the 3D view shows latitude, longitude, easting and northing of the ground under the cursor. `site_fit` (Check fit with the existing site) draws the buildings, roads, railways, power lines and water that OpenStreetMap has around the site, lists what the design covers or crosses, and measures the nearest of each other kind in plan. A first check, not a survey; refused while the online map is off (`src/geo/existing.js`, `src/app/gis-ui.js`; gates: `tests/existing.mjs`, `tests/existing-browser.mjs`).
- A site with only a CAD plan or survey is framed by Fit and by the import; an empty plan sheet no longer hides it while an agent works.

## Update: 21 December 2026 (version 1.3, modelling, presentation and UI refresh)

Not yet part of the dated status below; that section still describes `main` at 11 December.

- **Brand:** the BIMja ninja and wordmark (cut from the reel artwork, see `public/brand/README.md`) are the favicon, app icons, header, start screen, presentation watermark, README banner and link preview image. The GitHub social preview is a manual upload of `docs/images/bimja-social-preview.jpg`.
- **Modelling:** `column`, `beam`, `stair`, `pitched_roof` (gable or mono-pitch), `copy` and `rotate`, with plan drawing tools for columns, beams and stairs. All are solids with the right IFC class. `schedule` gains `column`, `beam` and `stair`.
- **Presentation:** `scene`, `scenes` and `present`: a storyboard of saved views played full screen. `view_preset` gives standard views and an edges display.
- **UI:** new start screen, tools as grouped icon tiles, folding panel sections (remembered per browser), keyboard shortcut list. This shell code loads after first paint (`src/app/shell-ui.js`) to stay inside the load budget.
- **Checks run for this update:** `npm test` (now includes `tests/modelling.mjs`), `npm run build` and `npm run budget` (612,430 of 614,400 gzip bytes: about 2 KB of headroom, so the next first-load addition needs a lazy chunk), IfcOpenShell validation of the sample house with the frame (0 issues), and the app opened in headless Chromium. Not run here: the Revit bridge harness (.NET) and the Firefox and WebKit browser jobs, which run in CI.
- **Known limits:** the pitched roof covers the bounding rectangle of the outline (no hips or valleys yet); the stair is a single straight flight without landings or balustrades; `copy` and `rotate` do not mirror; edges are skipped above 1.5 million triangles.

## Current status: 11 December 2026

This is the starting point for any new session or agent working on BIMja. It records what is on `main`, what was verified and how, what is open, and the next capability work. Earlier dated entries follow under [History](#history).

### How this was checked

This update was checked against `main` at `a2b58a2` (PR #33). PR #34 merged afterwards; it is listed below, and the counts in this file include it. It uses the merged pull requests, the command registry, and the CI log for that commit. The suites were not re-run locally for this update, so the results below are CI results.

| Check | Result |
|---|---|
| `npm test` (44 suites in `package.json`) | Pass in CI. `parity` reports 225 live commands, `mcp` 189 headless tools, `agent-eval` 3 briefs and 4 negative controls |
| `npm run test:ref` (clash against IfcOpenShell, CRS against PROJ) | Pass in CI |
| `npm run build`, `budget`, `sbom` | Pass. First load is 603,331 of 614,400 gzip bytes (about 11 KB headroom, down from 76 KB on 8 December) |
| Browser jobs (Chromium, Firefox, WebKit, software WebGPU) | Pass on the pull-request run for #33. These jobs run on pull requests, not on pushes to `main` |
| GitHub Actions on `main` (Test and deploy, Pages) | Green for every push from PR #26 to PR #33. The run for #28 was cancelled because #29 merged seconds later; the #29 run, which includes #28, passed |
| Revit add-in builds (2025–2027) | No change to `revit/` since PR #9, so the workflow has not run again |
| `npm ci` in CI | 0 vulnerabilities reported |
| Live site | Pages deployed from `a2b58a2`. Not opened in a browser for this update |

### What landed since 8 December

- **#26 Capability stack:** `CAPABILITIES.md` with a runnable, tested example for each area (`tests/capabilities.mjs`). The runner now writes Excel, HTML and JSON outputs that it used to drop.
- **#27 Construction documentation:** a full construction set (general, architecture, structure, services) and a UP Model Building Regulations 2026 submission set from `drawing_pack`. New `standards_check` (ISO 5457, 7200, 128-2, 3098, 5455, ISO 19650 numbers; UP 2026 in submission mode). The wall-join step in plan views is now indexed (44.6 s to 0.37 s on the data-centre ground floor).
- **#28 Presentation renders:** `render_preset` (physical sky, project sun, soft shadows, ground, trees, people, optional context massing) and `material_presets` with procedural textures. The section cut now also clips models authored in BIMja.
- **#29 Revit-style GA drawings:** `ga_plan` per storey with a view range, `ga_elevation` and `ga_section`, all QA-gated (no label overlaps, nothing unplaced). Framing plans now find all beams.
- **#30 Path-traced renders:** `render_job` packages the model for the Blender Cycles worker (`skills/bimja/scripts/render_cycles.mjs`, `tools/render/`). Also fixes the four review findings on #29. See `docs/RENDERING.md`.
- **#31 Taj Mahal complex:** the sample extended to the whole complex, path-traced README gallery, README rewrite. Site-wide elevations and sections up to 1:2000.
- **#32 Ornament modelling:** `profiles`, `moulding`, `loft`, `eave`, `jali` and `inlay`, all as ordinary solids with IFC classes and quantities.
- **#33 Agent evaluation suite:** `npm run eval:agents` runs scripted briefs through the headless MCP server and scores checks, refusals, steps and replay identity. It gates `npm test` and saves `artifacts/agent-eval.json` in CI. See `docs/AGENT-EVAL.md`.
- **Direct commit `ca0b2a1`:** repository clean-up (CI artifacts and old demo renders removed) and a GPL-3.0-or-later notice for the separately licensed render worker in `tools/render/`.

**Merged after the check:** #34 added `ste_check`, a plain-language check for site records and drawing text (`examples/capabilities/15-writing-check.json`, `tests/ste.mjs`). It is not the ASD-STE100 standard and does not certify compliance. Its pull-request checks passed. It also brought `CAPABILITIES.md` and `docs/SETUP.md` up to the true command counts.

### What BIMja does today

There are 226 commands, and every one is reachable from the UI, from `window.bimja` and from the runner. Over MCP, the 190 that do not need the 3D view run headless. All of them go through one command bus, which keeps an attributed, undoable log. Agent writes are proposals until a person applies them.

| Area | Commands | What works |
|---|---|---|
| Authoring and geometry | 32 | Levels, walls, doors, windows, floors, rooms, roofs, mass/revolve/sweep/loft/boolean/array, families with parameters, ornament (mouldings from a profile library, chhajja with brackets, jali screens, inlay), IFC export |
| Information management (ISO 19650) | 25 | Standards, naming check and fix, TIDP/MIDP, LOIN, IDS, CDE states, BEP, audit |
| Rendering | 18 | WebGL by default; optional realtime PBR, WebGPU raster and path tracing; OIDN denoising and FSR; one-call presets with physical sky, sun, ground and entourage; procedural materials with approvals; camera paths; frozen 4D renders; PNG, WebM and Blender/Cycles exchange; path-traced stills through the Cycles worker (`render_job`) |
| Revit bridge | 17 | Two-way commands with the BIMja Bridge add-in (Revit 2025–2027 builds in CI); sheet-transform export; API search |
| Site and field | 16 | Survey import (CSV, DXF, LandXML, LAS, PLY), grading, site report; RFIs, submittals, inspections, NCRs and permits to work with FIDIC/NEC references; photos; QR codes; offline app |
| Documents | 17 | Drafted sheets with QA, drawing packs, a full construction set and a UP 2026 submission set, Revit-style GA plans, elevations and sections, a drafting standards check, ISO 19650 publish (PDF with embedded fonts, DXF, register); sheets anchored to the model; PDF alignment from grid bubbles; plain-language check of site and drawing text (`ste_check`) |
| Session and agents | 13 | describe, script (atomic batches), log, proposals, apply/reject, undo/redo, pause agents |
| Geo and twin | 15 | Geolocation, CRS, city context from OSM, sun and solar studies, live sensors (MQTT), history |
| Project controls | 11 | Working calendars (UAE midday break, P6 and MS Project calendars), CPM, DCMA 14-point, EVM with earned schedule, delay risk (Monte Carlo), dashboard |
| Team and delivery | 10 | Project brief, agent team by project type (8 types), RACI, delivery status, delivery review, blocker investigations dispatched to role agents with independent verification |
| Coordination | 9 | Federation, clash (masses, walls with voids, floors, roofs), issues, BCF import, export and merge |
| 3D view | 9 | Selection, isolate, section, walkthrough, sheet overlay |
| Cost and handover | 8 | 5D estimate, assets, COBie with system and space links, handover checks |
| 4D | 6 | Activities, links, P6/MSPDI import, auto sequence, timeline, animation |
| Scan to BIM | 6 | E57/LAS/PLY/PTS/PTX import, wall/column/pipe detection, modelling with provenance, deviation |
| 4D logistics | 5 | Equipment with joints, routes, timed zones, excavation cells, material ledger, swept-envelope screening, Blender and Unity exports |
| Analytics, QS, code, handover | 9 | Power BI star schema (full and delta); NRM2 BOQ and valuations; Dubai Building Code screening and RFIs |

The **team server** (`server/`, Docker) adds:
- accounts and project roles (viewer, field, editor, manager, owner);
- server-side command execution with an audit log;
- live updates between browsers;
- photo storage;
- read-only Power BI keys.

### Not yet verified (needs real hardware or software)

- The BIMja Bridge add-in has not been run inside a real Revit session; CI only builds it. This covers sheet export and the face-finish round trip.
- Rendering on physical GPUs (integrated, discrete, mobile) and native iPhone Safari (tracked in #14). The presentation presets from #28 were checked only in headless Chrome.
- The Blender Cycles worker does not run in CI. It was run end to end on a private 7-storey model (#30) and for the README gallery (#31).
- Unity Editor execution of the logistics binding (only the timestamp selector is compiled and tested).
- The Docker image is not built in CI.

### Open known limits

- Multi-storey drawings go through the construction pack: one QA-gated `ga_plan` per storey, plus `ga_elevation`, `ga_section` and framing sheets (#29), checked on a 7-storey private model. The older drafted kinds were not re-checked on multi-storey models for this update.
- Structural construction sheets are indicative until a licensed engineer designs and signs them. Submission sheets do not imply authority approval.
- `auto_sequence` is a generic rise-by-rise sequence, not a programme.
- The agent evaluation suite has three briefs (house handover, coordination, agent team). The agent is a script, so it measures the platform, not a model's planning.
- Ornament is many small solids: the Taj sample's IFC is now about 33.5 MB.
- Team server:
  - undo after a server restart is not available;
  - proposals made through the server are not kept across restarts;
  - no SSO or two-factor sign-in;
  - SQLite only.
- Bundle headroom is about 11 KB. New features must load lazily, and the next large feature will not fit until workspaces do.

## Next development: capability, agents and platform

Licensing, pilots and launch are a separate discussion and are not covered here. In priority order:

### 1. Agents that plan, act, check and hand over

Today, agents are external clients (Claude, Codex, any MCP client) driving commands. The team, RACI and blocker commands give them roles and tasks, but the loop of choosing work, doing it, checking it and handing over lives in each client. Build that loop into the platform, so every client behaves the same:

- **Work queue.** Generalise the `blocker_*` tasks into one queue for every deliverable and issue (`task_claim`, `task_update`, `task_complete`). Each task names an owner role, its inputs, its acceptance checks and its due stage. `delivery_status` reads from it.
- **Acceptance checks per task.** A task is done only when its checks pass: drawing QA, clash pairs, IDS, code screening, DCMA, quantities against the estimate. The checks run as commands, and their results attach to the proposal.
- **Role permissions.** Enforce the RACI, so each `agent:<role>` may only run its commands. For example, the Estimator does not move walls. Refuse with a typed reason.
- **Proposal review.** Show what a proposal changes before it is applied: a 3D highlight of the elements, a property diff, the check results, and which task it serves. Apply or reject per proposal or per task.
- **Hand-over notes.** When a task closes, record what was done, what was assumed, what was checked and what is open. The next role reads it through `describe`.
- **Agent evaluation suite.** The first version landed in #33 and runs in CI. Still to add: data hall, excavation and tower briefs, and briefs that test role permissions and the work queue once those exist.
- **Smaller tool surface.** Group the 190 MCP tools by stage and role, with a `commands {for: role}` filter, so a client loads only the tools it needs.

### 2. Drawings and model together (Revizto-style)

- 2D sheet and 3D view side by side and linked: click on the sheet to go there in 3D, select in 3D to show it on the sheet.
- Issue pins shared between sheet and model (built on `sheet_locate` and BCF).
- A drag-to-align screen for PDFs, using two or three points with a live residual.
- Overlay two revisions of a sheet, with the changes highlighted.
- Markups on sheets attached to issues and viewpoints.

### 3. Platform connectors (the Revit bridge first)

- Prove the Revit round trip on a real project: create, modify, parameters, sheets with transforms, and families. Record what works per Revit version.
- Then AutoCAD and Civil 3D add-ins on the same bridge protocol (alignments, corridors, surfaces from BIMja site data).
- One bridge protocol and capability list, so agents can ask which connected application can do a step.

### 4. Model and documentation depth

- Extend the multi-storey QA gate to the remaining drafted kinds (GA plans, elevations, sections and framing per storey landed in #29).
- Scan to BIM: more element types (slabs, beams, ducts), progress from photos against the 4D plan.
- Clash: rules (clearance, soft clashes), grouping and auto-assignment to roles.
- Quantities: NRM2 for MEP and finishes; valuations from site progress.

### 5. Platform robustness

- Keep first load under budget: load workspaces lazily (rendering, logistics, docs). With about 11 KB left, this now comes before any large new feature.
- Team server: persist proposals, undo across restarts, and a PostgreSQL store option.
- Performance targets for large models (5,000+ elements is the current data-centre test) on mid-range laptops.

## Working on BIMja from a new chat

1. Read `AGENTS.md`, then `CAPABILITIES.md` (every capability with a runnable example), `skills/bimja/SKILL.md` for operating it, and this file for the current state.
2. `git clone`, `npm ci`, `npm test` (about 8 minutes). `npm run eval:agents` scores the agent briefs (`docs/AGENT-EVAL.md`). Browser suites: `tests/render-browser.mjs` and `tests/logistics-browser.mjs` (Playwright).
3. After changing commands, run `node scripts/gen-skill-commands.mjs`. The parity test fails if any command is unreachable.
4. Open a PR against `main`. The pull-request workflow runs the full regression, IFC checks, build/budget/SBOM and browser jobs.
5. Update this file's **Current status** section when a capability lands or a limit is lifted.

## History

Dated entries from before 11 December 2026, newest first. Command counts in them were true at the time.

### 2026-12-08: Verification of main, open limits and the next capability plan

At this point `main` had 215 commands, 179 of them headless.

**How this was checked.** The check ran on `main` at `1c9b969` (PR #21), using a fresh clone with `npm ci` and Node 22.

| Check | Result |
|---|---|
| `npm test` (38 suites in `package.json`) | Pass |
| `npm run build`, `budget`, `sbom` | Pass. First load is 538,390 of 614,400 gzip bytes (about 76 KB headroom) |
| `tests/logistics-browser.mjs` (Chromium) | Pass |
| `tests/render-browser.mjs` (Chromium) | Pass. CI also runs Firefox, WebKit and software WebGPU |
| `npm run review:delivery` on the bundled example | Pass |
| GitHub Actions on `main` (deploy, Pages, Revit add-in builds 2025–2027) | Green for every push from PR #9 to PR #21 |
| Live site | Same build: 215 commands, render and logistics workspaces present, a sample project runs end to end with no page errors |
| `npm audit --omit=dev` | One high-severity advisory (`ws`); fixed in #22 |

The checks found defects, which were fixed and tested:

- **PR #22 (team server):** four review findings from #12 were still open on `main`:
  - a second undo could remove a colleague's change;
  - undo grouping differed between a tab and the server, so the models drifted apart;
  - a removed member kept receiving live changes;
  - a reconnected tab did not catch up.

  A two-user browser check reproduces the drift and the stale tab on the old code, and shows both fixed. The PR also updates `ws`.
- **PR #23 (ids):** the first level added to a new project reused the id `L1`. Ids are now never reused.
- **Documentation:** the README listed COBie systems and embedded PDF fonts as missing, though #19 added both. `docs/SETUP.md` still said 105 commands. This update corrects both.

### 2026-11-22: 120 MW AI factory pilot at Shadnagar (site selection, federation, LOD 400)

**Site selection.** Six Indian locations scored on power, policy, hazard, climate, water, fibre, land and ecosystem; Hyderabad south won (3.90/5) ahead of Jamnagar (3.45). Hypothetical 500 × 330 m plot at 17.0885° N, 78.205° E, ~400 m south-west of the Shadnagar substation on OpenStreetMap, clear of the old NH 7, the railway and overhead lines. Full study, sources and vendor shortlist: the shareable doc "BIMja 120 MW AI data centre pilot: site selection and design basis".

**Design basis (concept sizing, not engineering).** 896 NVIDIA GB300 NVL72 racks (136 kW nameplate, 121.9 MW) in four 30 MW halls; 52 Vertiv CoolChip CDU 2300; 88 adiabatic dry coolers on the roofs; 24 free-cooling chillers and fan walls for the air load; 56 IT + 16 mechanical 2.5 MW power blocks (cast-resin transformer, Galaxy VXL lithium-ion UPS, LV board, busway); 72 × 3,250 kVA generators; on-site 220 kV GIS with 4 × 63 MVA transformers; fuel farm, water plant, fire pumps, roads, fence, trees. Assumed vendors carried as family parameters.

**New in BIMja.**
- `src/app/datacentre.js`: the pilot as ~1,900 commands (16 LOD 400 families, 1,824 elements, 46 connections, 6 zones) plus stages (geolocate, INR cost, 2027–28 programme, drawing set, data-centre pack, asset register).
- `zone {name, code, outline}`: zones become the ISO 19650 volume field; drawing packs add per-zone whitespace, coordinated, plant and containment sheets (e.g. HSD-BJA-HA-ZZ-DR-E-6301 at 1:100). `sheet {zone}` too.
- Federation: `federation` lists the discipline models with container names; `export_ifc {discipline}` writes one IFC per task team (Coordinate → "Discipline models"). Discipline IFCs pass IfcOpenShell validation and geometry build.
- Team runner: "Data centre: Shadnagar 120 MW" in Run with the team. Big projects are delivered in work packages (28 commands applied atomically and attributed), connections after both ends exist, assets registered by the Asset Manager. Whole delivery ~40 s in the browser.
- LOD 500: every family carries `AsBuiltStatus: "Assumed – not field-verified"`; asset records hold make, model, planned install date, warranty and maintenance for overwriting from commissioning records.
- Drawings: services plans cut under the first roof (roof plant belongs on the roof plan); whitespace detects row direction and restarts the hot/cold aisle sequence per pod; rack load from family nameplate; IfcHeatExchanger and IfcSwitchingDevice classes.

**Tests.** `tests/datacentre.mjs` (counts against the design basis, federation completeness, discipline IFC contents, georeference, zone sheets and numbering, Hall A 224 racks = 30,464 kW, SLD, IfcOpenShell). Parity 104/104.

**Open.** OpenUSD export for Omniverse DSX; detection/suppression vendors; Uniclass codes for the data-centre families; ETAP/Cadence verification.

### 2026-11-22: Red and black UI, seven stages, agent team, drawing packs

**UI.** BIMja red (#e63346) on near-black across the app. The rail is now the seven delivery stages (Brief, Site, Design, Coordinate, Document, Construct, Handover) with a stage bar and status dots; the old panels sit as sub-tabs under each stage. New Brief pane (project brief, team, RACI, run a delivery) and Live twin pane (live data and sensors).

**Agent team.** Agents are named by job title (Planner, Surveyor, Architect, Coordinator, Draftsman, Estimator, Asset Manager). The Architect leads a design team (structural, MEP, HVAC, plumbing, electrical, fire, civil, landscape) assembled from the project type: building, data centre, excavation, airport, process plant, institute, infrastructure, heritage. Each agent has its own cursor colour, name tag and log filter; a delivery run puts them to work in parallel through every stage. Commands: `project_brief`, `team_assemble`, `team`, `responsibility_matrix`, `delivery_status`, `handover_mark`.

**Drawing packs.** Reusable building blocks, bundled per project type (`drawing_pack {pack}`; re-running refreshes the pack's sheets):
- independent service drawings per discipline, and coordinated services with unresolved clashes ringed and tabled (builder's work through walls and slabs, and a service ending in its own equipment, are not counted as clashes);
- piping isometrics with a bill of materials; spool drawings (max 6 m, shop and field welds; `spools` read command);
- builder's work in connection: every penetration through a wall or slab, with opening size and the host's fire rating (`bwic`);
- plant room layout with maintenance clearances; containment with supports every 1.5 m;
- single-line diagram and chilled water schematic from `connect` (new author command: from, to, medium, rating);
- whitespace layout (rack rows, cold and hot aisles, design IT load); equipment schedule; fire strategy;
- as-built: "Issue as-built" re-issues every sheet with status CR.
Numbering: 5000 + 100 × discipline for services, 5500 coordinated, 5600 isometrics, 5700 spools, 5800 builder's work, 5900 plant, 6100 containment, 6200 diagrams, 6300 whitespace, 6400 equipment, 7000 fire. Elements now carry `system` and up to 24 `params`; IFC writes them to BIMja_Coordination and BIMja_Parameters.

**Layout fixes found in QA.** Services plans cut below the soffit of the slab over them (the roof was hiding everything); cropped views clip at their edge with a dashed matchline; tables go beside or below the drawing, whichever gives the larger scale; diagrams are not to scale and fill their sheet (title block says NTS; DXF in paper millimetres); paper is chosen automatically for the new kinds.

**Sample.** Drawings → "Services sample" builds a plant room and 42-rack data hall (chillers, pumps, transformer, LV board, UPS, CRAH, PDUs, chilled water, supply duct with a deliberate clash, cable tray, sprinklers, drainage, power and chilled water connections). Illustrative sizes, not a design.

**Tests.** `tests/team.mjs`, `tests/packs.mjs` (three penetrations, spools ≤ 6 m summing to each line, every pack sheet to SVG/PDF/DXF, SLD and schematic from connections, clash ringed, aisles, numbering, as-built issue). Parity 102/102. First load 309.7 KB gzipped.

**Next.** Data centre from scratch with multi-model federation (one model per discipline/package), then reels, then Money Maker.

### 2026-11-22: City context in layers, live site data, faster scripts

**What moved**
- **City from OpenStreetMap.**
  - `city_plan {osm, radius_m}` turns OSM data around a located project into ordinary BIMja commands, grouped by named layer (BS EN ISO 13567 style, role code first).
  - The Twin pane builds the city layer by layer, one undo step per layer.
  - **Real, from OSM:**
    - L-WATER: water bodies (including the Yamuna);
    - L-LANDSCAPE: parks, gardens and grass;
    - C-ROAD carriageways and C-FOOTWAY paths, on real centrelines;
    - A-BUILDING: footprints with tagged heights;
    - L-TREES, L-WATER-FEATURE (fountains), A-FURNITURE (benches) and lamps at their exact node positions.
  - **Indicative, named so in every element:**
    - carriageway widths by road class;
    - C-KERB: 150 × 300 mm kerbs;
    - P-WATER: DN200 water mains at 1.2 m cover;
    - P-SEWER: DN300 foul sewers with manholes every 60 m;
    - P-STORM: DN450 storm drains with gullies every 30 m;
    - E-DUCT: duct banks under the verge;
    - E-LIGHTING: 8 m street lights every 35 m;
    - A-INFILL: massing on street frontages with no mapped building.
  - The Taj extract ships in `public/context` (ODbL, attributed), so the Taj city builds offline. Elsewhere the browser reads the OSM API live.
- **Layers everywhere.** Elements carry a `layer` and a `discipline`.
  - The IFC writes IfcPresentationLayerAssignment per layer, plus a `BIMja_Coordination` pset.
  - The Model pane has a Layers panel; `layer_visibility` switches layers on and off.
  - Families carry their discipline and layer to every instance.
- **Live site data** (ideas from gods-eye-view, MIT; BIMja's own code). `live_data` polls keyless public sources from the browser, with credits shown:
  - weather and wind from Open-Meteo, CC BY 4.0, every 15 min;
  - air quality (CAMS) from Open-Meteo, every hour;
  - USGS earthquakes within 1,000 km, every 5 min.

  Turning weather and wind on opens the wind tunnel (docs/WIND-TUNNEL.md) with the live direction; the live data cards give the value. `solar_study {cloud_cover}` scales clear-sky irradiance by the forecast cloud cover (Kasten–Czeplak).
- **North point.** The corner of the 3D view has a north point like the one on a sheet. It turns with the camera and says which north it is: true north once the project is located, grid north with only an anchor, project north otherwise. A click gives a plan view with north up, as `camera {top: true}` does.
- **Performance.** Atomic scripts now take one snapshot instead of one per command: a 3,000-element script went from 12.4 s to 0.6 s, and the 7,743-command Taj city from 219 s to 7 s headless. Rollback and one-step undo are unchanged and tested.
- **Gods-eye-view.** Not replicated:
  - the photorealistic Google 3D globe (needs a key);
  - licence-restricted or surveillance-type feeds: CCTV, plate-reader cameras, military flight tracking, vessels behind keys;
  - the aircraft feed, which the original runs through its own server proxy.

**Gates**
- `tests/city.mjs`:
  - live feeds parse real captured Open-Meteo and USGS responses, and junk is refused;
  - every expected layer is present;
  - every indicative element says so;
  - the mausoleum's OSM footprint is replaced by the model;
  - every tree sits exactly on its OSM node;
  - sewers are underground;
  - a services clash check runs;
  - the IFC is schema-valid and has the layers;
  - the plan is deterministic and replay rebuilds the city;
  - forecast clouds lower the solar yield.
- The full Taj city at a 1.1 km radius: 7,810 elements, IFC4 valid with 0 issues (65 MB).
- Parity: 92 of 92 commands.

**Known limits**
- OSM coverage varies. Around the Taj, 208 buildings are mapped within 1.1 km, so most of the dense Taj Ganj fabric is indicative infill. Underground services are never in OSM: the services layers are a typical layout, not a utility survey.
- Open-Meteo weather was rate-limited (429) from this build machine's shared IP. Air quality and USGS worked live. From a user's own browser the limits are per user.
- The city is flat at ground level; there is no terrain under it yet.

### 2026-11-21: Five landmarks through every stage; location and simulation twin

**What moved**
- **Landmarks at Taj level of detail.** All five are built only from commands, with cut openings, sweeps, arrays and families:
  - **Burj Khalifa:**
    - 27 setback terraces and stainless nose fins;
    - six mechanical-floor bands;
    - observation decks at L124 and L148;
    - spire with 8 arrayed service rings;
    - three podium entrances cut in, with an "Entrance canopy" family.
  - **Pisa:**
    - entrance portal and gallery doorways in every storey (all leaning with the tower);
    - hollow belfry with six arched openings;
    - seven bells placed as a "Church bell" family.
  - **Fallingwater:**
    - arrayed sash on every level;
    - north stone wall with window slots;
    - hearth boulder;
    - study terrace parapet;
    - drive bridge and abutments over Bear Run.
  - **Vitra:**
    - "Engine bay door" family placed five times;
    - slot windows cut in the leaning wall;
    - club-room window band, roof plate, 24-tread stair and raking struts.
  - The invented lake, plaza and lawn were removed. The real surroundings now come from the map.
- **Location (headless):**
  - `geolocate {lat, lon}` takes a Google Maps pin. It sets the UTM CRS and an IfcMapConversion anchor that includes grid convergence, so local north is true north.
  - It also sets the time zone and the site pin.
  - The IFC gains IfcProjectedCRS (WGS84, UTM, zone) and TrueNorth.
  - UTM is our own Krüger series: it matches proj4 to under 0.1 mm, and the inverse is exact to 1e-9°.
  - `location` returns the record and a Google Maps link.
- **Map context (browser):**
  - OpenStreetMap tiles are draped under the model in true position. Each landmark sits on its real streets and river (e.g. the Yamuna north of the Taj).
  - Optional OSM neighbouring buildings come from Overpass, extruded to their tagged height.
  - Context only: never exported.
- **Simulation twin:**
  - `sun` gives the NOAA sun position, sunrise/sunset and clear-sky irradiance for any date and time at the location.
  - The viewer casts real shadows from that sun; "Play day" animates it.
  - `solar_study` simulates a day on the model's own geometry, using a depth buffer from the sun with slope-scaled bias and subdivided samples. It reports:
    - sun hours and kWh/m² per facade orientation and per element;
    - ground shadow area over time.
  - The heatmap colours the model by exposure.
- **4D for any model:** `auto_sequence` now sequences free-form solids: site works first, then rise by rise from the ground up, structure before envelope, with durations from volume. A `finish` date scales the programme to fit, so each landmark runs over its documented construction years (Pisa 1173–1372, Taj 1632–1653, …).
- **Coordination for authored models:**
  - `clash_model` computes exact intersection volumes on the geometry kernel, by discipline (ISO 19650 role codes A, S, M, E, P, C, L, F) or by IFC class.
  - Elements take an optional `discipline`, which prepares the federation split.
- **Stages:**
  - Each landmark carries its location, programme, illustrative cost rates in local currency and a drawing setup.
  - "Build landmark" runs model → locate → 5D → 4D → drawings, then shows the map and the sun.
- **More IFC classes for solids:** curtain wall, ramp, geographic element, furniture, and pipe/duct/cable-carrier segments. Also pumps, fans, chillers, cooling towers, AHUs, generators, transformers, distribution boards and tanks (needed for the data centre).

**Gates**
- `tests/twin.mjs`:
  - UTM, inverse and convergence match proj4 at 7 sites, both hemispheres and the Norway zone.
  - geolocate keeps local north true north.
  - Sun: equinox elevation is correct; Agra sunrise and sunset within ±3 min; midnight sun in Svalbard.
  - Block shadow 583 m² against 549 m² by hand. Clear-sky June roof 8.48 kWh/m².
  - OSM fixture parsed: heights from tags, the project's own footprint skipped, relations handled.
  - Located IFC is schema-valid; replay is identical.
- `tests/landmarks.mjs`, for every landmark:
  - every class priced;
  - the programme spans the documented years;
  - every element is in the 4D programme;
  - a drawing set exists;
  - clash checked every solid;
  - the solar study runs;
  - the IFC is georeferenced and valid, with all geometry built in IfcOpenShell.
- Parity: 89 of 89 commands. First load 278 KB of the 600 KB budget.
- Browser QA:
  - Taj, Burj and Fallingwater build with map, sun and shadows.
  - The heatmap, 4D Gantt, 5D estimate and discipline clashes all show.
  - 0 console errors.

**Known limits**
- Cost rates are illustrative, not a cost plan. 4D durations inside the programme are proportioned by volume, not taken from historical records.
- Solar study:
  - clear sky only, no weather files;
  - no neighbouring buildings or terrain in the shadow calculation;
  - standard time without daylight saving;
  - no wind or CFD.
- OSM buildings use the public Overpass API. The parser is tested, but the live fetch is not: this sandbox cannot reach Overpass. OSM tiles follow the OSM tile policy (light use, attribution shown).
- Google Maps imagery needs a Google Maps Platform key. The Google Maps link opens the location; the basemap command takes any tile URL the user has rights to.
- Discipline clashes in the landmark studies are mostly intentional modelling overlaps (e.g. cornice and wall). They show the tool working, not design errors.

### 2026-11-21: D3 geometry kernel, LOD 350 landmarks, isometric drawings

**What moved**
- **Geometry kernel:** Manifold (Apache-2.0, 202 KB WebAssembly), lazy-loaded at startup, off the first paint. Commands stay synchronous and replayable once it has loaded.
- **New modelling commands** (all on `window.bimja`, MCP, the Create pane and the command palette; 83 commands in total):
  - `sweep`: a profile along a 3D path with mitred corners. Covers cornices, parapets, mouldings, handrails, kerbs, pipes and ducts.
  - `boolean`: difference, union or intersect against element ids or inline geometry specs. The base keeps its id and data.
  - `opening`: cuts an arched or square hole through any solid. Arch types: rect, semi, segmental, pointed, mughal.
  - `array`: linear (step) or polar (around a centre).
  - `family` and `place`: reusable assets with an IFC class, Uniclass 2015 code, AIM parameters and property sets.
- **Scripts:** a step tagged `{as: "x"}` can be referred to later as `"$x"`. Agents build a solid and cut it in one atomic, replayable script.
- **Lean:** now applies to every kind of solid, so cut arches follow Pisa's 3.97° lean exactly.
- **IFC:**
  - Family instances carry `BIMja_Family` and their own psets.
  - Uniclass is written as IfcClassification "Uniclass 2015" plus IfcClassificationReference, via IfcRelAssociatesClassification.
  - Marks are written to `Pset_BuildingElementProxyCommon.Reference`.
- **LOD 350 landmarks:**
  - **Taj Mahal:**
    - plinth with a 56-niche blind arcade and a cornice;
    - mausoleum with 4 cut mughal iwans, 16 stacked side alcoves and 8 chamfer alcoves;
    - pishtaq frames cut with the same arch, plus 8 guldastas;
    - cornice and parapet sweeps;
    - drum band, lotus crown and kalash;
    - "Chhatri 8-column" and "Minaret chhatri" families (Uniclass EF_30_10);
    - minarets with corbelled balconies and railings.
  - **Pisa:** blind arcade cut into the base drum, and six loggia arcades, each cut with 30 round arches, all leaning with the tower.
  - **Fallingwater:** rounded parapet sweeps on both cantilevers, arrayed Cherokee red sash, a 12-tread hatch stair to the stream and trellis beams.
  - **Vitra:** five engine bays and a ribbon window cut into the hall.
  - **Burj Khalifa:** unchanged.
- **Drawings:**
  - New isometric sheet type: true isometric with hidden lines, from the south-west and north-east, marked NTS.
  - When nothing fits at 1:100, the paper falls back to A0 if that allows a larger scale.
- **Licences:** NOTICE now lists manifold-3d (Apache-2.0) and delaunator (ISC). Full licence texts ship in `/licenses`.

**Gates**
- `tests/kernel.mjs` checks against closed-form values:
  - closed sweep 1.440 m³ (exact);
  - wall minus semicircular arch within 0.3%;
  - union 14.000 m³;
  - polar copy positions;
  - family placement and refusals.
- `tests/kernel.mjs` also checks the IFC: schema-valid, every shape builds in IfcOpenShell, Uniclass and psets present, deterministic export, identical log replay.
- All five landmarks: IFC valid, 0 geometry failures in IfcOpenShell.
  - Taj: 3.4 MB, 0.6 s.
  - Pisa: 7.3 MB, 1.4 s.
- Docs: 7 PDFs and 4 DXFs per house set, 0 DXF audit errors. Taj elevations render in 1.6 s.
- Parity: 83 of 83 commands. First load 260 KB of the 600 KB budget.
- Browser QA: Taj and Pisa build and render, and a pointed arch cut runs from `window.bimja`; 0 console errors.

**Known limits**
- The landmarks are LOD 350 *studies*, not survey-accurate: proportions come from published dimensions and photographs. There is no inlay, calligraphy, jaali or interior.
- Burj Khalifa has not been upgraded yet; the next candidates are its facade fins and spire setbacks.
- CSG output is triangulated, so a cut element exports as a faceted Brep, which is heavier than an extrusion.
- Not built yet:
  - unrolled facades;
  - spool sheets with a bill of materials;
  - shop drawings and millwork details;
  - O&M cut sheets;
  - LOIN/federation strategy documents.

### 2026-11-21: D2 site from survey (terrain, contours, grading, earthworks, site drawings)

**What moved**
- **Survey readers:**
  - CSV/XYZ/TXT (header or P,E,N,Z,code).
  - DXF: POINT with Z, spot-level TEXT, LINE/3D POLYLINE, contours as LWPOLYLINE with elevation, 3DFACE.
  - LandXML: TIN Pnts or CgPoints (N E Z order handled).
  - LAS 1.0–1.4: point formats 0–10, ground class 2 preferred.
  - PLY: ascii and binary.
  - Large clouds are thinned to a lowest-point ground grid.
  - E57/LAZ are refused with a clear "convert to LAS" message.
- **Location:**
  - `site_pin` takes a Google-Maps-style lat/lon and suggests the UTM CRS.
  - "Terrain from pin" (browser) sets the CRS and anchor, then samples AWS open Terrain Tiles (Terrarium) around the pin into survey points.
- **Terrain:** Delaunay TIN, height grid, contours (marching squares, auto interval, major every 5).
- **Grading (`site_grade`):** a platform around the building footprint at FFL minus plinth, with cut and fill batters (H:V) that daylight into the survey. It reports cut, fill and net volumes and areas.
- **Site in 3D:** under the building, either existing ground or the graded platform, with contours.
- **Site in IFC:** IfcGeographicElement TERRAIN (IfcTriangulatedFaceSet) for existing and proposed ground. IfcSite carries RefElevation = FFL and the pin's latitude and longitude.
- **Drawings:**
  - Site plan: existing contours (major labelled; dashed once graded) and proposed contours; platform with levels; the building cut; FFL; E/N grid ticks; survey and earthworks notes.
  - Site section S-S: existing and proposed ground profiles with the building section.
  - `sheets_auto` adds both sheets when a survey exists.
- **Site workspace:** pin, import (files plus three samples), terrain from pin, grading inputs, earthworks table, terrain and contour toggles.

**Gates**
- Samples read (CSV 949, DXF 910, LandXML 600 points).
- A DXF written by ezdxf (R2018: LWPOLYLINE elevation, POINT, TEXT) is read with every contour and spot level present.
- Synthetic LAS 1.2 (format 1) and 1.4 (format 6) read, with vegetation dropped by ground class. PLY ascii and binary read.
- Junk in every format is refused.
- Grading on flat ground matches the analytic frustum within 0.06%.
- The terrain IFC is schema-valid and IfcOpenShell builds its geometry.
- The site plan shows FFL, earthworks and the map grid.
- A log replay gives an identical site.
- Browser QA: sample survey, grade, 3D, undo; 0 errors. Budget 252 KB of 600 KB.

**Known limits**
- Terrain from pin needs internet in the browser and has not been tested against the live tile server from CI (the decoder is tested). Tiles give about 5 m spacing at zoom 15, which is fine for feasibility but is not a survey.
- One platform per site; no retaining walls, roads or drainage falls yet.
- Breaklines from DXF are sampled as points (no constrained TIN).

### 2026-11-21: D1 drawing engine (plans, elevations, sections, schedules → PDF, DXF, Excel; ISO 19650)

**What moved**
- **Drawing views from the model** (headless, the same in the browser, MCP and CI):
  - **Plans:** cut walls with clean joins, door leaves and swings, window sills and glass, room names, numbers and areas, opening marks, chain and overall dimensions, and any mass cut at the plan height.
  - **Elevations and sections:** hidden lines removed with a software depth buffer, including the silhouettes of domes and other curved forms; cut faces filled; level datums.
- **Sheets:**
  - Three selectable standards: ISO 19650 + UK National Annex, US NCS + ISO 19650 process, and IS 962/NBC + ISO 19650 naming. Each sets its own layers, title block, sheet numbers and paper.
  - Automatic paper size (smallest ISO A sheet that takes 1:50, then 1:100) and preferred scales.
  - The grid layout is chosen per sheet (towers get one row).
  - IS/NBC plans add an area statement.
- **ISO 19650 information management:**
  - Container names in Project-Originator-Volume-Level-Type-Role-Number form, e.g. TAJ-BJA-ZZ-00-DR-A-1001.
  - UK NA suitability codes S0–S4, A1–A5, B1 and CR, with CDE state.
  - Revisions P01… for S codes and C01… once authorised.
  - A drawing register (MIDP) that records every issue.
- **Commands:** `drawing_setup`, `sheets_auto`, `sheet`, `drawing` (svg|pdf|dxf), `publish`, `register`. Agents' publishes are proposals like any write.
- **Publish zip:**
  - The PDF set, plus one PDF and one DXF per container.
  - An XLSX with the register and the door, window, room, wall, floor and element schedules.
  - A README.
  - DXF is R12 at true scale (1 unit = 1 mm) with standard layers and filled cut walls.
  - DWG: save as DWG from AutoCAD, or batch-convert with the ODA File Converter. DWG is a closed format and is not written natively.
- **Landmarks** carry their own plan cuts (e.g. Taj at +8.0 m and +39.7 m), so `sheets_auto` gives meaningful plans for each.
- **Drawings workspace:** set-up, sheet list, live sheet preview (re-drawn when the model changes), PDF/DXF per sheet, and Publish with status.

**Gates**
- The plan carries the model's data: room name, area and the 10 230 mm overall dimension, cut walls filled, D01/W01 marks.
- Revisions follow the status family (P01 → P02 → C01).
- Publish is byte-identical for the same model and arguments.
- Independent readers open every file in CI: pypdf for 6 PDFs (5 pages in the set), ezdxf for the DXFs (recover + audit: 0 errors, standard layers, SOLID fills), openpyxl for the workbook.
- US NCS sheet A-101; the IS/NBC area statement; Taj elevations with more than 800 visible line segments in under 1 s.
- Parity: 72 commands. Budget: 238 KB of 600 KB.

**Known limits**
- Plans dimension the outer chain and overall only; there are no interior or opening dimensions yet.
- Text widths are approximate (Helvetica metrics), and there are no leaders or callouts.
- Wall layers are not drawn per layer in plan (a single cut fill).
- Sections cut the whole model at its middle by default.
- No site plan yet (D2).

### 2026-11-21: Free-form modelling (mass, revolve) and five landmark massing studies

**What moved**
- **`mass`:** extrude any outline. It can taper (top_scale), shift (setbacks, cantilevers), twist, and lean about a pivot.
- **`revolve`:** sweep an [r, z] profile around a centre to make domes, onion domes, minarets, drums and round columns.
- Both are agent commands like any other: they appear in the palette, `window.bimja` and MCP, and in the Create toolbar.
- **One solid serves everything:** a single polyhedral solid feeds the 3D view, the IFC export (IfcFacetedBrep with any IFC class) and the quantities (exact volume, surface area and height in Qto sets). The three always agree.
- **Landmark samples:** built only from commands, one undo step each, credited to their architects, with the credit written into the IFC project description:
  - Leaning Tower of Pisa: 223 commands, 3.97° lean.
  - Taj Mahal: 73 commands, 72.8 m.
  - Fallingwater: 27 commands, cantilevered terraces.
  - Burj Khalifa: 30 commands, Y-plan with 27 setbacks, 828 m.
  - Vitra Fire Station: 9 commands, leaning planes and a knife-edge canopy.
  
  They are in Samples and on the welcome card. All are simplified massing studies, not affiliated with the owners.
- Camera fit now keeps the whole model in view, including tall towers and narrow screens.

**Gates**
- Volumes are exact on reference shapes: a box comes out at 6.000 m³, and a 96-segment cylinder within 0.1% of π.
- All five landmark IFCs are schema-valid (0 issues), and every element's geometry builds in IfcOpenShell (362/362). Exports are deterministic. Key dimensions are asserted: Burj 828 m, Taj 70–76 m, and Pisa's belfry offset matches 3.97°.
- All earlier gates, the parity check (66 commands) and the browser QA pass. Budget: 221 KB of 600 KB.

**Known limits**
- No openings or booleans inside masses yet; the arcades are columns, not cut arches.
- No curved walls (approximate them with segments or a revolve).
- Masses carry no type, so the handover check flags "type" on them.
- Landmark colours are display-only (not written to IFC).

### 2026-11-21: M8 (late items). Walkthrough, twin history and MQTT done; NWD cut

**What moved**
- **`walkthrough`:** first-person walk in the 3D view. WASD or arrows to move, drag to look, Q/E for up/down, Shift to run, Esc to leave. It starts at eye height facing the most open direction, and stops 0.3 m short of any wall.
- **Twin history in IndexedDB:** readings persist in this browser across reloads (batched writes; nothing is uploaded). The scrub bar is restored after a reload. `history` returns the newest N readings (optionally per sensor), or clears them; there is also a CSV download.
- **MQTT feed:** `feed {mode:"mqtt", url:"wss://…", topic:"bimja/#"}`. A minimal MQTT 3.1.1 client over WebSocket, with no dependencies. Payloads are JSON `{sensor, value}` or a number on `bimja/<sensor>`. Credentials are never written to the command log.

**Gates**
- **MQTT:** a real broker (aedes, test-only dev dependency, MIT) over WebSocket delivers QoS 0 and QoS 1 messages, both JSON and number payloads; 200 malformed packets are handled.
- **Browser QA:**
  - MQTT readings from a local broker raised an alert that selected its element;
  - history survived a page reload (IndexedDB);
  - the walkthrough started, moved and stopped at a wall, and Esc left it;
  - 0 errors.
- Parity: 64 live commands, 0 stubs. Budget: 211 KB of 600 KB.

**Cut (brief's cut order)**
- **NWD reading: cut.** It needs reverse-engineering a proprietary container (the brief's last resort). Ask Navisworks users for IFC + BCF instead; both work today.
- The walkthrough has no VR/WebXR mode.

**Not yet verified**
- Firefox and Safari. All browser QA so far is headless Chrome (desktop and mobile sizes).
- Chrome's Local Network Access prompt for attached-agent mode on a real machine.

**Single next step**
- Run the app on Firefox and Safari, then do one end-to-end agent session over MCP on a real laptop.

### 2026-11-21: M7 (5D cost, assets, COBie). Gate PASSED

**What moved**
- **Wall joins fixed (found by the gate):** walls used to overlap at corners and T-junctions, so per-element volumes double-counted about 3% at corners. Walls now butt-join (one wall runs through, the other stops at its face), the exported geometry has no overlaps, and wall quantities follow the built length.
- **`cost`:** unit rates matched by IFC class (subtypes included), type text, name or storey, priced on count or any base quantity (NetVolume, NetSideArea, NetArea, NetFloorArea, Area, Length), with an optional factor. `sample:true` loads clearly labelled **sample** INR rates to replace with your own.
- **`estimate`:** lines (qty × rate), total, unpriced classes and missing-quantity warnings; CSV export. It is live on the model: delete a door and the estimate drops at once. It works on the authored model and on any open IFC (from its Qto sets).
- **`asset`:** register elements (one, a list, or a rule such as all doors) with tag, manufacturer, model, serial, install date, warranty and maintenance interval.
- **`cobie`:** COBie 2.4 workbook (.xlsx, all 18 sheets): Contact, Facility, Floor, Space, Type, Component (doors, windows, equipment classes, registered assets; each placed in the room(s) it opens into), and PM Jobs from maintenance intervals. Deterministic.
- 5D pane: sample rates, add rate, estimate table (click a line to see its elements), CSV, register assets, COBie download.
- **No stubs left:** 62 commands, all live.

**Gates**
- **Quantities vs IfcOpenShell ifc5d 0.9.0** (geometry takeoff of the exported IFC, CI only): 69 values (walls, slabs, spaces, windows) all within 0.5%; worst 0.0000%. Exterior wall lengths add up to the 36 m centre-line perimeter (no double counting).
- **COBie:** an independent Python checker opens the .xlsx with openpyxl and checks every COBie 2.4 sheet and column, no blank required fields, unique keys, CreatedBy → Contact, Space → Floor, Component → Type and Space, Job → Type: passes.
- Estimate arithmetic exact; replaying the log gives the same estimate and the same COBie bytes.
- Browser QA: sample rates, estimate, assets, COBie on the authored house and on AC20-FZK-Haus.ifc: 0 errors. Budget: 208 KB of 600 KB.

**Known limits**
- The COBie check is structural (sheets, columns, keys, references). Categories are plain labels, not OmniClass codes, and it has not been through the official COBie QC tool.
- For an open IFC, COBie components have Space "n/a" (we don't compute room containment for IFC doors yet), and the 5D quantities are the file's own Qto sets.
- Sample rates are illustrative, not a market rate book.

**Single next step**
- M8 (cuttable): walkthrough, historical twin series in IndexedDB, MQTT, NWD read. Then cross-browser testing (Firefox, Safari).

### 2026-11-21: M6 (4D scheduling). Gate PASSED

**What moved**
- **Commands (all headless, MCP and UI):** `activity` (add/edit/delete; construct, demolish or temporary; `after` adds a finish-to-start link), `link` (by element id/GlobalId, or a rule: kind + level for authored, IFC class + storey for an open IFC; the rule is resolved once and recorded in the log), `schedule_import`, `auto_sequence`, `timeline`, `animate`.
- **Import:** Primavera P6 XML and MS Project XML (MSPDI), our own parser (no LGPL code shipped). It follows IfcOpenShell ifc4d's rules: MSPDI summary tasks become WBS by OutlineLevel, null rows are skipped, links to activities outside the file are dropped.
- **Auto sequence:** builds a schedule from the authored model (per level: slab, walls, doors and windows, fit-out; then roof), chained finish-to-start.
- **Timeline:** at any date each linked element is hidden (not started), orange (in progress), built, existing or removed. `timeline` also returns link warnings (successor starts before its predecessor allows).
- **4D pane:** import, sample P6 schedule, auto sequence, add activity, link the selection or by rule, date slider, play, Gantt with a "today" line. Clicking a bar jumps to it and selects its elements.
- Schedule state is saved with the project, undoable, and agents propose by default like every other write.

**Gates**
- **Task counts vs ifc4d 0.9.0** (`tests/time.mjs`, CI installs ifc4d, test-only): P6 sample 14 activities / 5 WBS / 13 links, MSPDI sample 14 / 5 / 13: identical. The P6 and MSPDI files of the same programme parse to the same activities and dates.
- **Deterministic frames:** same date gives the same state hash; animation frames are identical on repeat and after a log replay. In the browser, the rendered PNG hash is identical when returning to the same date.
- Fuzz: 300 corrupted schedules return an error object, never a crash.
- Browser QA: auto sequence, timeline, play, sample P6 + link by rule, agent proposal: 0 errors.
- Parity: 58 live, 3 stubs (M7). Budget: under 600 KB first load.

**Known limits**
- Dates are calendar days; working calendars and resource loading from P6/MSPDI are read but not used for scheduling (no CPM recalculation). Link violations are reported, not fixed.
- No IfcWorkSchedule/IfcTask export yet (the schedule travels in the .bimja.json project file).

**Single next step**
- M7: 5D. `cost` (unit rates on quantities), `asset`, `cobie`.

### 2026-11-21: M5 (georeferencing and digital twin). Gate PASSED

**What moved**
- **`crs`:** EPSG code, never a bare lat/long.
  - Built in: WGS84, Web Mercator, WGS84 UTM 32601–32660 and 32701–32760, ETRS89 UTM, BNG 27700, India NSF LCC 7755, NY State Plane 2263, Lambert-93 2154.
  - Any other code works with its proj4 definition.
  - proj4js (MIT) loads lazily.
- **`anchor`:** IfcMapConversion maths, from easting/northing or lat/lon, with height, rotation to grid north and scale. Lat/lon is resolved to E/N inside the logged command, so a replay is exact.
- **IFC:** export writes IfcProjectedCRS + IfcMapConversion; import reads them and applies them to the project.
- **No-CRS warning:** shown in the UI (a banner in Twin and a badge in the footer) and to agents (`describe.crs_warning`).
- **Map:**
  - `basemap`: XYZ tiles from a URL the user supplies; none by default.
  - `overlay`: GeoJSON by URL or inline; ArcGIS REST is consumed via `f=geojson`.
  - The map draws the model footprint, overlays and live sensor markers.
- **Twin:**
  - `sensor`: temperature, humidity, CO₂, occupancy or energy, with thresholds; `bind` ties it to a GlobalId or authored id.
  - `feed`: simulated (seeded, deterministic), a WebSocket JSON contract, or off.
  - **Alerts select their element.** Live values show on elements as tinted labels.
  - History scrub bar (in memory).

**Gates**
- **CRS** (`tests/geo.mjs`): proj4js agrees with PROJ 9.8 (pyproj) within **0.74 mm** across 7 CRSs. IfcMapConversion maths is exact, and the CRS and anchor survive an IFC round trip.
- **Browser QA:**
  - with no CRS, the warning shows in the UI and in `describe`;
  - the CRS + anchor (Pune, UTM 43N) are set; the IFC exports with IfcMapConversion and reopens with the same anchor;
  - a simulated alert selected its element in **0.1 ms** (gate: ≤1 s);
  - 0 errors.
- Parity: 52 live. Budget: 193.6 KB of 600 KB.

**Known limits and cuts (in the brief's cut order)**
- proj4js's inverse 7-parameter datum shift closes to about 1 mm on BNG (27700). The forward transform is within 0.74 mm of PROJ.
- **MQTT adapter cut**: the WebSocket JSON contract covers live feeds; MQTT-over-WS can come later.
- Historical series are kept in memory (5,000 readings), not IndexedDB. This is the brief's cut item 3.

**Single next step**
- M6: 4D. Activities, P6 XML / MSPDI import, linking tasks to elements, timeline and animation.


### 2026-11-21: M4 (coordination: federation, clash, issues, BCF). Gate PASSED

**What moved**
- **`federate`:** open more IFC models alongside the main one. Each is tinted, can be toggled, and its element ids are prefixed per model.
  - Models now load in their real coordinates (no `COORDINATE_TO_ORIGIN`), so federated models line up.
  - Models far from the origin (georeferenced) are re-centred by one shared offset.
- **`clash`** (`src/coord/clash.js`, runs in a Web Worker):
  - AABB sweep broad phase, triangle SAT narrow phase, point-in-mesh containment, soft clearance clashes.
  - Severity by penetration depth.
  - Doors and windows in their host walls are ignored, and same-class pairs by default within one set.
  - Sets are chosen by model name, IFC class or `all`. Authored elements take part too.
- **`issue`:** created from a clash, from a viewpoint or from elements; status, priority, assignee and comments; attributed and undoable.
- **`viewpoint`:** saves the camera (converted to IFC Z-up), the selection and a snapshot.
- **`bcf_export` / `bcf_import`:** BCF 2.1. The import's writes go through `bcf_merge`, so they are logged, attributed and undoable.
  - The zip reader/writer and the XML reader are our own code (no dependencies).
  - Output is deterministic: dates and GUIDs are fixed in the command args, so a replay gives the same bytes.

**Gates**
- **Clash** (`tests/clash.mjs`): the same hard-clash pairs as IfcOpenShell 0.8.5's clash tree on a reference pair of models (3 = 3). The 0.9 pip build ships no clash queries, so CI pins 0.8.5, for testing only.
- **BCF** (`tests/bcf.mjs`):
  - export → import gives identical topics;
  - every markup, viewpoint and version file validates against buildingSMART's BCF 2.1 XSDs with xmllint (the XSDs are fetched at test time, not vendored);
  - 200 random or truncated inputs return errors and never throw.
- **Browser QA:**
  - authored house vs federated model: 3 hard clashes;
  - an issue from a clash, an issue from a viewpoint, and an agent issue (3 issues);
  - BCF export (98 KB) imports on a fresh page as 3 issues, and re-exports byte-identical;
  - clash run on everything in 6 ms; 0 errors.
- Parity: 45 live. Budget: 186.5 KB of 600 KB.

**Known limits**
- Penetration depth is the overlap of the two bounding boxes, a conservative estimate.
- Clearance clashes use the gap between bounding boxes.
- Spaces and openings are not clashed.

**Single next step**
- M5: georeferencing (IfcMapConversion/IfcProjectedCRS read and write, EPSG via proj4js, basemap) and the digital twin (sensor bindings, simulated feed, alerts).


### 2026-11-21: M3 (modelling UI and IFC/glTF export). Gate PASSED

**What moved**
- **Plan view** (Create → Draw in plan):
  - draw walls by clicking, with 100 mm grid, endpoint and 15° angle snaps and a live length readout; click the first point to close;
  - place doors and windows on walls, and rooms inside walls (named);
  - select, pan, zoom and fit; a level picker and a wall-type picker;
  - keyboard: W, D, N, R, V, F, Enter, Esc.
  - Every click emits the same command an agent would send.
- **`export_ifc`:** authored model → IFC4.
  - Writes walls (type, material layer set, Pset_WallCommon, Qto), openings with doors and windows (fills/voids, marks, Pset_*Common, Qto), slabs (floor/roof), spaces (LongName, Qto) and storeys.
  - Deterministic GlobalIds and byte-identical output on repeat.
  - Never invents data the model doesn't have. The round-trip gate caught this: the exporter had been adding a placeholder material and FireRating, and now doesn't.
  - When only an IFC is open, it re-saves that IFC unchanged.
- **`export_gltf`:** GLB of the 3D view; the exporter loads lazily (10 KB).
- **`check_handover`:** also runs on the authored model before export.

**Gates**
- **Round trip** (`tests/roundtrip.mjs`):
  - Complete model: 100% before export = 100% after reopening.
  - Deliberately incomplete model: 82% = 82%, with the same failures rule by rule.
  - Classes, counts and GlobalIds all survive.
- **IfcOpenShell 0.9.0 schema validation:** 0 issues on both exported files. Runs in CI only, never bundled.
- **Browser QA:** a building drawn purely by clicks, then IFC (23 KB) and GLB (`glTF` magic) exported. Reopened IFC scores 100% = 100%. 0 errors.
- Parity: 38 live. Budget: 178 KB of 600 KB.

**Known losses** (`EXPORT_LOSSES`):
- The roof overhang shows in 3D only.
- Wall corners are overlapping extrusions; there is no IfcRelConnectsPathElements yet.
- Wall layers are a type material set only.

**What broke**
- web-ifc moves models to the origin (`COORDINATE_TO_ORIGIN`), so a reopened export sits offset from the authored model. Federation in M4 must apply the coordination matrix.

**Single next step**
- M4: federate (with coordinate alignment), BVH clash, issues, viewpoints, BCF import/export.


### 2026-11-21: M1 (command bus and two actors). Gate PASSED (Chrome); Firefox and Safari not yet verified

**What moved**
- **Command bus** (`src/core/bus.js`):
  - the contract `{id, name, args, rev, actor, dry_run, session}` → `{ok, rev, changed, diff, refusals}`;
  - typed refusals, idempotent ids, `stale_rev` with a diff;
  - 3-second soft locks on pointer-down;
  - agent writes become proposals (apply/reject), and `pause_agents` queues them;
  - session-grouped undo/redo, and replay.
- **Registry:** 56 commands, of which 36 are live and 20 are stubs that refuse with `not_implemented`. It drives `window.bimja` (generated), the MCP tool list, the **command palette** (Ctrl/⌘+K) and the parity test.
- **Create tab:** walls, door, window, floor, room and roof tools (each opens its command with an example), Build a sample house, schedules (wall/door/window/room/floor/roof), Delete, and authored elements shown in 3D.
- **Log tab:** colour-coded by who acted (person or agent), with pending proposals (Apply/Reject) and log export. Agent ghost cursors appear in the viewport.
- **Header:** undo/redo, pause agents (P), Save/Open project (`.bimja.json`). Keyboard: Ctrl+Z/Y, Del, P, Ctrl+K.
- **MCP server** (`mcp/bimja-mcp.mjs`), stdio:
  - *attached mode*: bridges to the open tab over ws://127.0.0.1 with a token in the URL fragment and an origin allowlist;
  - *headless mode*: the same engine runs in Node.
  - `BOOTSTRAP.md` and `.mcp.json` added.

**Gates**
- `tests/bus.mjs`: replay gives byte-identical output, plus stale_rev, locks, proposals, pause, idempotency, atomic script and session undo. Pass.
- `tests/mcp.mjs` (headless MCP, attribution): pass.
- Parity: pass (36 live, all reachable from the UI and `window.bimja`).
- Budget: 170 KB of 600 KB. Timings: `commands` 0.03 ms, `describe` 0.1 ms, `render` 78 ms.
- Browser, headless Chrome: an MCP agent connects to the open tab, its proposal is applied by a person, and typed refusals (would_overlap, stale_rev, locked) and render all work. 0 errors.
- **Not verified:**
  - Firefox and Safari: there are no such browsers in this workspace.
  - Real Chrome's local-network permission prompt: headless Chrome doesn't show it.
  - If Safari blocks ws://127.0.0.1 from https, the fallback is `--headless`.

**Deviation from plan**
- M2 (Rust→WASM engine) is deferred, using the plan's own fallback: keep the JS engine. The command contract and tests stay the spec, so Rust can replace the engine later without changing callers.

**Single next step**
- M3: plan-view drawing tools and IFC4/glTF export with the round-trip gate.


### 2026-11-21: M0 (foundation). Gate PASSED

**What moved**
- Code is now in `2026bimjaAIrevOULUTON/BIMja-platform`. The repo's initial commit is kept in the history.
- web-ifc is **lazy-loaded**:
  - first load went from 532 KB to **147 KB gzipped** (budget 600 KB);
  - web-ifc (373 KB gz) and its WASM load only when a model is opened.
- No sample auto-loads. A welcome card offers Open IFC, drag-and-drop, or a sample.
- **Command registry** (`src/commands/registry.js`): 50 commands across 7 domains (12 live, 16 spec, 22 stub). `window.bimja.commands()` and `describe()` added.
- **Gates in CI** (`npm test`, `npm run budget`, `npm run sbom`):
  - Parity: every live command has a UI control in index.html and is on `window.bimja`, or has a written headless reason.
  - Budget: first load ≤600 KB gzipped.
  - SBOM: CycloneDX, published as `sbom.cdx.json` next to the app.
- Added `NOTICE`. Licence is MIT in both LICENSE and package.json.

**Gates**
- Tests: viewer, authoring and parity all pass locally.
- Budget: 147.3 / 600 KB.
- Browser QA (headless Chrome, desktop and mobile): 0 errors.
- CI on GitHub: test, build, budget and SBOM all pass (run 44867919940).
- GitHub Pages: **live** at https://2026bimjaairevouluton.github.io/BIMja-platform/. The owner enabled Pages, and run 44868312442 succeeded.
- Live-site QA (headless Chrome, desktop and mobile): both samples load, `describe` and `commands` (50) work, 0 errors.

**What broke**
- The first parity run caught 4 live UI commands missing from `window.bimja`. Fixed.

**Single next step**
- M1: the command bus. One `execute({id, name, args, rev, actor, session, dry_run})` drives UI, `window.bimja` and MCP, with a log, replay, attribution, `stale_rev` and soft locks.
- The attached-mode spike runs first: does a GitHub Pages tab reach `ws://127.0.0.1` in Chrome, Firefox and Safari?

### Drafting engine (Nov 2026)
`src/docs/draft.js` composes drafted plans (`sheet {kind: ga|elec|mech, zone}`) on paper at a fixed scale (1:100 default, ISO 5455 fallback): poché walls, door swings and marks, grids with bubbles, dimension chains, tagged equipment, services as single lines with size and CL level, busway and tray, legend, general notes, key plan and (E) a typical single-line diagram. A label placer refuses overlaps; every `drawing` returns `qa {overlaps, missing, small, tags}`. The data centre pilot issues 12 drafted sheets (4 halls × GA/E/M), all at 1:100 on A0 with 0 overlaps (asserted in `tests/datacentre.mjs`).
Not yet redone to this standard: roof plan, sections/elevations, fire/plumbing sheets, the older auto packs; IFC export does not yet carry grids.

### Data hall rebuild from published reference designs (Nov 2026)
The pilot's halls were re-planned from a study of published GB300 / AI data-hall designs (NVIDIA DSX and SuperPOD, Vertiv RD027–030, Schneider RD108/RD101, OCP ODC 0.7, CEA draft 2022): report `reports/AI data hall drawing study.md` (outside the repo).
- Each hall is single-bank: electrical gallery (28 line rooms, 4N/3 power, 7 blocks × A–D) south, data hall in the middle (14 pods of 2 × 8 GB300 NVL72 + 2 network racks per row, 7.3 m pitch, contained hot aisle), mechanical gallery (28 CDUs 1 + 1 per pod, 15 fan walls) north; south service block and north back-of-house with dock; transformer / generator yards and a 33 kV substation to the south.
- Busways 4 × 800 A per row; TCS DN200, FWS DN700, CHW DN400 sized from flow (1.5 L/min/kW, ≤ 2.1 m/s); roof: 22 adiabatic dry coolers + 6 chillers.
- Drafting engine: sheet parts (`zone {parent}`) with clipping and matchlines, a `roof` plan kind, overhead containment as hidden lines, grouped busway labels, "TYP." labels, room names kept inside their rooms, and project notes / a 4-source SLD from `drawing_setup {notes, sld}`.
- Hall A issues 8 sheets at 1:100 on A0 (HA1/HA2 × GA, E, M, roof), all with 0 overlaps and no missing labels (tests/datacentre.mjs).
Still assumed: NBC 2016 egress distances, dry-cooler duty at Hyderabad conditions, room sizes, transformer spacing. Not yet drawn: yard layout, per-block SLD sheets, sections, fire/sprinkler plans.

### Pilot drawing set completed (Nov 2026)
`dcStages()` now issues 46 sheets: drawing register, site plan (1:1000), Hall A at 1:100 in two parts (GA, electrical, mechanical, roof, fire and sprinkler), Hall A yards (1:200), sections A-A (1:100) and B-B (1:200), seven power-block single lines (4N/3, with line-load tables), and GA / E / M / roof plans for halls B–D.
New drafting: `src/docs/draft2.js` (`block_sld`, `hall_section` with `cut {axis, at, look, depth, from, to, name}`, `site_plan`), `fire_plan` kind in draft.js (rated walls, FD ratings, exits, sprinklers), yard fire walls and roads, `drawing_setup {notes: {…, F}}`. Pre-action sprinklers are modelled (valve set, DN150 main, DN50 branches).
QA: every scaled sheet has 0 overlapping labels and nothing unplaced (tests/datacentre.mjs).
Still open: section markers on the plans, P&ID, equipment schedules by hall, a re-recorded build video.
