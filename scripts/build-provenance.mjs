// Record checked Git objects, never a manually asserted "current main".
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const verify = (value, name) => {
  if (!/^[0-9a-f]{40}$/.test(value || "")) throw new Error(`${name} must be a full commit SHA`);
  return git("rev-parse", "--verify", `${value}^{commit}`);
};
const baseSha = verify(process.env.BIMJA_BASE_SHA, "BIMJA_BASE_SHA");
const headSha = verify(process.env.BIMJA_HEAD_SHA, "BIMJA_HEAD_SHA");
git("merge-base", "--is-ancestor", baseSha, headSha);
const checkoutSha = git("rev-parse", "--verify", "HEAD^{commit}");
git("merge-base", "--is-ancestor", headSha, checkoutSha);
const dirty = git("status", "--porcelain").length > 0;
if (dirty) throw new Error("Provenance requires a clean checkout");
mkdirSync("artifacts", { recursive: true });
writeFileSync("artifacts/build-provenance.json", JSON.stringify({
  schema: 1, baseRef: process.env.BIMJA_BASE_REF || "main", baseSha, headSha,
  checkoutSha, dirty, node: process.version, generatedAt: new Date().toISOString()
}, null, 2) + "\n");
console.log(`Verified base ${baseSha}, head ${headSha}, tested checkout ${checkoutSha}`);
