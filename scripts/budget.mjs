// First-load gzip remains the authoritative 600 KiB gate; raw/Brotli are diagnostics.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

export const LIMIT = 600 * 1024;
export function measureBudget(dist) {
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  // Preserve the existing entry-resource selection and lazy/WASM exclusions.
  const initial = new Set([...html.matchAll(/(?:src|href)="\.?\/?([^"]+\.(?:js|css))"/g)].map((m) => m[1]));
  const measure = (file) => {
    const bytes = fs.readFileSync(path.join(dist, file));
    return { file, raw: bytes.length, gzip: zlib.gzipSync(bytes, { level: 9 }).length,
      brotli: zlib.brotliCompressSync(bytes).length };
  };
  const entries = ["index.html", ...initial].map(measure);
  const lazy = fs.readdirSync(path.join(dist, "assets")).map((f) => `assets/${f}`)
    .filter((f) => !initial.has(f)).sort().map(measure);
  const total = entries.reduce((sum, row) => {
    for (const key of ["raw", "gzip", "brotli"]) sum[key] += row[key];
    return sum;
  }, { raw: 0, gzip: 0, brotli: 0 });
  return { schema: 1, limitGzipBytes: LIMIT, passed: total.gzip <= LIMIT, total,
    initial: entries, lazy, topInitial: [...entries].sort((a, b) => b.gzip - a.gzip || a.file.localeCompare(b.file)) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = measureBudget(fileURLToPath(new URL("../dist/", import.meta.url)));
  for (const kind of ["initial", "lazy"]) for (const row of report[kind])
    console.log(`  ${kind}  gzip ${row.gzip} B  raw ${row.raw} B  brotli ${row.brotli} B  ${row.file}`);
  console.log(`first load ${report.total.gzip} gzip bytes / budget ${LIMIT} bytes`);
  const reportArg = process.argv.indexOf("--report");
  if (reportArg !== -1) {
    const target = process.argv[reportArg + 1];
    if (!target || target.startsWith("--")) throw new Error("--report requires a file path");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(report, null, 2) + "\n");
  }
  if (!report.passed) { console.error("BUDGET FAIL"); process.exitCode = 1; }
}
