// Presentation scenes: named views of the model (camera, section cut, x-ray, a title and speaker note) kept with the
// project, played back in order by the Present mode. Scenes are project state: they save, undo and travel like the model.
// The browser supplies the live camera through bus.present.capture; headless callers pass camera explicitly.
const fail = (message, code = "bad_arg") => { throw Object.assign(new Error(message), { code }); };
const MAX = 60;
const vec = (v, name) => { if (!Array.isArray(v) || v.length !== 3 || v.some((x) => !Number.isFinite(Number(x)))) fail(`${name} must be [x, y, z] in metres (viewer axes, Y up)`); return v.map((x) => +Number(x).toFixed(3)); };
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function installPresent(bus) {
  const st = () => { const s = (bus.extra.present ||= {}); s.scenes ||= []; s.next ||= 1; return s; };
  const hooks = (bus.present = { capture: null }); // capture(): { camera, section, xray, thumb } from the live viewer
  const find = (id) => { const s = st(); const i = typeof id === "number" ? id - 1 : s.scenes.findIndex((x) => x.id === id); if (!s.scenes[i]) fail(`no scene ${id}`, "no_such_element"); return i; };
  const brief = (x, i) => ({ id: x.id, order: i + 1, title: x.title, note: x.note, camera: x.camera, section: x.section, xray: x.xray });

  bus.register("scene", (a) => {
    const s = st();
    if (a.delete != null) { const i = find(a.delete); const [gone] = s.scenes.splice(i, 1); return { deleted: gone.id, scenes: s.scenes.length }; }
    if (a.move != null) { const i = find(a.move); const to = Math.max(1, Math.min(s.scenes.length, Math.round(Number(a.to)))); if (!Number.isFinite(to)) fail("to: the new position, 1 for first");
      const [x] = s.scenes.splice(i, 1); s.scenes.splice(to - 1, 0, x); return { id: x.id, order: to, scenes: s.scenes.length }; }
    const editing = a.id != null; const live = a.camera || editing && !a.recapture ? null : hooks.capture?.();
    let sc;
    if (editing) sc = s.scenes[find(a.id)];
    else {
      if (s.scenes.length >= MAX) fail(`a presentation holds up to ${MAX} scenes`);
      if (!a.camera && !live) fail("no live view here: give camera {position:[x,y,z], target:[x,y,z], fov?}");
      sc = { id: `SC${s.next++}`, title: "", note: "", camera: null, section: 1, xray: false }; s.scenes.push(sc);
    }
    const cam = a.camera || live?.camera;
    if (cam) { const fov = Number(cam.fov ?? 45); if (!(fov >= 10 && fov <= 100)) fail("camera.fov must be between 10 and 100 degrees"); sc.camera = { position: vec(cam.position, "camera.position"), target: vec(cam.target, "camera.target"), fov };
      if (a.thumb !== undefined || live) { const t = a.thumb ?? live?.thumb; if (t && (typeof t !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(t) || t.length > 60000)) fail("thumb: a small data:image URL (under 60 kB)"); if (t) sc.thumb = t; else delete sc.thumb; } }
    const section = a.section ?? (live && (!editing || a.recapture) ? live.section : undefined); if (section != null) { const v = Number(section); if (!(v >= 0 && v <= 1)) fail("section must be 0 to 1 (1 = no cut)"); sc.section = +v.toFixed(3); }
    const xray = a.xray ?? (live && (!editing || a.recapture) ? live.xray : undefined); if (xray != null) sc.xray = !!xray;
    if (a.title != null || !editing) sc.title = text(a.title, 80) || `Scene ${s.scenes.indexOf(sc) + 1}`;
    if (a.note != null) sc.note = text(a.note, 400);
    return { id: sc.id, order: s.scenes.indexOf(sc) + 1, title: sc.title, scenes: s.scenes.length };
  });
  bus.register("scenes", (a = {}) => st().scenes.map((x, i) => (a.thumbs ? { ...brief(x, i), thumb: x.thumb || null } : brief(x, i))), { kind: "read" });
  return hooks;
}
