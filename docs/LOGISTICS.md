# Construction logistics runtime

This implementation follows PR20 with a working browser workspace, deterministic evaluator and procedural equipment. It is a kinematic engineering-review tool. It does not certify traffic, lifting or excavation safety.

## Use it
1. Open **4D logistics** in the top bar and import a scenario file with **Import scenario**. An example is the `scenario` object in `examples/capabilities/13-logistics.json`. This changes only the logistics sidecar, not the authored building.
2. Play, pause or scrub. The example is 120 presentation seconds for 40 construction days. Watch the current construction date and phase.
3. Inspect the excavator, two tippers, loader, crane, mixer and pedestrian. The excavator joints, tipper bed and suspended crane load have explicit pose tracks. Vehicles follow route distance with eased starts/stops; wheels rotate from travelled distance. Polyline corners are flagged for turning review, not represented as verified steering dynamics.
4. Compare topsoil and deep excavation states. The removed solids are discrete cells. The yard ledger distinguishes bank excavation from loose material using explicit swell factors. Deliveries, exports, consumption and transfers affect stock.
5. Select **Review hazards**. Findings include conservative swept-envelope intersections, road width/grade/closures, machine speed/acceleration limits, loading availability/stationary/reach interlocks, and negative or over-capacity yards. Broad swept boxes intentionally produce false positives; review their intervals. A clear screen result remains `screened-only`, never `safe` or `approved`.
6. **Save scenario** exports editable input JSON. **Export animation** exports evaluated frames and validation findings. Import JSON to revise the scenario. Save the project to retain the sidecar with the model and command history.

## Contract
`version:1`, `units:"m"`, `up:"Z"`, `start:"YYYY-MM-DD"`, positive `days` and `duration`. Presentation time is seconds; construction time is an explicitly compressed linear mapping. This contract deliberately differs from the model authoring API's millimetres.

- `equipment`: stable `id`, `type`, initial `at:[x,y,z]`, `size:[length,width,height]`, conservative horizontal `radius`, availability `start/end`, `maxSpeed` m/s, `maxAcceleration` m/s², licence, directed `moves:[{route,start,end}]`, `limits` and ordered `poses:[{t,joints}]`. Radius must enclose the body; supply a larger radius to cover working rig/load reach. A manufacturer asset and rig review remain required.
- `routes`: ID, width and ordered XYZ points; optional timed closures. Each move starts where the previous move ended. Motion uses cubic ease along arc length. Sharp corners require a turning-envelope review.
- `zones`: ID, type, 3D min/max, availability, loose-volume capacity. Pedestrian, exclusion and emergency boxes are screened against swept equipment bounds. Arbitrary site polygons require subdivision into conservative boxes.
- `terrain`: immutable cuboid cut cells, cut time, positive supplied swell factor and receiving yard. Cell volume is bank m³. No soil physics or automatically designed shoring.
- `transactions`: timestamp, positive amount in loose m³, kind import/export/consume/transfer, from yard and optional to yard. All event checkpoints are checked for stock limits. A consume transaction may supply `compactionFactor` (compacted volume / loose volume), reported separately in compacted m³; no default factor is assumed. Overlapping cut cells are rejected to prevent double counting.
- `loads`: source/target equipment, interval, supplied reach and volume. Validation requires stationary available equipment and base-point distance within reach. Bucket-to-bed exact geometry and load-chart checks remain asset-specific review tasks.
- `phases`, `assumptions`, model/schedule revisions and drawing issue status travel with the export. Input fingerprint is a deterministic non-cryptographic change detector, not a security hash.

Limits: 100 equipment, 10,000 total route points, 2,000 objects per collection; bake up to 30,000 frames at 1–60 fps, with at most 500,000 equipment-frame evaluations. Validation and evaluation do not mutate scenario input. Time endpoints use half-open availability intervals; final frame contains final ledger state with equipment no longer active.

## Commands
`logistics_import`, `logistics_validate`, `logistics_state`, `logistics_preview`, `logistics_export` are reachable from UI and the same agent API. Import is undoable; reads and exports do not change project data. Preview is browser-only. Agent imports are proposals by default.

## External delivery
Blender 4.3.2: `blender -b --python scripts/logistics-blender.py -- logistics-bake.json /absolute/path/site.blend`. This external script creates original proxy geometry, bakes stable-ID root transforms, articulated joint tracks, suspended-load height and cut visibility, and sets up a Cycles camera/light. Use a project-specific rig mapping and approved material/asset pack for production cinematic fidelity. The adapter does not bundle Blender into the web app.

Unity: Import both C# files under `integrations/unity/`. `BimjaLogisticsPlayer.cs` binds scene objects and rig transforms by stable IDs to the same baked frame stream. Explicit mapping is right-handed XYZ Z-up to Unity `(x,z,y)`, with negated yaw. The adapter uses timestamp-based discrete baked frame seeking, including a fractional final frame. The independent timestamp selector is tested in a .NET harness; this does not qualify the Unity Editor. It has not been qualified inside a Unity Editor here; pin your chosen Editor and URP/HDRP package versions before a production acceptance run. Browser URP and desktop HDRP are separate targets.

SketchUp Web remains an asset-authoring input through an account-supported export. Puter Blender Web remains unqualified for save/reopen, rigs, 100-frame export and GPU performance. Neither is a required dependency.

## Acceptance and remaining production gates
Automated `tests/logistics.mjs` covers fixed-time equality across frame rates/backward seeks, bank/loose conservation, dates/cuts, rejected malformed inputs and joint limits, route closures/width, invalid yard stock, a between-endpoint conflict and safe control, command rollback and export. `tests/logistics-browser.mjs` checks the actual workspace, deterministic seek, hazard report, download and close. `tests/logistics-blender.mjs` checks root position/yaw, four articulated joints and cut visibility and availability on every child mesh at eight checkpoints in the saved Blender scene. `tests/UnityAdapter` checks the timestamp selector, including fractional-duration endpoints, backwards seeks and invalid times, without claiming Unity Editor qualification. Existing rendering and project tests continue separately.

Still required for a real construction project: surveyed coordinates and terrain strata; approved schedule/method; machine geometry, reach and load charts; bearing/shoring/slope designs; turning and braking paths; queue arbitration and articulated hydraulic constraints; approved staging capacities; inspected external engine round-trip; physical desktop/mobile GPU performance; full cinematic motion/reference sign-off. This is a functional synthetic review workflow, not completion of all PR20 production gates.
