// Compiles src/wind/lbm.c to WebAssembly and writes it as a module (src/wind/lbm.wasm.js), so the app, its worker and
// Node load the same bytes without a fetch. Needs clang with the wasm32 target; only run it after changing lbm.c.
import { execFileSync } from "node:child_process"; import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { createHash } from "node:crypto";
const out = join(mkdtempSync(join(tmpdir(), "bimja-wind-")), "lbm.wasm"), src = "src/wind/lbm.c";
execFileSync(process.env.CLANG || "clang", ["--target=wasm32", "-O3", "-ffast-math", "-fno-math-errno", "-msimd128", "-nostdlib", "-ffreestanding", "-Wl,--no-entry", "-Wl,--import-memory", "-Wl,--strip-all", "-Wl,-z,stack-size=65536", "-Wl,--max-memory=2147483648", "-o", out, src], { stdio: "inherit" });
const bytes = readFileSync(out);
writeFileSync("src/wind/lbm.wasm.js", `// Generated from lbm.c by scripts/build-wind-kernel.mjs. Do not edit.\nexport const SOURCE_SHA256 = "${createHash("sha256").update(readFileSync(src, "utf8").replace(/\r\n/g, "\n")).digest("hex")}";\nexport const WASM = "${bytes.toString("base64")}";\n`);
console.log(`lbm.wasm ${bytes.length} bytes`);
