#!/usr/bin/env node
// BIMja relay on Node: the same relay as worker.mjs, for the tests and for a host of your own.
//   node relay/node.mjs [--port 8787] [--host 127.0.0.1]
// It speaks plain HTTP: put it behind an HTTPS address (a reverse proxy) before giving that address to ChatGPT.
// Rooms and their tool lists are kept in memory only.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { CLOSE, LIMITS, Room, answer, gate, roomOf } from "./core.mjs";

export function startRelay({ port = 8787, host = "127.0.0.1", limits = {} } = {}) {
  Object.assign(LIMITS, limits);
  const rooms = new Map();
  const roomFor = (id) => { let r = rooms.get(id); if (!r) { const socks = new Set(); let info = null; r = new Room({ id, sockets: () => [...socks], load: async () => info, save: async (v) => { info = v; } }); r.socks = socks; rooms.set(id, r); } return r; };
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.frame });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://relay"); const send = (status, body, headers = {}) => { res.writeHead(status, headers); res.end(body); };
    const g = gate({ method: req.method, pathname: url.pathname, get: (n) => req.headers[n] });
    if (!g.key) return send(g.status, g.body, g.headers);
    let size = 0; const parts = [];
    for await (const c of req) { size += c.length; if (size > LIMITS.body) return send(413, "request too large\n"); parts.push(c); }
    const out = await answer(roomFor(await roomOf(g.key)), Buffer.concat(parts).toString("utf8"), String(req.headers["user-agent"] || "").slice(0, 60));
    send(out.status, out.body ? JSON.stringify(out.body) : "", out.body ? { "content-type": "application/json", "cache-control": "no-store" } : {});
  });
  server.on("upgrade", (req, socket, head) => {
    const w = /^\/window\/([0-9a-f]{64})$/.exec(new URL(req.url, "http://relay").pathname);
    if (!w) return socket.destroy();
    const room = roomFor(w[1]);
    if (room.socks.size >= LIMITS.sockets) { socket.end("HTTP/1.1 429 Too Many Requests\r\n\r\n"); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      let state = { ok: false };
      const sock = { send: (t) => ws.send(t), close: (c, r) => { try { ws.close(c, r); } catch { /* closed */ } }, get: () => state, set: (v) => { state = v; } };
      room.socks.add(sock);
      ws.on("message", (data, binary) => { if (binary) return ws.close(1003, "text only"); const t = data.toString("utf8"); if (t === "ping") return ws.send("pong"); room.onMessage(sock, t).catch(() => ws.close(CLOSE.badKey, "error")); });
      ws.on("close", () => { room.socks.delete(sock); room.onClose(sock); if (!room.socks.size && !room.pending.size) rooms.delete(w[1]); });
      ws.on("error", () => {});
    });
  });
  return new Promise((ok, no) => { server.once("error", no); server.listen(port, host, () => ok({ port: server.address().port, rooms, close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); server.close(() => r()); server.closeAllConnections?.(); }) })); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
  const r = await startRelay({ port: Number(arg("port", process.env.PORT || 8787)), host: arg("host", "127.0.0.1") });
  console.log(`BIMja relay listening on ${arg("host", "127.0.0.1")}:${r.port}. ChatGPT's address is https://<your public name>/mcp; put HTTPS in front of this port.`);
}
