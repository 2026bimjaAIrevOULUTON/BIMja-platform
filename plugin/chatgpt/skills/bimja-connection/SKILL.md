---
name: bimja-connection
description: Use when the BIMja tools are missing or unavailable, BIMja does not open, a call says the app is not connected, or the person asks which BIMja window ChatGPT works in.
---
# The connection to BIMja

The tools `bimja_connect`, `bimja_commands` and `bimja_batch` come from a local MCP server named `bimja-agent`, which the ChatGPT desktop app starts on the person's PC. This plugin holds the instructions; the server is added once in the desktop app.

## The tools are not there

Ask the person to check, in the ChatGPT desktop app's settings where local MCP servers are listed:

1. `bimja-agent` is in the list, switched on, and shows 3 tools.
2. Its values point at the BIMja folder on this PC. In that folder, `INSTALL-BIMJA-IN-CHATGPT.cmd` shows the exact values (command, one argument, working directory) and writes them to `CHATGPT-DESKTOP-VALUES.txt`.
3. After a change, or after the BIMja folder was moved, the desktop app is restarted.

Do not invent the values. They depend on where the folder is.

## BIMja is not open, or not connected

Call `bimja_connect`. It finds the BIMja window that is open, or opens BIMja in the browser. The first call can take some seconds, because BIMja's local server starts first. Nothing else has to be started by the person.

## Which window

- By default ChatGPT works in a new, empty BIMja window, and other BIMja windows stay private.
- To work in the window the person already has open, they choose it there: Settings, ChatGPT connection, "ChatGPT desktop app", **Let the desktop app work in this window**. **Let go of this window** ends it.
- What is read from a window passes through OpenAI. Remind the person of that before they choose a window with a confidential project.

## Changes that wait

A write without `"apply": true` is a proposal. The person applies or rejects it in the BIMja window. Say that it is waiting.
