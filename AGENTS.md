# Agents working on or with BIMja

To **operate** BIMja (build models, drawings, schedules, cost, handover), use the skill in `skills/bimja/`:
read `skills/bimja/SKILL.md` first, and `CAPABILITIES.md` for a runnable example of each capability. It covers connecting (MCP attached/headless, or the runner
`node skills/bimja/scripts/bimja.mjs plan.json --out out/`), every command family and the drawing QA rule.
Codex finds it via `.codex/skills/bimja`; Cursor and Claude Code can read it from here.

To **change** BIMja's code: commands live in `src/commands/registry.js` (keep it complete — the parity test
checks every command is reachable from the UI and `window.bimja`); run `npm test`; after adding or changing a
command run `node scripts/gen-skill-commands.mjs` so `skills/bimja/references/commands.md` stays in sync
(a test fails otherwise). Licence rules: BIMja code is source-available and proprietary, © Angad Tiwari (BIMja) (see LICENSE and its plain-English summary public/terms.html; do not add MIT/open-source notices to BIMja code, and keep NOTICE and public/NOTICE.txt identical); third-party deps MIT/ISC/MPL-2.0/Apache-2.0 only; no AGPL or GPL; IfcOpenShell in CI only. Exception (owner decision, 10 Dec 2026): the path-traced render worker in `tools/render/` drives Blender (GPL) through its `bpy` module as a separate program; keep Blender code there, never import it into `src/`. Exception (owner decision, 12 Dec 2026): DWG site plan import uses the LibreDWG reader (`@mlightcad/libredwg-web`, GPL-3.0), which the browser loads on demand from its pinned CDN build only when a DWG is opened; it is a dev dependency for tests only, never bundled into `dist/`, and its use stays in `src/site/dwg.js`. DXF import has no GPL code. To set up a PC, connect an agent or replicate the repo into an enterprise organisation, follow docs/SETUP.md.
