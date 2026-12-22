// Packs the downloadable plugin files into plugin/download/ (run after changing anything in plugin/):
//   bimja-plugin.zip   the Claude Code plugin folder as one file, for places that take a plugin as a zip
//   bimja.mcpb         the same launcher as a desktop extension for the Claude desktop app (a zip with manifest.json)
// Both are small: they hold the launcher and the skill, and use the BIMja copy on the person's computer.
// The archive is written here, with fixed dates and order, so the same input always gives the same bytes
// (tests/plugin.mjs checks that the committed files are up to date).
import { readFileSync, readdirSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path"; import { fileURLToPath } from "node:url"; import zlib from "node:zlib";
const PLUGIN = fileURLToPath(new URL("../plugin/", import.meta.url));

/** A zip of [{name, data}], stored uncompressed (the files are a few KB, and the bytes then never depend on the zlib build), dated 1 Jan 2026, in the order given. */
export function zip(files) {
  const parts = [], central = []; let offset = 0; const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = Buffer.from(f.name), raw = Buffer.from(f.data), data = raw, crc = zlib.crc32(raw);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(0, 8); head.writeUInt16LE(0, 10); head.writeUInt16LE(DATE, 12);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(0, 10); cen.writeUInt16LE(0, 12); cen.writeUInt16LE(DATE, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    parts.push(head, name, data); central.push(cen, name); offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
const walk = (dir, prefix = "") => readdirSync(dir).sort().flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p, `${prefix}${n}/`) : [{ name: `${prefix}${n}`, data: readFileSync(p) }]; });
const text = (f) => ({ ...f, data: Buffer.from(f.data.toString("utf8").replace(/\r\n/g, "\n")) }); // the same bytes on Windows and Linux checkouts

export function packs() {
  const plugin = walk(PLUGIN).filter((f) => !["download/", "mcpb/", "chatgpt/"].some((d) => f.name.startsWith(d))).map(text);
  const launch = plugin.find((f) => f.name === "launch.mjs"), skill = plugin.find((f) => f.name === "skills/bimja/SKILL.md");
  const manifest = text({ name: "manifest.json", data: readFileSync(join(PLUGIN, "mcpb", "manifest.json")) });
  return { "bimja-plugin.zip": zip(plugin), "bimja.mcpb": zip([manifest, launch, { name: "README.md", data: skill.data }]) };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(join(PLUGIN, "download"), { recursive: true });
  for (const [name, data] of Object.entries(packs())) { writeFileSync(join(PLUGIN, "download", name), data); console.log(`${name}  ${data.length} bytes`); }
}
