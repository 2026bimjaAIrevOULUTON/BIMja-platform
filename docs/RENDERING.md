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
