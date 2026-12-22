// North point for the 3D view, drawn like the one on a drawing sheet: it stays in the corner of the view, turns with the
// camera, and says which north it shows.
import { northOf } from "../geo/north.js";
const RAD = Math.PI / 180;
export { northOf };
/** Clockwise angle on screen, from straight up, of a direction `deg` clockwise from project +y; (rx, rz) is the camera's right-hand axis in the viewer's Y-up frame. */
export function screenAngle(deg, rx, rz) { const x = Math.sin(deg * RAD), y = Math.cos(deg * RAD); return Math.atan2(x * rx - y * rz, x * rz + y * rx) / RAD; }

export function installNorthUI({ bus, viewer, run, toast }) {
  const el = document.querySelector("#northPoint"), rose = el.querySelector(".np-rose"), n = el.querySelector("text");
  let was = "";
  const draw = () => {
    const m = viewer.camera.matrixWorld.elements, N = northOf(bus.extra.geo), a = screenAngle(N.deg, m[0], m[2]), key = `${a.toFixed(1)}|${N.label}`;
    if (key === was) return; was = key;
    rose.setAttribute("transform", `rotate(${a.toFixed(1)} 40 40)`); n.setAttribute("transform", `rotate(${(-a).toFixed(1)} 40 7)`);
    el.dataset.angle = a.toFixed(1); el.title = `${N.label}. Click for a plan view with north up`; el.setAttribute("aria-label", el.title); el.querySelector("small").textContent = N.label;
  };
  viewer.onFrame(draw); bus.on(() => draw());
  el.onclick = async () => {
    if (viewer.walk) viewer.walkthrough(false); const t = viewer.controls.target, d = viewer.camera.position.distanceTo(t) + Math.max(0, t.y);
    const r = await run("camera", { center: [t.x, -t.z], radius: Math.max(d, 1) / 2.4, top: true }); if (!r.ok) toast(r.refusals[0].message);
  };
}
