# BIMja render worker (Blender Cycles)

This folder is licensed separately from the rest of BIMja: **GPL-3.0-or-later** (full text in `COPYING`). The scripts drive Blender through its `bpy` module, which is GPL. They run as a separate program beside BIMja and are never imported into `src/` or loaded into the web app.

- `cycles_render.py` builds a Cycles scene from a BIMja render job (`render_job` command) and renders one look.
- `polyhaven.py` downloads the CC0 skies, trees and textures a job names into the asset cache.

Run them through `skills/bimja/scripts/render_cycles.mjs`. See `docs/RENDERING.md` for the full pipeline.
