# Survey and construction delivery review

Use this workflow when preparing a digital twin, authority submission or construction drawing exchange. Work on a copy of the project and keep field observations, public context, proposed work and as-built records attributable to their source, date, revision and asset ID.

## Survey to export

1. Record the possession plan, field survey revision, coordinate reference system including axis order, units, vertical datum, benchmark tie, observation dates and surveyor. Identify boundary, kerbs, road crown, entrances, utilities and adjacent buildings with separate feature codes. Where geometry or height is unknown, preserve it as unknown.
2. Import survey data with `survey_import`. BIMja uses model millimetres in its authoring commands. The independent fit and review below use metres on both sides. Transform geographic coordinates into the nominated projected CRS before fitting. Fit horizontal station pairs with `npm run review:delivery -- --fit stations.json`. The input is an array of `{"id":"CP1","local":[x,y],"map":[E,N]}`. Review scale, rotation, residuals and station distribution with the surveyor. Two distinct pairs determine a similarity exactly and offer no redundancy. Keep check stations out of the fit. Preserve the original observations. Handle the benchmark and vertical offset separately.
3. Reopen issued candidate DWG and IFC in independent readers, identify common check points and record actual E, N and level against field values. Check IFC map conversion, rotation and units. Record CAD insertion units, the named horizontal and vertical datums, local grid and the approved tolerances.
4. Give trees, roofs, public DSM samples and surveyed bare earth distinct identities. Use verified inverts, outfalls and benchmark-tied levels for gravity, grading or excavation calculations. Show public context separately on submission sheets.

## Model, assets and drawings

- Reconcile stable asset IDs and IFC GUIDs through a model round trip. Link material/glazing type and specification to the type mark on plans, elevations, sections and schedules. Verify actual identification, performance and finish against the specification. Track as-built verification, date and commissioning record per asset.
- Run `clash_model` for each in-scope discipline pairing. Track hard intersections, clearance and access rules separately. Record exchange IDs, exclusions and tolerances, issue owner and closure evidence. Reopen the revised federation, repeat the same rules, and spot-check the affected drawing views. A declared run in the manifest points to the actual report.
- For each simulation identify the engineering question, solver/version, boundary conditions, source model revision, measured or design inputs, acceptance criterion, reviewer and result. Candidate analyses include drainage falls, maintenance access, energy and 4D installation sequencing. Link telemetry using sensor ID, persistent asset ID and timestamp, recording units, calibration and quality. Keep modelled performance and observed readings distinguishable.
- Schematic sheets establish plot, access, grids, levels and service zones. DD plans and sections coordinate risers, openings, ceiling zones, drainage and equipment access. Construction issue adds dimension chains, controlling levels and sections, builders’ work openings, tags, material schedules and inspection references at each workfront. Plot the PDF at its stated scale and check that leaders, dimensions and tags remain legible.
- For each site package select a work item and trace location, set-out, level, material, interfaces and inspection on the exported sheets. Record sheet/detail or specification references. Keep project-specific submission conditions and the responsible professional's issue approval in the transmittal.

## Evidence command

Run `npm run review:delivery -- manifest.json` before the professional issue review. Exit 0 means evidence fields passed, 1 means review holds, and 2 means malformed input or invocation. The tool evaluates the manifest supplied. The discipline leads verify source documents, scope completeness and engineering conclusions. Drawing authorisation and model exchange version remain separate. Prepare independent manifests per drawing revision or work package where the issue register has mixed sheet revisions. See the synthetic input in `tests/delivery-review.mjs` for field names and units.


[Reviewed upstream capabilities](survey-delivery-sources.md) · [Synthetic example manifest](../../../examples/delivery/review.json)

## Initiate a specialist at the point a blocker is discovered

Run delivery_review on the BIMja bus for each revision-scoped package. It dispatches every finding, performs the first role-specific project inspection and retains a task in the saved project. For an issue identified from a render, drawing or inspection use blocker_dispatch immediately, passing the scope, a stable key, role, asset IDs and the concrete next action. Reuse the same scope and key on retry. Read blocker_tasks through the UI command palette, runner or MCP. Run the assigned work under agent:<role>; reference its drawing, model or field evidence when an independent reviewer calls blocker_verify. A recurring finding reopens the same task. Field measurements and engineering decisions stay with their responsible professionals.
