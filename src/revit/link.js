// Link between BIMja and the BIMja Bridge add-in running inside Revit, over ws://127.0.0.1 with a one-time token.
// The add-in shows the pairing address (ws://127.0.0.1:<port>/<token>). BIMja connects as the client, sends every applied
// operation from the project's Revit outbox in order, and records what Revit did with each one.
// Runs in the browser and in Node 22+ (global WebSocket), so the headless MCP server can drive Revit too.
//
// Messages (JSON, one per WebSocket text frame):
//   BIMja → bridge  hello {client, project, protocol}      ops {batch, ops: [...]}      pause {paused}      mirror {}  (ask for a report)
//   bridge → BIMja  hello {revit, document, protocol, catalogue?}
//                   ack {batch, results: [{seq, ok, bimja_id?, unique_id?, element_id?, warnings?, error?}]}
//                   mirror {document, elements: [{unique_id, element_id, bimja_id?, category, name, type?, level?, params?}]}
//                   change {changes: [{bimja_id, kind, ...}]}   (edits made by hand in Revit)
//                   status {paused, queue, busy}
import { revitState } from "./commands.js";

export const PROTOCOL = 1;
export const PAIR_RE = /^ws:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}\/[\w-]{16,64}$/;
const BATCH = 100;

export function connectRevit(bus, url, { WS = globalThis.WebSocket, onStatus = () => {}, client = "bimja" } = {}) {
  if (!PAIR_RE.test(url)) throw Object.assign(new Error("paste the pairing address the BIMja Bridge shows in Revit: ws://127.0.0.1:<port>/<token>"), { code: "bad_arg" });
  if (!WS) throw Object.assign(new Error("this runtime has no WebSocket"), { code: "unavailable" });
  const link = (bus.revitLink = { connected: false, url, revit: null, document: null, sentSeq: 0, ackedSeq: 0, errors: [], inflight: null });
  const state = () => revitState(bus);
  // Resume after the last operation the project already knows Revit applied
  link.sentSeq = link.ackedSeq = state().applied || 0;
  const ws = new WS(url); link.ws = ws;
  const send = (m) => { try { ws.send(JSON.stringify(m)); } catch (e) { link.errors.push({ error: `send failed: ${e.message}` }); } };
  const pump = () => {
    if (!link.connected || link.inflight || bus.paused) return;
    const s = state(); if (s.seq < link.sentSeq) link.sentSeq = link.ackedSeq = s.seq; // an undo in BIMja removed unsent operations
    const ops = s.outbox.filter((o) => o.seq > link.ackedSeq).slice(0, BATCH); if (!ops.length) return;
    const batch = `b${ops[0].seq}-${ops[ops.length - 1].seq}`; link.inflight = batch; link.sentSeq = ops[ops.length - 1].seq;
    send({ type: "ops", batch, ops });
  };
  const off = bus.on((ev) => {
    if (ev.type === "applied") pump();
    if (ev.type === "pause") { send({ type: "pause", paused: ev.paused }); if (!ev.paused) pump(); }
  });
  ws.onopen = () => { link.connected = true; send({ type: "hello", client, project: bus.model?.data?.name || "BIMja project", protocol: PROTOCOL, paused: !!bus.paused }); onStatus(link); };
  ws.onclose = () => { link.connected = false; link.inflight = null; off(); onStatus(link); };
  ws.onerror = () => { link.errors.push({ error: "connection failed: is the BIMja Bridge running in Revit? Allow local network access if the browser asks" }); onStatus(link); };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)); } catch { return; }
    const s = state();
    if (m.type === "hello") {
      if (m.protocol !== PROTOCOL) { link.errors.push({ error: `the add-in speaks protocol ${m.protocol}, BIMja ${PROTOCOL}: update the add-in` }); ws.close(); return; }
      link.revit = String(m.revit || "").slice(0, 60); link.document = String(m.document || "").slice(0, 200);
      if (m.catalogue && typeof m.catalogue === "object") s.catalogue = { ...m.catalogue, revit: link.revit };
      onStatus(link); send({ type: "mirror" }); pump();
    } else if (m.type === "ack") {
      for (const r of Array.isArray(m.results) ? m.results : []) {
        const op = s.outbox.find((o) => o.seq === r.seq);
        if (r.ok && op?.bimja_id && r.unique_id) s.ids[op.bimja_id] = String(r.unique_id).slice(0, 80);
        if (r.ok && op?.op === "modify" && op.operation === "delete") for (const t of op.targets || []) delete s.ids[t];
        if (!r.ok) link.errors.push({ seq: r.seq, bimja_id: op?.bimja_id || null, op: op?.op || null, error: String(r.error || "failed").slice(0, 400) });
        if (r.ok && op?.op === "pointcloud" && r.value?.kind === "points" && typeof r.value.points === "string") { // sampled RCP/RCS points: stage them, propose the import
          const key = `revit:${r.seq}`; (bus.scanStage ||= new Map()).set(key, { data: r.value.points, colors: typeof r.value.colors === "string" ? r.value.colors : null });
          bus.execute({ name: "scan_import", args: { stage: key, format: "points", units: "mm", name: String(op.name || r.value.name || "Revit point cloud").slice(0, 200) }, actor: "agent:revit", session: `revit-pc-${r.seq}` });
          continue; }
        if (r.ok && op?.op === "sheets" && r.value?.kind === "sheets" && Array.isArray(r.value.sheets)) { // sheet transforms from Revit: propose the import
          bus.execute({ name: "sheets_import", args: { source: "revit", model: String(r.value.model || "").slice(0, 200), sheets: r.value.sheets }, actor: "agent:revit", session: `revit-sheets-${r.seq}` }); continue; }
        if (r.ok && r.value !== undefined) { (link.results ||= []).push({ seq: r.seq, bimja_id: op?.bimja_id || null, value: r.value }); if (link.results.length > 200) link.results.splice(0, link.results.length - 200); }
        if (r.warnings?.length) link.errors.push({ seq: r.seq, bimja_id: op?.bimja_id || null, warning: r.warnings.slice(0, 5).map((w) => String(w).slice(0, 200)) });
      }
      if (link.errors.length > 200) link.errors.splice(0, link.errors.length - 200);
      if (m.batch === link.inflight) { link.inflight = null; link.ackedSeq = link.sentSeq; s.applied = link.ackedSeq; }
      // applied operations no longer need to be kept: trim the outbox to what is still pending
      s.outbox = s.outbox.filter((o) => o.seq > link.ackedSeq);
      onStatus(link); pump();
    } else if (m.type === "mirror") {
      const els = Array.isArray(m.elements) ? m.elements.slice(0, 50000) : [];
      s.mirror = { document: String(m.document || link.document || "").slice(0, 200), at: new Date().toISOString(), elements: els };
      onStatus(link);
    } else if (m.type === "change") {
      const changes = Array.isArray(m.changes) ? m.changes.slice(0, 500) : [];
      if (changes.length) bus.execute({ name: "revit_change", args: { changes }, actor: "agent:revit", session: `revit-${Date.now().toString(36)}` });
    } else if (m.type === "status") { link.bridge = { paused: !!m.paused, queue: +m.queue || 0, busy: !!m.busy }; onStatus(link); }
  };
  link.close = () => { off(); try { ws.close(); } catch { /* already closed */ } };
  return link;
}
