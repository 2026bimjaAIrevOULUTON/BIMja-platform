// analytics_export: star-schema CSVs (full or delta with insert/update/delete), with an audit log of every export.
import { buildTables, exportTables } from "./export.js";
import { zip } from "../coord/zip.js";
import { toBase64 } from "../cost/xlsx.js";
import { createHash } from "../im/hash.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
export function installAnalytics(bus) {
  const S = () => (bus.extra.analytics ||= { exports: [], last: null });
  bus.register("analytics_schema", () => { const T = buildTables(bus); return { tables: Object.entries(T).map(([n, t]) => ({ table: n, key: t.key, columns: t.cols, rows: t.rows.length, describe: t.describe })) }; }, { kind: "read" });
  bus.register("analytics_export", (a, cmd) => {
    const mode = a.mode || "full"; if (!["full", "delta"].includes(mode)) fail("mode must be full or delta");
    const at = (a.at ||= new Date().toISOString()); const s = S();
    if (mode === "delta" && !s.last) fail("no previous export to compare with: run a full export first");
    const { files, state, counts } = exportTables(buildTables(bus), { mode, prev: mode === "delta" ? s.last : null, generated: at });
    const z = zip(files); const b64 = toBase64(z); const sha = createHash(b64);
    s.last = state; s.exports.push({ at, mode, by: cmd?.actor || "human", files: files.length, counts, sha });
    if (s.exports.length > 200) s.exports.splice(0, s.exports.length - 200);
    return { mode, at, files: files.map((f) => f.name), counts, sha, filename: `bimja-analytics-${mode}-${at.slice(0, 10)}.zip`, base64: b64 };
  });
  bus.register("analytics_log", () => ({ exports: S().exports }), { kind: "read" });
  return bus;
}
