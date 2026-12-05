// Photos on site records and QR deep links. Photo metadata (time, position, pin on a sheet or in the model) lives
// in the project; the image bytes live on the device (bus.blobs in memory, IndexedDB in the app) keyed by their
// hash, so a project file stays small. QR codes carry a deep link (…/#qr=CODE): the phone's own camera opens BIMja
// at the room, element, record or sheet, so no in-app scanner is needed.
import qrcode from "qrcode-generator";
import { createHash } from "../im/hash.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
export const APP_URL = "https://2026bimjaairevouluton.github.io/BIMja-platform/";

export function installMedia(bus) {
  const F = () => (bus.extra.field ||= { records: {}, seq: {}, contract: null, project: null });
  const M = () => (bus.extra.media ||= { photos: {}, qr: {}, seq: 0 });
  const blobs = (bus.blobs ||= new Map());

  bus.register("photo", (a, cmd) => {
    const action = a.action || "attach"; const m = M();
    if (action === "attach") {
      const rec = F().records[a.record] || fail(`no site record ${a.record}`, "no_such_element");
      // the bytes never stay in the command (and so never in the log or a saved project): they go to the device store
      // and the command keeps only the hash; a replay or another device then attaches by hash
      let hash, mime, bytes;
      if (a.data) { const data = String(a.data).replace(/^data:[^,]+,/, ""); if (data.length < 100) fail("give the photo as base64 (JPEG or PNG)");
        if (data.length > 8e6) fail("photo over about 6 MB: resize it before attaching");
        mime = /^\/9j\//.test(data) ? "image/jpeg" : /^iVBOR/.test(data) ? "image/png" : fail("photos must be JPEG or PNG");
        hash = createHash(data); blobs.set(hash, data); bytes = Math.round(data.length * 0.75);
        delete a.data; a.hash = hash; a.mime = mime; a.bytes = bytes; }
      else if (a.hash) { hash = String(a.hash); if (!/^[a-f0-9]{8,64}$/.test(hash)) fail("bad photo hash"); mime = ["image/jpeg", "image/png"].includes(a.mime) ? a.mime : fail("mime must be image/jpeg or image/png"); bytes = +a.bytes || null; }
      else fail("give the photo as base64 (JPEG or PNG)");
      const id = `PH-${String(++m.seq).padStart(5, "0")}`; const at = (a.at ||= new Date().toISOString());
      const pin = a.pin ? (a.pin.sheet ? { sheet: String(a.pin.sheet), xy: a.pin.xy.map(Number) } : a.pin.model ? { model: a.pin.model.map(Number) } : fail("pin is {sheet, xy} or {model: [x, y, z]}")) : null;
      m.photos[id] = { id, record: rec.id, hash, mime, bytes, taken_at: a.taken_at || at, by: String(a.by || cmd?.actor || "human").slice(0, 60), caption: String(a.caption || "").slice(0, 300),
        gps: a.gps ? { lat: +a.gps.lat, lon: +a.gps.lon, acc_m: a.gps.acc_m != null ? +a.gps.acc_m : null } : null, pin };
      (rec.photos ||= []).push(id); rec.history.push({ at, by: m.photos[id].by, action: "photo attached", note: id });
      return { ...m.photos[id], stored_on_device: blobs.has(hash) };
    }
    if (action === "list" || action === "get") cmd.read_only = true;
    if (action === "list") return { photos: Object.values(m.photos).filter((p) => !a.record || p.record === a.record) };
    if (action === "get") { const p = m.photos[a.id] || fail(`no photo ${a.id}`, "no_such_element"); const d = blobs.get(p.hash); return { ...p, data: d || null, ...(d ? {} : { note: "the image is on the device that took it: sync or re-attach it" }) }; }
    fail("action must be attach, list or get");
  });

  bus.register("qr", (a, cmd) => {
    const m = M(); const action = a.action || "generate"; if (action === "resolve") cmd.read_only = true;
    if (action === "generate") {
      const t = a.target || fail("give target {room|element|record|sheet: id}"); const kind = ["room", "element", "record", "sheet"].find((k) => t[k] != null) || fail("target must name a room, element, record or sheet");
      const id = String(t[kind]);
      if (kind === "record") F().records[id] || fail(`no site record ${id}`, "no_such_element");
      else if (kind === "sheet") (bus.extra.docs?.sheets || []).some((s) => s.id === id) || bus.extra.docs?.external?.[id] || fail(`no sheet ${id}`, "no_such_element");
      else bus.model.elements.find((e) => e.id === id && (kind === "element" || e.kind === "room")) || fail(`no ${kind} ${id}`, "no_such_element");
      // a sheet print is identified by its revision: a new revision gets a new code, so older prints keep resolving as superseded
      const rev = kind === "sheet" ? (bus.extra.docs?.register || []).filter((r) => r.sheet === id).at(-1)?.rev || "" : "";
      const existing = Object.values(m.qr).find((q) => q.kind === kind && q.id === id && (kind !== "sheet" || q.rev === rev)); const code = existing?.code || `${(F().project || "BJ").toUpperCase()}-${kind[0].toUpperCase()}${String(++m.seq).padStart(4, "0")}`;
      m.qr[code] = { code, kind, id, rev, created: existing?.created || (a.at ||= new Date().toISOString()) };
      const url = `${a.base_url || APP_URL}#qr=${encodeURIComponent(code)}`; const q = qrcode(0, "M"); q.addData(url); q.make();
      return { code, kind, id, url, svg: q.createSvgTag({ cellSize: a.cell ?? 4, margin: 4, scalable: true }) };
    }
    if (action === "resolve") {
      const code = decodeURIComponent(String(a.code || "").replace(/^.*#qr=/, "")); const q = m.qr[code] || fail(`unknown code ${code}`, "no_such_element");
      const recs = Object.values(F().records); const open = (r) => !["closed", "void", "cancelled"].includes(r.status);
      const out = { code, kind: q.kind, id: q.id };
      if (q.kind === "record") { const r = F().records[q.id]; Object.assign(out, { record: r ? { id: r.id, type: r.type, title: r.title, status: r.status, due: r.due } : null }); }
      else if (q.kind === "sheet") { const cur = (bus.extra.docs?.register || []).filter((r) => r.sheet === q.id).at(-1)?.rev || ""; Object.assign(out, { printed_rev: q.rev, current_rev: cur, superseded: !!(q.rev && cur && q.rev !== cur) }); if (out.superseded) out.warning = `this print is revision ${q.rev}; the current revision is ${cur}`; }
      else { const e = bus.model.elements.find((x) => x.id === q.id); const room = e?.kind === "room" ? e : null;
        const inRoom = (r) => r.elements?.includes(q.id) || (room && r.level === room.level && r.zone === room.name);
        Object.assign(out, { name: e?.name || "", level: e?.level || "", open_records: recs.filter((r) => open(r) && (r.elements?.includes(q.id) || inRoom(r))).map((r) => ({ id: r.id, type: r.type, title: r.title, status: r.status })) });
        try { const args = room ? { point: [...centroid(room.boundary), (bus.model.data.levels.find((l) => l.id === room.level)?.elevation || 0) + 1000] } : { element: q.id };
          out.sheets = bus.handlers.get("sheet_locate").run(args, { name: "sheet_locate", args }, bus).sheets.slice(0, 6); } catch { /* no sheets yet */ } }
      return out;
    }
    fail("action must be generate or resolve");
  });
  return bus;
}
const centroid = (pts) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
