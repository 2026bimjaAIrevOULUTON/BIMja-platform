# BIMja relay

The public address between ChatGPT and a BIMja window, for ChatGPT's **Server URL** connection. With it BIMja needs
no tunnel, no OpenAI key and nothing installed on the PC: the BIMja page holds a connection to the relay, ChatGPT posts
to the relay, and the relay passes each tool call to the one window that holds the same link key.

```
ChatGPT (OpenAI's servers)  --HTTPS, link key-->  relay  <--WebSocket, same link key--  BIMja window in the browser
```

## What it keeps apart, and what it keeps

- The link key is made in the browser (32 random bytes). The relay finds the room from the key's SHA-256, and both
  sides must present the key itself; the room's address alone opens nothing. There is no list of keys and no account.
- One window per key. A second window that connects with the same key takes the link, and the first is told.
- A request without a key gets 401. A request that carries an `Origin` header (a web page) gets 403, key or not.
- Kept per room: the tool list the window announced (so ChatGPT can list tools while the window is closed). Nothing a
  tool call carries is stored or logged. `[observability]` is off in `wrangler.toml`.
- What passes through: everything ChatGPT asks and everything BIMja answers, in clear text inside TLS. Whoever runs
  the relay could read it by changing this code. Run your own relay for work that matters, and do not connect a
  window whose project must stay on the PC.
- Limits (`core.mjs`, `LIMITS`): 1 MB a request, 4 MB an answer, 8 calls at a time per room, two minutes for an answer.

## Put it on Cloudflare (Workers Free is enough)

Durable Objects with SQLite storage are part of the Workers Free plan
([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), read 23 December 2026: 100,000
requests a day; over the limit, requests fail, nothing is charged). You need a Cloudflare account. Either way below
uses your own sign-in; no key goes into this repository.

**From a terminal** (Node.js 20 or later):

```
cd relay
npx wrangler login      # opens the browser, you sign in to Cloudflare
npx wrangler deploy     # prints the address: https://bimja-relay.<your-name>.workers.dev
```

**From the browser:** <https://deploy.workers.cloudflare.com/?url=https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/tree/main/relay>
copies this folder into a repository of your own and deploys it from there
([Deploy to Cloudflare buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/)).

Then, in BIMja: Settings, ChatGPT connection, Online link. Type the relay's address, press **Connect this window**,
and give ChatGPT the Server URL and the API key that appear (chatgpt.com/plugins, +, Add custom MCP server,
Connection: Server URL, Authentication: API key). To take it down again: `npx wrangler delete`, or delete the Worker
in the Cloudflare dashboard.

## A host of your own

`node relay/node.mjs --port 8787` is the same relay on Node (it needs the `ws` package of this repository). It
speaks plain HTTP on 127.0.0.1: put an HTTPS address in front of it before giving that address to ChatGPT. Rooms
and tool lists are kept in memory only.

## Files

- `core.mjs`: the relay itself (rooms, the key, MCP answers), the same on every host.
- `worker.mjs`, `wrangler.toml`: Cloudflare Workers with one Durable Object per room.
- `node.mjs`: Node.
- `tools.mjs`: the tool list answered before a window has announced its own. Generated: `node scripts/relay-tools.mjs`.

## What was run

`node tests/online-link.mjs` runs the page's own link and BIMja's engine against the Node relay; the same file with
`BIMJA_RELAY=http://127.0.0.1:8799` ran against `worker.mjs` in Cloudflare's local runtime (`npx wrangler dev`),
also after the room had sat idle. The real app in Chromium drew walls through it. Not run: a deployment on
Cloudflare itself, either way of deploying, and ChatGPT. How ChatGPT sends the "API key" of its form is not written
on OpenAI's pages: the relay reads the key from an `Authorization` header (with or without `Bearer`), from
`x-api-key` or `api-key`, or from the address (`/mcp/<key>`, with "No authentication" in the form).
