# Project pilot acceptance

Use the merged release for a controlled project pilot. Record the deployed commit, browser, device, model revision and drawing revision with every result. Passing software tests is not construction approval.

## First project session

1. Open a copy of the project in the default WebGL viewer. Keep the original IFC and BIMja JSON as baselines. Confirm units, north, levels and coordinates against known points.
2. Save, reload and export IFC. Check element IDs, quantities, materials and project coordinates against the source. Report any missing properties or geometry before proceeding.
3. Generate plans and sections. Locate a wall on its sheets; show and hide its 3D overlay. Confirm cut height, orientation, scale and three known dimensions. For external PDF alignment inspect the residual and independent check points; re-open the PDF after reloading the project.
4. Run coordination on known defects and a clear control model. Review element-linked clashes, openings and discipline coverage. Keep unresolved exceptions visible.
5. Load the schedule, calendars and progress. Export two dated 4D PNG frames and compare visible elements to activity dates. Export WebM only when reported supported; PNG is the WebKit fallback.
6. Export a still and an offline scene. Confirm geometry, material provenance, camera and asset hashes. Experimental GPU modes require qualification on the actual device; default WebGL remains the pilot baseline.
7. Test a field record, photo, QR link and superseded sheet warning. Download the offline app while connected, then reload without a network connection. Save a local project backup; a team server does not provide an offline write queue.
8. If hosting the team server, use HTTPS and secure cookies. Test two accounts with distinct roles, rejected unauthorized changes, live updates, sign-out and database backup/restore on a staging copy before adding a real team.

Record pass/fail, evidence file, model exchange revision, drawing revision and the responsible reviewer for each step. A failure blocks that workflow, not an unrelated capability.

## Qualification still required

- Actual Revit 2025–2027 sheet transforms must be exercised inside licensed Revit; the harness and synthetic import tests do not establish this.
- Physical integrated/discrete/mobile GPUs and iPhone Safari need device tests. CI WebKit is Linux Playwright. WebKit VP9 is disabled; GPU modes are experimental.
- Browser OIDN/FSR and broad cross-application face-finish round trips are not certified.
- PDF output embeds subset Roboto regular/bold TrueType fonts with Unicode extraction maps. The existing WinAnsi text repertoire is unchanged; unsupported non-Latin text still needs separate support and plotted-output review.
- COBie now exports explicit IFC/authored system memberships and space links with duplicate-safe references. Missing/ambiguous equipment relationships produce element-linked Issue rows. Review those exceptions and coverage against the project AIR before handover; generic export success is not complete acceptance.
- Dubai checks are screening rules; they are not a local authority approval or a substitute for the project's applicable code review.

For construction delivery, complete the separate survey, coordination, simulation and sheet evidence gates with `npm run review:delivery -- manifest.json`. Keep drawing issue status separate from model exchange version.
