# BIMja setup: Windows PC, agent connection and enterprise replication

This guide covers three jobs:
1. run BIMja on a Windows PC;
2. connect an AI agent (Claude Code, Codex, Cursor, VS Code with GitHub Copilot, Claude Desktop) over MCP;
3. replicate the repository into a private enterprise organisation.

It is written so that an agent (for example Codex) can follow it step by step.

BIMja is free to use, but its code is proprietary (see [LICENSE](../LICENSE)). The repository is public so you can run BIMja and see how it works. Copying, modifying or redistributing the code needs written permission from BIMja.

---

## 1. Run BIMja on a Windows PC

### Prerequisites
| Tool | Version | Install (PowerShell) |
|---|---|---|
| Git | any recent | `winget install --id Git.Git -e` |
| Node.js | 20 LTS or newer (tested on 22) | `winget install --id OpenJS.NodeJS.LTS -e` |
| Chrome or Edge | current | already on most PCs |
| GitHub CLI (optional) | current | `winget install --id GitHub.cli -e` |

Close and reopen PowerShell after installing so `git`, `node` and `npm` are on the PATH. Check with:

```powershell
git --version; node --version; npm --version
```

### Clone and run
The repository is private, so sign in first. Use `gh auth login`, or a Git credential prompt with a GitHub account that has access.

```powershell
cd $HOME\Documents
git clone https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git
cd BIMja-platform
npm ci
npm run dev
```

Open **http://localhost:5173** in Chrome. Everything runs in the browser on your PC, and models are not uploaded.

Other commands:

```powershell
npm test          # all test gates (some reference gates need Python; see .github/workflows/deploy.yml)
npm run build     # static site in dist\
npx vite preview --port 8099   # serve the built site at http://localhost:8099
```

---

## 2. Connect an agent over MCP

The MCP server is `mcp/bimja-mcp.mjs`. It runs in two modes.

| Mode | Command | Use it for |
|---|---|---|
| **Attached** | `node mcp/bimja-mcp.mjs` (defaults to http://localhost:5173) | Working with a person watching. The first command finds the BIMja tab you already have open. If none is open, it starts the local app (when this clone has its dev dependencies, `npm ci`; otherwise it uses the hosted app) and opens it. Agent changes appear as proposals that you approve on screen. All commands work, including ones that need the 3D view. |
| **Headless** | `node mcp/bimja-mcp.mjs --headless --apply` | Batch work with no browser: authoring, schedules, drawings, exports. Commands that need the 3D view (rendering, viewer screenshots, in-view clash display) return "unavailable". `--apply` applies agent writes directly. Leave it out to keep the propose-and-approve step. |

How attached mode connects:

- The first time, BIMja opens with a one-time link that pairs that browser with this computer. After that, any open BIMja tab connects by itself within a few seconds of the agent starting, also after a reload. The pairing key is in `~/.bimja/link.json`; delete it to unpair every browser.
- The bar at the top left of the view shows who is connected. There you choose whether changes **wait for Apply** or **apply directly** (material and presentation changes always wait), or disconnect.
- One tab works with the agent at a time. Another tab shows **Use this tab**. Several agents can share the tab.
- `bimja_connect` checks the connection or opens the app. `bimja_batch` runs many commands in one call. `--no-launch` never opens a browser. `--compact` lists three general tools instead of one per command, for clients that load every tool up front.
- The link uses port 47615 on 127.0.0.1 (`--port` changes it; `--port 0` uses a private port and no pairing).

The server only accepts connections from the hosted app, `localhost:5173`, `127.0.0.1:5173` and `localhost:8099`, or from the URL given with `--app`.

Use **absolute paths** in the configs below. Replace `C:\Users\<you>\Documents\BIMja-platform` with your clone path, and use forward slashes or doubled backslashes inside JSON.

### Claude Code plugin (use BIMja from any folder)
BIMja is also a Claude Code plugin, so the tools and the operating skill are there in every Claude Code chat, not only when Claude Code is started inside the repository. In Claude Code:

```
/plugin marketplace add 2026bimjaAIrevOULUTON/BIMja-platform
/plugin install bimja@bimja
```

Restart Claude Code, then say "connect BIMja, my copy is at G:\BIMja-platform" (your own path). The plugin is small: it finds your copy of the repository (which needs `npm ci` run once), remembers where it is in `~/.bimja/home.json`, and starts that copy's MCP server. It looks in `BIMJA_HOME`, the remembered path, the folder Claude Code runs in, and `BIMja-platform` under your home or Documents folder. It only reads your copy. From the first command on, BIMja opens in the browser and the chat works in it.

The chat needs no API key. It is your normal Claude Code use, on your Claude plan. Claude Code is the chat here; the claude.ai website cannot reach a program on your PC.

If you start Claude Code inside the repository and also have the plugin, turn one of the two `bimja` servers off under `/mcp`.

### Which chats can use BIMja on your PC, and the files to load
BIMja runs on your own computer, so a chat can only drive it if the chat's program also runs on your computer. The two downloadable files in `plugin/download/` are small: they hold the launcher and the skill, and use your copy of this repository.

| Chat | Works with BIMja on your PC? | What to load |
|---|---|---|
| Claude Code (terminal, VS Code) | Yes | The plugin: the two `/plugin` lines above |
| Claude desktop app (Windows, macOS; on a PC where the app installs) | Yes | `plugin/download/bimja.mcpb`: Settings → Extensions → install the file, then pick your BIMja folder |
| Codex, the ChatGPT coding agent (CLI, IDE, ChatGPT desktop app) | Yes | The `[mcp_servers.bimja]` lines under **Codex** below |
| Cursor, VS Code with Copilot | Yes | The sections below |
| claude.ai in the browser, Claude mobile | No | Their connectors are called from Anthropic's servers, which cannot reach a program on your PC. They need a public HTTPS address |
| chatgpt.com in the browser, ChatGPT mobile | No | Same: custom connectors must be a public HTTPS address |

`plugin/download/bimja-plugin.zip` is the Claude Code plugin folder as one file, for a place that takes a plugin as a zip. Its tools only work where the plugin runs on the same computer as your BIMja folder.

Putting BIMja behind a public address so the browser chats can reach it is possible, but it opens a door from the internet to the models on your PC. Do not do it for a project under an NDA without a clear decision and proper sign-in. It is not set up here.

**ChatGPT's ordinary chat through OpenAI's Secure MCP Tunnel (checked 22 Dec 2026, not set up or tested here).** OpenAI's `tunnel-client` runs on your PC, makes outbound connections only, and can start a local MCP server by command, so ChatGPT on the web can call BIMja without a public address: `tunnel-client init --tunnel-id <id> --mcp-command "node G:/BIMja-platform/mcp/bimja-mcp.mjs --compact"`, then `tunnel-client run`. What it needs: a ChatGPT Business, Enterprise or Edu workspace (custom MCP servers with write actions are limited to those; Pro is read-only), an OpenAI Platform organisation with the Tunnels permission, and a runtime API key for the tunnel client. Every command and result passes through OpenAI, so decide per project; for a project under an NDA, leave it off. Sources: [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels). Claude's own private tunnel for claude.ai is for Enterprise plans only.

Usage: none of this needs an API key. Each chat counts against the plan of the service it belongs to (your Claude plan for Claude Code and the Claude app, your ChatGPT plan for Codex).

After changing anything in `plugin/`, run `node scripts/pack-plugin.mjs` to rebuild the two files (a test fails otherwise).

### Claude Code
The repository already contains `.mcp.json`. Start Claude Code in the repository folder and approve the `bimja` server when asked. It uses your local app when it is there. The config is:

```json
{ "mcpServers": { "bimja": { "command": "node", "args": ["mcp/bimja-mcp.mjs"] } } }
```

### Codex (CLI or IDE extension)
Add this to `%USERPROFILE%\.codex\config.toml`:

```toml
[mcp_servers.bimja]
command = "node"
args = ["C:/Users/<you>/Documents/BIMja-platform/mcp/bimja-mcp.mjs"]
```

For headless batch runs, use `args = [".../mcp/bimja-mcp.mjs", "--headless", "--apply"]`.

Codex also picks up the operating skill from `.codex/skills/bimja`. It explains every command family and the drawing QA rule. Ask Codex to read `skills/bimja/SKILL.md` before it starts.

### Cursor
The repository contains `.cursor/mcp.json`, which uses `${workspaceFolder}`. Open the folder in Cursor and enable the `bimja` server under Settings → MCP. It uses your local app when it is there.

### VS Code with GitHub Copilot (agent mode)
Create `.vscode/mcp.json` in the repository:

```json
{
  "servers": {
    "bimja": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/mcp/bimja-mcp.mjs"]
    }
  }
}
```

Then open Copilot Chat, switch to **Agent** mode and enable the `bimja` tools.

### Claude Desktop
Edit `%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "bimja": {
      "command": "node",
      "args": ["C:/Users/<you>/Documents/BIMja-platform/mcp/bimja-mcp.mjs"]
    }
  }
}
```

Restart Claude Desktop.

### Without MCP
Any agent that can run commands can use the runner: `node skills/bimja/scripts/bimja.mjs plan.json --out out/`. See `skills/bimja/SKILL.md`.

### Check the connection
Ask the agent to call `commands`, then `describe`. It should list about 226 commands and the current model summary. In attached mode, the BIMja tab shows the agent as connected.

---

## 3. Replicate into a private enterprise organisation

Use this when an organisation has a separate written licence from BIMja (see LICENSE §6) to run its own branded copy.

### 3.1 Create the empty private repository
In the enterprise organisation, create a new **private** repository (for example `org-name/bimja-<org>`). Do not initialise it with a README, licence or .gitignore.

### 3.2 Mirror the code
Use a full mirror so branches and tags come across:

```powershell
git clone --mirror https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git bimja-mirror.git
cd bimja-mirror.git
git push --mirror https://github.com/<org-name>/bimja-<org>.git
cd ..
git clone https://github.com/<org-name>/bimja-<org>.git
cd bimja-<org>
npm ci
npm test
```

Keep the original as an upstream remote, so licensed updates can be pulled in later:

```powershell
git remote add upstream https://github.com/2026bimjaAIrevOULUTON/BIMja-platform.git
git fetch upstream
git merge upstream/main     # when an update is released to the organisation
```

### 3.3 Branding and theme
| What | Where |
|---|---|
| Colours, fonts, spacing | `src/style.css` (theme variables at the top) |
| App name, page title, footer | `index.html` |
| MCP default app URL | `mcp/bimja-mcp.mjs` (`BIMJA_APP` env var or `--app`) |
| Agent operating guide | `skills/bimja/` and `AGENTS.md` |

Keep `LICENSE`, `NOTICE` and the third-party licence texts in `public/licenses`. The organisation's own agreement governs its copy (LICENSE §6).

### 3.4 Hosting inside the organisation
The app is a static site (`npm run build` → `dist/`). Host it on any internal static host: GitHub Pages for private repositories (available on GitHub Enterprise), Azure Static Web Apps, IIS or an internal web server. The workflow in `.github/workflows/deploy.yml` builds and tests on every push to `main`. Adjust its deploy step to the organisation's host and remove the Cloudflare step if it isn't used.

### 3.5 Checklist for an agent doing the replication
1. Confirm the target repository is private and empty.
2. Mirror (3.2) and run `npm ci` and `npm test`. All gates must pass before any change.
3. Apply branding (3.3) on a branch, run `npm test` again, open a pull request for a person to review.
4. Set up hosting (3.4). Check that the site loads and that `node mcp/bimja-mcp.mjs --app <internal URL> --open` connects.
5. Do not make the repository public, push it to other organisations or remove licence notices.
