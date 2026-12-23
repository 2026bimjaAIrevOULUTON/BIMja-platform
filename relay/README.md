# BIMja relay

The public address between ChatGPT and a BIMja window, for ChatGPT's **Server URL** connection. With it BIMja needs
no tunnel, no OpenAI key and nothing installed on the PC: the BIMja page holds a connection to the relay, ChatGPT posts
to the relay, and the relay passes each tool call to the one window whose link key the person signed in with.

```
ChatGPT (OpenAI's servers)  --HTTPS, signed in-->  relay  <--WebSocket, link key--  BIMja window in the browser
```

## Put it on Cloudflare: three steps, in the browser

It runs on Cloudflare's free plan (Workers Free: Durable Objects with SQLite storage, 100,000 requests a day; over
the limit, requests fail, nothing is charged;
[pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), read 23 December 2026). It is
deployed with your own Cloudflare sign-in; no key goes into this repository.

1. Open <https://deploy.workers.cloudflare.com/?url=https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/tree/main/relay>
   and sign in to Cloudflare (make a free account if you have none). It needs a GitHub or GitLab account to copy
   this folder into.
2. Leave the names it proposes and let it deploy. Cloudflare copies this folder into a repository of your own and
   deploys it from there
   ([Deploy to Cloudflare buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/)).
3. Copy the Worker's address, `https://bimja-relay.<your-name>.workers.dev`. That is the relay address.

From a terminal instead (Node.js 20 or later): `cd relay`, `npx wrangler login` (opens the browser), `npx wrangler
deploy` (prints the address). To take it down: delete the Worker in the Cloudflare dashboard, or `npx wrangler delete`.

## Use it

1. In BIMja: Settings, ChatGPT connection, Online link. Paste the relay address, press **Connect this window**.
2. In ChatGPT: [chatgpt.com/plugins](https://chatgpt.com/plugins), +, Add custom MCP server. Name: BIMja-agent.
   Connection: Server URL, with the Server URL that BIMja shows (`https://…workers.dev/mcp`). Authentication: OAuth.
   Tick "I understand and want to continue" and press Create as a plugin.
3. ChatGPT opens the relay's sign-in page. In BIMja press **Copy** next to Link key, paste it on that page, press
   **Connect**. Install the plugin; in a chat type @ and choose BIMja-agent.

On later days only step 1 is needed: open BIMja and press Connect this window. One relay serves any number of
people: each has a link key of their own, made in their browser, and signs in with it.

## What it keeps apart, and what it keeps

- The link key is made in the browser (32 random bytes). The relay finds the room from the key's SHA-256, and the
  window must present the key itself; the room's address alone opens nothing. There is no list of keys and no account.
- ChatGPT signs in (`oauth.mjs`, OAuth 2.1 as [OpenAI's page](https://developers.openai.com/plugins/build/auth) asks:
  the two metadata documents, PKCE with S256, dynamic registration or ChatGPT's client address). On the sign-in page
  the person pastes the link key, and that key's window must be connected at that moment. ChatGPT gets a token of its
  own for that one room; the link key is never given to ChatGPT. A code is sent only to ChatGPT's two callback
  addresses (or to this computer, for a test tool), lasts two minutes and works once, with the verifier of whoever
  started the sign-in. A token has no end date: **Sign ChatGPT out** in BIMja ends every token of the link, **New
  key** ends the key too.
- A plugin made this way can be shared in a workspace: each person who uses it signs in with the key of their own
  window, and reaches that window only.
- For a client that cannot sign in there is the address with the key in it (`/mcp/<key>`, "No authentication" in
  ChatGPT's form; BIMja has a button for it). Whoever has that address has the window: never share a plugin made
  with it.
- One window per key. A second window that connects with the same key takes the link, and the first is told.
- A request that is not signed in gets 401, with the address where sign-in is described. A request from a web page
  of anyone but OpenAI (an `Origin` header) gets 403, signed in or not.
- Kept per room: the tool list the window announced (so ChatGPT can list tools while the window is closed) and the
  SHA-256 of its codes and tokens. Nothing a tool call carries is stored or logged. `[observability]` is off in
  `wrangler.toml`.
- What passes through: everything ChatGPT asks and everything BIMja answers, in clear text inside TLS. Whoever runs
  the relay could read it by changing this code. Run your own relay for work that matters, and do not connect a
  window whose project must stay on the PC.
- Limits (`core.mjs`, `LIMITS`): 1 MB a request, 4 MB an answer, 8 calls at a time per room, two minutes for an
  answer, 8 sign-ins waiting and 16 kept per room.
- Not covered: ChatGPT's workspace restriction for Enterprise (it needs an OpenID sign-in with a verified email,
  which this relay does not have), and tokens that end by themselves.

## A host of your own

`node relay/node.mjs --port 8787 --public https://relay.example.com` is the same relay on Node (it needs the `ws`
package of this repository). It speaks plain HTTP on 127.0.0.1: put an HTTPS address in front of it and name that
address with `--public`. Rooms, tool lists and sign-ins are kept in memory only.

## Files

- `core.mjs`: the relay itself (rooms, the key, tokens, MCP answers), the same on every host.
- `oauth.mjs`: sign-in (the metadata, the sign-in page, codes and tokens).
- `worker.mjs`, `wrangler.toml`: Cloudflare Workers with one Durable Object per room.
- `node.mjs`: Node.
- `tools.mjs`: the tool list answered before a window has announced its own. Generated: `node scripts/relay-tools.mjs`.

## What was run

- `node tests/online-link.mjs`: the page's own link and BIMja's engine against the Node relay. Sign-in: the metadata,
  the page, a wrong or unknown key, a key whose window is not connected, a code used twice, late, with another
  verifier, client, return address or server, a token at another room, signing out, New key; then two links that
  never mix, a second window, a window that closes or goes silent, a relay restart.
- The same file against `worker.mjs` in Cloudflare's local runtime (`npx wrangler dev`), and `npx wrangler deploy
  --dry-run`. Both run on every pull request (`relay` job).
- The built app in Chromium against that local Worker, with a stand-in for ChatGPT: the real sign-in page in a
  second tab, the key copied with BIMja's Copy button, walls drawn with the token, a reload, a second tab staying
  out, Sign ChatGPT out, Disconnect.

Not run: a deployment on Cloudflare itself, the Deploy to Cloudflare page, and ChatGPT (its form, its sign-in
window, a plugin made from this relay).
