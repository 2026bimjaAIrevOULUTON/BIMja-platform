// BIMja relay on Cloudflare Workers: one Durable Object per link (room). See core.mjs for what it does and keeps.
// Deploy: relay/README.md. Workers Free is enough (Durable Objects with SQLite storage); nothing here needs a paid plan.
import { CLOSE, LIMITS, Room, answer, gate, roomOf, unsigned } from "./core.mjs";
import { AUTH, oauth } from "./oauth.mjs";

const plain = (status, body, headers = {}) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...headers } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // The BIMja window's side: wss://<relay>/window/<room>. The room alone opens nothing; the first message must carry the key.
    const w = /^\/window\/([0-9a-f]{64})$/.exec(url.pathname);
    if (w) {
      if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return plain(426, "WebSocket only\n");
      return env.ROOMS.get(env.ROOMS.idFromName(w[1])).fetch(new Request(`https://room/window/${w[1]}`, { headers: { upgrade: "websocket" } }));
    }
    const stub = (room) => env.ROOMS.get(env.ROOMS.idFromName(room)), get = (n) => req.headers.get(n);
    // Sign-in (oauth.mjs): the addresses ChatGPT reads and the page where the person pastes the link key.
    const o = await oauth({ method: req.method, pathname: url.pathname, origin: url.origin, get, query: url.searchParams,
      read: async () => (Number(get("content-length") || 0) > AUTH.form ? "x".repeat(AUTH.form + 1) : req.text()),
      room: (id, op, args) => stub(id).fetch(new Request(`https://room/auth/${id}`, { method: "POST", body: JSON.stringify({ op, args }) })).then((r) => r.json()) });
    if (o) return new Response(o.body, { status: o.status, headers: o.headers });
    // ChatGPT's side: POST https://<relay>/mcp, signed in, or with the link key in the address.
    const g = gate({ method: req.method, pathname: url.pathname, get, origin: url.origin });
    if (!g.key && !g.token) return new Response(g.body, { status: g.status, headers: g.headers });
    if (Number(get("content-length") || 0) > LIMITS.body) return plain(413, "request too large\n");
    const body = await req.text(), room = g.token ? g.token.room : await roomOf(g.key);
    const res = await stub(room).fetch(new Request(`https://room/rpc/${room}`, { method: "POST", body, headers: { "x-client": (get("user-agent") || "").slice(0, 60), ...(g.token ? { "x-token": g.token.secret } : {}) } }));
    if (res.status === 401) { const u = unsigned(url.origin, true); return new Response(u.body, { status: u.status, headers: u.headers }); }
    return res;
  },
};

export class BimjaRoom {
  constructor(state) {
    this.state = state; this.wraps = new WeakMap(); this.rooms = new Map();
    // The window's keep-alive is answered without waking the room.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  wrap(ws) {
    let s = this.wraps.get(ws);
    if (!s) { s = { send: (t) => ws.send(t), close: (c, r) => { try { ws.close(c, r); } catch { /* already closed */ } }, get: () => ws.deserializeAttachment(), set: (v) => ws.serializeAttachment({ ...v, room: ws.deserializeAttachment()?.room }) }; this.wraps.set(ws, s); }
    return s;
  }
  room(id) {
    let r = this.rooms.get(id);
    if (!r) { r = new Room({ id, sockets: () => this.state.getWebSockets().map((ws) => this.wrap(ws)), load: () => this.state.storage.get("info"), save: (info) => this.state.storage.put("info", info),
      loadAuth: () => this.state.storage.get("auth"), saveAuth: (v) => this.state.storage.put("auth", v) }); this.rooms.set(id, r); }
    return r;
  }
  async fetch(req) {
    const [, kind, id] = new URL(req.url).pathname.split("/");
    if (kind === "window") {
      if (this.state.getWebSockets().length >= LIMITS.sockets) return plain(429, "too many connections to this link\n");
      const pair = new WebSocketPair(); this.state.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ room: id, ok: false });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (kind === "auth") { const { op, args } = await req.json(), room = this.room(id); return Response.json(op === "grant" ? await room.grant(args) : op === "redeem" ? await room.redeem(args) : { error: "invalid_request" }); }
    const token = req.headers.get("x-token"); if (token && !(await this.room(id).allows(token))) return new Response(null, { status: 401 });
    const out = await answer(this.room(id), await req.text(), req.headers.get("x-client") || "", !!token);
    return out.body ? new Response(JSON.stringify(out.body), { status: out.status, headers: { "content-type": "application/json", "cache-control": "no-store" } }) : new Response(null, { status: out.status });
  }
  async webSocketMessage(ws, data) {
    const id = ws.deserializeAttachment()?.room; if (!id) return ws.close(CLOSE.badKey, "no link");
    if (typeof data !== "string") return ws.close(1003, "text only");
    await this.room(id).onMessage(this.wrap(ws), data);
  }
  async webSocketClose(ws, code, reason) {
    const id = ws.deserializeAttachment()?.room; if (id) this.room(id).onClose(this.wrap(ws));
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, reason); } catch { /* already closed */ }
  }
  async webSocketError(ws) { const id = ws.deserializeAttachment()?.room; if (id) this.room(id).onClose(this.wrap(ws)); }
}
