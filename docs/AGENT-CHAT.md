# Agent chat

A chat inside BIMja where an AI agent works on the model you have open, and you watch it happen: walls appear, checks run, sheets get made, each step listed in the chat.

It needs **no API key**. The agent is the coding agent you already use on your computer (Claude Code or Codex), signed in to your own plan.

## How it works

```
BIMja tab  <── ws://127.0.0.1 ──>  BIMja Agent companion  ──>  claude / codex (your install, your sign-in)
   ▲ commands run here, you see them                 ▲ the agent's tools: POST http://127.0.0.1/mcp
```

- `mcp/bimja-agent.mjs` (the companion) runs on your computer. For each message it starts the agent's command line program, unmodified, and reads its answer as it streams.
- The agent gets four tools: find a BIMja command, run a command, save a note, forget a note. With Claude Code it has no other tools at all: no shell and no file access. With Codex the companion leaves your own Codex configuration unloaded, switches off the shell, web search, apps and sub-agents, and keeps a read-only sandbox as the backstop; those switches follow OpenAI's documentation and have not been checked on a real Codex yet, so treat the read-only sandbox (it can read files, not change them) as the guaranteed limit there. Every command runs in your tab through the same command bus as your own clicks, attributed to `agent:chat`, in the Activity log, undoable.
- **Changes: Ask me first** (default): each change is a proposal with Apply and Reject in the chat. **Apply directly**: changes land at once; one Undo takes back a whole turn. Material and presentation changes always wait for you.
- **Memory**: the conversation continues across messages and restarts (the agent program's own session). Lasting preferences ("storeys are 3.2 m") are saved as notes per project in `~/.bimja/agent/state.json` on your computer; see and delete them under **Memory**. **New chat** starts a fresh conversation and keeps the notes.
- Both local channels listen on 127.0.0.1 only and need a random token. A web page from another site cannot attach. The link the companion prints carries the tab's token: keep it to yourself.

## Set it up

1. Install Node 20 or later, and Claude Code or Codex. Sign in once: `claude auth login` or `codex login`.
2. In a copy of this repository: `npm ci`, then `npm run agent`. It opens the live app with a private link. For a local build use `npm run agent:dev` beside `npm run dev`, or pass `--app <url>` for your own server.
3. The **Agent** button (bottom right, Ctrl/⌘+J) opens the chat. Green dot means connected.

Options: `--provider claude|codex`, `--model <name>`, `--port <n>`, `--state <dir>`. Environment: `BIMJA_APP`, `BIMJA_AGENT_PROVIDER`, `BIMJA_AGENT_MODEL`, `BIMJA_AGENT_CLAUDE_BIN`, `BIMJA_AGENT_CODEX_BIN`.

Browsers: Chrome and Edge allow a page to reach 127.0.0.1 (they may ask once). Safari blocks it from an https page; use Chrome or Edge, or run the app locally.

## Sign-in and plans: what is and is not allowed (checked 21 Dec 2026)

**BIMja does not have, and must not have, a "sign in with your Claude plan" button.** Anthropic's terms say third-party developers may not offer Claude.ai login in their own applications or route requests through Free, Pro, Max or Ultra plan credentials on behalf of users, and may not collect or pass on those credentials. A product must use API keys instead. Source: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), "Authentication and credential use".

What the same page allows, and what this feature does: a person signs in to the **unmodified Claude Code program** with their own subscription, through Anthropic's own sign-in, and the usage is billed to them. BIMja starts that program on the person's computer and never touches the sign-in. Conditions to keep:

- Never modify the program or limit its sign-in methods. Never pay for, resell or pass through anyone's usage.
- Do not use the Claude Code or Anthropic names or logos in BIMja's own product or feature names. Plain text such as "runs Claude Code" is fine.
- Offering a product that runs Claude Code for customers falls under Anthropic's Commercial Terms. For your own use and your own team this is your ordinary use of Claude Code. Before selling BIMja with this feature to clients, confirm with Anthropic (the page links to their sales contact).

**Plan usage.** Since 15 June 2026, running Claude Code non-interactively (which is what a chat turn does) draws on a separate monthly credit equal to the plan's price, not on the plan's interactive limits; beyond it, usage is charged at API rates if "extra usage" is on. So it is "no API key", not "unlimited". Source: [The Register, 14 May 2026](https://www.theregister.com/ai-ml/2026/05/14/anthropic-tosses-agents-into-the-api-billing-pool/5240748).

**Codex.** The companion drives the Codex program the person installed and signed in to with ChatGPT (`codex exec`). OpenAI also has "Sign in with ChatGPT" for apps, where plan usage is open to open-source and locally hosted apps and by approval for paid or hosted ones ([docs](https://developers.openai.com/siwc/quickstart)). BIMja is source-available, not open source, so a sign-in button inside the hosted app would need OpenAI's approval first; it is not built.

**Hosted, for everyone, with no local install** is only possible with API keys (each user's own key, or BIMja's key with usage charged to BIMja). That is a different feature and is not part of this one.

## Tested

`node tests/agent-chat.mjs` (in `npm test`) runs the companion end to end with a stand-in agent program and a stand-in tab: streaming, commands as `agent:chat`, proposal then apply, undo of a turn, resume, notes, the sign-in prompt, and the endpoint refusing callers without the token or from a web page. The panel was also driven in a real browser with the stand-in.

Not yet run against a signed-in Claude Code or Codex: the build machine had Claude Code installed but not signed in (the flags were accepted and it stopped at sign-in), and had no Codex. The Codex flags follow OpenAI's documentation and are the least proven part.
