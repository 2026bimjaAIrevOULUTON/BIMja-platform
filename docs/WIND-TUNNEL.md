# Wind tunnel

Press **Wind** under the 3D view. The tunnel builds itself around the model, the air starts to move, and the loads appear when it has settled. Turning on *Weather and wind* (Handover, Live twin) opens it with the live wind direction.

## What it shows

- **Moving air** past the building, coloured by speed, and **wall pressure** (blue is suction, red is push).
- **Street level** and **Section**: slices of the air speed.
- **Design wind** or **Live wind now**: the same air flow at the design gust or at the wind blowing now. Loads are always those of the design wind.
- Total sideways load, overturning, roof uplift, load per storey, pressure per wall, the wind where people walk, and the worst of eight directions. *Loads as CSV* saves them.

## Commands

- `wind_study {from_deg, directions, quality, vb, terrain, life, cpi, k3, k4, cyclonic, ids}` works without a browser. `quality: "code"` skips the air and gives the code values only.
- `wind_tunnel {on, from_deg, quality, speed, show}` drives the 3D view, and returns progress and loads.

## How it works

- **Air**: lattice Boltzmann method, 19 directions, with a Smagorinsky model for the eddies smaller than a cell. It runs on the processor in a worker (`src/wind/lbm.c`, WebAssembly). Nothing is uploaded.
- **Building**: the visible model becomes cells aligned with its main walls. Rooms behind closed doors and windows are solid. Mapped neighbours and infill stand in the tunnel but are not loaded.
- **Wind**: a steady wind with the mean profile of the chosen terrain category.
- **Loads**: average pressure coefficients times the design pressure of IS 875 (Part 3): 2015: `Vz = Vb k1 k2 k3 k4`, `pz = 0.6 Vz²`, `pd = Kd Ka pz`, with Kc taken as 1. Beside them stand that code's wall coefficients (Table 5) on the box the building fits in. **Design values take the larger of the two.**

## How far to trust it

Use it to compare shapes and directions and to size things early. **It does not replace a boundary-layer wind tunnel test or a structural engineer's check.**

Checked in `tests/wind.mjs`: design speeds and pressures match a published verification problem (STAAD.Pro, IS 875:2015); the force on a cube is within 0.2 of the code's 0.95; turning the building and the wind together does not change the loads.

Known limits:

- The incoming wind has no gusts of its own. Gusts enter through the code's gust speed, so peak local suctions come from the code's edge values, not from the simulation.
- Fewer than 5 cells across the building is too coarse: only the code's loads are given, and the panel says so. This happens with long low buildings and whole sites. Choose *Fine*, or test one element.
- With only 7 cells across, the highest single-cell pressure on a cube reads about 1.1 where 1.0 is the physical limit (0.86 to 0.89 with 10 to 14 cells). That errs on the safe side.
- Slender buildings (height over 5 times the least width) need the dynamic analysis of clause 9. This is flagged, not done.
- Roof coefficients of the code (Tables 6 to 9), hills (k3 is an input) and interference factors are not worked out.
- Two of the six rows of Table 5 were checked against published examples. An engineer should confirm the others, and the suggested basic wind speed, in the standard.
