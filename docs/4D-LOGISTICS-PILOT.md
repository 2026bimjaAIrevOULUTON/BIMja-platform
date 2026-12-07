# 4D construction logistics and cinematic pilot
Status: original PR20 specification. A partial runtime is now implemented; see [LOGISTICS.md](LOGISTICS.md) for exact delivered scope and remaining acceptance gates. This document preserves the full target.
Assessment date: 7 December 2026. Source baseline: 6d78b72e8ce1264676277615f9e6deb35875043a.

## Decision
Keep BIMja as the authoritative model/schedule/identity and review layer. Extend its deterministic 4D evaluator to drive equipment, terrain phases and logistics. Use external Blender/Cycles as the first cinematic delivery route because an offline scene export already exists. Add a separate Unity adapter for interactive equipment rehearsal and optional desktop HDRP output. SketchUp Web is an optional asset/layout authoring input. Puter Blender Web is an experimental authoring/rendering compatibility track, not the production dependency.

The original PR20 update defined capabilities and acceptance criteria only. The subsequent runtime adds five logistics commands; production gates below remain mandatory where not evidenced in LOGISTICS.md.

## Evidence and access
- Current registry exposes activity dependencies and timeline visibility, named model zones, field permits and H&S records. These are useful foundations, not swept-volume equipment safety checks.
- docs/RENDERING.md documents camera paths, dated PNG sequences, conditional VP9 WebM, GLB+manifest external Cycles export, optional WebGPU path tracing/OIDN/spatial FSR. Browser MP4 muxing is not implemented.
- PR19 validation: https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/actions/runs/47638695042 . Small synthetic software-GPU evidence does not certify a large logistics scene or physical device.
- Reference reel https://www.instagram.com/reel/DgmgzHwNlEt/ could not be retrieved. No shot-by-shot analysis or visual-quality equivalence is claimed. Obtain the original clip or screenshots before visual sign-off.
- Selected Unity Essentials/unity-workbench capabilities were not exposed in this session's tool or skill inventory. No Unity Editor connection, import or render was executed.
- SketchUp app redirected to Trimble sign-in. No authenticated workflow or export was tested.
- Puter landing page advertises Blender compiled to WebAssembly with WebGPU and warns software rendering is extremely slow. Actual import, persistence, animation export, Cycles/device support and unattended operation remain untested.

## Capability matrix
| Requirement | Current evidence | Pilot extension / acceptance |
|---|---|---|
| Construction sequence | Activity/timeline and dated frame export exist | Equipment event tracks tied to activity IDs, deterministic seek/replay |
| Excavator/truck/crane movement | No dedicated rig-and-logistics command established in registry | Rigged assets, articulated joints, load state, route-following, queue/stop/reverse events |
| Equipment safe zones | Named zones/permit checks exist, not dynamic clearance certification | Time-varying swept envelopes, pedestrian separation and conflict intervals |
| Staging and material yards | Can be represented as ordinary geometry/zones | Capacity, occupancy, delivery/consumption ledger and phase relocation |
| Haul roads | No traffic/route solver established by this audit | Directed graph, road width/grade, swept turns, passing bays and blocked-route handling |
| Excavation animation | Existing model/site geometry alone is not a dig simulation | Discrete validated cut states with volume ledger, excavation cells and spoil transfer |
| Cinematic output | PNG/WebM and external Cycles pathway exist | Reviewed 1080p master and 4K stills; independently encoded MP4 |
| Unity integration | Proposed, not connected/tested | Version-pinned adapter, identity/axis/time validation, recorded editor evidence |
| SketchUp/Puter workflows | Vendor documentation / landing page only | Round-trip fixtures and device-specific evidence before support claim |

## Synthetic pilot brief
Use a clearly labelled fictional construction site until survey, approved method and project schedule are supplied. Do not silently treat the Sector 88/B126 project as validated input.

Proposed scene: fenced site with gate and wheel wash; one-way haul loop and holding bay; separate pedestrian walkway; excavation divided into working cells; temporary ramp; spoil stockpile; reusable-material yard; rebar/formwork laydown; crane standing/laydown zones; welfare and emergency access. Asset roster: articulated excavator, two tipper trucks, loader, mobile crane, concrete mixer and representative pedestrian proxies. Asset geometry, textures and rigs require a rights/provenance ledger.

Sequence:
1. Mobilisation, fencing, welfare, access and segregated walkways.
2. Topsoil stripping and separate topsoil stockpile.
3. Phased bulk excavation with visible strata/cut-state changes; ramp maintained.
4. Excavator loading cycles; trucks queue, haul, tip and return; spoil ledger updates.
5. Formation preparation, inspection hold point and blinding.
6. Rebar/formwork deliveries, controlled crane lift and installation.
7. Concrete delivery/pour, curing hold point and formwork removal.
8. Backfill/compaction, staged yard relocation and final overview.

Elapsed construction days and animated machine-cycle seconds are separate clocks. A compressed film must display its time scale and never imply physically impossible digging or hauling productivity.

## Data contract to implement
Proposed versioned logistics.json sidecar alongside existing scene GLB and render manifest:
- schema/version, modelRevision, scheduleRevision, drawingIssueStatus, seed, coordinateFrame and originTransform.
- equipment: stable ID, asset hash/licence, activity IDs, dimensions, turning radius, speed/acceleration limits, rig-node bindings and joint limits.
- routes: nodes/edges, surveyed elevation, width, grade, direction, temporary closures, stop/queue points and admissible equipment classes.
- zones: polygon/height range, validity interval, type, owner, capacity/unit, access rule and assumption/source.
- events: construction timestamp, animation time mapping, equipment state, route distance, rig pose, material transaction and terrain-state ID.
- terrain: immutable before/after states, cut-cell IDs, bank volumes and provenance. Swell/compaction factors must be supplied assumptions, not universal constants.
- hazards: rule ID, equipment/person IDs, interval, measured clearance, required clearance, source and reviewer state.
- cameras: shot ID, lens, target, keyframes, clipping/visibility policy and overlay mode.
- validation evidence: evaluator version, input hashes, failures and unresolved assumptions.

BIMja authoring uses millimetres Z-up; its viewer uses metres Y-up. Keep explicit transforms and handedness conversion for Unity and Blender; test an asymmetric fixture, north arrow, levels and three survey/control points. Preserve IFC GlobalIds in sidecars even when render meshes are merged. Do not assume GLB alone carries schedule semantics or engine-identical materials.

## Runtime implementation order
### P0 — contract and deterministic evaluator
Add isolated logistics modules and a versioned fixture without changing the default renderer. Separate evaluation at time t from drawing; identical inputs/time must yield identical poses, occupancy and ledger state, regardless of frame rate or seeking direction. Commands proposed for later registration: logistics_import, logistics_validate, logistics_preview, logistics_export. They are not available today.

### P1 — movement and logistics
Implement road-distance motion with bounded acceleration, rig-node animation, load/unload state machine and queue controls. Interlock truck loading with stationary truck and valid excavator reach. Use actual rig pivots, tracks/wheels and hydraulic linkages; avoid sliding meshes. Represent a suspended crane load and its swept volume. Kinematic animation is the initial scope; coupled soil, hydraulic and multibody physics are not claimed.

### P2 — excavation, stockpiles and hazard screening
Use deterministic excavation cells/states first rather than unstable per-frame mesh booleans. Maintain cut, reusable, export, import and remaining-stockpile quantities. Use bank/loose/compacted units explicitly. Validate road gradients/turning envelopes and obstruction-free emergency access against supplied project criteria.
Use swept volume or conservative continuous bounds between samples; point-only collision checks can miss fast crossings. Show unresolved hazards in engineering review mode. Clearances, excavation setbacks, crane capacities, ground bearing, slopes/shoring and lifting limits require project/machine-specific reviewed inputs. Missing values mean unverified, not safe.

### P3 — external adapters
Extend the existing offline exporter to bake the same evaluated event stream into Blender object/bone transforms, terrain visibility and cameras. Compare event/pose checkpoints with BIMja. Pin an external Blender version and record GPU/render engine/denoise settings.
Unity track: pin Editor/package versions; import geometry through a vetted importer, preserve IDs and bind Timeline/rig tracks from the sidecar. Use URP for a separately qualified browser build; desktop HDRP is the optional cinematic route. Unity HDRP is not the WebGL renderer. Validate Recorder/export and target hardware before offering them as supported outputs.
SketchUp track: use components/tags for site assets, then a supported account-specific export and conversion path. Do not promise Web Ruby extensions, animated equipment rigs or metadata fidelity based on desktop SketchUp documentation.
Puter track: first verify real browser GPU, asset import, rig/keyframe editing, save/reopen, output download and a 100-frame reproducible render. Fall back to external desktop Blender if any gate fails. Do not embed or redistribute Blender in BIMja; review licence/hosting boundaries separately.

### P4 — look development and delivery
Approve a 10-second moving shot before producing the full 60–90-second pilot. Target 1920×1080 at 30 fps (1,800–2,700 frames), plus three 3840×2160 stills. Export PNG masters; encode H.264 MP4 externally with a separately installed, reviewed encoder and verify duration/frame count. Produce a 9:16 crop only after 16:9 framing approval.
Use scaled PBR textures, consistent roughness, believable soil/tyre contact, soft lighting, clean shadowing and stable exposure. Check moving footage for denoising flicker, temporal aliasing, floating assets and intersections. FSR spatial upscaling alone does not provide temporal stability.
Two outputs share one simulation: engineering review with date/activity/hazard overlays, and cinematic presentation with uncluttered cameras. Keep a companion exception register; a polished film cannot imply approval of unresolved hazards.

## Required acceptance tests
- Fixed-time poses and ledger hashes match at 24/30/60 fps and after backward seeks.
- Rig joint limits; no truck motion during loading; bucket unload only above the intended receiving volume.
- Known unsafe crossing detected between time samples; safe control remains clear; active/inactive zone intervals respected.
- Route rejection for insufficient width, grade, turn envelope and blocked emergency access using supplied criteria.
- Excavated bank volume reconciles with loose stock/export after stated factors; no negative stock or yard overcapacity.
- No future equipment/activity or removed terrain appears in a dated checkpoint.
- BIMja/Blender/Unity control-point, element-ID and event-time parity within documented tolerances.
- Asset licences and local-data rules pass; no implicit downloads/uploads.
- Initial gzip load remains <=614400 bytes; adapters and asset packs lazy-load.
- Record load time, peak memory and frame time on named physical desktop/mobile devices with the representative model; set device budgets before testing.
- Independent ffprobe/container validation and human review of full moving output; reference comparison remains pending the actual reel.
- Safety/design acceptance is a separate signed review, not an automatic consequence of passing animation tests.

## Delivery gates and owners
| Gate | Owner role | Required evidence |
|---|---|---|
| Reference and inputs | BIM lead/client | Actual clip, project scope, rights and approved inputs or synthetic label |
| Contract/evaluator | Platform engineer | Fixtures and deterministic regression results |
| Equipment/routes/terrain | Simulation engineer + planner | Sequence/quantity and motion validation |
| Hazards/method | Site logistics/H&S/temporary-works/lifting reviewers | Project criteria, exceptions and dispositions |
| Renderer adapters | Rendering engineer | Round-trip fixtures, pinned versions, GPU evidence |
| Film and pilot release | BIM lead + visual reviewer | Approved test shot, master video, model/schedule revisions and QA report |

## Source links (checked 7 December 2026)
- Unity pipeline/platform comparison: https://docs.unity.com/en-us/engine/6000.0/manual/render-pipelines/choose-a-render-pipeline/feature-comparison
- SketchUp Web modelling/import account limitations: https://help.sketchup.com/en/sketchup-web/creating-and-editing-models
- Puter Blender Web landing page: https://developer.puter.com/labs/blender-web/
- BIMja implementation: docs/RENDERING.md, src/commands/registry.js, PR19 and issue14.
