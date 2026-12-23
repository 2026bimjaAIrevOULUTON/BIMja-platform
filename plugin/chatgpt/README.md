# BIMja-agent: plugin for ChatGPT

Skills that tell ChatGPT how to work in the BIMja platform on this PC: model a building, check and measure it, make
drawings and an IFC, and what to do when the connection is missing.

## What it needs

The tools come from a local MCP server named `bimja-agent`, added once in the ChatGPT desktop app (STDIO). In the
BIMja folder, `INSTALL-BIMJA-IN-CHATGPT.cmd` shows the values for the app's form for that folder. This plugin does not
add the server a second time: it holds the skills, the name, the icon and the sample prompts.

| Tool | What it does |
| --- | --- |
| `bimja_commands` | Finds a BIMja command with its arguments and an example |
| `bimja_batch` | Runs commands in order in the BIMja window the person watches |
| `bimja_connect` | Finds the open BIMja window, or opens BIMja |

## Skills

| Skill | Use |
| --- | --- |
| `bimja-agent` | The rules for every BIMja request |
| `bimja-model-building` | Walls, doors, windows, floors, levels, structure |
| `bimja-check-model` | Counts, schedules, clashes, measurable code rules |
| `bimja-drawings-ifc` | Sheet sets, register, standards check, issue, IFC |
| `bimja-connection` | Tools missing, BIMja not open, which window is used |

## Fields for the plugin's Details page

- Name: `BIMja-agent`
- Summary: `Drive the BIMja platform on your PC`
- Description: the `longDescription` in `plugin.json`
- Sample prompt: `Draw a 6 m by 4 m room with a door and a window in BIMja and tell me its floor area.`
- Icon: `assets/bimja-icon.png`

## What was run

Every example in the skills was run through the `bimja-agent` server against the BIMja app in a browser and answered
without a refusal. Not run: the plugin inside ChatGPT.

BIMja is source-available under its own licence (see the BIMja platform repository). Output is concept design until
a qualified person checks it.
