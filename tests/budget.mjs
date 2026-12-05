import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { randomBytes } from "node:crypto";
import { measureBudget, LIMIT } from "../scripts/budget.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bimja-budget-"));
try {
  fs.mkdirSync(path.join(dir, "assets"));
  const html = '<script src="/assets/main.js"></script><link href="/assets/main.js"><link href="/assets/main.css">';
  fs.writeFileSync(path.join(dir, "index.html"), html);
  fs.writeFileSync(path.join(dir, "assets/main.js"), "console.log('BIMja');");
  fs.writeFileSync(path.join(dir, "assets/main.css"), "body{color:red}");
  // A large optional renderer must be reported but cannot change the first-load gate.
  fs.writeFileSync(path.join(dir, "assets/quality.js"), randomBytes(LIMIT + 1024));
  const report = measureBudget(dir);
  const expected = ["index.html", "assets/main.js", "assets/main.css"].reduce((n, file) =>
    n + zlib.gzipSync(fs.readFileSync(path.join(dir, file)), { level: 9 }).length, 0);
  assert.equal(report.total.gzip, expected);
  assert.equal(report.initial.length, 3, "duplicate preload counted twice");
  assert.equal(report.passed, true);
  assert.ok(report.lazy[0].gzip > LIMIT);
  assert.equal(report.total.raw, report.initial.reduce((n, r) => n + r.raw, 0));
  assert.ok(report.topInitial.every((r, i, a) => !i || a[i - 1].gzip >= r.gzip));
  fs.writeFileSync(path.join(dir, "assets/main.js"), randomBytes(LIMIT + 1024));
  assert.equal(measureBudget(dir).passed, false, "oversize initial bundle must fail");
  fs.unlinkSync(path.join(dir, "assets/main.css"));
  assert.throws(() => measureBudget(dir), /ENOENT/, "missing initial asset cannot silently pass");
  console.log("ok budget: gzip compatibility, dedupe, lazy exclusion, oversize and missing asset");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
