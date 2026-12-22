# BIMja rendering
Open **Render** from any delivery stage. The coordination viewer remains WebGL. Realtime adds exposure, shadows and studio or local HDRI illumination. Optional WebGPU raster and progressive path tracing can run as an explicitly started live preview or as a still/frame export. Stop the preview or use `?quality=off` to retain WebGL.

## Materials and assets
Presentation state is stored under `extra.render` with schema version 1. Engineering material, fire, structural and procurement properties are separate. Agents submit appearance changes as proposals even with `apply:true`, including scripts and headless sessions. A human applies or rejects them; approval records include actor, proposal and time. This is an application workflow, not an authentication boundary: trusted clients must identify actors correctly.

Import PNG, JPEG, WebP or Radiance HDR files locally. Byte hashes identify assets in IndexedDB; project JSON carries metadata, not images. No asset is fetched implicitly. Reimport original assets on a different device. Images are bounded at import and resampled to the selected texture budget. Source licence metadata stays attached.

Assign a material to element IDs and optionally top/bottom/east/west/north/south faces. Existing UVs are preserved unless a projection is selected; generated box/planar scale is metres per repeat. Indexed IFC triangle texture maps are transferred only when topology matches; unsupported maps are diagnosed, not guessed. IFC external image URLs are not downloaded. Revit/IFC round-trip of every face finish is not guaranteed.

## Camera and 4D
Capture start/end camera views or call `camera_path` with ordered keyframes. Camera coordinates are viewer Y-up metres; authoring remains millimetres Z-up. Preview is manually controlled. Optional collision checks test the movement segment.

`render_manifest` works without a GPU. `render_4d` in an attached browser captures PNG frames and SHA-256 file evidence with source revision, imported/federated geometry hashes and camera/timeline inputs. Planned, baseline, actual and variance are distinct. Actual requires recorded actual dates and a data date; it does not treat planned dates as actual work. Variance carries explicit named statuses as well as purple display. Export freezes animation and restores the prior view. Cancellation/device failures preserve completed frames.

`video:true` adds deterministic-timestamp VP9 WebM when WebCodecs supports it; PNG frames remain canonical when encoding fails. MP4/H.264 muxing is not implemented. WebKit VP9 probing is disabled pending native-device validation after a native process crash; that runtime retains PNG export. Inputs are repeatable, but different GPU/driver/engine pixels are not promised byte-identical. The WebGPU backend uses stable noise; the manifest seed is applied explicitly by Cycles.

Pictures, 4D frames and the WebGPU preview include the imported site plan lines and contours, as the live view does. Path tracing (`mode:"quality"`) and the offline package take surfaces only; a `quality` render says so when the project has such lines.

## External offline rendering
Export with `render_4d {offline:true, camera_path:"tour", frames:25}`, or select the offline checkbox. Unzip the self-contained GLB and manifest. Install Blender separately and run:
```bash
node scripts/render-offline.mjs --probe
node scripts/render-offline.mjs --scene scene.glb --manifest render-manifest.json --out frames
```
Use `--blender` for an explicit executable. The adapter verifies the GLB hash, rejects external asset URIs and existing output frames, then renders CPU Cycles, enabling denoising only when the installed build exposes OpenImageDenoise. The output records whether denoising was actually used. Camera paths, schedule visibility and active/variance appearance are applied per frame; PNG hashes and the Blender version are recorded. This is an explicit local process, with no Blender binary or cloud render upload in the application.

## Validation and limits
CI runs rendering unit/regression tests, the full application suite, IFC/reference gates, production build, the 600 KiB gzip first-load gate and SBOM. An Ubuntu 24.04 job tests Chromium/Firefox with software rendering, validates WebM using ffprobe, and performs a small external Cycles render. WebKit has a separate Ubuntu 24.04/Xvfb job with DMA-BUF disabled after a software-driver crash. An attempted macOS runner was cancelled before tests; physical Safari qualification remains open. Read the CI run for the exact tested commit and results.

Experimental WebGPU requires a secure context, an adapter, device limits and a real smoke render. Unsupported devices, active section planes and memory estimates over 512 MiB are refused without replacing WebGL. Device loss stops preview/export. Desktop CI browser engines do not certify iPhone Safari, Android, integrated/discrete GPUs or large project performance. Browser path tracing supports optional OIDN denoising with explicitly imported local weights and optional spatial FSR upscaling. Neither feature is enabled by default; no neural weights are bundled. Studio CubeUV illumination is WebGL-only; supply an HDRI for portable environment lighting. Hardware qualification remains an external release gate.

## Optional quality effects and device evidence
In Render → Look, select path-traced quality, import a local auxiliary HDR OIDN `.tza` model, then enable OIDN. The model is stored by SHA-256 in IndexedDB and must be reimported on another device. Use the upstream `RenderKit/oidn-weights` model `rt_hdr_alb_nrm_small.tza` (Apache-2.0); the CI download script pins both upstream commit and SHA-256. Do not use color-only or LDR weights with this guided HDR configuration. Imports and rendering do not download weights automatically.

Spatial FSR uses EASU/RCAS with a selectable internal render scale; it is not temporal FSR or frame generation. Both effects are lazy-loaded and apply to quality preview and export. Missing/corrupt weights, shader failures and device loss are surfaced; WebGL remains available. Changing render settings requires restarting an active quality preview.

**Save device check report** runs small raster, path tracing, selected-effects and disposable-device-loss checks and downloads JSON. Enable the effects first to include them. The report records browser, adapter information, pixels and timings; `hardwareAttested:false` deliberately prevents a software adapter result from being mistaken for physical-device certification. Attach it with the physical GPU/driver, project size, browser version and visual acceptance evidence. Large-model performance and native iPhone/Revit acceptance remain separate gates.


## Path-traced stills (render_job and the Blender Cycles worker)

BIMja renders in two tiers. Both read the same model and the same presentation materials.

| Tier | Where it runs | What it is for | Speed |
|---|---|---|---|
| **Realtime** (`render`, `render_preset`, `render_preview`) | In the browser (three.js / WebGL, optional WebGPU) | Working views, coordination, quick looks, walkthrough films | Interactive |
| **Path traced** (`render_job` → Blender Cycles worker) | On a PC or server beside BIMja | Client stills: tender and marketing renders, design reviews | 3–8 min per 1600×900 frame on 2 CPU cores; much faster with a GPU |

### How a path-traced render happens, step by step

```
BIMja session (web app, MCP, runner)              Render worker (Node + Blender)
───────────────────────────────────              ──────────────────────────────────────────────
model elements ─┐                                job.json
render materials ┼─ render_job ──► job.json ───► 1 scene.json + config_<look>.json
geolocation/sun ─┤   (read-only)                 2 fetch CC0 skies/trees (Poly Haven) into
cameras ─────────┘                               ~/.bimja/render-assets, once
                                                 3 python3 tools/render/cycles_render.py
                                                   (Blender's bpy module, Cycles, OIDN denoise)
                                                 4 renders/<look>/<view>.png + render_report.json
```

1. **Geometry.** `render_job` turns every mass element into the same polyhedral solids the 3D view, the IFC export and the quantities use (`src/author/solids.js`). Coordinates are in metres, z up, with level elevations applied. Services (E/P/M/F layers), temporary works and survey references are left out, as on GA drawings. Nothing is re-modelled for the picture: what you see is the model.
2. **Materials.** Each element carries its presentation material from `material_assign`: colour, roughness, metalness, pattern (brick, paving, plaster, concrete, stone, timber, cladding) and transmission. The worker builds a physically based Cycles material for each:
   - Brick gets real coursing (240 × 85 mm, mortar joints, per-brick colour variation, bump).
   - Glass gets reflection, transmission and optional glazing bars.
   - Paving gets block patterns.
   - Elements without a material fall back to their class: walls plaster, slabs and beams banding, stairs granite, railings dark metal.
   - Assigning presentation materials is a design decision, so agents propose it and a person applies it (`apply_proposal`).
3. **Light.**
   - **Sun:** each look (`golden`, `daylight`, `overcast`) places the sun from the project's `geolocate` position, date and time (the same solar model as `sun` and `solar_study`).
   - **Sky:** an HDRI sky photograph (CC0) is rotated so its sun sits where the real sun is. It lights the scene and gives reflections.
   - **Sun lamp:** a sun lamp adds crisp shadows.
   - **Golden look:** turns on warm interior lights and up/down grazers on the outer columns.
4. **Cameras.**
   - Pass `views` ([name, pos, target, fov] in metres), or use the five automatic cameras: front and four corners.
   - To match a tender or reference render, copy its camera positions into `views`.
5. **Dressing.** Ground, trees (CC0 3D scans) placed outside the footprint and clear of every camera's line to the building, facade lights, interior lights. Add roads, footpaths, neighbouring massing and your own trees or lights with `dressing:{surfaces, context, trees, lights, rooms}`. Dressing is presentation only and never enters the model, IFC or quantities. Label it as such on client material.
6. **Render.** Cycles path tracing with adaptive sampling, OpenImageDenoise and AgX tone mapping. `render_report.json` records the look, sun, sky, samples, size and time for each image.

### Run it

```bash
pip install bpy                    # Blender as a Python module (or install Blender 4.2+ and pass --blender)
# from a saved project (read-only):
node skills/bimja/scripts/render_cycles.mjs --project my.bimja.json --out renders/ \
     --job-args '{"looks":["golden","daylight"],"date":"2026-12-21"}'
# or from a job made by any session (MCP / runner / window.bimja: render_job {...}):
node skills/bimja/scripts/render_cycles.mjs job.json --out renders/ [--views 01_front] [--scale 0.5] [--samples 16]
```

Draft first at `--scale 0.4 --samples 16` (about 15 s a frame), then run the full size.

### Licence

Blender and its `bpy` module are GPL. The worker (`tools/render/`) runs Blender as a separate program beside BIMja (owner decision, 10 Dec 2026). Blender code is never imported into `src/` or loaded into the web app. Skies, trees and textures are Poly Haven CC0 assets, downloaded at render time, not shipped in the repository.

### Limits (be honest in client material)

- Detail the model does not hold is not invented. Parapet copings, reveals and railing designs need modelling. People are not yet available as CC0 3D assets.
- Finishes are presentation assumptions until approved. Say so on every image set.
- The physically placed sun can leave a facade in shade. Choose the time of day, or use the golden look's facade lights, rather than faking the sun.


`render_job` is for stills with full presentation materials, sky and dressing. `scripts/render-offline.mjs` (above) remains the route for 4D frame sequences from `render_4d {offline:true}`; both run Blender beside BIMja.
