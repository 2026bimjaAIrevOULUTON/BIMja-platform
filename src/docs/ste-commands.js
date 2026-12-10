// ste_check: plain-language check of text you give it, or of every site record (RFI, NCR ...) in the project.
import { checkText, NOTICE, LIMITS } from "./ste.js";
import { fieldState } from "../field/field.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const MAX_TEXTS = 500, MAX_CHARS = 20000;

export function installSte(bus) {
  bus.register("ste_check", (a) => {
    const mode = a.mode ?? "description";
    if (!(mode in LIMITS) || mode === "paragraph") fail("mode must be procedure or description");
    const items = [];
    if (a.text != null) { if (typeof a.text !== "string") fail("text must be a string"); items.push({ source: "text", text: a.text }); }
    if (a.texts != null) { if (!Array.isArray(a.texts) || a.texts.some((t) => typeof t !== "string")) fail("texts must be an array of strings"); a.texts.forEach((t, i) => items.push({ source: `texts[${i}]`, text: t })); }
    if (a.records) { for (const r of Object.values(fieldState(bus).records || {})) { const t = [r.title, r.description].filter(Boolean).join("\n\n"); if (t) items.push({ source: r.id, text: t }); } }
    if (!items.length) fail("give text, texts, or records:true (and raise some site records first)");
    if (items.length > MAX_TEXTS) fail(`at most ${MAX_TEXTS} texts per call`);
    if (items.some((i) => i.text.length > MAX_CHARS)) fail(`each text must be ${MAX_CHARS} characters or fewer`);
    const results = items.map((i) => checkText(i.text, mode, i.source));
    const sentences = results.reduce((n, r) => n + r.sentences, 0), flagged = results.reduce((n, r) => n + r.flagged, 0);
    return { mode, limits: { words_per_sentence: LIMITS[mode], sentences_per_paragraph: LIMITS.paragraph }, texts: results.length, sentences, flagged,
      score: sentences ? Math.round(100 * (sentences - flagged) / sentences) : 100, results, notice: NOTICE };
  }, { kind: "read" });
}
