// North point for the 3D view, drawn like the one on a drawing sheet: it stays in the corner of the view, turns with the
// camera, and says which north it shows.
const RAD = Math.PI / 180;
/** Which way north is in project axes: {deg: clockwise from project +y, label}. True north once located, grid north with only an anchor. */
export function northOf(geo) {
  const L = geo?.location, a = geo?.anchor;
  if (L) return { deg: a ? (a.rotation_deg || 0) - (L.convergence_deg || 0) : L.orient_deg || 0, label: "True north" };
  if (a) return { deg: a.rotation_deg || 0, label: "Grid north" };
  return { deg: 0, label: "Project north" };
}
/** Clockwise angle on screen, from straight up, of a direction `deg` clockwise from project +y; (rx, rz) is the camera's right-hand axis in the viewer's Y-up frame. */
export function screenAngle(deg, rx, rz) { const x = Math.sin(deg * RAD), y = Math.cos(deg * RAD); return Math.atan2(x * rx - y * rz, x * rz + y * rx) / RAD; }

export function installNorthUI({ bus, viewer, run, toast }) {
  const el = document.querySelector("#northPoint"), rose = el.querySelector(".np-rose"), n = el.querySelector("text");
  let was = "";
  const draw = () => {
    requestAnimationFrame(draw); const m = viewer.camera.matrixWorld.elements, N = northOf(bus.extra.geo), a = screenAngle(N.deg, m[0], m[2]), key = `${a.toFixed(1)}|${N.label}`;
    if (key === was) return; was = key;
    rose.setAttribute("transform", `rotate(${a.toFixed(1)} 40 40)`); n.setAttribute("transform", `rotate(${(-a).toFixed(1)} 40 7)`);
    el.dataset.angle = a.toFixed(1); el.title = `${N.label}. Click for a plan view with north up`; el.setAttribute("aria-label", el.title); el.querySelector("small").textContent = N.label;
  };
  draw();
  el.onclick = async () => {
    if (viewer.walk) viewer.walkthrough(false); const t = viewer.controls.target, d = viewer.camera.position.distanceTo(t) + Math.max(0, t.y);
    const r = await run("camera", { center: [t.x, -t.z], radius: Math.max(d, 1) / 2.4, top: true }); if (!r.ok) toast(r.refusals[0].message);
  };
}
