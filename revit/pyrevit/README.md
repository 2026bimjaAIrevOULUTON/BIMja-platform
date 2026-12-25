# Revit handover through pyRevit

Once the design is approved, the Revit work is planned in BIMja and carried out in Revit by three pyRevit buttons. They exchange two files: the **handover file** goes to Revit, the **receipt** comes back. No network connection, add-in or admin rights are needed.

**Status:** tested in Python 3 and IronPython 2.7 against a simulated Revit, with every Revit API name checked against the Revit 2025, 2026 and 2027 API. **Not yet run in a real Revit or a real pyRevit.** Try it on a copy in an empty folder first.

## Install
1. Copy the folder `Handover.extension` to the PC, for example to `C:\Users\<you>\pyRevit\Handover.extension`.
2. In Revit: **pyRevit tab → Settings → Custom Extension folders**, add the folder that *contains* `Handover.extension`, then **Save Settings and Reload**.
3. A **Handover** tab appears with **Preview**, **Run** and **Check**.

Needs Revit 2022 or later and pyRevit with its default IronPython engine.

## Use
1. In BIMja, **4. Coordinate → Revit handover (pyRevit)**: choose how to split the model and press **Plan Revit work**. Untick what is not wanted. An agent can do the planning (`revit_handover_plan`, `revit_handover_task`).
2. A person enters their name and presses **Approve model**. An agent cannot. If the model changes afterwards, plan and approve again.
3. **Handover file** downloads the file. Take it to the Revit PC.
4. In Revit, **Preview** lists every task and changes nothing.
5. **Run** asks which tasks, which folder and which project template. It makes one Revit file after another, saves each, and writes `<id>-receipt.json` in the folder.
6. Back in BIMja, **Load receipt** shows the result per file and task.
7. **Check** compares an open Revit file with the handover file at any time and changes nothing.

## What it makes
| Task | In Revit |
|---|---|
| Files | One per discipline, per named model, or a single one, plus a coordination file that links the others origin to origin |
| Shared coordinates | Set from the project's map position and measured at control points. A file more than 1 mm out is **not saved** |
| Levels, grids | Native levels and grids |
| Elements | Walls, floors, roofs, doors, windows, rooms and placed families; anything without a native form becomes a fixed shape |
| Views | A plan per level, four elevations, two sections, a 3D view |
| Schedules, tags | Doors, windows and rooms |
| Sheets | Views and schedules on sheets, at a scale that fits the paper |

**Running it again** updates what changed and leaves the rest. Elements deleted by hand in Revit are made again; views, sheets and grids that exist are kept. Elements that are no longer in the approved model are reported, not deleted.

## Limits
- Fixed shapes cannot be edited like walls or families. The preview says how many there are.
- Doors, windows and equipment use families that are loaded in the template. Where none fits, the element arrives as a fixed shape or uses the nearest door or window family, and the receipt says so.
- Schedule field names follow Revit's language; a field that is not found is reported.
- Revit has no map scale factor, so distances are true size.
- Dimensions, details and annotation beyond tags are not made.
- A file that is open in Revit is skipped. Close it and run again.
- Works with Revit; not made or endorsed by Autodesk or pyRevit.
