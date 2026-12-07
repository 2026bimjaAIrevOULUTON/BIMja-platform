# BIMja command catalogue

Generated from `src/commands/registry.js` by `node scripts/gen-skill-commands.mjs` — do not edit by hand.
215 commands. Each is an MCP tool of the same name and `window.bimja.run(name, args)` in the browser.
Kinds: **read** (no change), **control** (session state), otherwise a **write** (logged, attributable, undoable; agents' writes become proposals unless applied).
"needs viewer" = only in attached mode (a browser tab), not headless.

Domains: [logistics](#logistics) · [rendering](#rendering) · [session](#session) · [author](#author) · [coord](#coord) · [view](#view) · [cost](#cost) · [site](#site) · [geo](#geo) · [twin](#twin) · [brief](#brief) · [handover](#handover) · [docs](#docs) · [time](#time) · [analytics](#analytics) · [code](#code) · [revit](#revit) · [qs](#qs) · [controls](#controls) · [im](#im) · [scan](#scan)

## logistics

| Command | What it does | Args | Kind |
|---|---|---|---|
| `logistics_import` | Import a versioned construction logistics scenario or synthetic pilot | `scenario`: object?; `demo`: boolean? | write |
| `logistics_validate` | Screen motion, routes, swept envelopes and material capacity; never certifies site safety | — | read |
| `logistics_state` | Evaluate equipment, excavation and material ledger at a deterministic presentation time | `time`: seconds | read |
| `logistics_export` | Export versioned JSON with deterministic baked poses for external animation | `fps`: 1–60?; `bake`: boolean? | read |
| `logistics_preview` | Open logistics preview or seek to a time *(needs viewer)* | `time`: seconds?; `on`: boolean? | view |

## rendering

| Command | What it does | Args | Kind |
|---|---|---|---|
| `render_preview` | Start or stop an experimental live WebGPU raster or progressive path-traced preview; WebGL interaction remains available *(needs viewer)* | `on`: boolean; `mode`: webgpu\|quality? | view |
| `render_capabilities` | Report runtime rendering support; probe:true initializes a WebGPU smoke render | `probe`: boolean?; `qualify`: boolean?; `codecs`: boolean? (explicit VP9 probe) | read |
| `render_settings` | Read versioned render profiles, materials, assets and camera paths | — | read |
| `render_profile` | Set rendering tier, exposure, shadows, samples and texture budget | `mode`: coordination\|realtime\|webgpu\|quality; `exposure`: number?; `shadows`: boolean?; `samples`: number?; `maxTextureSize`: number?; `denoise`: none\|oidn?; `oidnWeights`: local sha256 hash?; `upscaler`: none\|fsr?; `renderScale`: 0.5–1? | write |
| `environment` | Set local HDRI, studio light or geolocated sun without modifying engineering data | `studio`: boolean?; `hdri`: local asset hash\|null?; `sun`: {date,time,timezone?}\|null?; `background`: #rrggbb?; `rotation`: degrees? | write |
| `render_asset` | Register locally imported asset metadata (bytes stay on the importing device) | `hash`: sha256:hex; `name`: string; `mime`: image MIME type\|application/x-oidn-tza; `bytes`: number; `licence`: string? | write |
| `material_library` | Add a visual PBR material or remove an unassigned one | `material`: {id,name?,color?,roughness?,metalness?,opacity?,transmission?,ior?,map?,normalMap?,licence?,source?}?; `delete`: id? | write |
| `material_assign` | Assign presentation materials to IDs and semantic faces; agents require human approval even with apply:true | `ids`: [element IDs]; `material`: id; `face`: all\|top\|bottom\|east\|west\|north\|south?; `projection`: existing\|box\|planar?; `scale`: [u,v]?; `offset`: [u,v]?; `rotation`: degrees? | write |
| `material_suggest` | Suggest visual materials with evidence; never applies them | `ids`: [element IDs]? | read |
| `camera_path` | Create a persisted camera path in viewer Y-up metres, or delete by ID | `id`: string?; `keyframes`: [{t,position:[x,y,z],target:[x,y,z],fov?,easing?}]?; `delete`: id? | write |
| `camera_preview` | Preview a camera-path time, optionally checking movement collisions *(needs viewer)* | `id`: string; `time`: seconds?; `collision`: boolean? | view |
| `render_manifest` | Generate deterministic still or 4D frame inputs without a GPU | `frames`: number?; `width`: number?; `height`: number?; `fps`: number?; `seed`: number?; `camera_path`: id?; `from`: date?; `to`: date?; `view`: planned\|baseline\|actual\|variance?; `baseline`: id? | read |
| `render_4d` | Export PNG frames with SHA-256 evidence and manifest in browser; headless returns manifest only | `frames`: number?; `width`: number?; `height`: number?; `camera_path`: id?; `from`: date?; `to`: date?; `view`: planned\|baseline\|actual\|variance?; `mode`: coordination\|realtime\|webgpu\|quality?; `samples`: number?; `manifest_only`: boolean?; `offline`: boolean? (GLB and manifest for local Cycles); `video`: boolean? (VP9 WebM plus PNG frames); `fps`: number?; `seed`: number? | read |
| `render_diagnostics` | Report geometry, texture and target memory estimates for the visible scene *(needs viewer)* | — | read |
| `render_cancel` | Cancel a render job and retain completed frames *(needs viewer)* | — | view |

## session

| Command | What it does | Args | Kind |
|---|---|---|---|
| `commands` | List every command with args, refusals and where it lives in the UI | — | read |
| `describe` | Model summary: counts, storeys, classes, issues, bbox, CRS | — | read |
| `load` | Open an IFC model from a URL or bytes *(needs viewer)* | `url`: string<br>e.g. `{"url":"models/AC20-FZK-Haus.ifc.txt"}` | write |
| `save` | The whole project (model, coordination, schedule, twin, log) as JSON | — | read |
| `load_project` | Open a saved .bimja.json project | `project`: object | write |
| `undo` | Undo the last change (an agent's whole run is one step) | — | control |
| `redo` | Redo | — | control |
| `pause_agents` | Pause or resume agents; their changes queue as proposals | `paused`: boolean? | control |
| `script` | Run many commands as one step; atomic by default. Tag a step {as: "x"} and use "$x" in later args for its id | `commands`: [{name, args, as?}]; `atomic`: boolean?<br>e.g. `{"commands":[{"name":"mass","as":"slab","args":{"outline":[[0,0],[6000,0],[6000,600],[0,600]],"height":5000}},{"name":"opening","args":{"target":"$slab","at":[3000,300,0],"width":2000,"height":3000,"depth":1000,"arch":"pointed"}}]}` | write |
| `log` | The command log: who did what, in order | `last`: number? | read |
| `proposals` | Pending agent proposals | — | read |
| `apply_proposal` | Apply an agent's proposal (people only) | `id`: string | control |
| `reject_proposal` | Reject an agent's proposal | `id`: string | control |

## author

| Command | What it does | Args | Kind |
|---|---|---|---|
| `level` | Add a level | `name`: string; `elevation`: mm<br>e.g. `{"name":"Level 3","elevation":6000}` | write |
| `wall` | Add a wall between two points | `start`: [x,y] mm; `end`: [x,y] mm; `level`: id?; `type`: string?; `height`: mm?<br>e.g. `{"start":[0,0],"end":[6000,0]}` | write |
| `walls` | Add a chain of walls (closed for a room outline) | `points`: [[x,y],...]; `closed`: boolean?; `type`: string?<br>e.g. `{"points":[[0,0],[8000,0],[8000,6000],[0,6000]],"closed":true}` | write |
| `door` | Add a door hosted in a wall | `wall`: id; `offset`: mm; `at`: [x,y]?; `type`: string?<br>e.g. `{"at":[2000,0]}` | write |
| `window` | Add a window hosted in a wall | `wall`: id; `offset`: mm; `at`: [x,y]?; `type`: string?; `sill`: mm?<br>e.g. `{"at":[5000,0]}` | write |
| `floor` | Add a floor from a boundary or the walls' outline | `boundary`: [[x,y],...]?; `from_walls`: boolean?; `level`: id?<br>e.g. `{"from_walls":true}` | write |
| `room` | Add a room at a point inside walls | `name`: string; `at`: [x,y]; `number`: string?<br>e.g. `{"name":"Office","at":[2000,2000]}` | write |
| `mass` | Free-form solid: extrude an outline with taper (top_scale), shift (setbacks, cantilevers), twist and lean. Towers, podiums, canopies, folded or angled volumes | `outline`: [[x,y],...] mm; `height`: mm; `level`: id?; `base`: mm?; `top_scale`: number?; `top_shift`: [dx,dy]?; `twist_deg`: deg?; `segments`: number?; `lean_deg`: deg?; `lean_dir_deg`: deg?; `pivot`: [x,y,z]?; `ifc_class`: IfcBuildingElementProxy\|IfcColumn\|IfcSlab\|IfcRoof\|IfcWall\|…?; `material`: string?; `color`: #rrggbb?; `name`: string?<br>e.g. `{"outline":[[0,0],[20000,0],[20000,20000],[0,20000]],"height":60000,"top_scale":0.6,"twist_deg":45,"material":"Glass"}` | write |
| `revolve` | Solid of revolution: a [r, z] profile swept around a centre. Domes, minarets, drums, round columns, cooling towers | `center`: [x,y] mm; `profile`: [[r,z],...] mm, closed; r=0 on the axis; `level`: id?; `base`: mm?; `segments`: number?; `lean_deg`: deg?; `lean_dir_deg`: deg?; `pivot`: [x,y,z]?; `ifc_class`: string?; `material`: string?; `color`: #rrggbb?; `name`: string?<br>e.g. `{"center":[0,0],"profile":[[0,0],[6000,0],[6000,2000],[4200,6500],[0,9000]],"material":"Marble"}` | write |
| `sweep` | Sweep a profile along a 3D path (mitred corners; closed paths make rings): cornices, mouldings, parapets, handrails, kerbs, pipes and ducts | `profile`: [[u,v],...] mm; `path`: [[x,y,z],...] mm; `closed`: boolean?; `level`: id?; `base`: mm?; `ifc_class`: string?; `material`: string?; `color`: #rrggbb?; `name`: string?<br>e.g. `{"profile":[[0,0],[300,0],[300,150],[150,300],[0,300]],"path":[[0,0,3000],[10000,0,3000],[10000,8000,3000],[0,8000,3000]],"closed":true,"material":"Stone"}` | write |
| `boolean` | Geometry kernel booleans (Manifold): base minus/plus/intersect tools (element ids or geometry specs); the base keeps its id and data | `base`: id; `tools`: [id \| spec]; `op`: difference\|union\|intersect; `keep_tools`: boolean?<br>e.g. `{"base":"M1","tools":["M2"],"op":"difference"}` | write |
| `opening` | Cut an arched or square opening through a solid: rect, semi, segmental, pointed or mughal arch | `target`: id; `at`: [x,y,z] mm; `dir_deg`: deg; `width`: mm; `height`: mm; `depth`: mm; `arch`: rect\|semi\|segmental\|pointed\|mughal<br>e.g. `{"target":"M1","at":[5000,0,0],"dir_deg":0,"width":1800,"height":3200,"depth":1000,"arch":"pointed"}` | write |
| `array` | Copy a solid in a line (step) or around a centre (polar); returns the new ids | `source`: id; `count`: number?; `step`: [dx,dy,dz] mm?; `polar`: {center:[x,y], count, angle_deg?}?<br>e.g. `{"source":"M1","polar":{"center":[0,0],"count":12}}` | write |
| `connect` | Connect two elements in a system (feeds the single-line diagram and schematics): power, chw, lthw, cw, gas, data, air… | `from`: id; `to`: id; `medium`: string; `rating`: string?; `label`: string?<br>e.g. `{"from":"TX-01","to":"MSB-01","medium":"power","rating":"2500 kVA"}` | write |
| `grid` | Add a structural grid line (1, 2… / A, B…); drafted plans draw it with bubbles and dimension chains | `name`: string; `start`: [x,y] mm; `end`: [x,y] mm; `zone`: string?<br>e.g. `{"name":"1","start":[0,-6000],"end":[0,54000]}` | write |
| `zone` | Name a zone such as a data hall: its code becomes the ISO 19650 volume code and drawing packs add sheets cropped to it | `name`: string?; `code`: string; `outline`: [[x,y],...] mm?; `parent`: zone code? (a part of that zone, for sheet splits); `delete`: boolean?<br>e.g. `{"name":"Hall A","code":"HA","outline":[[0,0],[84000,0],[84000,48000],[0,48000]]}` | write |
| `family` | Define a reusable family (assets like Revit families): IFC class, Uniclass code, parameters, property sets and geometry parts | `name`: string; `ifc_class`: string?; `uniclass`: {code, title}?; `parameters`: object?; `psets`: object?; `parts`: [geometry spec]<br>e.g. `{"name":"Bollard 900","ifc_class":"IfcBuildingElementProxy","uniclass":{"code":"Pr_30_59_08","title":"Bollards"},"parts":[{"shape":"revolve","center":[0,0],"profile":[[0,0],[110,0],[110,900],[0,960]]}]}` | write |
| `place` | Place a family instance at a point with a rotation | `family`: string; `at`: [x,y,z?] mm; `rotation_deg`: deg?; `level`: id?; `name`: string?; `mark`: string?<br>e.g. `{"family":"Bollard 900","at":[2000,-1500]}` | write |
| `roof` | Add a flat roof over the walls | `level`: id?; `overhang`: mm?<br>e.g. `{"level":"L2","overhang":300}` | write |
| `delete` | Delete elements (a wall takes its doors and windows) | `ids`: string[] | write |
| `move` | Move elements by a vector | `ids`: string[]; `by`: [dx,dy] mm | write |
| `set` | Change an element's fields (type, name, height, offset, sill, mark) | `id`: string | write |
| `type` | Add or edit a type (wall, door, window, floor, roof) | `kind`: string; `name`: string | write |
| `schedule` | Schedule of walls, doors, windows, rooms, floors or roofs | `kind`: wall\|door\|window\|room\|floor\|roof<br>e.g. `{"kind":"door"}` | read |
| `export_ifc` | Export the authored model as IFC4 (or re-save the open IFC); returns the file text. discipline: A\|S\|M\|E\|P\|C\|L\|F exports one discipline's model for federation | `discipline`: string? | read |
| `query` | Find authored elements by kind, level or type | `kind`: string?; `level`: string?; `type`: string? | read |

## coord

| Command | What it does | Args | Kind |
|---|---|---|---|
| `federation` | The discipline models this project splits into (one IFC container per task team, ISO 19650 names) with element counts | —<br>e.g. `{}` | read |
| `clash_model` | Clash the authored model headlessly with the geometry kernel: exact intersection volumes between solids, by discipline (A, S, M, E, P, C, L, F), IFC class or id | `a`: discipline\|class\|id\|'all'?; `b`: same?; `min_volume_m3`: number?; `ignore_same_discipline`: boolean?; `ignore_same_class`: boolean?; `limit`: number?<br>e.g. `{"a":"S","b":"A","min_volume_m3":0.01}` | read |
| `federate` | Add another IFC model to the scene (structure, MEP…) so it can be clashed and reviewed together *(needs viewer)* | `url`: string?; `bytes`: Uint8Array?; `name`: string? | view |
| `clash` | Find clashes between sets (model name, IFC class, or 'all'); hard clashes deeper than tolerance, soft within clearance *(needs viewer)* | `a`: string\|string[]?; `b`: string\|string[]?; `tolerance`: m (0.01); `clearance`: m (0); `ignore_same_class`: boolean?<br>e.g. `{"a":"all","tolerance":0.01}` | read |
| `issue` | Create an issue (from a clash, a viewpoint or elements), or update one (id + status/comment) *(needs viewer)* | `title`: string; `clash_index`: number?; `elements`: GlobalId[]?; `viewpoint`: guid?; `priority`: string?; `assigned`: string?; `id`: guid? (update); `status`: string?; `comment`: string?<br>e.g. `{"title":"Duct clashes with beam","clash_index":0}` | write |
| `viewpoint` | Save the current camera, selection and a snapshot as a BCF viewpoint *(needs viewer)* | — | write |
| `bcf_export` | All issues as a BCF 2.1 .bcfzip (base64) *(needs viewer)* | — | read |
| `bcf_import` | Import issues from a BCF 2.1 .bcfzip (base64) *(needs viewer)* | `base64`: string | view |
| `bcf_merge` | Merge parsed BCF topics into the project (the write half of bcf_import) *(needs viewer)* | `topics`: array | write |

## view

| Command | What it does | Args | Kind |
|---|---|---|---|
| `export_gltf` | Export the 3D view as binary glTF (GLB, base64) *(needs viewer)* | — | read |
| `layer_visibility` | Show or hide model layers (C-ROAD, P-SEWER, A-INFILL, …) in the 3D view *(needs viewer)* | `layers`: {name: boolean}<br>e.g. `{"layers":{"A-INFILL":false}}` | view |
| `select` | Select an element by express ID, GlobalId or authored id *(needs viewer)* | `id`: string\|number | view |
| `isolate` | Highlight and frame elements, ghost the rest *(needs viewer)* | `ids`: array | view |
| `section` | Horizontal section height 0..1 (1 = off) *(needs viewer)* | `height`: 0..1 | view |
| `camera` | Fit the view (to elements, or all) *(needs viewer)* | `fit`: ids? | view |
| `render` | PNG still; WebGL default, optional experimental WebGPU/path tracing *(needs viewer)* | `width`: number?; `height`: number?; `mode`: coordination\|realtime\|webgpu\|quality?; `samples`: number?; `transparent`: boolean?; `details`: boolean? | view |
| `sheet_overlay` | Place a sheet's views in the 3D model at their cut planes (plans red, sections blue, elevations green) with opacity; off removes it *(needs viewer)* | `sheet`: id?; `viewport`: string?; `opacity`: number?; `off`: boolean?<br>e.g. `{"sheet":"D2","opacity":0.8}` | view |
| `walkthrough` | First-person walk: WASD/arrows to move, drag to look, Q/E up/down, Esc to leave; stops at walls *(needs viewer)* | `on`: boolean; `eye_height`: m?; `speed`: m/s? | view |

## cost

| Command | What it does | Args | Kind |
|---|---|---|---|
| `check_handover` | Run the handover data check on the open IFC, or on the authored model if no IFC is open | — | read |
| `export_issues` | Handover issues as CSV *(needs viewer)* | — | read |
| `export_report` | Handover report as JSON (HTML from the UI) *(needs viewer)* | — | read |
| `quantity` | Counts, areas, volumes, lengths per class *(needs viewer)* | — | read |
| `cost` | Set unit rates on quantities (sample:true loads labelled sample INR rates); first matching rate prices each element | `rates`: [{code, description, match:{ifc_class,type,name,storey}, basis: count\|NetVolume\|NetSideArea\|NetArea\|NetFloorArea\|Area\|Length, unit, rate, factor?}]?; `currency`: ISO?; `mode`: replace\|add?; `sample`: boolean?; `remove`: code[]?<br>e.g. `{"sample":true}` | write |
| `estimate` | Cost estimate: lines (qty × rate), total, unpriced classes; format csv for a spreadsheet | `format`: json\|csv? | read |
| `asset` | Register elements as operational assets (tag, manufacturer, model, serial, installed, warranty, maintenance interval) | `element`: id\|GlobalId?; `elements`: []?; `rule`: {ifc_class,type}?; `tag`: string?; `tag_prefix`: string?; `manufacturer`: string?; `model_number`: string?; `serial`: string?; `installed`: date?; `warranty_years`: number?; `maintenance_days`: number?; `space`: room id\|GlobalId\|unique name?; `system`: system name?; `delete`: boolean?<br>e.g. `{"rule":{"ifc_class":"IfcDoor"},"tag_prefix":"DR-","warranty_years":2,"maintenance_days":180}` | write |
| `cobie` | COBie 2.4 handover workbook (.xlsx as base64, or format json): Contact, Facility, Floor, Space, Type, Component, Job… | `format`: xlsx\|json?; `created_by`: email? | read |

## site

| Command | What it does | Args | Kind |
|---|---|---|---|
| `survey_import` | Import survey data as terrain: CSV/XYZ points (E,N,Z), DXF (spot levels, 3D polylines, contours with elevation, 3DFACE), LandXML (TIN or CgPoints), LAS point cloud (ground class), PLY. Map coordinates follow the georeference, or set the site origin | `format`: csv\|xyz\|dxf\|landxml\|las\|ply; `data`: text?; `base64`: binary (LAS/PLY)?; `name`: string?; `merge`: boolean?; `coords`: map\|local?<br>e.g. `{"format":"csv","data":"Easting,Northing,Level\n482150,2047320,512.4\n…"}` | write |
| `site_pin` | Pin the site from a map location (lat/lon, e.g. a Google Maps pin); suggests the UTM CRS | `lat`: deg; `lon`: deg; `label`: string?<br>e.g. `{"lat":18.5204,"lon":73.8567}` | write |
| `site_grade` | Grade a building platform: pad around the footprint (or pad:[[x,y]] mm) at FFL minus plinth, cut/fill batters (H:V) daylighting into the survey; returns cut, fill and net volumes | `pad`: [[x,y],...] mm?; `margin`: mm?; `ffl`: m?; `plinth`: mm?; `cut_slope`: H:V?; `fill_slope`: H:V?<br>e.g. `{"margin":2000,"cut_slope":1,"fill_slope":2}` | write |
| `site_report` | Survey and earthworks summary: sources, extent, levels, contour interval, FFL, cut/fill | —<br>e.g. `{}` | read |
| `site_clear` | Remove the survey and grading | —<br>e.g. `{}` | write |
| `field_setup` | Site workflow settings: the contract form (fidic2017 or nec4) for clause references and the project code used in record numbers | `contract`: fidic2017\|nec4\|''?; `project`: string?<br>e.g. `{"contract":"fidic2017","project":"PRJ"}` | write |
| `field_record` | Raise or edit a site record: RFI, submittal, inspection request (ITP hold/witness point), NCR or permit to work, linked to elements, an activity, a zone and level, with due date, priority and impacts; numbered PRJ-RFI-0001 | `type`: rfi\|submittal\|inspection\|ncr\|permit; `id`: string? (edit); `title`: string; `description`: string?; `elements`: id[]?; `activity`: id?; `zone`: string?; `level`: string?; `discipline`: string?; `assigned_to`: string?; `due`: date?; `priority`: low\|normal\|high\|urgent?; `spec_ref`: string?; `drawing_refs`: string[]?; `cost_impact`: number?; `time_impact_days`: number?; `permit_type`: hot_work\|work_at_height\|confined_space\|excavation\|electrical_isolation\|lifting?; `valid_from`: datetime?; `valid_to`: datetime?; `checklist`: {item: true}?; `itp_point`: hold\|witness\|review\|surveillance?; `severity`: minor\|major?; `by`: string?<br>e.g. `{"type":"rfi","title":"Slab edge detail at grid C","description":"Confirm the edge thickening at grid C/4.","elements":["F1"],"assigned_to":"Structural engineer","by":"Site engineer"}` | write |
| `field_transition` | Move a site record through its workflow (RFI draft-open-answered-closed; submittal codes A-D with resubmission; inspection pass/fail; NCR root cause, action, verification; permit request-approve-active-close). Checks the data each step needs; approving, answering, reviewing and verifying need someone other than the raiser; permits check prerequisites and zone conflicts | `id`: string; `to`: string; `by`: string?; `response`: string?; `change`: boolean?; `code`: A\|B\|C\|D?; `result`: pass\|fail?; `root_cause`: string?; `corrective_action`: string?; `note`: string?<br>e.g. `{"id":"PRJ-RFI-0001","to":"answered","response":"Thicken to 450 mm, see SK-012.","by":"Structural engineer"}` | write |
| `field_draft` | Draft a site record from model data: an RFI from a clash, an NCR from a scan deviation or a failed inspection, or a query on elements; the text is composed from the elements, for a person to review and issue | `from`: {kind: clash\|deviation\|inspection\|elements, clash?, element?, deviation_mm?, tolerance_mm?, id?, elements?, question?, type?}; `assigned_to`: string?; `activity`: id?; `by`: string?<br>e.g. `{"from":{"kind":"clash","clash":{"a":"C1","b":"D1","volume_m3":0.02}}}` | write |
| `field_register` | Site register with ageing and overdue flags, filtered by type, status, element or activity, with KPIs (open, overdue, average days to close); JSON or XLSX | `type`: string?; `status`: string?; `overdue`: boolean?; `element`: id?; `activity`: id?; `as_of`: date?; `format`: json\|xlsx?<br>e.g. `{"overdue":true}` | read |
| `offline` | Make the app available offline on this device (download every file, ask the browser to keep it) or report status (online, storage used, kept or not) *(needs viewer)* | `action`: download\|status?<br>e.g. `{"action":"status"}` | view |
| `photo` | Photos on site records: attach (base64 JPEG/PNG with time, GPS, a pin on a sheet or in the model), list, get. Metadata is saved with the project; image bytes stay on the device, keyed by hash | `action`: attach\|list\|get?; `record`: string?; `data`: base64?; `caption`: string?; `gps`: {lat, lon, acc_m}?; `pin`: {sheet, xy}\|{model}?; `id`: string?; `by`: string?<br>e.g. `{"action":"attach","record":"PRJ-NCR-0001","data":"/9j/…","caption":"Bed joints over 15 mm"}` | write |
| `qr` | QR deep links: generate one for a room, element, site record or sheet (SVG plus a URL the phone's camera opens in BIMja); resolve a code to what it points at, its open records and the sheets that show it, and warn when a printed sheet QR is superseded | `action`: generate\|resolve?; `target`: {room\|element\|record\|sheet: id}?; `code`: string?; `base_url`: url?<br>e.g. `{"action":"generate","target":{"room":"R12"}}` | write |
| `field_get` | One site record in full: history, responses, contract references, and for permits the prerequisites and zone conflicts | `id`: string<br>e.g. `{"id":"PRJ-RFI-0001"}` | read |
| `contract_refs` | Contract clauses an event usually engages under FIDIC Red Book 2017 or NEC4 ECC (rfi, rfi_late, rfi_change, submittal, inspection, ncr, permit, delay); reference only | `contract`: fidic2017\|nec4?; `event`: string<br>e.g. `{"contract":"nec4","event":"rfi_late"}` | read |
| `permit_check` | Live permits to work by zone and time, and any that must not run together (hot work with confined space or electrical isolation, lifting with work at height or excavation) | `zone`: string?; `at`: datetime?<br>e.g. `{"zone":"L1-East"}` | read |

## geo

| Command | What it does | Args | Kind |
|---|---|---|---|
| `geolocate` | Put the project on the earth from a map pin (Google Maps lat, lon): UTM CRS, IfcMapConversion with grid convergence, true north, time zone, site pin | `lat`: deg; `lon`: deg; `height_m`: m above sea level?; `orient_deg`: building turned anticlockwise from true north?; `timezone`: hours from UTC (standard time)?; `epsg`: EPSG:326xx\|327xx?; `label`: string?<br>e.g. `{"lat":27.175,"lon":78.0421,"height_m":170,"timezone":5.5,"label":"Taj Mahal"}` | write |
| `location` | Where the project is: lat/lon, CRS, anchor, time zone, Google Maps link | — | read |
| `map_context` | Show map context around the located project: OpenStreetMap ground imagery and neighbouring buildings (context only, never exported) *(needs viewer)* | `imagery`: boolean?; `buildings`: boolean?; `radius_m`: m?<br>e.g. `{"imagery":true,"buildings":true,"radius_m":500}` | view |
| `city_plan` | Turn OpenStreetMap data (XML or JSON) around the located project into layered BIMja commands: roads, kerbs, footways, water, landscape, buildings, trees, furniture, indicative utilities (water, sewer, storm, ducts, lighting) and infill. Run the returned layers with script | `osm`: OSM XML or JSON text; `radius_m`: m?; `exclude`: [x0,y0,x1,y1] m?; `infill`: boolean?; `services`: boolean?; `furniture`: boolean?<br>e.g. `{"osm":"<osm>…</osm>","radius_m":800}` | read |
| `crs` | Set the project CRS by EPSG code (proj4 definition optional for codes not built in) *(needs viewer)* | `epsg`: EPSG:xxxx; `proj4`: string?<br>e.g. `{"epsg":"EPSG:32643"}` | write |
| `anchor` | Place the local origin on the map (IfcMapConversion): easting/northing or lat/lon, height, rotation to grid north *(needs viewer)* | `easting`: number?; `northing`: number?; `lat`: number?; `lon`: number?; `height`: m?; `rotation_deg`: number?; `scale`: number?<br>e.g. `{"lat":18.5204,"lon":73.8567,"height":560,"rotation_deg":0}` | write |
| `basemap` | Basemap tiles from a URL you supply (https://…/{z}/{x}/{y}.png) *(needs viewer)* | `url`: string; `attribution`: string? | write |
| `overlay` | Overlay GeoJSON features from a URL or inline (ArcGIS REST: add f=geojson) *(needs viewer)* | `url`: string?; `geojson`: object? | view |
| `sensor` | Add or edit a twin sensor (temperature, humidity, co2, occupancy, energy) with thresholds *(needs viewer)* | `id`: string?; `name`: string?; `kind`: string; `min`: number?; `max`: number?; `element`: GlobalId\|id?<br>e.g. `{"kind":"temperature","name":"Living temp","max":26}` | write |
| `history` | Twin readings kept in this browser (IndexedDB) across reloads: newest N, per sensor, or clear *(needs viewer)* | `sensor`: string?; `last`: number?; `clear`: boolean? | view |
| `bind` | Bind a sensor to an element (GlobalId or authored id) *(needs viewer)* | `sensor`: string; `element`: string | write |
| `feed` | Start the twin feed: simulated (seeded), a WebSocket JSON feed, MQTT over WebSocket (topic bimja/#: JSON {sensor,value} or a number on bimja/<sensor>), or off *(needs viewer)* | `mode`: simulated\|ws\|mqtt\|off; `url`: ws(s)://?; `topic`: string? (mqtt); `username`: string? (mqtt); `password`: string? (mqtt, never logged); `interval_ms`: number?; `seed`: number?<br>e.g. `{"mode":"simulated"}` | view |

## twin

| Command | What it does | Args | Kind |
|---|---|---|---|
| `sun` | The sun at the project's real location for a date and local standard time: azimuth, elevation, direction in project axes, clear-sky DNI, sunrise/sunset | `date`: YYYY-MM-DD?; `time`: HH:MM?; `timezone`: hours?<br>e.g. `{"date":"2026-12-21","time":"09:00"}` | read |
| `solar_study` | Simulate a day of sun on the model at its real location: shadows from its own geometry, sun hours and kWh/m² per facade and element, ground in shadow | `date`: YYYY-MM-DD?; `from`: HH:MM?; `to`: HH:MM?; `step_min`: 5-240?; `res`: 128-1024?; `cloud_cover`: [24 hourly %] from the live forecast?; `full`: boolean?<br>e.g. `{"date":"2026-12-21","step_min":30}` | read |
| `live_data` | Live data at the located site, polled from public keyless sources: weather and wind (Open-Meteo), air quality (Open-Meteo CAMS), earthquakes (USGS); returns the latest readings *(needs viewer)* | `weather`: boolean?; `air`: boolean?; `quakes`: boolean?<br>e.g. `{"weather":true,"air":true,"quakes":true}` | view |

## brief

| Command | What it does | Args | Kind |
|---|---|---|---|
| `project_brief` | Set the project brief: name, client, project type (building, data_centre, excavation, airport, process_plant, institute, infrastructure, heritage), LOD target | `name`: string?; `client`: string?; `type`: string?; `description`: string?; `lod_target`: 100\|200\|300\|350\|400\|500?<br>e.g. `{"name":"Hyderabad DC1","client":"Example Co","type":"data_centre","lod_target":350}` | write |
| `delivery_review` | Review delivery evidence and automatically dispatch every finding to its discipline agent | `scope`: string; `manifest`: object | write |
| `blocker_dispatch` | Start a role investigation for a project blocker and inspect its model references | `scope`: string; `key`: string; `role`: role id; `message`: string; `action`: string; `assets`: [element id]? | write |
| `blocker_tasks` | Read project investigations and their evidence history | `scope`: string?; `role`: role id? | read |
| `blocker_progress` | Record the agent investigation, source evidence and next action | `id`: string; `evidence`: string; `result`: string; `next`: string | write |
| `blocker_verify` | Record an independent check against evidence for a completed task | `id`: string; `evidence`: string; `check`: string | write |
| `team_assemble` | Assemble the agent team from the project type: one lead per delivery stage (Planner, Surveyor, Architect, Coordinator, Draftsman, Estimator, Asset Manager), the Architect's design team, and the specialists the type needs; add or remove roles | `type`: string?; `add`: [role id]?; `remove`: [role id]?<br>e.g. `{"type":"data_centre","add":["acoustic_consultant"]}` | write |
| `team` | The team: members, their stage, discipline, colour and actor id; with library: all roles, stages and project types | `library`: boolean? | read |
| `responsibility_matrix` | Responsibility matrix (RACI) for the deliverables, from the assembled team | — | read |
| `delivery_status` | Where the delivery stands: each stage not started, in progress or done | — | read |

## handover

| Command | What it does | Args | Kind |
|---|---|---|---|
| `handover_mark` | Record that the asset information has been handed over | `date`: YYYY-MM-DD?; `note`: string?<br>e.g. `{"note":"COBie and O&M issued"}` | write |

## docs

| Command | What it does | Args | Kind |
|---|---|---|---|
| `drawing_setup` | Drawing standard and ISO 19650 fields: standard iso19650-uk \| us-ncs \| is-nbc, project_code, originator, volume, role, project_name, client, address, author/checker/approver, paper (blank = automatic) | `standard`: string?; `project_code`: string?; `originator`: string?; `project_name`: string?; `client`: string?; `paper`: A3\|A2\|A1\|A0\|ARCH D\|ANSI D?; `notes`: {GA\|E\|M\|R: [note...]}? project notes on drafted plans; `sld`: {title, sources, mv, tx, msb, gen, ups, ob, busway, load, note}? typical power block drawn on electrical plans<br>e.g. `{"standard":"iso19650-uk","project_code":"TAJ","originator":"BJA","client":"Demo client"}` | write |
| `sheets_auto` | Create the standard sheet set from the model: register, plans (per level or the model's plan cuts), elevations, sections, schedules | `keep`: boolean?<br>e.g. `{}` | write |
| `sheet` | Add, edit or delete a sheet: {kind: ga\|elec\|mech\|roof\|fire_plan (drafted plans at 1:100)\|block_sld (with block)\|hall_section (with cut {axis,at,look,depth,from,to,name})\|site_plan\|site\|site_section\|plan\|elevations\|sections\|isometric\|schedule\|register\|service\|coordinated\|piping_iso\|spool\|bwic\|plant\|containment\|sld\|whitespace\|equipment\|fire, discipline?, medium?, system?, page?, zone?, level?, cut_z? (mm, plan cut height), scale?, paper?, title?} | `id`: string?; `kind`: string?; `level`: id?; `cut_z`: mm?; `scale`: number?; `paper`: string?; `title`: string?; `delete`: boolean?<br>e.g. `{"kind":"plan","level":"L1","cut_z":1200,"title":"Ground floor plan"}` | write |
| `drawing_pack` | Add a project-type drawing pack (reusable building blocks): independent and coordinated service drawings, piping isometrics, spools, builder's work, plant rooms, containment, single-line diagrams and schematics, whitespace, equipment schedule, fire strategy. pack: building\|data_centre\|process_plant\|airport\|institute\|infrastructure\|excavation\|heritage | `pack`: string; `replace`: boolean?<br>e.g. `{"pack":"data_centre"}` | write |
| `bwic` | Builder's work in connection: every service penetration through a wall or slab, with host, service, opening size and fire rating | —<br>e.g. `{}` | read |
| `spools` | Cut pipe runs into fabrication spools (max length, shop and field welds) with a bill of materials | `max_mm`: mm?; `system`: string?<br>e.g. `{}` | read |
| `drawing` | Render one sheet as SVG (preview), PDF (base64) or DXF (text) | `sheet`: id; `format`: svg\|pdf\|dxf<br>e.g. `{"sheet":"D2","format":"svg"}` | read |
| `publish` | Issue sheets with an ISO 19650 status (S0–S4, A1–A5, B1, CR): bumps revisions (P01… / C01…), updates the register, returns a zip of the PDF set, one PDF and DXF per container, and the XLSX register + schedules | `status`: S0\|S1\|S2\|S3\|S4\|A1…\|B1\|CR; `sheets`: id[]?; `date`: YYYY-MM-DD; `note`: string?; `formats`: pdf\|dxf\|xlsx[]?<br>e.g. `{"status":"S2","date":"2026-11-21"}` | write |
| `register` | The drawing register: sheets, container names and every issue (status, revision, date) | —<br>e.g. `{}` | read |
| `sheet_transform` | Sheet-to-model anchors for a sheet: for every viewport its projection, scale, view plane, view depth, paper box and the 4x4 sheet-to-model matrix (paper mm to model mm), with a round-trip check | `sheet`: id<br>e.g. `{"sheet":"D2"}` | read |
| `sheet_locate` | Every sheet and viewport that shows a model point or element, and where it falls on the paper (mm): for issue pins shared between sheets and the model | `point`: [x,y,z]?; `element`: id?<br>e.g. `{"element":"W1"}` | read |
| `sheet_segments` | A sheet's linework inside each anchored viewport, lifted into model coordinates (what the 3D overlay draws) | `sheet`: id; `viewport`: string?; `limit`: number?<br>e.g. `{"sheet":"D2"}` | read |
| `sheet_import` | Import drawings from other tools: per PDF page its size, sheet size (A0-A4, ANSI, ARCH), stated scale and text (read from the PDF with pdf.js by the app or an agent), ready to align | `name`: string; `pages`: [{page, size_mm, texts?, number?, title?, revision?, scale?}]<br>e.g. `{"name":"A-101.pdf","pages":[{"page":1,"size_mm":[841,594]}]}` | write |
| `sheet_align` | Align an imported plan to the model: mode grids matches the drawing's grid bubbles to the model grids (scale, position, rejected stray text); mode points fits picked paper/model point pairs (least squares, residual in mm); sits at the level's cut plane | `sheet`: string; `mode`: grids\|points?; `picks`: [{paper:[x,y], model:[x,y]}]?; `level`: id?; `cut`: mm?; `z`: mm?; `use_stated_scale`: boolean?<br>e.g. `{"sheet":"A-101","mode":"grids","level":"L1"}` | write |
| `sheets_import` | Store sheet-to-model anchors for external sheets (from the Revit bridge or another tool): per viewport a 4x4 sheet-to-model matrix in mm, paper box, cut plane and view depth; then sheet_locate and sheet_overlay work on them | `source`: string?; `model`: string?; `sheets`: [{number, name, revision, size_mm, viewports:[{view, view_type, box_mm, anchored, regions:[{sheet_to_model}], cut_plane_mm, depth_bottom_mm}]}]<br>e.g. `{"source":"revit","sheets":[{"number":"A-101","viewports":[]}]}` | write |

## time

| Command | What it does | Args | Kind |
|---|---|---|---|
| `activity` | Add or edit a schedule activity (dates YYYY-MM-DD; type construct\|demolish\|temporary; after = finish-to-start predecessor) | `id`: string?; `name`: string; `start`: date; `finish`: date?; `duration_days`: number?; `type`: string?; `after`: id\|id[]?; `link_type`: FS\|SS\|FF\|SF?; `lag_hours`: number?; `constraint_type`: SNET\|FNET\|MSO\|MFO\|SNLT\|FNLT\|none?; `constraint_date`: date?; `delete`: boolean?<br>e.g. `{"name":"Ground floor walls","start":"2026-02-02","duration_days":15}` | write |
| `link` | Link elements to an activity by id/GlobalId or by rule {kind, level, ifc_class, storey} | `activity`: id; `elements`: string[]?; `rule`: object?; `mode`: add\|replace\|remove?<br>e.g. `{"activity":"A01","rule":{"kind":"wall","level":"L1"}}` | write |
| `schedule_import` | Import a Primavera P6 XML or MS Project XML (MSPDI) schedule | `xml`: string; `format`: p6\|mspdi\|auto?; `merge`: boolean?<br>e.g. `{"format":"auto","xml":"<APIBusinessObjects>…"}` | write |
| `auto_sequence` | Build a construction sequence from the authored model: per level slab → walls → openings → fit-out, then roof; free-form solids by site works and rise (structure, then envelope); a finish date scales the programme to fit | `start`: date?; `finish`: date?; `keep`: boolean?<br>e.g. `{"start":"2026-01-05"}` | write |
| `timeline` | Show the model at a date: built, active (orange), hidden, existing, removed; returns counts and a state hash | `date`: date?<br>e.g. `{"date":"2026-02-15"}` | view |
| `animate` | Step through the schedule (from, to, step_days) and return each frame's state hash; play:true animates the view | `from`: date?; `to`: date?; `step_days`: number?; `play`: boolean?<br>e.g. `{"step_days":7}` | view |

## analytics

| Command | What it does | Args | Kind |
|---|---|---|---|
| `analytics_schema` | The analytics star schema: dimension and fact tables (levels, zones, elements, WBS, activities with baseline and progress, period snapshots, site records and their status history, cost lines, valuations) with keys, columns and row counts | —<br>e.g. `{}` | read |
| `analytics_export` | Export the star schema for Power BI and other BI tools as CSV files in a zip with a README of keys and relationships; mode delta gives only rows inserted, updated or deleted since the last export (op column, tombstones); every export is logged | `mode`: full\|delta?<br>e.g. `{"mode":"full"}` | write |
| `analytics_log` | Audit log of analytics exports: when, who, mode, row counts and checksum | —<br>e.g. `{}` | read |

## code

| Command | What it does | Args | Kind |
|---|---|---|---|
| `code_check` | Check the model against building code rules that can be measured from it (Dubai Building Code 2021: room areas and least dimensions, clear heights, corridor widths, entry/exit and toilet door widths, stairs, guards, ramps), each with clause, required and found values; pass, fail or cannot check; JSON or XLSX | `code`: dbc-2021?; `corridor_width_m`: number?; `slab_mm`: number?; `uses`: {roomId: use}?; `format`: json\|xlsx?<br>e.g. `{"code":"dbc-2021"}` | read |
| `code_raise` | Raise an RFI to the design team for each code check failure (one per element and rule, linked to the element, skipping ones already raised) | `code`: dbc-2021?; `by`: string?; `corridor_width_m`: number?; `slab_mm`: number?; `uses`: {roomId: use}?<br>e.g. `{"code":"dbc-2021","by":"BIM coordinator"}` | write |

## revit

| Command | What it does | Args | Kind |
|---|---|---|---|
| `revit_sheets` | Ask the BIMja Bridge in Revit for every sheet's viewport transforms (GetModelToProjectionTransforms composed with GetProjectionToSheetTransform, plus each plan's cut plane), so Revit sheets anchor to the model; the reply arrives as a sheets_import proposal | `sheets`: string[]? (sheet numbers)<br>e.g. `{"sheets":["A-101","A-201"]}` | write |
| `revit_sync` | Send the BIMja model (or some elements, or one discipline) to Revit: levels, grids, families, walls, floors, roofs, doors, windows, rooms, family instances, freeform solids, system links and sheets, each keeping its BIMja id so the next sync updates instead of duplicating | `ids`: [id]?; `discipline`: A\|S\|M\|E\|P\|C\|L\|F?<br>e.g. `{"discipline":"A"}` | write |
| `revit_create` | Create any Revit element: a category (BuiltInCategory, e.g. OST_DuctCurves) and placement (system_wall, point, line, wall_hosted, face_hosted, mep_curve, direct_shape…), or from: a BIMja element id. Validated against the Revit combination catalogue | `category`: OST_*?; `placement`: string?; `from`: BIMja id?; `bimja_id`: string?; `name`: string?; `type`: string?; `family`: string?; `level`: id?; `host`: id?; `at`: [x,y,z] mm?; `start`: [x,y,z]?; `end`: [x,y,z]?; `boundary`: [[x,y],...]?; `height`: mm?; `rotation_deg`: deg?; `system_type`: string?; `size`: {width,height}\|{diameter}?; `params`: object?<br>e.g. `{"category":"OST_Walls","placement":"system_wall","level":"L1","start":[0,0],"end":[6000,0],"type":"Exterior 230"}` | write |
| `revit_modify` | Change Revit elements made by BIMja: modify (type, level, start/end, at), delete, copy, move, rotate, mirror, array, join, cut, host | `target`: id?; `targets`: [id]?; `operation`: modify\|delete\|copy\|move\|rotate\|mirror\|array\|join\|cut\|host; `by`: [dx,dy,dz] mm?; `angle_deg`: deg?; `axis_at`: [x,y,z]?; `plane`: {origin, normal}?; `count`: number?; `with`: id?; `type`: string?; `level`: id?; `host`: id?<br>e.g. `{"target":"W1","operation":"move","by":[0,500,0]}` | write |
| `revit_param` | Set any Revit parameter: instance, type or builtin (on targets), global (document), shared or project (bound to categories) | `scope`: instance\|type\|builtin\|global\|shared\|project; `name`: string; `value`: number\|text\|boolean; `target`: id?; `targets`: [id]?; `categories`: [OST_*]? (shared, project); `binding`: instance\|type?; `spec`: text\|length\|number\|integer\|yesno\|area\|volume\|angle\|material\|url?; `group`: string?; `guid`: GUID? (shared); `formula`: string? (global)<br>e.g. `{"scope":"shared","name":"Asset Tag","spec":"text","categories":["OST_MechanicalEquipment"],"binding":"instance"}` | write |
| `revit_family` | Work with loadable families in Revit: load an .rfa, duplicate a type, set type parameters, place an instance (point, wall- or face-hosted) | `action`: load\|duplicate_type\|set_type\|place; `family`: string; `type`: string?; `new_type`: string?; `values`: object?; `path`: string? (.rfa on the Revit PC); `category`: OST_*?; `placement`: string?; `at`: [x,y,z]?; `level`: id?; `host`: id?; `rotation_deg`: deg?; `params`: object?<br>e.g. `{"action":"duplicate_type","family":"M_Single-Flush","type":"0915 x 2134mm","new_type":"1000 x 2100","values":{"Width":1000,"Height":2100}}` | write |
| `revit_family_build` | Build a native Revit family from a BIMja family: template by category, parameters (type and instance), types, extrusions, blends, revolutions, sweeps and voids; a single box flexes with Width/Depth/Height; free-form parts come as solids that do not flex | `family`: BIMja family name; `category`: OST_*?; `template`: string? (.rft file name); `types`: {type name: {param: value}}?; `flex`: boolean?; `connectors`: [{domain, at, dir?, size?, system?}]?<br>e.g. `{"family":"Bollard 900","types":{"Bollard 900":{},"Bollard 1200":{"Height":1200}}}` | write |
| `revit_view` | Create Revit views: floor, ceiling, structural and area plans, sections, elevations, 3D, drafting, legends and schedules; scale, detail level, template, filters, hidden categories | `kind`: floor_plan\|ceiling_plan\|structural_plan\|area_plan\|section\|elevation\|3d\|drafting\|legend\|schedule; `name`: string; `level`: id?; `box`: {min,max}?; `direction`: [x,y,z]?; `at`: [x,y,z]?; `schedule`: {category, fields, sort?, filter?}?; `scale`: number?; `detail_level`: coarse\|medium\|fine?; `template`: string?; `filters`: [{name, categories, parameter, equals, color?, hide?}]?; `hide_categories`: [OST_*]?<br>e.g. `{"kind":"floor_plan","name":"L1 - GA","level":"L1","scale":100}` | write |
| `revit_sheet` | Create a Revit sheet with a titleblock, place views and schedules (positions in mm on the sheet), add a revision | `number`: string; `name`: string; `titleblock`: string?; `views`: [{view, at:[x,y]}]?; `schedules`: [{view, at}]?; `revision`: {description, date}?; `params`: object?<br>e.g. `{"number":"A-1001","name":"Ground floor plan","views":[{"view":"view:L1 - GA","at":[420,297]}]}` | write |
| `revit_system` | Route a duct, pipe, cable tray or conduit run through points, with elbows at the turns, a system type and size, optionally connected to equipment | `kind`: duct\|pipe\|cable_tray\|conduit; `points`: [[x,y,z],...] mm; `level`: id; `system_type`: string? (duct, pipe); `type`: string?; `size`: {width,height}\|{diameter}?; `fittings`: boolean?; `from`: id?; `to`: id?<br>e.g. `{"kind":"duct","level":"L1","system_type":"Supply Air","size":{"width":600,"height":400},"points":[[0,0,2800],[6000,0,2800],[6000,4000,2800]]}` | write |
| `revit_query` | Search the Revit model as the bridge last reported it: by category, BIMja id, name, level or a parameter value (read-only, no approval) | `category`: OST_*?; `bimja_id`: string?; `name`: string?; `level`: string?; `param`: {name, equals}?; `only_bimja`: boolean?; `limit`: number?<br>e.g. `{"category":"OST_Walls"}` | read |
| `revit_call` | Run another Revit operation by name from the catalogue (regenerate, purge_unused, set_phase, set_workset, create_workset, set_project_info, set_survey_point, link_model, load_shared_parameters, export_ifc, save, and what the add-in's scan adds) | `name`: string; `args`: object?<br>e.g. `{"name":"set_project_info","args":{"name":"Project Number","value":"SHD-120"}}` | write |
| `revit_api` | Run any Revit API operation that changes the model (scanned from Revit 2025–2027: about 30,000 methods, constructors and properties) as steps in one transaction: static calls (Wall.Create), calls on doc, doc.Create, doc.FamilyCreate or an element, constructors, property get/set; typed arguments ({mm}, {deg}, {xyz}, {line}, {loop}, {loops}, {id}, {ids}, {level}, {type}, {category}, {param}, {enum}, {forge}, {ref}); results can be tagged with BIMja ids. Files, documents, the UI, transactions and events are blocked | `steps`: [{call\|get\|set\|new, on?, args?, value?, as?, tag?}]; `scope`: {stairs: {base, top}}? (stairs edit scope; steps see $stairs); `tag`: string? (with scope: the stairs id); `label`: string?<br>e.g. `{"steps":[{"call":"Architecture.Railing.Create","args":["$doc",{"loop":[[0,0],[6000,0],[6000,4000]]},{"type":{"class":"Architecture.RailingType","name":"1100mm"}},{"level":"L1"}],"tag":"RAIL-01"}]}` | write |
| `revit_api_search` | Search the Revit API catalogue (types, methods, constructors, properties, enum values, with versions): e.g. query "Railing Create", creates:true for methods that return elements | `query`: string; `type`: string?; `kind`: static\|method\|ctor\|prop\|value?; `creates`: boolean?; `limit`: number?<br>e.g. `{"query":"Toposolid Create"}` | read |
| `revit_bridge` | Bridge status (connected, Revit version, document, queued, sent and applied operations, failures) and the Revit catalogue: categories, valid combinations (category × placement × scope × operation) and API routes | `categories`: boolean?; `combinations`: boolean\|OST_*?; `routes`: boolean?; `outbox`: boolean?<br>e.g. `{"combinations":"OST_DuctCurves"}` | read |
| `revit_change` | Edits made by hand in Revit, sent back by the bridge; they arrive as a proposal a person applies (walls and family instances moved, deletions, room names, marks) | `changes`: [{bimja_id, kind: modified\|deleted, start?, end?, at_point?, name?, mark?, unique_id?, at? (time)}] | write |
| `revit_pointcloud` | Point clouds in Revit (Autodesk RCP/RCS, which only Autodesk software reads): link one, or sample its points (box, spacing, max points) back to BIMja for scan to BIM | `action`: link\|sample; `path`: string? (link: .rcp/.rcs on the Revit PC); `bimja_id`: string?; `target`: string? (sample: point cloud id or name); `max_points`: number?; `spacing`: mm?; `box`: {min:[x,y,z], max:[x,y,z]}?; `name`: string?; `apply_transform`: boolean?<br>e.g. `{"action":"link","path":"D:/Scans/Site.rcp"}` | write |

## qs

| Command | What it does | Args | Kind |
|---|---|---|---|
| `boq` | Bill of quantities in the RICS NRM2 work-section breakdown, measured from the model (m³ concrete, m² masonry and finishes, nr doors and windows, m pipes, t steel) and priced at the 5D rates; JSON or XLSX with a summary and one sheet per work section | `format`: json\|xlsx?<br>e.g. `{"format":"xlsx"}` | read |
| `valuation` | Interim valuation: work done per BOQ item from schedule progress (or item overrides), agreed variations from RFIs that changed the Scope, materials on site, retention with an optional limit, less previous certificates; stored as the next certificate | `date`: date?; `retention_percent`: number?; `retention_limit_percent`: number?; `materials_on_site`: number?; `overrides`: {itemRef: percent}?; `include_variations`: boolean?<br>e.g. `{"date":"2026-03-31","retention_percent":5}` | write |
| `valuations` | Valuations issued so far with the certified total, or one valuation in full (XLSX with measured work) | `number`: number?; `format`: json\|xlsx?<br>e.g. `{}` | read |

## controls

| Command | What it does | Args | Kind |
|---|---|---|---|
| `calendar` | Create or change a working calendar: preset (24x7, 5x8, 6x8, 6x10) or work days and hours with breaks (or per-weekday hours in week, e.g. a Saturday half day), holidays (dates or ranges) and dated exceptions (other hours, or none); uae_midday_break adds the 12:30-15:00 summer break for outdoor work; default makes it the project calendar; delete removes it | `id`: string; `preset`: 24x7\|5x8\|6x8\|6x10?; `name`: string?; `work_days`: [mon..sun]?; `hours`: [[from,to],...]?; `week`: {mon:[[8,12],[13,17]], sat:[[8,13]], ...}?; `holidays`: [date \| {from,to,name}]?; `add_holidays`: [...]?; `exceptions`: [{from,to,hours,work_days,name}]?; `uae_midday_break`: year \| [years]?; `default`: boolean?; `delete`: boolean?<br>e.g. `{"id":"site","preset":"6x10","holidays":[{"from":"2026-03-20","to":"2026-03-22","name":"Eid al-Fitr (confirm dates)"}],"uae_midday_break":2026,"default":true}` | write |
| `calendar_assign` | Put activities on a calendar (by id list, WBS, name text or all), or set the project default; calendar null returns them to the project default | `calendar`: string\|null; `activities`: [id]?; `wbs`: string?; `match`: string?; `all`: boolean?; `default`: boolean?<br>e.g. `{"calendar":"continuous","match":"curing"}` | write |
| `calendars` | List the schedule's calendars (work days, hours per day, holidays, exceptions, activities on each) and presets; with id, from and to, the working hours and days between two dates | `id`: string?; `from`: date?; `to`: date?<br>e.g. `{"id":"site","from":"2026-07-01","to":"2026-08-01"}` | read |
| `schedule_baseline` | Freeze the current schedule (dates and activity budgets) as a named baseline and make it active; EVM planned value, DCMA missed tasks, BEI, CPLI and slip are measured against it | `name`: string?; `replace`: boolean?; `activate`: boolean?<br>e.g. `{"name":"BL1"}` | write |
| `progress` | Set the data date and record progress: percent complete, actual start and finish, actual cost per activity; stores a period point (PV, EV, AC) for the S-curve | `data_date`: date?; `updates`: [{activity, percent?, actual_start?, actual_finish?, actual_cost?}]?<br>e.g. `{"data_date":"2026-03-02","updates":[{"activity":"A01","percent":100,"actual_finish":"2026-02-20","actual_cost":410000},{"activity":"A02","percent":40,"actual_cost":150000}]}` | write |
| `budget` | Cost-load the schedule: each activity's budget from the 5D estimate of its linked elements (from_estimate), or set one activity's budget; reports priced elements that sit in no activity | `from_estimate`: boolean?; `activity`: id?; `amount`: number?; `currency`: string?<br>e.g. `{"from_estimate":true}` | write |
| `cpm` | Critical path with progress: early and late dates, total and free float, critical activities and the driving path to the forecast finish (FS/SS/FF/SF links, lags, constraints; calendar days) | `data_date`: date?<br>e.g. `{"data_date":"2026-03-02"}` | read |
| `schedule_check` | DCMA 14-point schedule assessment: logic, leads, lags, relationship types, hard constraints, high float, negative float, high duration, invalid dates, resources, missed tasks, critical path test, CPLI, BEI; each with count, threshold, pass and the activities involved | `data_date`: date?; `high_days`: number?<br>e.g. `{"data_date":"2026-03-02"}` | read |
| `evm` | Earned value at the data date: BAC, PV, EV, AC, SV, CV, SPI, CPI, EAC, ETC, VAC, TCPI, earned schedule (SPI(t), forecast finish), by WBS, and the S-curve | `data_date`: date?; `by`: wbs\|activity?<br>e.g. `{"data_date":"2026-03-02"}` | read |
| `delay_risk` | Delay risk: Monte Carlo on remaining durations (P50/P80/P90 finish, chance of the baseline finish, criticality index) and an explainable 0-100 risk score per activity with its reasons | `data_date`: date?; `iterations`: number?; `seed`: number?; `min`: number?; `max`: number?<br>e.g. `{"iterations":500}` | read |
| `controls_report` | Project controls dashboard: KPIs, S-curve, driving critical path, DCMA 14-point table, delay risk and EVM by WBS, as JSON, a self-contained HTML page or an XLSX workbook | `format`: json\|html\|xlsx?; `data_date`: date?<br>e.g. `{"format":"html"}` | read |

## im

| Command | What it does | Args | Kind |
|---|---|---|---|
| `im_setup` | Start ISO 19650 information management for the project: information standard (UK National Annex defaults, project and originator codes), starter OIR/PIR/AIR/EIR from the project type (heritage and digital-twin sets optional), task teams from the agent team, milestones | `project_code`: string?; `originator`: string?; `originator_name`: string?; `type`: string?; `heritage`: boolean?; `twin`: boolean?; `starter`: boolean?; `milestones`: [{id, date: YYYY-MM-DD, description?}]?<br>e.g. `{"project_code":"PRJ","originator":"BJA","heritage":true,"milestones":[{"id":"M1","date":"2027-01-31","description":"Stage 2 information exchange"}]}` | write |
| `im_standard` | Edit the project information standard: naming fields and picklists (codes per field, patterns, lengths), delimiter, status codes and their CDE state; re-checks every container name | `field`: project\|originator\|functional\|spatial\|form\|discipline\|number?; `codes`: {CODE: description}?; `replace`: boolean?; `pattern`: regex?; `min`: number?; `max`: number?; `delimiter`: -\|_\|.?; `status`: {CODE: {state, description}}?; `reset`: boolean?; `name`: string?<br>e.g. `{"field":"functional","codes":{"BLA":"Block A","BLB":"Block B"}}` | write |
| `im_requirement` | Add, update or delete an information requirement: OIR, PIR, AIR or EIR, with purpose, owner, parent requirement, milestone, level of information need and acceptance criteria | `kind`: OIR\|PIR\|AIR\|EIR; `text`: string; `id`: string?; `purpose`: string?; `owner`: string?; `parent`: id?; `milestone`: id?; `loin`: id?; `acceptance`: string?; `format`: string?; `disciplines`: [code]?; `delete`: boolean?<br>e.g. `{"kind":"EIR","text":"Federated IFC per discipline at each milestone, georeferenced, classified","milestone":"M1"}` | write |
| `im_milestone` | Add or change an information delivery milestone (id, date, description, stage) | `id`: string; `date`: YYYY-MM-DD; `description`: string?; `stage`: string?<br>e.g. `{"id":"M2","date":"2027-04-30","description":"Stage 3 coordinated design"}` | write |
| `im_team` | Add or change a task team in the delivery team (id, name, discipline code, lead appointed party flag, organisation, capacity) | `id`: string; `name`: string; `discipline`: code?; `lead`: boolean?; `organisation`: string?; `capacity`: string?; `disciplines`: [code]?<br>e.g. `{"id":"ARC","name":"Architecture task team","discipline":"A","lead":true}` | write |
| `im_matrix` | Build the detailed responsibility matrix from the requirements (EIR, AIR) and task teams (ISO 19650-2 5.4.2) | —<br>e.g. `{}` | write |
| `im_tidp` | Add rows to a task team's information delivery plan: container name (checked against the naming standard), title, milestone, due date, LOIN, requirement, target status, hours, predecessors; registers each container in the CDE | `rows`: [{task_team, name, title?, milestone?, due?, loin?, requirement?, status_target?, hours?, predecessors?}]<br>e.g. `{"rows":[{"task_team":"ARC","name":"PRJ-BJA-ZZ-ZZ-M3-A-0001","title":"Architectural model","milestone":"M1","due":"2027-01-20","loin":"LOIN-0001"}]}` | write |
| `im_midp` | The master information delivery plan: every TIDP combined and checked (names, milestones, due dates after milestones, predecessors, model containers without LOIN); format xlsx for the workbook | `format`: json\|xlsx?<br>e.g. `{"format":"xlsx"}` | read |
| `im_naming` | Check container or file names against the information standard; fix: true suggests a compliant name for each failure (nearest picklist codes, padded numbers) | `name`: string?; `names`: [string]?; `fix`: boolean?; `hints`: {field: code}?<br>e.g. `{"names":["gil_bja_zz_zz_m3_a_1"],"fix":true}` | read |
| `im_container` | Register information containers in the CDE (name, title, task team, classification, linked elements) or rename one; new containers start WIP, S0, P01 | `name`: string?; `containers`: [{name, title?, task_team?, classification?, elements?, rename?}]?<br>e.g. `{"containers":[{"name":"PRJ-BJA-ZZ-ZZ-DR-A-0101","title":"Elevations"}]}` | write |
| `im_transition` | Move containers through the CDE: shared (status S1-S7), published (A/B/CR, contractual revision C01…, needs approved_by), archived, or back to WIP with the next P revision; checks names and allowed transitions | `name`: string?; `names`: [string]?; `to`: wip\|shared\|published\|archived; `status`: code?; `by`: string?; `approved_by`: string?; `checks`: [string]?<br>e.g. `{"name":"PRJ-BJA-ZZ-ZZ-DR-A-0101","to":"shared","status":"S2"}` | write |
| `im_loin` | Define the level of information need (ISO 7817-1) per object: object (IFC class, classification, name), purpose, milestone, actor, geometry (detail, dimensionality, location, appearance, parametric behaviour), properties (pset, name, datatype, value), documentation, classification required | `rows`: [{object, purpose?, milestone?, actor?, geometry?, properties?, documentation?, classification_required?}]?; `object`: {ifc_class?, classification?, name?}?<br>e.g. `{"rows":[{"object":{"ifc_class":"IfcDoor"},"purpose":"Asset register","milestone":"M3","properties":[{"pset":"Pset_DoorCommon","name":"FireRating"},{"pset":"Pset_ManufacturerTypeInformation","name":"Manufacturer"}],"classification_required":"Uniclass 2015"}]}` | write |
| `im_ids` | Export the level of information need as a buildingSMART IDS 1.0 file, for checking IFC deliveries in any IDS tool | `title`: string?; `author`: string?; `date`: YYYY-MM-DD?<br>e.g. `{}` | read |
| `im_check` | Check the model (authored or opened IFC) against the level of information need: which elements miss which properties or classification | `limit`: number?<br>e.g. `{}` | read |
| `im_props` | Set information properties on elements: classification (Code, Title, System), provenance (Source, Confidence, LOA), heritage significance and condition, or any {Pset: {Name: value}}; used by checks, IDS and the audit | `element`: id?; `elements`: [id]?; `properties`: {Pset: {Name: value}}<br>e.g. `{"elements":["W1"],"properties":{"Classification":{"Code":"EF_25_10","System":"Uniclass 2015"}}}` | write |
| `im_security` | Security triage (ISO 19650-5): answer the triage questions; returns ST1, ST2 or ST3 with the actions (sensitivity assessment, security management plan, what not to publish) | `answers`: {public_function?, people_risk?, commercial?, security_systems?, neighbours?: boolean}; `by`: string?<br>e.g. `{"answers":{"public_function":true,"commercial":true}}` | write |
| `im_triage_questions` | The security triage questions im_security answers | —<br>e.g. `{}` | read |
| `im_hs` | Add or update a health and safety risk in the register (ISO 19650-6): hazard, risk, treatment, residual risk, owner, elements, stage, open or closed | `hazard`: string; `id`: string?; `risk`: string?; `treatment`: string?; `residual`: string?; `owner`: string?; `elements`: [id]?; `stage`: string?; `status`: open\|closed?<br>e.g. `{"hazard":"Work at height at the roof edge","treatment":"Permanent guard rail; harness anchor points","elements":["ROOF-RL01"]}` | write |
| `im_risk` | Add or update a risk to information delivery (ISO 19650-2 5.3.6): text, owner, likelihood, impact, mitigation | `text`: string; `id`: string?; `owner`: string?; `likelihood`: string?; `impact`: string?; `mitigation`: string?<br>e.g. `{"text":"No measured survey available; geometry approximate","mitigation":"Label provenance and level of accuracy on every element"}` | write |
| `im_bep` | Generate the BIM execution plan (pre- or post-appointment) from the project's information model: requirements, delivery team, strategy, milestones, information standard, methods, LOIN, matrix and MIDP, security, H&S, risks (Markdown) | `stage`: pre\|post?; `date`: YYYY-MM-DD?<br>e.g. `{"stage":"pre"}` | write |
| `im_shared_parameters` | A Revit shared parameter file for the project: ISO 19650 container metadata, classification, provenance and every LOIN property | —<br>e.g. `{}` | read |
| `im_audit` | Onboarding audit of an existing project: missing requirements, BEP, milestones, teams, matrix, MIDP issues, LOIN, security triage, H&S, container names and states, unclassified or generic elements, duplicate marks, georeferencing, LOIN failures; scored, with the fix for each finding | —<br>e.g. `{}` | read |
| `im_baseline` | Record a baseline of the project (model and information management state, fingerprint) as the agreed source of truth | `label`: string?<br>e.g. `{"label":"Takeover baseline"}` | write |
| `im_status` | Information management summary: requirements by kind, milestones, teams, matrix, TIDP, MIDP issues, containers by state, LOIN, security level, open H&S risks, BEP, baselines | —<br>e.g. `{}` | read |
| `im_export` | The project's ISO 19650 workbook (XLSX): requirements, milestones, task teams, responsibility matrix, MIDP, containers, LOIN, H&S and delivery risks, picklists and status codes | —<br>e.g. `{}` | read |

## scan

| Command | What it does | Args | Kind |
|---|---|---|---|
| `scan_import` | Read a point cloud: E57 (multi-scan, poses, colour, intensity), LAS 1.0-1.4, LAZ, PLY (ascii/binary), PTS, PTX, XYZ/TXT/CSV/ASC, or points sampled from an RCP/RCS through the Revit bridge; survey coordinates are moved to the project origin (place: auto) and the shift is recorded | `stage`: string? (file opened in the app, or sent by the bridge); `path`: string? (headless: a file on this PC); `data`: string? (small text clouds); `name`: string?; `format`: e57\|las\|laz\|ply\|pts\|ptx\|xyz\|txt\|csv\|asc\|points?; `units`: m\|mm\|cm\|ft\|in?; `max_points`: number?; `place`: auto\|as_is\|[dx,dy,dz] mm?<br>e.g. `{"path":"C:/scans/level1.e57"}` | write |
| `scan_list` | Point clouds in the project: format, points, whether they are in memory, whether they were analysed | —<br>e.g. `{}` | read |
| `scan_detect` | Find building elements in a point cloud: levels (floor surfaces), slabs with outlines and thickness, ceilings, walls (paired faces give the thickness; corners joined; up to the ceiling), round and rectangular columns, pipes (diameter from a circle fit across the axis); each with fit RMS, level of accuracy band and what was assumed | `scan`: id?; `voxel`: mm? (default 40); `min_area`: mm²?; `angle_deg`: number?; `plane_tol`: mm?; `min_wall_height`: mm?; `default_thickness`: mm?; `min_thickness`: mm?; `max_thickness`: mm?; `min_column_height`: mm?; `min_pipe_length`: mm?<br>e.g. `{"voxel":40}` | write |
| `scan_detections` | The detected elements of a scan (optionally one kind) | `scan`: id?; `kind`: floor\|wall\|column\|pipe\|ceiling?; `limit`: number?<br>e.g. `{"kind":"wall"}` | read |
| `scan_to_bim` | Model the detected elements in BIMja: levels (reused within 150 mm or added), wall types by measured thickness, walls, slabs, columns (round or rectangular), pipes, optional ceilings; each element gets provenance (source scan, fit RMS, LOA band, assumptions). Send them to Revit with revit_sync | `scan`: id?; `kinds`: [floor\|wall\|column\|pipe\|ceiling]?; `elements`: [scan element id]?; `max_rms`: mm?; `create_levels`: boolean?; `level_tolerance`: mm?; `strict`: boolean?<br>e.g. `{"kinds":["floor","wall","column","pipe"]}` | write |
| `scan_deviation` | How well the modelled elements fit the scan: RMS per element, median, worst ten, elements with assumptions | `scan`: id?; `all`: boolean?<br>e.g. `{}` | read |
