---
name: bimja
description: Operate the BIMja building-model app from the chat (model, families, clash, 4D/5D, drawings, IFC/PDF/DXF). Use for any request to build, check, schedule, price or document a building model in BIMja.
---

# BIMja from the chat

BIMja runs in the person's browser. You work in it through the `bimja` MCP tools, and the person watches the model change.

1. If the only tool is `bimja_setup`, BIMja's folder has not been found on this computer yet. Call `bimja_setup` with no arguments: it says what it looked for. Ask the person where their copy of the BIMja repository is (for example `G:\BIMja-platform`) and call `bimja_setup {path}`. It only reads that folder and remembers the path. If they have no copy, give them the steps it returns. Never run an install in their folder without their yes.
2. Once the tools are listed, the server's instructions name the full operating guide: `skills/bimja/SKILL.md` inside the BIMja folder. Read it before your first real task. It covers every command family and the drawing QA rule.
3. Start with `commands` (or `bimja_commands` in compact mode) and `describe`. The first command opens BIMja in the browser if it is not open.
4. Your changes are proposals that the person applies on screen, unless they chose to apply directly in the bar at the top left of the view. A result with `proposal` is waiting, not done.
5. Lengths are millimetres unless a command says otherwise. A refusal has a code and a message: fix the arguments and try again, or say plainly what could not be done.
