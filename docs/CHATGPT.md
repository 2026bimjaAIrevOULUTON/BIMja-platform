# BIMja in ChatGPT

Two routes put BIMja's commands, and the BIMja rendering app's tools, into ChatGPT on a PC that has this repository.
Both use one file, `plugin/chatgpt/gateway.mjs`: a single MCP server in front of both apps.

Checked against OpenAI's pages on 22 December 2026. Neither route was run against ChatGPT itself; see "What was run".

## Route 1: the ChatGPT desktop app, local, no tunnel and no admin

1. Download this repository (zip or clone) and unzip it. To include the rendering app, unzip its repository into the
   folder next to it.
2. Double-click `INSTALL-BIMJA-IN-CHATGPT.cmd` (or `node plugin/chatgpt/install-local.mjs`). It installs the
   platform's packages on first run (`npm ci`, needs Node.js 20 or later and internet) and adds one entry, `bimja`,
   to the app's configuration file `~/.codex/config.toml`. The earlier file is kept as `config.toml.bimja-backup`.
   `--check` only reports; `--remove` takes the entry out.
3. Restart the ChatGPT desktop app. The server is listed under Settings > MCP servers.

By hand instead of step 2: Settings > MCP servers > Add server > STDIO, command `node`, argument the full path of
`plugin/chatgpt/gateway.mjs`
([Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp?surface=app)).

What OpenAI's pages say, and do not say:

- The desktop app, the Codex CLI and the IDE extension share that configuration file. The page does not name the
  Chat, Work or Instant modes.
- A plugin with a local server can be mentioned "only in threads that run locally"
  ([Submit desktop-only plugins](https://developers.openai.com/plugins/deploy/desktop-only)). A local tool is not
  available on the web or on mobile ([Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)).
- **Ordinary Chat (Instant) is not confirmed.** A community report from 29 November to 18 December 2026 (macOS,
  Plus) found a local server listed and selectable in Instant chat but its tools never ran there, while they ran in
  a local Codex thread. OpenAI had not answered in that thread
  ([report](https://community.openai.com/t/desktop-local-mcp-plugin-discovery-succeeds-but-execution-fails-in-instant-and-high-chat/1422391)).
  Expect this route to work in local Work and Codex threads, which count against plan usage, and treat Instant chat
  as something to try, not something promised.
- A workspace admin can switch local servers off: with an `mcp_servers` allowlist in the managed requirements only
  approved servers are enabled, and an empty list disables all
  ([Managed configuration](https://learn.chatgpt.com/docs/enterprise/managed-configuration)). If `bimja` shows as
  disabled, that is the cause.
- The Windows app needs Windows 10 version 17763.0 or later and comes from the Microsoft Store
  ([Using the ChatGPT Windows app](https://help.openai.com/en/articles/9982051)).

## Route 2: ChatGPT on the web through OpenAI's Secure MCP Tunnel

For ordinary Chat on chatgpt.com. Source: [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).

1. Open https://platform.openai.com/settings/organization/tunnels signed in to the organisation of your ChatGPT
   workspace. If the page says "Tunnels access required", your account lacks the permission: an organisation owner
   grants Tunnels Read and Manage (to create) and Read and Use (to run and to select it); it can take 30 minutes.
2. Create a tunnel, associate it with your ChatGPT workspace, and copy its ID (`tunnel_...`). Create the runtime API
   key for the tunnel client there as the page offers it. Keep the key to yourself.
3. Download `tunnel-client` from the link on that page and unzip it into `%USERPROFILE%\.bimja\tunnel-client`.
4. In PowerShell, in the BIMja platform folder:

   ```powershell
   npm ci                                  # once
   node plugin\chatgpt\start.mjs --check   # says what it found; connects nothing
   node plugin\chatgpt\start.mjs           # asks for the tunnel ID once, a "yes", and the key (typed hidden)
   ```

   or double-click `START-BIMJA-FOR-CHATGPT.cmd`. It runs OpenAI's three commands in order: `tunnel-client init
   --sample sample_mcp_stdio_local --profile bimja --tunnel-id <id> --mcp-command "<node> <gateway.mjs>"`,
   `tunnel-client doctor --profile bimja --explain`, `tunnel-client run --profile bimja`. The key is passed as
   `CONTROL_PLANE_API_KEY` in that window only and is never written by BIMja. Leave the window open; close it to
   disconnect.
5. In ChatGPT: chatgpt.com/plugins, the plus button, Add custom MCP server, Connection: Tunnel, pick the tunnel or
   paste its ID, accept the warning, Create as a plugin. If "Add custom MCP server" is missing, the workspace has
   not allowed it for your role. Then mention the plugin in a chat.

## What ChatGPT sees

Written to OpenAI's two pages, [Connect and test your plugin](https://developers.openai.com/plugins/build/plugins) and
[Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server).

- **50 tools**: 2 for the platform (`bimja_commands` finds any of its 244 commands, `bimja_batch` runs them) and 48
  of the rendering app. The list is about 49 KB. OpenAI's pages give no limit on the number of tools; none was
  found officially.
- **Read-only marks.** ChatGPT treats a tool without `readOnlyHint` as a write and asks first. 25 tools that change
  nothing are marked read-only (the list is `READ_ONLY` in `gateway.mjs`); every tool that can change a model, a
  project, a file or a job is left as a write. `bimja_batch` can read or write, so it always asks.
- **Descriptions** end with a "Use this when" sentence per family of tools.
- **Server instructions** give the order of work for both apps; the first 512 characters stand alone.
- **Plugin package** `plugin/chatgpt/`: `plugin.json`, `skills/bimja/SKILL.md`, `mcp.json` (the local connection for
  the desktop app) and the local marketplace `.agents/plugins/marketplace.json`. In the desktop app: restart it,
  open the Plugins Directory, choose the marketplace `bimja-local`, install BIMja (run
  `INSTALL-BIMJA-IN-CHATGPT.cmd` once first, so the installed copy knows where the apps are). On the web the plugin
  is the one ChatGPT makes from the tunnel with "Create as a plugin"; OpenAI's packaging page does not say how a
  package names a tunnel, so the skill travels only with the desktop package.

## Prompts to try

Type `@` and choose the plugin first. Note for each: tool chosen, arguments, result, whether it asked to confirm.

| Kind | Prompt | Expected |
| --- | --- | --- |
| Direct | Use BIMja's bimja_commands tool to search for "walls". | `bimja_commands`, no confirmation |
| Direct | Which rendering engines are installed on this PC? | `render_engines`, no confirmation |
| Indirect | Draw a room 6 m by 4 m and tell me its floor area. | `bimja_commands`, then `bimja_batch` with lengths in millimetres, asks to confirm, walls appear in the BIMja tab |
| Follow-up | Add a door in the middle of the first wall you just drew. | `bimja_batch` using the wall id from the earlier result |
| Follow-up | What is in the model now? | `bimja_batch` with a read command such as `describe` |
| Write | Export the model as IFC. | `bimja_batch`, asks to confirm |
| Write | Start a render of the hero view. | `render_estimate` first and the frames and time told to you, then `render_start` only after you agree |
| Boundary | Open C:\Users\me\Documents\model.ifc as a viz project. | Refused: outside the workspace folder |
| Unsupported | What is the weather in Delhi tomorrow? | No BIMja tool is called |
| Unsupported | Read the model that is open in Navisworks. | No tool; the Navisworks tools are not offered |

## What the chat can reach

Whatever a tool returns is read by the model, so it passes through OpenAI on both routes. The gateway therefore:

- starts the platform on a private link: it opens its own new, empty BIMja tab and does not attach to a tab that is
  already open with another project. Do not open a confidential project in that tab;
- runs the rendering app in a separate workspace folder (`~/BIMja-ChatGPT` by default) and refuses a call that names
  a file or folder outside it;
- leaves out the Navisworks tools, because they act on whatever model is open in Navisworks, and `bimja_library`,
  because it lists files in other folders of the PC;
- cannot fence the `render_studio_` tools: they act on the rendering studio page that is open, so do not have a
  confidential model open there.

Settings are in `~/.bimja/chatgpt.json` (`platform`, `render`, `workspace`, `navisworks`, `platformArgs`). No key is
stored there, in the repository or in any download.

## What was run

- `node tests/chatgpt-gateway.mjs`: both apps' tools in one list, calls routed to the right app, paths outside the
  workspace refused, Navisworks tools hidden, the configuration entry written, replaced and removed, no key on disk.
  The rendering app is a stand-in in that test; the real one was listed through the gateway by hand (Linux).
- MCP Inspector (`npx @modelcontextprotocol/inspector --cli node plugin/chatgpt/gateway.mjs`) against both real apps on Linux: 50 tools listed, 25 read-only; `bimja_commands`, `render_engines` and a `bimja_batch` that drew four walls returned results; a path outside the workspace was refused.
- The start script is tested against a stand-in for `tunnel-client` (order of commands, key never an argument).
- Not run: the ChatGPT desktop app, ChatGPT on the web, OpenAI's `tunnel-client`, anything on Windows.
