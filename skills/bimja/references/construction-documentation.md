# Construction documentation in BIMja

One command builds the full construction set the model supports, every sheet drawn to the same drafting standards and checked against them:

```json
[{"name":"drawing_setup","args":{"standard":"is-nbc","project_code":"B126","originator":"BJA","project_name":"…","client":"…","owner":"…","author":"…","checker":"…","approver":"…","purpose":"For review","concrete_grade":25,"steel_grade":500,"seismic_zone":"IV"}},
 {"name":"drawing_pack","args":{"pack":"construction"}},
 {"name":"standards_check","args":{}},
 {"name":"@drawings","args":{"formats":["pdf","dxf"]}}]
```

`drawing_pack {pack:"construction"}` adds, in register order and only where the model has something to draw: cover, register, general notes; floor plans, reflected ceiling plans, elevations, sections, stairs, enlarged plans (child zones), door and window schedules with type elevations, room finishes, typical details, 3D views; foundation layout, framing plans per level, column schedule, bar bending schedule, structural details; single-line diagram and flow schematics, riser diagrams, one isometric per pipe line (first 60; `max_isos`), spool sheets (`max_spool_pages`), service and coordinated plans, builder's work, equipment schedule.

`drawing_pack {pack:"submission"}` adds the authority set (UP Model Building Regulations 2026) and switches submission mode on.

## The standards every sheet is held to

| Standard | What it governs on the sheet |
|---|---|
| IS 962:1989 (reaffirmed) | Sizes, layout, scales, line weights, lettering, abbreviations, symbols, material hatching (India) |
| IS 7973:1976 | Working-drawing content and scales (plans 1:50/1:100, site 1:200/1:500, details 1:20/1:10/1:5) |
| IS 11665:2009 = ISO 7200:2004 | Title block fields: legal owner, identification number, revision, date, sheet n of N, title, creator, approver, document type and status |
| ISO 9431:1990 (confirmed 2026) | Drawing space, text space and title block on construction sheets |
| ISO 5457:1999 | Trimmed sizes, 20 mm binding edge, centring marks, grid reference zones |
| ISO 128-2:2022 Annex B | Line types and widths: cut 0.7, outline 0.5, primary 0.35, secondary 0.25, thin 0.18, fine 0.13 |
| ISO 128-33:2018 | Views, sections and cuts in construction drawings |
| ISO 3098 | Lettering 1.8 / 2.5 / 3.5 / 5 / 7 mm; nothing below 1.8 mm |
| ISO 129-1, ISO 5455 | Dimensioning; preferred scales |
| ISO 4157-1/-2/-3 | Room names and numbers |
| ISO 3766, ISO 4066 / IS 2502 / SP 34 | Reinforcement notation; bar bending schedules |
| ISO 6412-1/-2/-3 | Piping isometrics and spools |
| IEC 60617 / IS 12032, ISO 14617 | Single-line diagrams; process and piping symbols |
| BS EN ISO 19650-2 + UK NA | Container IDs, status (S0–S4, A1–A5, B1, CR) and revisions (P01…, C01…) |
| ISO 13567 | DXF layer names |
| NBC 2016; UP Model Building Regulations 2026 (notification 5322/77-4-26, 12-10-2026) | Submission content, minimum scales, colour notation, LTP signatures |

Editions were checked in December 2026. Drafting standards govern presentation only: design codes (IS 456, IS 1893, IS 13920, NBC) still need the qualified engineer, and the authority's current notification governs a submission.

## The check

`standards_check {sheet?, verbose?, references?}` composes each sheet and reports errors and warnings:

- **paper**: true trimmed size (an "A2" title on an A4 page is an error).
- **lettering**: no text under 1.8 mm.
- **bounds**: nothing outside the sheet.
- **numbering**: ISO 19650 container form; no malformed numbers.
- **north**: every plan has a north point.
- **labels**: drafted-sheet collisions.
- **submission**: scales not smaller than 1:200 for building plans; LTP name and registration; thick green plot line.
- **Warnings**: line widths off the ISO 128-2 series, non-preferred scales, blank checker or approver, not yet issued.
- **Set level**: duplicate numbers, missing sheet types for what the model holds, an incomplete submission set.

**A set is ready to issue only when `standards_check` reports `errors: 0`**, and someone has looked at the PDFs: the check catches presentation faults, not design errors.

## What each sheet reads from the model

Nothing is invented. A field the model does not hold prints as **TBC**, so a missing decision shows on the sheet.

| Sheet | Reads | Give the model |
|---|---|---|
| `rcp` (per level) | rooms, ceiling fixtures (families named light/downlight, diffuser, return grille, sprinkler, smoke detector, speaker, access panel; mounted 1.8–4.5 m above the level) | `set {id: room, ceiling_finish, ceiling_height (mm), ceiling_grid: "600x600"}` |
| `finishes` | rooms | `set {id: room, floor_finish, skirting, wall_finish, dado, ceiling_finish, ceiling_height, remarks}` |
| `door_window` | door/window types and instances | type fields: `operation` (SINGLE_SWING_LEFT/RIGHT, DOUBLE_DOOR_SINGLE_SWING, SLIDING, FIXED, TOP_HUNG), `material`, `frame`, `finish`, `fireRating`, `ironmongery`, `glazing`, `threshold`, `sill`, optional `mark` |
| `details` | wall type `layers`, floor type `layers` or `finish`, first window, `IfcRailing` `params.height` | layered types |
| `stair` (one per stair) | `IfcStair` masses grouped by position; `params.risers, going, width, handrail` on one of them | stair masses |
| `enlarged` | `zone` (child zones, or codes starting WC/TOI/KIT/STR/LIFT/ENL) or `room` (number) | zones |
| `foundation` | `IfcFooting` masses (`params.mark, mesh "12 @ 150 B/W", top, pcc, cover`), low `IfcBeam`s (plinth/tie), columns, grids | footings |
| `framing` (per level) | `IfcBeam` with top within 400 mm of the level (`params.mark, top, bottom, stirrups, cover`), slabs, columns | beams |
| `column_schedule` | `IfcColumn` (`params.mark, main "8-16", ties "8 @ 100/150", grade, cover`) | columns |
| `bbs` | the params above; SP 34 bend deductions, d²/162 kg/m, IS 13920 end zones | reinforced members |
| `sld` (medium) | `connect {from, to, medium, rating}`; IEC symbol from IFC class or family name; ISO 14617 symbols for other media | connections |
| `riser` | vertical pipe runs (discipline P/M/F) and connections of a medium | pipe `system` names, levels |
| `line_iso` (per line) | pipe sweeps grouped by `system`; valves (`IfcValve`) on the path; equipment at the ends; `params.spec, insulation, design_pressure, test_pressure, medium` | `system` on every pipe |
| `spool` | spools ≤ 6 m per line, numbered per line; tees where a branch meets its header | pipe runs |
| `sub_site` | plot (`drawing_setup {plot}`, a SITE/PLOT zone or a site mass), roads (C-ROAD masses or `road`), ground-floor footprint, drainage/water pipes by name | `plot, plot_no, setbacks, setbacks_required, permissible {far, coverage, height}, road, landmarks, ltp, owner` |
| `sub_plans`, `sub_section` | every level with walls/floors/roof; covered areas; RWP pipes; the stair; the street elevation (`front`) | as above |

## Numbering

- **ISO 19650 container**: `Project-Originator-Volume-Level-Type-Role-Number`. Number = series + sequence per discipline.
- **Series**:
  - General: cover 0001, register 0002, general notes 0011.
  - Architecture (A): RCP 12xx, enlarged 14xx, stair 35xx, details 50xx, door/window 65xx, finishes 66xx.
  - Structure (S): foundation 10xx, framing 11xx, details 50xx, columns 60xx, BBS 65xx.
  - Services: SLD 62xx, risers 67xx, isometrics 71xx, spools 57xx.
  - Submission: 90xx–92xx.
- **IS/NBC shows** `A-1201`, `S-6501`. **US NCS shows** discipline, sheet-type digit and sequence (`A-101`, `S-601`).

## Ground rules (unchanged)

- Structural sheets are indicative until the licensed engineer designs and signs them.
- Columns under 300 mm in ductile frames are raised as RFIs on the column schedule, not silently changed.
- Submission sheets do not imply approval; state the regulation edition assumed.
