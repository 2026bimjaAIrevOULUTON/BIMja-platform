// Small synchronous 128-bit hash (four seeded 32-bit FNV-1a/murmur-mix lanes), hex. Not cryptographic: used for
// deterministic parameter GUIDs and baseline fingerprints, in the browser and in Node alike.
export function createHash(str) {
  const s = String(str); const seeds = [0x811c9dc5, 0x01000193 ^ 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]; const out = [];
  for (const seed of seeds) {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); h ^= h >>> 13; }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    out.push((h >>> 0).toString(16).padStart(8, "0"));
  }
  return out.join("");
}
