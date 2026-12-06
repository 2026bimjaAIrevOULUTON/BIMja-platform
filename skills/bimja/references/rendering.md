# Rendering operating procedure

Read [the rendering guide](../../../docs/RENDERING.md) for implementation limits and local Cycles commands.

1. Read `render_settings` and call `render_capabilities`. Headless can create materials, proposals, paths and manifests; pixels require an attached browser or the explicit external Cycles adapter.
2. Keep coordination/WebGL available. GPU preview is opt-in with `render_preview {on:true, mode:"webgpu"|"quality"}`. Probe first. Stop with `on:false` or `render_cancel`; `?quality=off` disables GPU modes.
3. Import assets through the Render workspace. Metadata refers to SHA-256 local bytes. Never fetch material packs, HDRIs, AI models or neural weights implicitly. Missing local data requires reimport.
4. Suggest appearance with `material_suggest`, then submit explicit `material_assign` proposals. Human approval is required even in scripts/headless. Do not edit engineering properties to achieve a visual appearance.
5. Use explicit semantic faces and UV units. A texture mapped visually is not proof of IFC/Revit face-material round-trip.
6. Save camera paths in Y-up metres. Test movement with `camera_preview {collision:true}`. Do not assume viewer camera units equal authoring units.
7. For 4D, name planned/baseline/actual/variance explicitly. Actual needs actual dates and a data date. Generate a manifest first, then render a short low-resolution batch.
8. Save the returned PNG ZIP, manifest and hashes. Optional `video:true` adds VP9 WebM; retain PNGs when encoding is unsupported. `offline:true` returns GLB plus manifest for an independently installed Blender.
9. Check `incomplete`, `error`, `videoError`, missing assets and unsupported UV/geometry diagnostics before claiming delivery. Cross-device pixels need not match even when inputs do.
10. Report the tested commit, CI/device evidence and remaining hardware qualification. A render is presentation evidence, never construction approval.

For optional quality effects, import local auxiliary HDR OIDN TZA weights explicitly, then set `render_profile {mode:"quality",denoise:"oidn",oidnWeights:"sha256:…",upscaler:"fsr",renderScale:0.67}`. Use the real imported hash. No weights are fetched implicitly. FSR is spatial EASU/RCAS, not temporal reconstruction. Run `render_capabilities {probe:true,qualify:true}` for a downloadable device-check report from the Render UI. Software-adapter checks cannot establish physical GPU, iPhone or Revit qualification. See docs/RENDERING.md.
