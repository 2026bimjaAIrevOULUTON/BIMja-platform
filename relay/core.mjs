// BIMja relay, the part that is the same on every host (Cloudflare Workers: worker.mjs; Node: node.mjs).
//
// ChatGPT's "Server URL" connection calls an MCP server from OpenAI's side, so it cannot reach a BIMja window on a PC.
// The relay is the public address in between: ChatGPT posts MCP requests to it, the BIMja window holds a WebSocket to
// it, and the relay passes a tool call to the one window that holds the same link key and the answer back.
//
// What keeps one person's window from another's: the link key. It is made in the browser (32 random bytes), the room
// is its SHA-256, and both sides must present the key itself. The relay keeps no list of keys; a key that no window
// holds leads to an empty room. Nothing a tool call carries is stored or logged here; the only thing kept per room is
// the tool list the window announced, so that ChatGPT can list tools while the window is closed, and the SHA-256 of the
// tokens ChatGPT was given at sign-in (oauth.mjs).
//
// Two ways in for ChatGPT. Sign-in (OAuth): the person pastes the link key on this relay's sign-in page while their
// window is connected, and ChatGPT gets a token of its own. Or the address with the key in it (/mcp/<key>), for a
// client that cannot sign in: whoever has that address has the window, so it is never shared.
import { DEFAULT_INFO } from "./tools.mjs";

export const KEY = /^bimja_[A-Za-z0-9_-]{43}$/; // "bimja_" + 32 random bytes, base64url
export const TOKEN = /^bimjat_([0-9a-f]{64})_([A-Za-z0-9_-]{43})$/; // what sign-in gives ChatGPT: the room and a secret of its own
const SCOPE = "bimja";
const rand = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const LIMITS = { body: 1 << 20, frame: 4 << 20, info: 96 * 1024, calls: 8, sockets: 4, answerMs: 120000,
  codeMs: 120000, codes: 8, tokens: 16 }; // sign-in: how long a code lasts, how many wait at once, how many sign-ins a link keeps
export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/** WebSocket close codes the window understands. */
export const CLOSE = { badKey: 4401, replaced: 4409, tooMany: 4429, tooBig: 4413 };

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
/** The room of a key: its SHA-256. Knowing the room is not enough to enter it. */
export async function roomOf(key) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))); }
const sha = roomOf;

/**
 * The link key of a request, wherever ChatGPT puts it: an Authorization header (with or without "Bearer"), an
 * x-api-key or api-key header, or the last part of the address (/mcp/<key>, for a client that can send no header).
 * `get(name)` reads a header.
 */
export function keyOf(get, pathname) {
  const seen = [String(get("authorization") || "").replace(/^(Bearer|ApiKey|Api-Key|Token)\s+/i, "").trim(), String(get("x-api-key") || "").trim(), String(get("api-key") || "").trim(),
    (/^\/mcp\/([^/]+)\/?$/.exec(pathname) || [])[1] || ""];
  return seen.find((k) => KEY.test(k)) || "";
}

const NO_WINDOW = "No BIMja window is connected to this link. Ask the person to open BIMja, then Settings, ChatGPT connection, Online link, and press Connect. Nothing was changed.";
const text = (o, isError = true) => ({ isError, content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }] });
const refusal = (code, message) => text({ ok: false, rev: null, changed: [], refusals: [{ code, message }] });

/** What a window may announce about itself, cut to what the relay will repeat to ChatGPT. Null when it is not usable. */
export function cleanInfo(m) {
  const tools = Array.isArray(m?.tools) ? m.tools.filter((t) => t && /^[\w-]{1,64}$/.test(t.name || "") && typeof t.description === "string" && t.inputSchema && typeof t.inputSchema === "object") : [];
  if (!tools.length || tools.length > 64) return null;
  const info = { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, ...(t.annotations && typeof t.annotations === "object" ? { annotations: t.annotations } : {}) })),
    instructions: typeof m.instructions === "string" ? m.instructions.slice(0, 8000) : DEFAULT_INFO.instructions, version: /^[\w.-]{1,24}$/.test(m.version || "") ? m.version : DEFAULT_INFO.version };
  return JSON.stringify(info).length > LIMITS.info ? null : info;
}

/**
 * One room. The host gives:
 *   sockets()            the open window sockets, each { send(text), close(code, reason), get(), set(state) }
 *   load() / save(info)  the announced tool list, kept across restarts of the room
 *   loadAuth() / saveAuth(v)   the sign-ins of this room: { codes: {sha256: {...}}, tokens: {sha256: {...}} }, kept the same way
 *   id                   the room's id (the SHA-256 of its key)
 * `pending` lives in memory: a call in flight keeps the room in memory on every host.
 */
export class Room {
  constructor(host) { this.host = host; this.pending = new Map(); this.n = 0; }
  window() { return this.host.sockets().find((s) => s.get()?.ok) || null; }

  /** A text frame from a window socket. The first one must carry the key of this room. */
  async onMessage(sock, data) {
    if (typeof data !== "string" || data.length > LIMITS.frame) return sock.close(CLOSE.tooBig, "message too large");
    let m; try { m = JSON.parse(data); } catch { return; }
    const st = sock.get() || {};
    if (!st.ok) {
      if (m?.type !== "hello" || !KEY.test(m.key || "") || await roomOf(m.key) !== this.host.id) return sock.close(CLOSE.badKey, "this key does not open this link");
      for (const other of this.host.sockets()) if (other !== sock && other.get()?.ok) { other.set({ ok: false, gone: true }); other.close(CLOSE.replaced, "another BIMja window took this link"); }
      this.failAll("The BIMja window was replaced by another one while this ran. Ask again."); // calls sent to the earlier window
      sock.set({ ok: true });
      const info = cleanInfo(m); if (info) await this.host.save(info);
      return sock.send(JSON.stringify({ type: "ready", room: this.host.id.slice(0, 8), tools: !!info, signedIn: Object.keys((await this.auth()).tokens).length }));
    }
    if (m?.type === "signout") { await this.host.saveAuth({ codes: {}, tokens: {} }); return sock.send(JSON.stringify({ type: "auth", signedIn: 0 })); }
    if (m?.type === "result" && this.pending.has(m.id)) { const done = this.pending.get(m.id); this.pending.delete(m.id); done(m.result); }
  }
  onClose(sock) { const was = !!sock.get()?.ok; sock.set({ ok: false, gone: true }); if (was && !this.window()) this.failAll("The BIMja window was closed or lost its connection while this ran. Nothing more was done; ask the person to connect it again."); }
  failAll(message) { for (const [, done] of this.pending) done(refusal("unavailable", message)); this.pending.clear(); }

  async info() { return (await this.host.load()) || DEFAULT_INFO; }

  // ---- sign-in (oauth.mjs asks; what is kept is the SHA-256 of each code and token) ----
  async auth() { const a = (await this.host.loadAuth()) || {}, now = Date.now(), codes = {}; for (const [h, c] of Object.entries(a.codes || {})) if (c.exp > now) codes[h] = c; return { codes, tokens: a.tokens || {} }; }
  /** A code for whoever pasted this room's key, only while its window is connected. The window is told. */
  async grant({ challenge, redirect, client }) {
    if (!this.window()) return { error: "no_window" };
    const a = await this.auth(); if (Object.keys(a.codes).length >= LIMITS.codes) return { error: "busy" };
    const secret = rand(), who = (() => { try { return new URL(redirect).hostname; } catch { return ""; } })();
    a.codes[await sha(secret)] = { challenge, redirect, client, who, exp: Date.now() + LIMITS.codeMs }; await this.host.saveAuth(a);
    this.tell({ type: "seen", what: "signin", client: who });
    return { code: `bimjac_${this.host.id}_${secret}` };
  }
  /** The code for a token: once, in time, and only with the PKCE verifier, client and return address it was made for. */
  async redeem({ secret, challenge, redirect, client }) {
    const a = await this.auth(), h = await sha(secret), c = a.codes[h]; if (!c) return { error: "invalid_grant" };
    delete a.codes[h]; // used or misused, it is gone
    if (c.challenge !== challenge || c.redirect !== redirect || c.client !== client) { await this.host.saveAuth(a); return { error: "invalid_grant" }; }
    const token = rand(), all = Object.entries(a.tokens).sort((x, y) => x[1].at - y[1].at); while (all.length >= LIMITS.tokens) delete a.tokens[all.shift()[0]];
    a.tokens[await sha(token)] = { who: c.who, at: Date.now() }; await this.host.saveAuth(a);
    this.tell({ type: "auth", signedIn: Object.keys(a.tokens).length, client: c.who });
    return { token: `bimjat_${this.host.id}_${token}` };
  }
  async allows(secret) { return !!(await this.auth()).tokens[await sha(secret)]; }
  tell(o) { try { this.window()?.send(JSON.stringify(o)); } catch { /* it is closing */ } }

  /** One MCP JSON-RPC message from ChatGPT. Returns the reply, or null for a notification. */
  async rpc(msg, client = "", signedIn = false) {
    const { id, method, params } = msg || {}; const ok = (result) => ({ jsonrpc: "2.0", id, result });
    if (typeof method !== "string") return id === undefined ? null : { jsonrpc: "2.0", id: id ?? null, error: { code: -32600, message: "not a request" } };
    if (id === undefined || method.startsWith("notifications/")) return null;
    if (method === "ping") return ok({});
    if (method === "initialize") {
      const info = await this.info(), who = String(params?.clientInfo?.name || client || "").replace(/[^\w .-]/g, "").slice(0, 40);
      this.tell({ type: "seen", what: "initialize", client: who });
      return ok({ protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "bimja-agent", title: "BIMja-agent", version: info.version }, instructions: info.instructions });
    }
    if (method === "tools/list") { // each tool says how it is reached, as OpenAI's authentication page asks
      this.tell({ type: "seen", what: "tools" }); const how = [signedIn ? { type: "oauth2", scopes: [SCOPE] } : { type: "noauth" }];
      return ok({ tools: (await this.info()).tools.map((t) => ({ ...t, securitySchemes: how })) });
    }
    if (method === "tools/call") {
      const name = String(params?.name || ""), win = this.window();
      if (!(await this.info()).tools.some((t) => t.name === name)) return ok(text(`unknown tool ${name}`));
      if (!win) return ok(refusal("unavailable", NO_WINDOW));
      if (this.pending.size >= LIMITS.calls) return ok(refusal("busy", `BIMja is still working on ${this.pending.size} earlier calls from this chat. Wait for them, then ask again.`));
      const call = `c${++this.n}`;
      const answer = new Promise((done) => {
        const timer = setTimeout(() => { if (this.pending.delete(call)) done(refusal("unavailable", "The BIMja window did not answer in two minutes. It may be busy or in the background; what it did is not known, so read the model before repeating a change.")); }, LIMITS.answerMs);
        this.pending.set(call, (r) => { clearTimeout(timer); done(r); });
      });
      try { win.send(JSON.stringify({ type: "call", id: call, name, arguments: params?.arguments && typeof params.arguments === "object" ? params.arguments : {} })); }
      catch { this.pending.get(call)?.(refusal("unavailable", NO_WINDOW)); this.pending.delete(call); }
      const r = await answer;
      return ok(r && Array.isArray(r.content) ? { isError: !!r.isError, content: r.content } : text("The BIMja window sent an answer that could not be read."));
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
  }
}

/**
 * The HTTP side that needs no room: which requests are let in, and with which key. Returns { status, headers, body }
 * to send at once, or { key } for a request to pass on to its room.
 */
export function gate({ method, pathname, get, origin = "" }) {
  const plain = (status, body, headers = {}) => ({ status, body, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...headers } });
  if (pathname === "/" || pathname === "/health") return plain(200, "BIMja relay. It passes ChatGPT's tool calls to the BIMja window that holds the same link key, and keeps nothing of them.\n");
  if (!/^\/mcp(\/[^/]+)?\/?$/.test(pathname)) return plain(404, "not found\n");
  // ChatGPT calls from OpenAI's servers. A web page of anyone else that tries is turned away, key or not.
  const from = String(get("origin") || ""); if (from && !/^https:\/\/([a-z0-9-]+\.)*(chatgpt\.com|openai\.com)$/.test(from)) return plain(403, "this address is not for web pages\n");
  if (method !== "POST") return plain(405, "POST only\n", { allow: "POST" });
  const key = keyOf(get, pathname); if (key) return { key };
  const t = TOKEN.exec(String(get("authorization") || "").replace(/^Bearer\s+/i, "").trim()); if (t) return { token: { room: t[1], secret: t[2] } };
  return unsigned(origin);
}
/** The answer to a request that is not signed in: it names where sign-in is described (RFC 9728), which is how ChatGPT finds it. */
export function unsigned(origin, stale = false) {
  return { status: 401, body: stale ? "this sign-in has ended; sign in again\n" : "sign in first\n", headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store",
    "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${stale ? ', error="invalid_token", error_description="this sign-in has ended"' : ""}` } };
}

/** The body of a POST to /mcp, answered by a room. Returns { status, body } (body: an object to send as JSON, or null). */
export async function answer(room, raw, client, signedIn = false) {
  if (raw.length > LIMITS.body) return { status: 413, body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "request too large" } } };
  let msg; try { msg = JSON.parse(raw); } catch { return { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } } }; }
  if (Array.isArray(msg)) { const out = (await Promise.all(msg.slice(0, 16).map((m) => room.rpc(m, client, signedIn)))).filter(Boolean); return out.length ? { status: 200, body: out } : { status: 202, body: null }; }
  const out = await room.rpc(msg, client, signedIn);
  return out ? { status: 200, body: out } : { status: 202, body: null };
}
