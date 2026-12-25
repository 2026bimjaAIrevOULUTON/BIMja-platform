# Status

## Update: 22 December 2026 (samples and pilots removed)

- **Gone from the app:** the Samples menu, the two example IFC houses, the five landmark buildings, both data-centre pilots with "Run with the team", the sample house, services, survey and schedule buttons, the synthetic logistics pilot, and the stored map extract of Agra (city context now always comes from OpenStreetMap).
- **Kept:** every command except `logistics_import {demo}` (pass a `scenario`; an example is in `examples/capabilities/13-logistics.json`), project types, team, brief, drawing packs and the sample cost rates.
- **Tests** use small made-up models in `tests/fixtures/`: a house, a frame building, a plant room, a data hall, two free-form studies, seven elements of an ArchiCAD IFC and a small OpenStreetMap extract.
- Old handover, landmark and pilot notes and pictures were deleted; they stay in git history.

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
- **Linked DWGs.** Drawings (bottom of the 3D view; also Drawings list… under Site, Survey and terrain) is one list of linked DWGs: Add drawings… takes several files at once, and each has Hide or Show, Zoom, and under More: Reload, Unload, Remove, heights and layers; Show all and Hide all. Drawings are read off the page's thread and drawn in slices; an unloaded drawing holds no linework; one cut at 7 million shown lines says INCOMPLETE, with the number of lines its visible layers really hold; the row gives what is shown of the whole file's line count. Extents and levels are those of the whole file, whatever is kept. Lines on hidden layers do not count towards the limit: a drawing with up to 300,000 of them keeps them, so a layer comes on at once; a larger one keeps none, and a layer that is switched on then says "(not read yet: press Reload under More)" or, without a connection to the file, "(not read yet: press Find file… above and choose this DWG)" (with "; with it the drawing is cut at the limit" when reading it would take the drawing past the limit, where layers shown now can lose lines); that reads the whole file again and replaces linework and record together, so the limit covers everything drawn. A clipped block (XCLIP) shows only what lies inside its boundary: rectangles and polygons, inverted clips (from AutoCAD's own record of the boundary, so that what lies beyond the block's old extents shows too), clips inside other blocks; a clip that is switched off shows the whole block, and front and back clipping planes are not applied (the link says so). A drawing referred to inside another is not asked for when it is linked itself. A link that lost its record shows as not loaded without stopping the others. Auto heights lie flat whenever the levels cannot be trusted (few, more than a site's range, more than a kilometre apart, scattered tails, or a mix of two groups). Each link attaches a DWG the way an xref does: read-only, at its own coordinates, with its layers, colours, blocks, text, dimensions and levels. The project keeps the reference (name, version, extents, units, placement, layers switched off), never the linework. In Chrome and Edge the link follows the file: a save in CAD shows within seconds, and a damaged or half-written save leaves the last good version on screen. After a refresh the drawing returns; the browser may ask for permission once more. A browser never learns the folder, so on another PC the file is chosen again; Firefox and Safari give no lasting link, so there a reload asks for the file. Heights: each link is either flat on the ground or keeps its drawn levels, with one drawn level (the base) standing at the model's zero. BIMja chooses (flat when fewer than half of the line ends carry a level or when most levels span more than 300 m; else drawn, with the project's level as base when the drawing's levels are within 100 m of it, otherwise the drawing's own low levels), says which is in use and why on the link, and the person can set both (`levels`, `base`). A level under 1 mm is no level, and levels more than 100 m and ten times the usual range away from the rest lie on the ground, with a note. The satellite ground gets a wider, coarser picture under drawings that reach beyond the chosen radius (up to 5 km). Extents leave out frozen layers as AutoCAD does, and the extents written in the file at its last save are given beside them (`saved_extents_m`; AutoCAD works them out again on opening, so they can be out of date). Commands: `dwg_link`, `dwg_link_set`, `dwg_unlink`, `dwg_links` (`find` gives text, blocks and points, also those inside other blocks, with the coordinate as drawn, as placed and in the model). Hatches are drawn as outlines, without their fill. Not drawn, and listed on the link: 3D solids, wipeouts, endless construction lines, and DWGs referred to inside the DWG (link those separately). Text is drawn with a simple stroke font, so its width differs from AutoCAD's. Line types are drawn solid. Linked drawings are not in sheets, IFC or glTF exports (`src/site/dwg-scene.js`, `src/site/dwg-links.js`, `src/app/dwg-link-ui.js`; gates: `tests/dwg-links.mjs`, `tests/dwg-links-browser.mjs`).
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

This is the starting point for any new session or agent working on BIMja. It records what is on `main`, what was verified and how, what is open, and the next capability work. Older entries are in the git history of this file.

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
| Revit handover (pyRevit) | 6 | After a person approves the model: plan the Revit files, coordinates, levels, grids, elements, views, schedules, sheets and links; pyRevit buttons build them; a receipt comes back. Run against a simulated Revit only |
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

- The pyRevit handover buttons (`revit/pyrevit`) have not been run inside a real Revit or a real pyRevit; tests use a simulated Revit checked against the Revit API list.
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
