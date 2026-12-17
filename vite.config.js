import { defineConfig } from "vite";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const publicFiles = (dir = "public", prefix = "") => readdirSync(dir, {withFileTypes:true}).flatMap(e => e.isDirectory() ? publicFiles(join(dir,e.name),prefix+e.name+"/") : [prefix+e.name]);
// Writes dist/licenses/third-party.txt: the licence text of every npm package that ends up in the built app, so
// MIT/Apache/ISC/MPL notices travel with the app (minified bundles drop them). BIMja's own terms: LICENSE, terms.html.
const thirdPartyLicences = () => ({
  name: "bimja-third-party-licences", apply: "build",
  generateBundle(_, bundle) {
    const pkgs = new Set();
    for (const out of Object.values(bundle)) for (const id of Object.keys(out.modules || {})) {
      const m = id.replace(/\\/g, "/").match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//); if (m) pkgs.add(m[1]);
    }
    const parts = [...pkgs].sort().map((name) => {
      const dir = join("node_modules", name); const pj = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
      const text = file && existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8").trim() : `Licence: ${pj.license}. The package ships no licence file; full text: https://spdx.org/licenses/${pj.license}.html`;
      return `${name} ${pj.version} (${pj.license})\n${"-".repeat(72)}\n${text}\n`;
    });
    this.emitFile({ type: "asset", fileName: "licenses/third-party.txt", source: `Third-party software in the BIMja web app (generated at build time).\nBIMja itself is not open source: see terms.html. Other notices: NOTICE.txt.\n\n${parts.join("\n")}` });
  },
});
// Writes dist/precache.json (every built file plus public files) for the service worker's "make available offline".
const precache = () => ({
  name: "bimja-precache", apply: "build",
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify({ version: Date.now().toString(36), files: [...new Set(["./", "index.html", ...publicFiles(), ...files])] }) });
  },
});
export default defineConfig({ base: "./", plugins: [thirdPartyLicences(), precache()], build: { outDir: "dist", target: "es2022", chunkSizeWarningLimit: 2000 } });
