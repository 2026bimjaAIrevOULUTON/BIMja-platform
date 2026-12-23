# BIMja-agent: the BIMja platform in ChatGPT

BIMja-agent is the plugin that puts the BIMja platform's commands into ChatGPT on a PC that has this repository.
It is one file, `plugin/chatgpt/gateway.mjs`, an MCP server in front of the platform, plus a manifest and a skill.
The rendering app is not part of it.

Checked against OpenAI's pages on 22 December 2026:
[Connect and test your plugin](https://developers.openai.com/plugins/build/plugins),
[Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).
Route 3 against [Authentication](https://developers.openai.com/plugins/build/auth) on 24 December 2026.
See "What was run" for what was and was not run against ChatGPT itself.

## Route 1: ChatGPT on the web, through OpenAI's Secure MCP Tunnel

This is the route OpenAI documents for a custom MCP server ("Use ChatGPT on the web").

It is written for a ChatGPT Enterprise workspace and a user who is not its admin.

**Each user, in order:**

1. Get BIMja: `BIMja-windows.zip` from the releases page (nothing to install, `tunnel-client` is inside), or this
   repository with Node.js 20 or later. With the repository, also download `tunnel-client` (the Windows release
   archive, not the source code) from the OpenAI Tunnels page and unzip it into a folder named `tunnel-client` next
   to `START-BIMJA-FOR-CHATGPT.cmd` (Settings names the full path).
2. Double-click `START-BIMJA-FOR-CHATGPT.cmd` (or `node plugin/chatgpt/connect.mjs`) and leave its window open. It
   opens BIMja on **Settings, ChatGPT connection**. In a BIMja that is already open on this PC (any localhost
   port), open Settings and press Look again instead. A second double-click while a start window of the same folder
   runs only opens BIMja; it starts nothing more. It finds the first through `~/.bimja/chatgpt-start.json` (its
   port and a random secret, readable by this user only) and opens only an address that the holder of that secret
   names, so another program on the PC cannot pose as the start window.
3. **Tunnel ID**: on [platform.openai.com/settings/organization/tunnels](https://platform.openai.com/settings/organization/tunnels),
   the ID of your tunnel (`tunnel_` and 32 letters and digits). One tunnel connects from one PC at a time, so each
   PC in use needs its own tunnel ID.
4. **Tunnel key** (OpenAI calls it a runtime API key): on
   [platform.openai.com/settings/organization/api-keys](https://platform.openai.com/settings/organization/api-keys),
   in the same organisation, create a new secret key, choose **Restricted**, set Tunnels to **Read** and **Use**
   (not All, and not an admin key), and copy it. Your account also needs Read and Use on that tunnel. Keep the key
   to yourself.
5. In Settings: paste the tunnel ID, type the tunnel key, choose where ChatGPT works, press Connect. **This
   window**: ChatGPT can read and change the project open in the window where Connect was pressed, and no other
   window; the window shows "ChatGPT connected to this window" with a Disconnect button, and a reload keeps it. **A
   new, empty BIMja window**: this window stays private. Nothing is chosen for you. The key goes only to the start
   window on this PC (over 127.0.0.1), is handed to `tunnel-client` in its environment, and is not saved anywhere:
   not in the browser, not in the project, not on disk, so it is typed again next time. The tunnel ID is
   remembered. Leave the start window open; close it, or press Disconnect, to disconnect.
6. Read the state. **Connected** means the tunnel program reports that it reached OpenAI with this tunnel ID and
   key; until then it says Connecting. With This window, the bar on the view says the same. **Started, but not connected to OpenAI** comes with the reason in plain words: the key was refused (401),
   the key or account lacks Read and Use on this tunnel (403), the tunnel ID is not known for this key (404), the
   company proxy asks for a sign-in, or api.openai.com cannot be reached. If Windows does not let
   `tunnel-client.exe` start, the section says that, and that the key was not used.
7. In ChatGPT: [chatgpt.com/plugins](https://chatgpt.com/plugins), the plus button, Add custom MCP server. Name:
   **BIMja-agent**. Connection: Tunnel, then pick the tunnel or paste its ID. Authentication: No authentication.
   Tick "I understand and want to continue", press Create as a plugin, then install the plugin.
8. In a new chat type `@`, choose BIMja-agent, and ask.

**When something is missing, an admin is needed.** The tunnel is not offered in ChatGPT, the Tunnels page shows no
associated workspace for it (the "Associated workspaces" column is empty or says None), or "Add custom MCP server"
is not there. `plugin/chatgpt/ADMIN-REQUEST.txt` (in the zip: `ADMIN-REQUEST.txt`) is the text to send. It has
three parts, because three people may be involved: the owner or admin of the company's OpenAI Platform
organisation (a tunnel associated with the ChatGPT workspace, Tunnels Read and Use, a Restricted key), the admin
of the ChatGPT workspace (custom MCP servers for your role), and IT (allow `tunnel-client.exe`, which is not
code-signed, and let it reach api.openai.com on port 443).

A tunnel in a personal OpenAI organisation is not under the company's workspace: OpenAI links a tunnel to a
workspace only when it has verified that the organisation and the workspace belong together. An account that may
manage tunnels can add the workspace itself when that link exists; otherwise the organisation's owner does it. A
new role can take some minutes to apply.

**What the start window does for the tunnel program** (checked with tunnel-client 0.0.23, see "What was run"):

- `tunnel-client` serves a small health page of its own, by default on 127.0.0.1:8080, and stops when that port is
  taken. The start window gives it a free local port, and reads that page to know whether OpenAI was reached.
- `tunnel-client` does not read the Windows proxy settings. The start window asks Windows which proxy this user
  has for api.openai.com (a fixed proxy, an automatic proxy script or automatic detection) and hands it to that
  program alone. No Windows setting is changed and the proxy is never gone around. The address is not shown or
  logged. A proxy already set as `HTTPS_PROXY` is left as it is. If Windows uses an automatic script that cannot be
  read on a locked-down PC, the section says so. A proxy that asks for a separate sign-in cannot be passed.
- An earlier profile (another tunnel ID, another window choice) is replaced at each Connect, not reused.
- `cloudflared`, which OpenAI's release archive also carries, is not started on this route (stdio command, long
  polling to api.openai.com) and is left out of the zip.

Without the app, in PowerShell: `npm ci` once, `node plugin\chatgpt\start.mjs --check` (reports only), then
`node plugin\chatgpt\start.mjs` (asks for the ID, a "yes", and the key typed hidden). Both ways run OpenAI's three
commands in order: `tunnel-client init --force --sample sample_mcp_stdio_local --profile bimja-agent --tunnel-id
<id> --mcp-command "<node> <gateway.mjs>"`, `tunnel-client doctor --profile bimja-agent --explain`,
`tunnel-client run --profile bimja-agent`.

### A folder for a PC with nothing installed

`node scripts/pack-office.mjs --out <folder outside the repository> --node --tunnel-client <unzipped release folder>`
writes a folder that needs no GitHub, npm or installed Node.js: the built app, the connection, Node.js in
`tools\node` (`--node`, on Windows the one running the script) and OpenAI's `tunnel-client` with its LICENSE and
NOTICE (`--tunnel-client`; Apache 2.0, refused without the licence file; `cloudflared` is left out), with
`README-FIRST.txt` (the first run, in order) and `ADMIN-REQUEST.txt`. On the other PC: unzip, double-click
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
unticked. The tunnel key is still typed at each Connect, so ChatGPT reaches the PC only after that. At sign-in the
start window starts minimised and opens no browser tab: open the address it serves (usually
`http://localhost:5173/`). The box shows ticked only when the file names this folder; a file left by a moved
folder or a second copy is named instead. A folder whose path has `%`, `&`, `^`, `!` or a letter outside plain
English is refused with that reason, because a Windows start file cannot carry it. To remove the file by hand:
Windows key + R, `shell:startup`, delete `BIMja ChatGPT connection.cmd`.

## Route 2: the ChatGPT desktop app, local, no tunnel

The desktop app starts BIMja-agent itself as a local server (STDIO). No tunnel ID, no key and no start window are
needed. The packaged folder (above) can sit anywhere, for example `D:\BIMja`: unzip, move the folder named `BIMja`
to where it stays, and do step 1 again whenever it is moved.

1. Double-click `INSTALL-BIMJA-IN-CHATGPT.cmd` (or `node plugin/chatgpt/install-local.mjs`). It shows what the
   app's form takes for the folder it is in and, in a packaged folder, writes that to `CHATGPT-DESKTOP-VALUES.txt`
   and opens it. Then it asks: `Y` adds one entry, `bimja-agent`, to the app's configuration file
   `~/.codex/config.toml` (the earlier file is kept as `config.toml.bimja-backup`); only Enter changes nothing.
   `--values` only shows and writes the values, `--check` only reports, `--yes` does not ask, `--remove` takes the
   entry out. In a clone, the platform's packages are installed on first run (`npm ci`).
2. Or fill in the app's form "Connect to a custom MCP" by hand. Use the form or the automatic entry, not both.

   | Field | Value |
   | --- | --- |
   | Name | `BIMja-agent` |
   | Type | STDIO |
   | Command to launch | the Node.js that runs BIMja: `<folder>\tools\node\node.exe` in a packaged folder |
   | Arguments | one: `<folder>\plugin\chatgpt\gateway.mjs` |
   | Environment variables | none needed |
   | Environment variable passthrough | none |
   | Working directory | `<folder>` |

3. Restart the desktop app. To have the skill too, open the Plugins Directory, choose the marketplace
   `bimja-local` (`.agents/plugins/marketplace.json` in this folder) and install BIMja-agent.

**Arguments and variables.** BIMja needs the one argument and no variable: the model lives in the BIMja window,
so there is no tool path or export folder to name, and files it exports are saved by the browser. One variable is
optional, `BIMJA_BROWSER`: the full path of a browser, when BIMja should open in another one than the default.

**Which window.** At its first request BIMja-agent starts the folder's own local server unseen (the same one the
start file runs; it ends when the desktop app has stopped the last BIMja-agent that used it) and opens BIMja in a new, empty window. To let
ChatGPT work in a window that is already open: in that window, Settings, ChatGPT connection, "ChatGPT desktop
app", **Let the desktop app work in this window**. The start window notes that window's one-time address in
`~/.bimja/chatgpt-local-link.json` (this user only, removed when the choice ends), the gateway reads it within a
few seconds, and from then on works in that window and in no other; a reload keeps it. **Let go of this window**
goes back to a new, empty window. A window is used by the tunnel or by the desktop app, never by both: connecting
the tunnel into a window ends the desktop app's hold on it, and while the tunnel works in a window the desktop
app is not given one. The section also shows the three values for the folder, with Copy buttons.

**The plugin.** `plugin/chatgpt/` is also the plugin BIMja-agent: `plugin.json` (and the same as
`.codex-plugin/plugin.json`), five skills (`skills/`: the rules, modelling, checking, drawings and IFC, the
connection), the icon and a README with the texts for the plugin's Details page. `node scripts/pack-chatgpt-plugin.mjs
--out <folder>` writes it as a folder of its own with no MCP entry, and the Windows package holds that folder as
`chatgpt-plugin\bimja-agent`. The tools come from the server entry above, so BIMja is not listed twice and the plugin
names no path. A plugin a member makes starts private; sharing it or showing it in the workspace directory are
separate steps with their own permissions, and none of them is a review or an approval of the plugin
([Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)).

**The plugin with the server inside.** A chat can show the plugin and still have none of its tools: the skills are
there, the server added by hand is not offered to that chat. For that case the plugin can carry the server entry
itself. `node plugin/chatgpt/plugin-server.mjs --out <new folder>` (in the Windows package:
`tools\node\node.exe plugin\chatgpt\plugin-server.mjs --out <new folder>`) writes the same plugin with `mcp.json` (type
`stdio`, as OpenAI's page on [desktop-only plugins](https://developers.openai.com/plugins/deploy/desktop-only)
shows it) and the same entry as `.mcp.json`, named by `mcpServers` in `.codex-plugin/plugin.json`. The entry names
this folder's Node.js, the gateway file and the folder as working directory, so such a plugin works on the PC it was
made on and is made again when the folder moves; `node scripts/pack-chatgpt-plugin.mjs --out <folder> --server
D:\BIMja` makes one for a folder on another PC. It passes on no variable and holds no key. Zip the folder
`bimja-agent`, upload it in the ChatGPT desktop app, and switch off the `bimja-agent` entry that was added by hand, so
BIMja is listed once. Uploading a plugin that carries a server needs the workspace permission "Create plugins with
MCPs", which is off by default in Enterprise workspaces (the help page above). OpenAI's page says such a plugin is
"Desktop only": it does not run in ChatGPT in the browser. Not run in ChatGPT: whether its tools then reach an
ordinary chat is not known.

What OpenAI's pages say about this route: local tools work "only in threads that run locally"
([source](https://developers.openai.com/plugins/deploy/desktop-only)); the pages do not name Chat or Instant. A
community report (November to December 2026) found a local server listed in Instant chat whose tools never ran
there ([report](https://community.openai.com/t/desktop-local-mcp-plugin-discovery-succeeds-but-execution-fails-in-instant-and-high-chat/1422391)).
A workspace admin can disable local servers
([Managed configuration](https://learn.chatgpt.com/docs/enterprise/managed-configuration)). The Windows app needs
Windows 10 version 17763.0 or later ([source](https://help.openai.com/en/articles/9982051)).

## Route 3: ChatGPT on the web, through a relay (Server URL), no tunnel and nothing installed

For a ChatGPT that can add a custom MCP server by **Server URL** but has no tunnel to use. A small relay on the
internet stands between ChatGPT and the BIMja window: the window holds a connection to the relay, ChatGPT posts to the
relay, and the relay passes each tool call to the one window whose link key the person signed in with. Neither the
start file, nor OpenAI's tunnel, nor a key from OpenAI is needed, and BIMja can be the app on the web or the one from
the Windows package.

1. Someone puts the relay on the internet once: `relay/README.md` (Cloudflare's free plan, three steps in the
   browser). No relay address is built into BIMja. One relay serves any number of people.
2. In BIMja: Settings, ChatGPT connection, **Online link**. Paste the relay address and press **Connect this window**.
3. In ChatGPT: [chatgpt.com/plugins](https://chatgpt.com/plugins), the plus button, Add custom MCP server. Name:
   BIMja-agent. Connection: Server URL, with the Server URL BIMja shows. Authentication: OAuth. Tick "I understand and
   want to continue" and press Create as a plugin.
4. ChatGPT opens the relay's sign-in page. In BIMja press **Copy** next to Link key, paste it there, press **Connect**.
   Install the plugin; in a chat type @ and choose BIMja-agent.

On later days only step 2 is needed. **Sign ChatGPT out** ends ChatGPT's sign-in to the link, **New key** ends the key
as well, **Disconnect** takes this window off the relay. A plugin made this way can be shared: each person signs in
with the key of their own window and reaches that window only. The link key and the relay address are kept in the
browser (localStorage), so that the link works again on later days; the key is never given to ChatGPT.

What to know before using it: everything ChatGPT asks and everything BIMja answers passes through OpenAI and through
the relay's host, so a window whose project must stay on the PC is not connected this way. Custom MCP servers have to
be allowed for the person's role in the workspace ("Create plugins with MCPs" is off by default in Enterprise
workspaces, [Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)). OpenAI's page on
[authentication](https://developers.openai.com/plugins/build/auth) says ChatGPT signs in with OAuth and cannot send
an API key of the server's own; the relay follows that page. If the sign-in does not work in a ChatGPT, BIMja has
"Copy the address with the key in it" for the Server URL with No authentication: whoever has that address has the
window, so a plugin made with it is never shared.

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
- OpenAI's `tunnel-client` 0.0.23 itself, on Linux, without a key and without OpenAI (a stand-in for its control
  plane and a stand-in proxy on this computer): it stops when port 8080 is taken and starts on the free port it is
  given; it uses a proxy handed to it as `TUNNEL_CLIENT_HTTP_PROXY`; its health page reports cloudflared as
  disabled and it runs without that file; `init` keeps an earlier profile unless `--force` is given; a command with
  spaces and brackets in its paths arrives whole. Through the start window and the Settings section in Chromium,
  from a packed folder: Connected when the control plane accepts, and the plain reason when it answers 401, 403 or
  404 or when a proxy asks for a sign-in; no key and no proxy name or password on screen; a second start of the
  same folder only opens BIMja; a page opened with the link of a start window that is gone finds the running one.
- `node tests/chatgpt-desktop.mjs`, from a packed folder moved after unpacking, with the desktop app's side and
  the windows played by the test: nothing starts before the first use; then the folder's server starts unseen and
  a new window is opened at its address; a window chosen in Settings answers the next call and no window is
  opened; a reload keeps it; letting go leads to a new window; the tunnel and the desktop app never hold a window
  together; the unseen server stays while a second gateway uses it and ends with the last; the values file names
  the folder. The same in Chromium with
  the real app: the three values shown in Settings, four walls drawn by a call in the chosen window, the first
  window let go, a reload, letting go, a new window. Not run: the ChatGPT desktop app itself, and none of this on
  Windows.
- `node tests/chatgpt-plugin.mjs`: the plugin folder (no MCP entry, program, path or key; both manifests alike;
  every skill's front matter read strictly, after ChatGPT refused a description with a colon in it; a summary of 30
  characters or less and an icon under 10 KB; skills name only the server's tools and existing commands). The
  plugin with the server inside: the entry for a folder in both layouts, and started exactly as the entry says, the
  server lists its three tools. Every example in the skills was run through the gateway against the app in Chromium
  and answered without a refusal. ChatGPT took the first package (14 files, 5 skills) as a private workspace plugin
  and reported the front matter and the summary; the plugin's tools did not reach that chat. Not run: a tool call
  from the plugin in ChatGPT, and the plugin with the server inside.
- On Windows, once, with OpenAI's `tunnel-client.exe` and a made-up tunnel ID and key: it started, and the section
  showed "Started, but not connected to OpenAI" with the 401 reason; Disconnect ended it; the key was not on disk.
- `node tests/chatgpt-proxy.mjs`: which proxy is found from Windows' answers, played in the test (fixed proxy,
  per-protocol list, exceptions, an automatic script answered by Windows, an unreadable script, a proxy set by hand).
- The Windows package workflow, on GitHub: it made the zip and a draft release, and the zip was unpacked and
  started on a Windows runner with no Node.js installed.
- Not run: the start at sign-in on a real Windows sign-in; reading the proxy on a real Windows PC behind a company proxy (on a PC
  without a proxy the question put to Windows was answered in under two seconds; a proxy's answers were played in
  the test).
- Route 1 by the owner, once, with the packaged folder on a Windows PC and a personal ChatGPT account: Settings
  showed Connected, the plugin was created in ChatGPT, and ChatGPT drew walls in the open BIMja window. A tunnel
  whose organisation is not linked to the ChatGPT workspace was refused by ChatGPT when the plugin was created
  ("The MCP server denied access").
- `node tests/online-link.mjs` (Route 3): the page's own link and BIMja's engine against the relay on Node, and the
  same file against the relay as a Cloudflare Worker in Cloudflare's local runtime (also on every pull request).
  Sign-in: a wrong or unknown key, a key whose window is not connected, a code used twice, late, or with another
  verifier, client, return address or server, a token at another room, signing out, New key; two links never mix.
  The built app in Chromium against that local Worker, with a stand-in for ChatGPT: the real sign-in page, the key
  copied with BIMja's Copy button, walls drawn with the token, a reload, Sign ChatGPT out.
- Not run: the ChatGPT desktop app with BIMja-agent (Route 2); a relay deployed on Cloudflare, and ChatGPT's own
  form and sign-in window with it (Route 3); any route in an Enterprise workspace.
