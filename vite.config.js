import { defineConfig } from "vite";
import { readdirSync } from "node:fs";
import { join } from "node:path";
const publicFiles = (dir = "public", prefix = "") => readdirSync(dir, {withFileTypes:true}).flatMap(e => e.isDirectory() ? publicFiles(join(dir,e.name),prefix+e.name+"/") : [prefix+e.name]);
// Writes dist/precache.json (every built file plus public files) for the service worker's "make available offline".
const precache = () => ({
  name: "bimja-precache", apply: "build",
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify({ version: Date.now().toString(36), files: [...new Set(["./", "index.html", ...publicFiles(), ...files])] }) });
  },
});
export default defineConfig({ base: "./", plugins: [precache()], build: { outDir: "dist", target: "es2022", chunkSizeWarningLimit: 2000 } });
