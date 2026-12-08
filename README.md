# BIMja: BIM in your browser

**[Open the live app](https://2026bimjaairevouluton.github.io/BIMja-platform/)** · [Run it on your PC](#run-it-on-your-pc) · [Connect an AI agent](BOOTSTRAP.md) · [What's new](docs/STATUS.md) · [Report a problem](https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/issues/new/choose)

BIMja is a BIM platform that runs entirely in your browser. It models, coordinates, schedules (4D), costs (5D), draws and hands over a building on open standards (IFC), and runs a georeferenced digital twin. Models stay on your device unless you explicitly share them with a team server.

People and AI agents use the same 215 commands. A person clicks in the app; an agent (Claude, Codex, Cursor, GitHub Copilot) calls the same command over MCP. Agents propose changes, and a person applies them.

![BIMja showing an IFC house model, with the seven delivery stages across the top](docs/images/bimja-app.png)

## Try it in one minute
1. Open the [live app](https://2026bimjaairevouluton.github.io/BIMja-platform/).
2. Pick a model from **Samples**, or drop your own `.ifc` file on the page (from Revit, use *Export → IFC*).
3. Work through the stages along the top: **Brief → Site → Design → Coordinate → Document → Construct → Handover**.
4. Press `Ctrl+K` (`⌘K` on Mac) to search and run any command.

## What it does

| Stage | What BIMja does |
|---|---|
| Brief | Project type, delivery stages and an agent team per discipline (Planner, Surveyor, Architect, Coordinator, Draftsman, Estimator, Asset Manager) |
| Site | Geolocation, survey import, OpenStreetMap context, grading and earthworks, sun and solar studies |
| Design | Levels, grids, walls, doors, windows, floors, roofs, rooms, free-form masses, sweeps, booleans, parametric families |
| Coordinate | Federated discipline models, hard and clearance clashes, issues, viewpoints, BCF 2.1 in and out |
| Document | Drawing sets (plans, sections, elevations, isometrics, schedules, single-line diagrams) with ISO 19650, US NCS or IS/NBC numbering and overlap QA; PDF, DXF and Excel |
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
| Rendering | Realtime PBR, local texture/HDRI assets, semantic-face overrides, camera paths, 4D PNG/WebM exports and external Cycles scene exchange; optional experimental WebGPU preview/path tracing. [Guide](docs/RENDERING.md) |
| Revit | The BIMja Bridge add-in (Revit 2025-2027) rebuilds approved changes natively in Revit, builds families, and reports edits back |

Core geometry, exchange and coordination capabilities are tested against independent references (IfcOpenShell, PROJ, BCF schema, real MQTT broker). The largest test builds a 120 MW data centre: 8 discipline models, about 5,800 elements and 34 drawing sheets with zero label overlaps.

## Run it on your PC
You need [Node.js](https://nodejs.org) 20 or newer and [Git](https://git-scm.com).

```bash
git clone https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git
cd BIMja-platform
npm ci
npm run dev      # open http://localhost:5173
```

Windows step-by-step instructions are in [docs/SETUP.md](docs/SETUP.md).

For a project team, run the team server (accounts, shared projects, audit log, Power BI): `docker compose up -d --build` with `BIMJA_ADMIN_EMAIL` and `BIMJA_ADMIN_PASSWORD` set, or `npm run build && npm run server` (Node 22). See [docs/SERVER.md](docs/SERVER.md).

You can open a model straight from a link: `?model=https://…/file.ifc` (the server hosting the file must allow CORS).

## Use it from an AI agent
Add BIMja to any MCP client (Claude Code, Claude Desktop, Codex, Cursor, VS Code):

```json
{ "mcpServers": { "bimja": { "command": "node", "args": ["mcp/bimja-mcp.mjs", "--open"] } } }
```

The agent then shares your browser tab: its changes arrive as proposals you apply or reject, and you can pause all agents at once. Use `--headless` instead of `--open` for batch runs without a browser. Full guide: [BOOTSTRAP.md](BOOTSTRAP.md). Agents should read the operating skill in [`skills/bimja/SKILL.md`](skills/bimja/SKILL.md).

In the browser console, the same commands are on `window.bimja`:

```js
bimja.commands();                              // everything BIMja can do
await bimja.load("models/AC20-FZK-Haus.ifc.txt");
const r = bimja.check_handover();              // { score, issues[], ... }
bimja.select(r.issues[0].globalId);
bimja.describe();                              // counts, storeys, issues, bounding box
```

## Known limits
- Authored clash checks include ordinary walls (with hosted voids), floors and roofs. Review unsupported-element diagnostics; this is not a construction approval.
- PDF text uses embedded Roboto (Latin repertoire); non-Latin scripts are not yet supported.
- Browser-engine regression checks run in CI. Physical Safari/iOS/Android and WebGPU hardware qualification remain separate; see the rendering guide.
- Landmark samples are simplified studies, not survey-accurate models.
- Current status, what was verified and the next development plan: [docs/STATUS.md](docs/STATUS.md).
- Every capability with a runnable example (runner, MCP or browser): [CAPABILITIES.md](CAPABILITIES.md).

Drawings and models made with BIMja must be checked by a qualified professional before they are used for design, construction or permit submission.

## Questions, bugs and ideas
- **Found a bug or want a feature?** [Open an issue](https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/issues/new/choose).
- **Security problem?** Follow [SECURITY.md](SECURITY.md); please don't post it publicly.
- **Want to contribute?** Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Licence
BIMja is free to use, including for paid project work, and everything you create with it is yours. The source code is public so you can see how it works, but it is **not open source**: you may not copy, modify, redistribute, host or build a competing product from it without written permission. See [LICENSE](LICENSE). Versions published before the licence change remain under MIT for those who received them.

Third-party components keep their own licences ([NOTICE](NOTICE)): [web-ifc](https://github.com/ThatOpen/engine_web-ifc) (MPL-2.0) for IFC parsing, [three.js](https://threejs.org) (MIT) for rendering, and others listed there.

BIMja is a clean-room project on open standards. It contains no Autodesk code or file formats.

Sample models are for testing only and keep their original terms: *AC20-FZK-Haus* (Karlsruhe Institute of Technology, from the web-ifc test files) and *Ifc4_SampleHouse* (from [youshengCode/IfcSampleFiles](https://github.com/youshengCode/IfcSampleFiles)).

## For maintainers
```bash
npm test         # all gates (reference gates need Python; see .github/workflows/deploy.yml)
npm run build    # static site in dist/
npm run budget   # first-load size gate (600 KB gzipped)
```
Each push to `main` runs the tests, builds the site and publishes it to GitHub Pages. If the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, it also deploys to Cloudflare Pages (project `bimja-platform`). Handover notes for developers: [docs/HANDOVER.md](docs/HANDOVER.md).

## Construction-logistics pilot roadmap

See [4D construction logistics and cinematic pilot](docs/4D-LOGISTICS-PILOT.md) for the assessed baseline, equipment/haul-road/excavation development plan, Unity/SketchUp/Blender integration boundaries and acceptance gates. The original roadmap is now partially implemented: the browser logistics runtime and external adapter sources are shipped. See the runtime guide below for tested behaviour and remaining production gates.

### 4D site logistics
Open **4D logistics → Synthetic pilot** for equipment, haul routes, excavation cells, staging and material stock, with deterministic seeking and conservative hazard screening. [Runtime guide and qualification boundaries](docs/LOGISTICS.md). This synthetic pilot is not an approved construction method or production cinematic qualification.
