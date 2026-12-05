import { defineConfig } from "vite";
// Writes dist/precache.json (every built file plus public files) for the service worker's "make available offline".
const precache = () => ({
  name: "bimja-precache", apply: "build",
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify({ version: Date.now().toString(36), files: ["./", "index.html", "manifest.webmanifest", ...files] }) });
  },
});
export default defineConfig({ base: "./", plugins: [precache()], build: { outDir: "dist", target: "es2022", chunkSizeWarningLimit: 2000 } });
