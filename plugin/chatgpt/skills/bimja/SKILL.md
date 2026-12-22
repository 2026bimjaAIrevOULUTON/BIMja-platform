---
name: bimja
description: Use when the person asks to model, check, measure, export, render or film a building with BIMja on their PC (walls, floors, families, clashes, drawings, IFC, stills, walkthroughs).
---
# BIMja

Two apps run on the person's PC behind one set of tools.

## Modelling: the BIMja platform

1. `bimja_commands` with `search` or `domain` gives a command's arguments and an example. Never guess a command name or argument.
2. `bimja_batch` runs commands in order in the BIMja tab the person watches. Lengths are millimetres. Steps that build on each other go in one call with `apply: true`.
3. Without `apply`, a change is a proposal the person applies on screen. Say that it is waiting; do not say it is done.
4. Report what the result returned (counts, areas, refusals). After a refusal, read the reason and correct the arguments.

## Pictures and films: the BIMja rendering app

1. A model file in the workspace folder becomes a viz project with `viz_project_update`. Check a GLB with `gltf_inspect` and OpenUSD with `usd_status` first.
2. `viz_project` says what is in it. `viz_find_elements` checks a selector before `viz_set_material`, `viz_set_visibility` or `viz_set_section_box`.
3. Cameras: `viz_set_viewpoint`, `viz_set_path`, or `viz_plan` then `viz_sketch_path`.
4. `viz_render_jobs` writes the jobs. `render_estimate` first, and tell the person the frames and time. Then `render_start` and `render_wait`.
5. `render_cloud_start` runs on GitHub under the person's account: ask before using it.
6. The `render_studio_` tools act on the studio page the person has open: `render_studio_context`, then `render_studio_run` with `dry_run: true`, show it, then run.

## Limits

- Only files inside the workspace folder can be used. A path outside it is refused; ask the person to copy the file in.
- Renders are presentation images of a model, not survey or engineering outputs.
- State what was verified and what was not.
