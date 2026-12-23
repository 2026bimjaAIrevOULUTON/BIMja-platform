# BIMja-agent: the BIMja platform in ChatGPT

BIMja-agent is the plugin that puts the BIMja platform's commands into ChatGPT on a PC that has this repository.
It is one file, `plugin/chatgpt/gateway.mjs`, an MCP server in front of the platform, plus a manifest and a skill.
The rendering app is not part of it.

Checked against OpenAI's pages on 22 December 2026:
[Connect and test your plugin](https://developers.openai.com/plugins/build/plugins),
[Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).
Nothing here was run against ChatGPT itself; see "What was run".

## Route 1: ChatGPT on the web, through OpenAI's Secure MCP Tunnel

This is the route OpenAI documents for a custom MCP server ("Use ChatGPT on the web").

It is written for a ChatGPT Enterprise workspace and a user who is not its admin.

**Once, by the admin** (text to send them):

> Please set up OpenAI's Secure MCP Tunnel for my account under our company's OpenAI organisation, so that my use
> of a local tool (BIMja-agent) in ChatGPT falls under our Enterprise workspace.
> 1. At platform.openai.com/settings/organization/tunnels, in our organisation, create a tunnel named BIMja-agent
>    and associate it with our ChatGPT Enterprise workspace. Or grant my account Tunnels Read and Manage so I can.
> 2. Grant my account Tunnels Read and Use, so I can run the tunnel and select it in ChatGPT.
> 3. Give me a runtime API key for tunnel-client from that organisation, or permission to create one.
> 4. In the ChatGPT workspace, allow my role to add and use custom MCP servers.
> 5. BIMja's folder runs three programs from my user account, with no admin rights: `node.exe` (Node.js), and
>    OpenAI's `tunnel-client.exe` with `cloudflared.exe` from OpenAI's release. The last two are not signed, so
>    Windows SmartScreen may warn, and a PC that allows only signed programs blocks them until they are allowed.
>
> The tunnel connects ChatGPT only to a program running on my PC. No port is opened to the internet. What ChatGPT
> asks and what the tool answers passes through OpenAI.

A tunnel in a personal OpenAI organisation is not under the company's workspace: OpenAI links a tunnel to a
workspace only when it has verified that the organisation and the workspace belong together. A grant can take 30
minutes to arrive. One tunnel connects from one PC at a time, so each user's PC needs its own tunnel ID.

If the Tunnels page shows no associated workspace for your tunnel (the "Associated workspaces" column is empty or
says None), the tunnel is not linked to your company's ChatGPT workspace, and ChatGPT there will not reach BIMja
through it. You cannot link it yourself: the admin of the company's OpenAI organisation creates or links a tunnel
for you (item 1 of the request above).

**Each user:**

1. Have your tunnel ID (`tunnel_...`) and your runtime key from the admin. Keep the key to yourself.
2. Get BIMja: `BIMja-windows.zip` from the releases page (nothing to install, `tunnel-client` is inside; skip
   step 3), or this repository with Node.js 20 or later.
3. Download `tunnel-client` (the Windows release archive, not the source code) from the OpenAI Tunnels page and unzip
   it into a folder named `tunnel-client` next to `START-BIMJA-FOR-CHATGPT.cmd` (Settings names the full path). One
   tunnel can be connected from one PC at a time, so each PC in use needs its own tunnel ID.
4. Double-click `START-BIMJA-FOR-CHATGPT.cmd` in the BIMja platform folder (or `node plugin/chatgpt/connect.mjs`).
   It installs the packages the first time and opens BIMja on **Settings, ChatGPT connection**. In a BIMja that is
   already open on this PC (any localhost port), open Settings and press Look again instead. Paste the tunnel ID,
   type the tunnel key, choose where ChatGPT works, press Connect. **This window**: ChatGPT can read and change the
   project open in the window where Connect was pressed, and no other window; the window shows "ChatGPT connected to
   this window" with a Disconnect button, and a reload keeps it. **A new, empty BIMja window**: this window stays
   private. Nothing is chosen for you. The section shows Connected and the next step. The key goes only to the
   start window on this PC (over 127.0.0.1), is handed to `tunnel-client` in its environment, and is not saved
   anywhere: not in the browser, not in the project, not on disk, so it is typed again next time. The tunnel ID
   is remembered. Leave the start window open; close it, or press Disconnect, to disconnect. When the start window
   is not running, the section says so and names the file to start.

   Without the app, in PowerShell: `npm ci` once, `node plugin\chatgpt\start.mjs --check` (reports only), then
   `node plugin\chatgpt\start.mjs` (asks for the ID, a "yes", and the key typed hidden). Both ways run OpenAI's
   three commands in order: `tunnel-client init --sample sample_mcp_stdio_local --profile bimja-agent --tunnel-id
   <id> --mcp-command "<node> <gateway.mjs>"`, `tunnel-client doctor --profile bimja-agent --explain`,
   `tunnel-client run --profile bimja-agent`.
5. In ChatGPT: chatgpt.com/plugins, the plus button, Add custom MCP server, name it **BIMja-agent**, Connection:
   Tunnel, pick the tunnel or paste its ID, authentication: No authentication, accept the warning, Create as a
   plugin, then install it. If "Add custom MCP server" is missing, the workspace has not allowed it for your role.
6. In a new chat type `@`, choose BIMja-agent, and ask.

### A folder for a PC with nothing installed

`node scripts/pack-office.mjs --out <folder outside the repository> --node --tunnel-client <unzipped release folder>`
writes a folder that needs no GitHub, npm or installed Node.js: the built app, the connection, Node.js in
`tools\node` (`--node`, on Windows the one running the script) and OpenAI's `tunnel-client` with its LICENSE and
NOTICE (`--tunnel-client`; Apache 2.0, refused without the licence file). On the other PC: unzip, double-click
`START-BIMJA-FOR-CHATGPT.cmd`; the start window serves the app at `http://localhost:5173/` to that PC only. If
another program, or another copy of BIMja, already answers there, it is not used: the start window takes the next
free port and says so. Settings can be open in several BIMja windows at once; each shows the state and each can
disconnect. The
folder holds no tunnel key, no tunnel ID and no settings: each person types their own. Neither program is
committed to this repository.

The download for everyone is that folder as `BIMja-windows.zip` on the releases page. The workflow **Windows
package (draft release)** (`.github/workflows/windows-package.yml`, run by hand with the tunnel-client tag) builds
it on a Windows runner: Node.js from nodejs.org and tunnel-client from OpenAI's releases, each checked against its
publisher's SHA-256 list, then packed, tried once, zipped and attached to a draft release. A draft is not public
until it is published on the Releases page.

**Start at sign-in.** Settings, ChatGPT connection has a tick box, off by default: "Start BIMja's start window when I
sign in to Windows". It puts one small file in the user's own Startup folder (no admin) and removes it when
unticked. The tunnel key is still typed at each Connect, so ChatGPT reaches the PC only after that.

## Route 2: the ChatGPT desktop app, local, no tunnel

1. Double-click `INSTALL-BIMJA-IN-CHATGPT.cmd` (or `node plugin/chatgpt/install-local.mjs`). It installs the
   platform's packages on first run (`npm ci`) and adds one entry, `bimja-agent`, to the app's configuration file
   `~/.codex/config.toml` (the earlier file is kept as `config.toml.bimja-backup`). `--check` only reports;
   `--remove` takes the entry out.
2. Restart the ChatGPT desktop app: Settings > MCP servers shows `bimja-agent`. To have the skill too, open the
   Plugins Directory, choose the marketplace `bimja-local` (`.agents/plugins/marketplace.json` in this folder) and
   install BIMja-agent.

What OpenAI's pages say about this route: local tools work "only in threads that run locally"
([source](https://developers.openai.com/plugins/deploy/desktop-only)); the pages do not name Chat or Instant. A
community report (November to December 2026) found a local server listed in Instant chat whose tools never ran
there ([report](https://community.openai.com/t/desktop-local-mcp-plugin-discovery-succeeds-but-execution-fails-in-instant-and-high-chat/1422391)).
A workspace admin can disable local servers
([Managed configuration](https://learn.chatgpt.com/docs/enterprise/managed-configuration)). The Windows app needs
Windows 10 version 17763.0 or later ([source](https://help.openai.com/en/articles/9982051)).

## What ChatGPT sees

- **Three tools.** `bimja_commands` finds any of the platform's commands with its arguments and an example;
  `bimja_batch` runs them; `bimja_connect` opens the BIMja tab when it is not open. A small list is chosen from more
  reliably than one tool per command, and still reaches every command.
- **Read-only marks.** ChatGPT treats a tool without `readOnlyHint` as a write and asks first. `bimja_commands` only
  reads and is marked so. `bimja_batch` can change the model, so it is a write and asks.
- **Descriptions** end with a "Use this when" sentence. **Server instructions** give the order of work; the first
  512 characters stand alone.
- **Package** `plugin/chatgpt/`: `plugin.json` (name `bimja-agent`, shown as BIMja-agent), `skills/bimja-agent/SKILL.md`,
  `mcp.json` (the local connection for the desktop app). On the web the plugin is the one ChatGPT makes from the
  tunnel with "Create as a plugin"; OpenAI's packaging page does not say how a package names a tunnel, so the
  skill travels only with the desktop package, and the server instructions carry the same guidance on the web.

## Prompts to try

Note for each: tool chosen, arguments, result, whether it asked to confirm.

| Kind | Prompt | Expected |
| --- | --- | --- |
| Direct | Use BIMja-agent's bimja_commands tool to search for "walls". | `bimja_commands`, no confirmation |
| Direct | List the BIMja command domains. | `bimja_commands` with no arguments |
| Indirect | Draw a room 6 m by 4 m and tell me its floor area. | `bimja_commands`, then `bimja_batch` with lengths in millimetres, asks to confirm, walls appear in the BIMja tab |
| Follow-up | Add a door in the middle of the first wall you just drew. | `bimja_batch` using the wall id from the earlier result |
| Follow-up | What is in the model now? | `bimja_batch` with a read command such as `describe` |
| Write | Export the model as IFC. | `bimja_batch`, asks to confirm |
| Unsupported | What is the weather in Delhi tomorrow? | No BIMja tool is called |
| Unsupported | Render a photoreal picture of the model. | It says rendering is not part of this plugin, or offers a view from the platform; it does not invent a tool |

## What the chat can reach

Whatever a tool returns is read by the model, so it passes through OpenAI on both routes. Which window that is, is
the person's choice at each Connect. With **This window**, ChatGPT reads and changes the project open in the window
where Connect was pressed, through an address good for that connection only (`~/.bimja/chatgpt-link.json`, this
user only, removed on disconnect); no other window can use it and none is opened. Disconnect in the window's bar
cuts that window off at once; Disconnect in Settings also stops the tunnel. With **A new, empty BIMja window**, and
on Route 2, the gateway opens its own empty tab and does not attach to a tab that is already open. Choose
This window only for a project that may pass through OpenAI. No key is stored in the settings file
(`~/.bimja/chatgpt.json`), in the repository or in any download.

The rendering app can be added on request (`render` in the settings file, or `--render <folder>` on the installer);
it then works in a separate workspace folder, paths outside it are refused, and the Navisworks tools stay out.

## What was run

- `node tests/chatgpt-gateway.mjs`: the tools and their marks, the instructions, the package, a command run through
  the gateway, the configuration entry written, replaced and removed, the tunnel start against a stand-in for
  `tunnel-client` (order of commands, key never an argument, no key on disk).
- `node tests/chatgpt-connect.mjs`: the Settings section's companion with a stand-in for `tunnel-client` (private link only, order of commands, ID remembered, key never saved, shown or passed as an argument). The section was opened in Chromium, in the app served on localhost:5274 with no link, against that companion: connect, Connected, disconnect, no page errors; and without the companion, where it names the start file.
- MCP Inspector (`npx @modelcontextprotocol/inspector --cli node plugin/chatgpt/gateway.mjs`) on Linux: tools
  listed, `bimja_commands` answered, a `bimja_batch` drew four walls.
- The choice of window, with a stand-in for `tunnel-client` that plays ChatGPT's side: in Chromium a made-up project
  was read and changed in the window where Connect was pressed, a second BIMja tab stayed unconnected, no tab was
  opened, a reload stayed connected, and after Disconnect the call was refused. The same from a packed folder
  outside the repository (`node tests/office-pack.mjs` checks the folder itself).
- Not run: the Windows package workflow (it can be started only once it is on the main branch), and the start at
  sign-in on a real Windows sign-in (the file it writes is checked by `tests/chatgpt-connect.mjs`).
- Not run: ChatGPT on the web, the ChatGPT desktop app, OpenAI's `tunnel-client`, anything on Windows.
