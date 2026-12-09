// Presentation state is separate from engineering properties. All units are explicit.
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const fail = (message) => { throw Object.assign(new Error(message), { code: "bad_arg" }); };
export const number = (v, lo, hi, name) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) fail(name + " out of range");
  return v;
};
export const id = (v) => {
  if (typeof v !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/.test(v) || ["__proto__", "constructor", "prototype"].includes(v)) fail("invalid identifier");
  return v;
};
export const vec = (v, n = 3) => {
  if (!Array.isArray(v) || v.length !== n || !v.every(Number.isFinite)) fail("expected finite vector of length " + n);
  return v.slice();
};
export const defaults = () => ({
  schema: 1, profile: { mode: "coordination", exposure: 1, shadows: false, samples: 64, maxTextureSize: 2048, denoise: "none", oidnWeights: null, upscaler: "none", renderScale: 0.67 },
  environment: { background: "#1f2024", studio: false, sun: null, hdri: null, rotation: 0, sky: "none", sky_turbidity: null, ground: null, entourage: null, context: null },
  materials: {}, assignments: [], cameraPaths: {}, assets: {}
});
export function renderState(extra) {
  const value = extra.render;
  if (!value) return defaults();
  if (value.schema !== 1) fail("unsupported render schema");
  return { ...defaults(), ...clone(value) };
}
export function profile(value, previous = defaults().profile) {
  const out = { ...previous };
  for (const k of Object.keys(value)) if (!["mode", "exposure", "shadows", "samples", "maxTextureSize", "denoise", "oidnWeights", "upscaler", "renderScale"].includes(k)) fail("unknown profile field: " + k);
  if (value.mode != null) {
    if (!["coordination", "realtime", "webgpu", "quality"].includes(value.mode)) fail("unknown renderer mode");
    out.mode = value.mode;
  }
  if (value.exposure != null) out.exposure = number(value.exposure, 0.05, 8, "exposure");
  if (value.samples != null) out.samples = Math.round(number(value.samples, 1, 4096, "samples"));
  if (value.maxTextureSize != null) out.maxTextureSize = Math.round(number(value.maxTextureSize, 128, 4096, "texture size"));
  if (value.shadows != null) { if (typeof value.shadows !== "boolean") fail("shadows must be boolean"); out.shadows = value.shadows; }
  if(value.denoise!=null){if(!["none","oidn"].includes(value.denoise))fail("unknown denoiser");out.denoise=value.denoise;}
  if(value.upscaler!=null){if(!["none","fsr"].includes(value.upscaler))fail("unknown upscaler");out.upscaler=value.upscaler;}
  if(value.oidnWeights!==undefined){if(value.oidnWeights!==null&&!/^sha256:[0-9a-f]{64}$/.test(value.oidnWeights))fail("OIDN weights must be a local asset hash");out.oidnWeights=value.oidnWeights;}
  if(value.renderScale!=null)out.renderScale=number(value.renderScale,0.5,1,"render scale");
  return out;
}
export function material(value) {
  const allowed = ["id", "name", "color", "roughness", "metalness", "opacity", "transmission", "ior", "map", "normalMap", "pattern", "pattern_scale", "emissive", "licence", "source"];
  for (const k of Object.keys(value)) if (!allowed.includes(k)) fail("unsupported appearance field: " + k);
  const out = { id: id(value.id), name: String(value.name || value.id).slice(0, 120), color: value.color || "#cccccc",
    roughness: value.roughness ?? 0.7, metalness: value.metalness ?? 0, opacity: value.opacity ?? 1,
    transmission: value.transmission ?? 0, ior: value.ior ?? 1.5 };
  if (!/^#[0-9a-f]{6}$/i.test(out.color)) fail("color must be #rrggbb");
  for (const k of ["roughness", "metalness", "opacity", "transmission"]) number(out[k], 0, 1, k);
  number(out.ior, 1, 2.5, "ior");
  if (value.pattern != null) { // procedural surface texture drawn in the browser (no asset needed)
    if (!["brick", "paving", "grass", "concrete", "stone", "timber", "cladding", "plaster"].includes(value.pattern)) fail("unknown pattern");
    out.pattern = value.pattern;
    if (value.pattern_scale != null) { out.pattern_scale = vec(value.pattern_scale, 2); if (out.pattern_scale.some((x) => x <= 0 || x > 50)) fail("pattern_scale must be 0-50 m"); }
  }
  if (value.emissive != null) { if (!/^#[0-9a-f]{6}$/i.test(value.emissive)) fail("emissive must be #rrggbb"); out.emissive = value.emissive; }
  for (const k of ["map", "normalMap"]) if (value[k] != null) {
    if (!/^sha256:[0-9a-f]{64}$/.test(value[k])) fail("textures must reference local SHA-256 assets");
    out[k] = value[k];
  }
  out.licence = String(value.licence || "user-provided").slice(0, 120);
  out.source = String(value.source || "local").slice(0, 240);
  return out;
}
export function cameraPath(value) {
  id(value.id);
  if (!Array.isArray(value.keyframes) || value.keyframes.length < 2 || value.keyframes.length > 1000) fail("camera path needs 2–1000 keyframes");
  let last = -1;
  const keyframes = value.keyframes.map(k => {
    const t = number(k.t, 0, 86400, "keyframe time"); if (t <= last) fail("keyframe times must strictly increase"); last = t;
    const position = vec(k.position), target = vec(k.target);
    if (Math.hypot(...position.map((v,i)=>v-target[i])) < 1e-6) fail("camera target equals position");
    const easing = k.easing || "linear"; if (!["linear", "smooth"].includes(easing)) fail("easing must be linear or smooth");
    return { t, position, target, fov: number(k.fov ?? 45, 10, 120, "fov"), easing };
  });
  if (keyframes[0].t !== 0) fail("first keyframe must start at zero");
  return { id: value.id, units: "metres", coordinates: "viewer-y-up", keyframes };
}
export function cameraAt(path, time) {
  const ks = path.keyframes;
  if (time <= 0) return clone(ks[0]);
  if (time >= ks.at(-1).t) return clone(ks.at(-1));
  const b = ks.findIndex(k=>k.t>=time), a=ks[b-1], z=ks[b];
  let u=(time-a.t)/(z.t-a.t); if (a.easing==="smooth") u=u*u*(3-2*u);
  const lerp=(x,y)=>x+(y-x)*u;
  return { t:time, position:a.position.map((v,i)=>lerp(v,z.position[i])), target:a.target.map((v,i)=>lerp(v,z.target[i])), fov:lerp(a.fov,z.fov) };
}
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
// Deterministic input fingerprint, not a cryptographic asset or signature hash.
export function fingerprint(v) { let h=2166136261; for(const c of canonical(v)) h=Math.imul(h^c.charCodeAt(0),16777619); return "fnv1a32:"+(h>>>0).toString(16).padStart(8,"0"); }
