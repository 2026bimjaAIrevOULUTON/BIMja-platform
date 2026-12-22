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

## Route 2: ChatGPT on the web through OpenAI's Secure MCP Tunnel (fallback)

For ordinary Chat on chatgpt.com. It needs a workspace admin: the tunnel is created at
platform.openai.com/settings/organization/tunnels and linked to the ChatGPT workspace, and custom MCP apps must be
allowed for your role. Then double-click `START-BIMJA-FOR-CHATGPT.cmd` (or `node plugin/chatgpt/start.mjs`): it asks
for the tunnel ID once, asks for the tunnel key at every start (typed hidden, never written to disk), asks for a
"yes", and runs OpenAI's `tunnel-client` with the gateway. Close the window to disconnect.

## What the chat can reach

Whatever a tool returns is read by the model, so it passes through OpenAI on both routes. The gateway therefore:

- starts the platform on a private link: it opens its own new, empty BIMja tab and does not attach to a tab that is
  already open with another project. Do not open a confidential project in that tab;
- runs the rendering app in a separate workspace folder (`~/BIMja-ChatGPT` by default) and refuses a call that names
  a file or folder outside it;
- leaves the Navisworks tools out, because they act on whatever model is open in Navisworks.

Settings are in `~/.bimja/chatgpt.json` (`platform`, `render`, `workspace`, `navisworks`, `platformArgs`). No key is
stored there, in the repository or in any download.

## What was run

- `node tests/chatgpt-gateway.mjs`: both apps' tools in one list, calls routed to the right app, paths outside the
  workspace refused, Navisworks tools hidden, the configuration entry written, replaced and removed, no key on disk.
  The rendering app is a stand-in in that test; the real one was listed through the gateway by hand (Linux).
- Not run: the ChatGPT desktop app, ChatGPT on the web, OpenAI's `tunnel-client`, anything on Windows.
