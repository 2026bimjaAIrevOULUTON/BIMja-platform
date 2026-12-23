// BIMja relay on Cloudflare Workers: one Durable Object per link (room). See core.mjs for what it does and keeps.
// Deploy: relay/README.md. Workers Free is enough (Durable Objects with SQLite storage); nothing here needs a paid plan.
import { CLOSE, LIMITS, Room, answer, gate, roomOf } from "./core.mjs";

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
    // ChatGPT's side: POST https://<relay>/mcp with the link key.
    const g = gate({ method: req.method, pathname: url.pathname, get: (n) => req.headers.get(n) });
    if (!g.key) return new Response(g.body, { status: g.status, headers: g.headers });
    if (Number(req.headers.get("content-length") || 0) > LIMITS.body) return plain(413, "request too large\n");
    const body = await req.text(), room = await roomOf(g.key);
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(new Request(`https://room/rpc/${room}`, { method: "POST", body, headers: { "x-client": (req.headers.get("user-agent") || "").slice(0, 60) } }));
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
    if (!r) { r = new Room({ id, sockets: () => this.state.getWebSockets().map((ws) => this.wrap(ws)), load: () => this.state.storage.get("info"), save: (info) => this.state.storage.put("info", info) }); this.rooms.set(id, r); }
    return r;
  }
  async fetch(req) {
    const [, kind, id] = new URL(req.url).pathname.split("/");
    if (kind === "window") {
      if (this.state.getWebSockets().length >= LIMITS.sockets) return plain(429, "too many connections to this link\n");
      const pair = new WebSocketPair(); this.state.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ room: id, ok: false });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    const out = await answer(this.room(id), await req.text(), req.headers.get("x-client") || "");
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
