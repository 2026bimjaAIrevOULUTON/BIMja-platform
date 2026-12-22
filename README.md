<p align="center"><a href="https://2026bimjaairevouluton.github.io/BIMja-platform/"><img src="docs/images/bimja-banner.jpg" alt="BIMja. It's not AI BIM. It's agentic BIM." width="100%"></a></p>

# BIMja

### Agentic BIM delivery, from brief to handover, in your browser.

**[Open the live app](https://2026bimjaairevouluton.github.io/BIMja-platform/)** · [How it works](#the-seven-delivery-phases) · [Connect an AI agent](#use-it-from-an-ai-agent) · [Run it on your PC](#run-it-on-your-pc) · [What's new](docs/STATUS.md) · [Report a problem](https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/issues/new/choose)

![The Abilene data centre sample in BIMja's Site phase: survey terrain, site plan linework and the two data halls on a graded platform](docs/images/hero-abilene-site.jpg)

BIMja takes one building model through the whole project: brief, site, design, coordination, drawings, 4D programme and 5D cost, construction controls and asset handover. It runs in the browser, works on open standards (IFC, BCF, COBie, ISO 19650), and keeps your models on your own device.

Each delivery phase has a lead agent: Planner, Surveyor, Architect, Coordinator, Draftsman, Estimator and Asset Manager. People and AI agents use the same commands. A person clicks in the app; an agent (Claude, Codex, Cursor, GitHub Copilot) calls the same command over MCP. Agents propose changes and a person applies them. Every change is attributed and can be undone.

**Free to use**, including for paid project work. Everything you create with BIMja is yours. See [Licence](#licence).

## Why teams use BIMja

- **One model, seven phases.** The model you brief is the model you coordinate, draw, sequence, cost and hand over. Nothing is re-keyed between tools.
- **Agents with a defined role.** Each phase has a lead agent with a clear scope. Agents propose; a named person approves. The activity log shows who did what.
- **Deliverables a project team recognises.** Construction sets with ISO 19650, US NCS or IS/NBC numbering, BCF issues, COBie, P6 and MS Project schedules, NRM2 bills of quantities, PDF, DXF and Excel.
- **Works with what you have.** Open any IFC, import P6 or MS Project schedules, DWG or DXF site plans, survey points and point clouds, and send approved changes to Revit through the BIMja Bridge add-in.
- **Private by default.** Models are processed in your browser and are not uploaded.

## New in 1.3

- **Model more of the building.** Structural columns and beams, straight stairs, and gable or mono-pitch roofs with the gable ends filled in. Draw columns, beams and stairs directly in the plan, or call `column`, `beam`, `stair` and `pitched_roof`. They export as `IfcColumn`, `IfcBeam`, `IfcStair` and `IfcRoof`, and appear in drawings, clash checks and quantities like every other element.
- **Edit faster.** `copy` (once, in a row, or to another level; a wall takes its doors and windows) and `rotate`.
- **Document the structure.** Column, beam and stair schedules beside the wall, door, window and room schedules, each with a CSV download.
- **Present the model.** The **Present** button opens a storyboard: save views as scenes with a title and speaker note (the section cut and x-ray are kept), reorder them, then play them full screen with the camera gliding from scene to scene. Scenes are saved with the project, and agents can write them with `scene`.
- **A clearer workspace.** The BIMja logo and a new start screen, tools grouped as icon tiles, panel sections that fold away, standard views (3D, Top, Front, Side), an Edges view that reads like a drawing, and a keyboard shortcut list (press `?`).

## Try it in one minute

1. Open the [live app](https://2026bimjaairevouluton.github.io/BIMja-platform/).
2. Open your own model with **Open IFC** (from Revit, use *Export → IFC*), or pick one from **Samples**.
3. To see a full delivery, go to **1. Brief**, choose **Data centre: Abilene TX 24 MW (client X pilot)** under *Run the delivery*, and press **Run with the team**. The agents take the sample from brief to handover while you watch each phase.
4. Move through the phases on the bar along the top: **Brief → Site → Design → Coordinate → Document → Construct → Handover**.
5. Press `Ctrl+K` (`⌘K` on Mac) to search for and run any command.

The Abilene data centre is a hypothetical project for a fictional client, built so the whole workflow can be shown in public. Its figures are illustrative.

## The seven delivery phases

| Phase | Lead agent | What you get |
|---|---|---|
| [1. Brief](#1-brief) | Planner | Project set-up, delivery team, responsibility matrix, information requirements |
| [2. Site](#2-site) | Surveyor | Georeferenced site, survey terrain, site plan linework, city context, sun and solar studies |
| [3. Design](#3-design) | Architect | The model, discipline by discipline, from massing to detailed elements |
| [4. Coordinate](#4-coordinate) | Coordinator | Federated discipline models, clash detection, BCF issues, ISO 19650 set-up |
| [5. Document](#5-document) | Draftsman | Numbered drawing sets, schedules, standards check, PDF, DXF and Excel issue |
| [6. Construct](#6-construct) | Estimator | 4D programme, 5D estimate, BOQ and valuations, project controls |
| [7. Handover](#7-handover) | Asset Manager | Handover data check, asset register, COBie, live digital twin |

### 1. Brief

![Brief phase: project brief, delivery team and the Run the delivery panel](docs/images/phases/1-brief.jpg)

Set up the project and the team before anything is modelled.

**How to use it**
1. Open **1. Brief**. Enter the project name and client, choose the project type (building, data centre, infrastructure, heritage and others) and the LOD target, then press **Save brief**.
2. Press **Assemble team**. BIMja adds a lead agent for every phase, the Architect's design team and the specialists that project type needs. To add anyone else, choose them under **Add a specialist…** and press **Add role**.
3. Check the **Responsibility matrix**: who is responsible, accountable, consulted and informed for each deliverable.
4. To let the team run a whole delivery, pick a sample under **Run the delivery** and press **Run with the team**.

**Commands:** `project_brief`, `team_assemble`, `responsibility_matrix`, `delivery_status`.

### 2. Site

![Site phase: survey terrain with contours and DXF site plan linework](docs/images/phases/2-site.jpg)

Put the project in its real place, on real ground.

**How to use it**
1. Open **2. Site → Location, context and climate**. Enter latitude and longitude and press **Locate**. BIMja sets the coordinate system and true north.
2. Press **Build city from OpenStreetMap** to model surrounding roads, buildings, trees and services in layers.
3. Under **Survey and terrain**, press **Import survey…** (CSV/XYZ points, DXF spot levels and contours, LandXML, LAS point clouds) to build the terrain, and **Import site plan…** to bring in a DWG or DXF site plan with its boundary, setbacks, roads and utilities. **Drawings** (at the bottom of the 3D view) attaches DWGs like xrefs instead: press **Add drawings…** and choose one or several files. Each is its own entry with **Hide**, **Zoom** and, under **More**, **Reload**, **Unload** and **Remove**; **Show all** and **Hide all** act on every drawing. A linked drawing stays your file, sits at its own coordinates and updates when you save it in CAD.
4. Press **Grade platform** to form the building platform with cut and fill slopes.
5. Pick a date and press **Sun and shadows**, **Play day** or **Run solar study**.

**Commands:** `geolocate`, `city_plan`, `survey_import`, `site_plan_import`, `site_grade`, `sun`, `solar_study`, `wind_study`.

### 3. Design

![Design phase: discipline agents modelling the two data halls in parallel](docs/images/phases/3-design.jpg)

Model the building, discipline by discipline, in the same model the rest of the project uses.

**How to use it**
1. Open **3. Design → Create**. Draw in plan with **Walls**, **Door**, **Window**, **Floor**, **Room** and **Roof** (keys W, D, N, R; Enter to finish).
2. For non-rectilinear forms use **Mass**, **Revolve**, **Sweep**, **Loft** and **Boolean**. For repeated items use **Family**, **Place** and **Array**.
3. Every element gets an IFC class, a level and properties as it is made, so it is ready to schedule, draw and cost.
4. Press **Export IFC4** or **Export GLB** to share the model with other tools.

On a full delivery run, the Architect leads a design team (structural, MEP, fire, civil, landscape and the specialists the project type needs), each modelling its own discipline in parallel.

### 4. Coordinate

![Coordinate phase: federation, Revit bridge, ISO 19650 information management and scan to BIM](docs/images/phases/4-coordinate.jpg)

Bring the disciplines together and resolve problems before they reach site.

**How to use it**
1. Open **4. Coordinate**. Load each discipline with **Federate IFC…**, or split the authored model with **Discipline models**.
2. Under *Clash and federation*, pick the two sets to test, set tolerance and clearance, and press **Run clash**.
3. Save a problem as an issue with **Save viewpoint as issue**, and exchange issues with other tools through **Export BCF** (BCF 2.1).
4. Press **Start ISO 19650** to set up information requirements, the BEP, naming and the CDE workflow. **Audit project** scores a project you have taken over.
5. To keep Revit in step, press **Connect** under *Revit (BIMja Bridge add-in)*, then **Send model to Revit**.

### 5. Document

![Document phase: the drawing register for the Abilene sample with ISO 19650 sheet numbers](docs/images/phases/5-document.jpg)

Produce the drawing set from the model, numbered and checked.

**How to use it**
1. Open **5. Document**. Choose the drawing standard (ISO 19650, US National CAD Standard or IS 962 / NBC 2016), enter the project code and originator, and press **Apply set-up**.
2. Press **Create sheet set**. BIMja draws general arrangement plans, elevations, sections, services layouts, details and schedules from the model, each with view range, grids, dimension tiers and type tags.
3. Press **Check standards** to test every sheet against the drafting standard (paper, frame, title block, line weights, labels).
4. Press **Publish (PDF + DXF + Excel)** to issue the set, and **Issue as-built** at the end of the job.
5. Use **Show in 3D** to place any sheet over the model at its cut plane, and **Find on sheets** to list every sheet that shows the selected element.

### 6. Construct

![Construct phase: 4D schedule, quantity surveying and project controls](docs/images/phases/6-construct.jpg)

Plan the build in time and cost, and track progress against it.

**How to use it**
1. Open **6. Construct → 4D**. Press **Import P6 / MS Project XML…**, or **Auto sequence** to generate a programme from the model.
2. Link elements to activities with **Link selected** or **Link by rule**, then press **▶ Play** to watch the build sequence.
3. Open **5D**, press **Load sample rates** (or add your own) and **Estimate**. **BOQ (NRM2)** and **Interim valuation** produce the bill of quantities and valuations.
4. Under *Project controls*, press **Set baseline**, then use **Critical path**, **Schedule check** (DCMA 14-point), **Earned value** and **Delay risk**. **Controls dashboard** exports the lot.
5. For site logistics, open **4D logistics** in the top bar.

### 7. Handover

![Handover phase: handover data check with every rule passing](docs/images/phases/7-handover.jpg)

Hand over asset information the operator can use, and keep the model live.

**How to use it**
1. Open **7. Handover → Asset data** and press **Run check**. Every element is tested against the handover rules (name, storey, type, material, fire rating, quantities and more). Export the result with **Issues CSV** or **Client report**.
2. Fix what the check finds, then run it again until it passes.
3. Register assets with **Register selected** or **Register all doors + windows**, and export **COBie .xlsx**.
4. Open **Live twin** to add sensors, start a simulated or MQTT feed and keep history. Press **Mark handed over** when the asset is accepted.

## Use it from an AI agent

Add BIMja to any MCP client (Claude Code, Claude Desktop, Codex, Cursor, VS Code):

```json
{ "mcpServers": { "bimja": { "command": "node", "args": ["mcp/bimja-mcp.mjs"] } } }
```

The agent connects to the BIMja tab you have open, or opens BIMja when none is, and then shares that tab. Its changes arrive as proposals you apply or reject, and you can pause all agents at once with **Agents: on** in the top bar. Add `--headless` for batch runs without a browser. Full guide: [BOOTSTRAP.md](BOOTSTRAP.md). Agents should read the operating skill in [`skills/bimja/SKILL.md`](skills/bimja/SKILL.md); every capability has a runnable example in [CAPABILITIES.md](CAPABILITIES.md).

In the browser console, the same commands are on `window.bimja`:

```js
bimja.commands();                              // everything BIMja can do
await bimja.load("models/AC20-FZK-Haus.ifc.txt");
const r = bimja.check_handover();              // { score, issues[], ... }
bimja.select(r.issues[0].globalId);
bimja.describe();                              // counts, storeys, issues, bounding box
```

## Claude Code plugin

Run BIMja from your Claude Code chat, in any folder. In Claude Code: `/plugin marketplace add 2026bimjaAIrevOULUTON/BIMja-platform`, then `/plugin install bimja@bimja`. It uses your copy of this repository (run `npm ci` in it once) and opens the app in your browser. Details: [docs/SETUP.md](docs/SETUP.md).

## Agent chat

Talk to an AI agent inside the app and watch it work on your model, with no API key: it runs through Claude Code or Codex on your own computer, signed in to your own plan. `npm run agent` starts it. Setup, how it stays private, and what the providers' terms allow: [docs/AGENT-CHAT.md](docs/AGENT-CHAT.md).

## Run it on your PC

You need [Node.js](https://nodejs.org) 20 or newer and [Git](https://git-scm.com).

```bash
git clone https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git
cd BIMja-platform
npm ci
npm run dev      # open http://localhost:5173
```

Windows step-by-step instructions are in [docs/SETUP.md](docs/SETUP.md).

For a project team, run the team server (accounts, shared projects with roles, audit log, Power BI): `docker compose up -d --build` with `BIMJA_ADMIN_EMAIL` and `BIMJA_ADMIN_PASSWORD` set, or `npm run build && npm run server` (Node 22). See [docs/SERVER.md](docs/SERVER.md).

You can open a model straight from a link: `?model=https://…/file.ifc` (the server hosting the file must allow CORS).

## More samples

The **Samples** menu also holds two reference houses and five landmark studies built only from BIMja commands: the Leaning Tower of Pisa, the Taj Mahal, Fallingwater, the Burj Khalifa and the Vitra Fire Station. They show how far the modelling commands go and render with BIMja's path-traced route ([rendering guide](docs/RENDERING.md), [landmark workflow](docs/LANDMARK-WORKFLOW.md)).

| | |
|---|---|
| ![Construction drawing from BIMja](docs/images/showcase/ga_plan_sample.png) | ![Leaning Tower of Pisa, path-traced in BIMja](docs/images/showcase/pisa_01_lean_from_west_golden.jpg) |
| **Construction drawings.** A general arrangement plan with view range, poché, grids, dimension tiers and type tags. The drawing QA reports zero label overlaps. | **Leaning Tower of Pisa.** Every column, arch and cornice is a separate element with an IFC class, so the same model gives quantities, a 4D sequence and drawings. |

The landmark samples are simplified studies based on published overall dimensions. They are not survey-accurate models, and their owners do not endorse them.

## Full capability reference

<details>
<summary><b>Everything BIMja does, phase by phase</b></summary>

| Stage | What BIMja does |
|---|---|
| Brief | Project type, delivery stages and an agent team per discipline (Planner, Surveyor, Architect, Coordinator, Draftsman, Estimator, Asset Manager) |
| Site | Geolocation, survey import, OpenStreetMap context, grading and earthworks, sun and solar studies |
| Design | Levels, grids, walls, doors, windows, floors, roofs, rooms, free-form masses, sweeps, booleans, parametric families |
| Coordinate | Federated discipline models, hard and clearance clashes, issues, viewpoints, BCF 2.1 in and out |
| Document | Construction sets drawn like Revit views: general arrangement plans with view range, grids, dimension tiers and type tags; elevations, sections, framing plans with beam schedules, details, schedules, single-line diagrams; ISO 19650, US NCS or IS/NBC numbering; zero-overlap QA; PDF, DXF and Excel |
| Construct | 4D activities, P6 and MS Project import, auto-sequencing, timeline; 5D rates, quantities and estimates |
| Handover | Asset register, COBie 2.4, handover checks; digital twin with sensors and live feeds |
| Information management | ISO 19650 end to end: OIR/PIR/AIR/EIR, information standard (naming, picklists, status and revision codes), BEP, responsibility matrix, TIDP/MIDP, CDE workflow, level of information need (ISO 7817-1) exported as buildingSMART IDS and checked on the model, security triage (ISO 19650-5), H&S register (ISO 19650-6), Revit shared parameters, a scored audit for projects you take over |
| Project controls | Working calendars (work days and hours with breaks, per-weekday hours, holidays, dated exceptions such as the UAE summer midday break, 24/7 for curing; read from P6 and MS Project files), critical path on working time with progress (float, longest path, constraints, out-of-sequence progress), DCMA 14-point schedule check, earned value with earned schedule and S-curve, cost loading from the 5D estimate, Monte Carlo delay risk (P50/P80/P90) with explainable activity scores, and a controls dashboard (HTML, XLSX) |
| Site workflows | RFIs, submittals (review codes A–D, resubmission), inspection requests (ITP hold/witness), NCRs (root cause, action, verification) and permits to work (prerequisites, zone conflicts), linked to elements and activities, with FIDIC 2017 / NEC4 clause references, drafting from clashes and failed inspections, separation of duties, a register with KPIs, and open items feeding delay risk |
| Quantity surveying | Bill of quantities in the RICS NRM2 work-section breakdown measured from the model and priced at the 5D rates (agrees with the estimate), interim valuations from schedule progress with agreed variations, materials on site, retention (with limit) and previous certificates; XLSX |
| Sheets in 3D | Every scaled viewport BIMja draws records its exact sheet-to-model transform; sheets overlay the 3D model at their cut planes; `sheet_locate` finds every sheet that shows an element (shared issue pins); Revit sheets anchor through the bridge (`revit_sheets`); PDFs from other tools are imported and aligned automatically from their grid bubbles (or picked points, with a residual) and shown in 3D |
| Code check | Dubai Building Code 2021 rules measured from the model (room areas and least dimensions, clear heights, corridors, entry/exit and toilet doors, stairs, guards, ramps) with clause, required and found values; failures raised as RFIs; XLSX. UAE Fire Code egress rules wait for a licensed current edition |
| On site | Installable app that keeps working offline ("Make available offline" downloads every file; projects and photos stay on the device); photos on site records taken with the phone camera, with GPS; QR codes for rooms, elements, records and sheets that open the open records and the current sheets, and warn when a printed sheet is superseded |
| Analytics (Power BI) | Star-schema export (13 tables: project, level, zone, element, WBS, activities, progress periods, site records and status changes, cost lines, valuations) as CSV with a README of the relationships; full or delta (inserts, updates, deletions since the last export) for scheduled refresh |
| Team server | Accounts, shared projects with roles (viewer, field, editor, manager, owner), every change run on the server and recorded in an audit log, live updates between browsers, photo storage and read-only Power BI keys; Docker image (see docs/SERVER.md) |
| Scan to BIM | Point clouds in E57, LAS, LAZ, PLY, PTS, PTX, XYZ/CSV (Autodesk RCP/RCS through Revit); detects levels, slabs, walls with thickness, columns and pipes, models them with provenance and fit, and sends them to Revit |
| Rendering | Realtime PBR in the app; path-traced client stills from the model (`render_job` + Blender Cycles worker: real sun, HDRI sky, physically based brick, glass and stone, trees and lighting); camera paths, 4D PNG/WebM exports; experimental WebGPU path tracing. [Guide](docs/RENDERING.md) |
| Revit | The BIMja Bridge add-in (Revit 2025-2027) rebuilds approved changes natively in Revit, builds families, and reports edits back |

Core geometry, exchange and coordination capabilities are tested against independent references (IfcOpenShell, PROJ, BCF schema, real MQTT broker). The largest test builds a 120 MW data centre: 8 discipline models, about 5,800 elements and 34 drawing sheets with zero label overlaps.

</details>

## Known limits
- Authored clash checks include ordinary walls (with hosted voids), floors and roofs. Review unsupported-element diagnostics; this is not a construction approval.
- PDF text uses embedded Roboto (Latin repertoire); non-Latin scripts are not yet supported.
- Browser-engine regression checks run in CI. Physical Safari/iOS/Android and WebGPU hardware qualification remain separate; see the rendering guide.
- Landmark samples are simplified studies based on published overall dimensions, not survey-accurate models.
- Current status, what was verified and the next development plan: [docs/STATUS.md](docs/STATUS.md).

Drawings and models made with BIMja must be checked by a qualified professional before they are used for design, construction or permit submission.

## Privacy
Your models never leave your browser. The live app records anonymous usage stats (page views, the names of features used, the type of file opened) so we can count users; no file names, model data, names or emails. Details and an off switch: [privacy page](https://2026bimjaairevouluton.github.io/BIMja-platform/privacy.html).

## Questions, bugs and ideas
- **Found a bug or want a feature?** [Open an issue](https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/issues/new/choose).
- **Security problem?** Follow [SECURITY.md](SECURITY.md); please don't post it publicly.
- **Want to contribute?** Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Licence
BIMja is **source-available, not open source**. It is free to use, including for paid project work, and everything you create with it is yours. You can use the live app and run the MCP server, agent skills and add-ins as published. You may not copy, modify, reverse engineer, redistribute, host for others, rebrand or build a competing product from BIMja or its code without written permission. The code is public so you can see how it works; seeing it gives no right to reuse it. Full terms: [LICENSE](LICENSE); plain-English summary: [terms page](https://2026bimjaairevouluton.github.io/BIMja-platform/terms.html). Copyright (c) 2026 Angad Tiwari (BIMja).

Versions published before 27 November 2026 were released under MIT and stay MIT for those who received them.

Third-party components keep their own licences ([NOTICE](NOTICE); the app also serves the text of every bundled package at `licenses/third-party.txt`): [web-ifc](https://github.com/ThatOpen/engine_web-ifc) (MPL-2.0) for IFC parsing, [three.js](https://threejs.org) (MIT) for rendering, and others listed there.

BIMja is a clean-room project on open standards. It contains no Autodesk code or file formats.

Sample models are for testing only and keep their original terms: *AC20-FZK-Haus* (Karlsruhe Institute of Technology, from the web-ifc test files) and *Ifc4_SampleHouse* (from [youshengCode/IfcSampleFiles](https://github.com/youshengCode/IfcSampleFiles)).

## For maintainers
```bash
npm test         # all gates (reference gates need Python; see .github/workflows/deploy.yml)
npm run build    # static site in dist/
npm run budget   # first-load size gate (600 KB gzipped)
```
Each push to `main` runs the tests, builds the site and publishes it to GitHub Pages. If the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, it also deploys to Cloudflare Pages (project `bimja-platform`). Handover notes for developers: [docs/HANDOVER.md](docs/HANDOVER.md).

Status, updates and feature requests: the **Status** button in the app's footer shows the build you are on, tells an open tab when a newer build is live (it reads `version.txt`, written at build time, every five minutes), lists the latest commits, deploy, release and open pull requests from the public GitHub API, and takes feature requests (a filled-in GitHub issue; on a team server also saved with the person's name, with a usage log for admins: [docs/SERVER.md](docs/SERVER.md)). Code: `src/app/status-ui.js`, `src/app/repo-status.js`, `src/app/feedback.js`.

Usage stats: set the repo variable `POSTHOG_KEY` (PostHog project API key) and, for an EU project, `POSTHOG_HOST` (`https://eu.i.posthog.com`). Without the key the build sends nothing. Code: `src/app/usage.js`; visitor-facing text: `public/privacy.html`.

## Construction-logistics pilot roadmap

See [4D construction logistics and cinematic pilot](docs/4D-LOGISTICS-PILOT.md) for the assessed baseline, equipment/haul-road/excavation development plan, Unity/SketchUp/Blender integration boundaries and acceptance gates. The original roadmap is now partially implemented: the browser logistics runtime and external adapter sources are shipped. See the runtime guide below for tested behaviour and remaining production gates.

### 4D site logistics
Open **4D logistics → Synthetic pilot** for equipment, haul routes, excavation cells, staging and material stock, with deterministic seeking and conservative hazard screening. [Runtime guide and qualification boundaries](docs/LOGISTICS.md). This synthetic pilot is not an approved construction method or production cinematic qualification.
