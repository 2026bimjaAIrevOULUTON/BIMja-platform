import { defineConfig } from "vite";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
// What this build was made from. The app shows it (Status in the footer) and compares it with version.txt on the
// server to tell an open tab that a newer build is live. In CI the commit comes from GITHUB_SHA.
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const gitSha = () => { try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } };
const BUILD = { version: pkg.version, sha: /^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA || "") ? process.env.GITHUB_SHA : gitSha(), time: new Date().toISOString().replace(/\.\d+Z$/, "Z") };
// Writes dist/version.txt. Listed last, so it is not in precache.json: the live check must always reach the network.
const versionFile = () => ({
  name: "bimja-version", apply: "build",
  generateBundle() { this.emitFile({ type: "asset", fileName: "version.txt", source: `version ${BUILD.version}\nsha ${BUILD.sha}\ntime ${BUILD.time}\n` }); },
});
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
export default defineConfig(({ command }) => ({ base: "./", define: { __BIMJA_BUILD__: JSON.stringify(command === "build" ? BUILD : { version: pkg.version, sha: "", time: "" }) }, // BIMJA_NO_RELOAD: set when an agent starts the app (mcp/link.mjs), so a code edit never reloads a tab with work in it
  // The local app answers any page on this computer that asks, so it hands out the app's own files only, never other files left in the repository folder.
  server: { fs: { allow: ["index.html", "src", "public", "node_modules"] }, ...(process.env.BIMJA_NO_RELOAD ? { hmr: false } : {}) }, plugins: [thirdPartyLicences(), precache(), versionFile()], build: { outDir: "dist", target: "es2022", chunkSizeWarningLimit: 2000 } }));
