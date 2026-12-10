// Plain-language checker for construction text (RFIs, NCRs, drawing notes, method statements), written in the spirit of
// Simplified Technical English. It checks a small set of rules that a program can test. It is NOT the ASD-STE100
// specification or dictionary, it does not certify compliance, and the word list below is BIMja's own.
// Pure and deterministic: the same text always gives the same findings.

export const NOTICE = "Checks a subset of plain-language writing rules. It is not the ASD-STE100 standard or dictionary and does not certify compliance. Passive-voice and instruction checks are heuristics: read each flag.";

export const LIMITS = { procedure: 20, description: 25, paragraph: 6 };

// BIMja plain-language substitutions: [pattern, preferred]. Multi-word entries come first so they win.
const WORDS = [
  ["in order to", "to"], ["prior to", "before"], ["subsequent to", "after"], ["in the event that", "if"], ["with regard to", "about"],
  ["utilize", "use"], ["utilise", "use"], ["commence", "start"], ["approximately", "about"], ["sufficient", "enough"],
  ["additional", "more"], ["require", "need"], ["perform", "do"], ["obtain", "get"], ["ensure", "make sure"],
  ["subsequently", "then"], ["terminate", "end"], ["locate", "find"], ["endeavour", "try"], ["endeavor", "try"],
  ["facilitate", "help"], ["demonstrate", "show"], ["indicate", "show"], ["inform", "tell"], ["purchase", "buy"],
].map(([w, to]) => ({ w, to, re: new RegExp(`\\b${w.replace(/ /g, "\\s+")}(?:s|d|ed|ing)?\\b`, "i") }));

const IRREGULAR = "built|made|done|given|taken|shown|seen|written|set|put|held|kept|laid|left|cut|run|sent|found|known|chosen|broken|drawn|fixed|shut";
const PASSIVE = new RegExp(`\\b(?:am|is|are|was|were|be|been|being)\\s+(?:(?:not|also|then|already|still|always|never|\\w+ly)\\s+)*(?:\\w{3,}ed|${IRREGULAR})\\b`, "i");
const CONTRACTION = /\b(?:\w+n['’]t|\w+['’](?:re|ll|ve|d|m)|(?:it|that|there|here|what|let|he|she)['’]s)\b/i;
const ABBREV = ["e.g.", "i.e.", "etc.", "approx.", "no.", "dwg.", "ref.", "fig.", "vs.", "min.", "max.", "mm.", "m."];

const split = (para) => {
  let t = para; ABBREV.forEach((a, i) => { t = t.split(a).join(a.replace(/\./g, `\u0001${i}\u0002`)); });
  return t.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])|\n+/).map((s) => s.replace(/\u0001\d+\u0002/g, ".").trim()).filter(Boolean);
};
const wordCount = (s) => (s.match(/[A-Za-z0-9][A-Za-z0-9'’./-]*/g) || []).length;

export function checkSentence(sentence, mode = "description") {
  const out = []; const words = wordCount(sentence); const limit = LIMITS[mode];
  if (words > limit) out.push({ rule: "length", severity: "warn", message: `${words} words; keep a ${mode === "procedure" ? "step" : "sentence"} to ${limit} or fewer`, suggestion: "Split it into shorter sentences, one idea each." });
  for (const { w, to, re } of WORDS) { const m = sentence.match(re); if (m) out.push({ rule: "word", severity: "info", message: `"${m[0]}": use a simpler word`, suggestion: `${to}` }); }
  if (PASSIVE.test(sentence)) out.push({ rule: "passive", severity: "info", message: `May be passive voice: "${sentence.match(PASSIVE)[0]}"`, suggestion: "Say who does the action: 'The contractor installs the duct'." });
  if (CONTRACTION.test(sentence)) out.push({ rule: "contraction", severity: "info", message: `Contraction "${sentence.match(CONTRACTION)[0]}"`, suggestion: "Write the full words." });
  if (mode === "procedure" && (/;/.test(sentence) || /\b(?:and then|then)\b/i.test(sentence) || /,\s*(?:and\s+)?then\b/i.test(sentence)))
    out.push({ rule: "one-instruction", severity: "warn", message: "More than one instruction in one sentence", suggestion: "Write one instruction per sentence." });
  return { words, findings: out };
}

export function checkText(text, mode = "description", source = null) {
  const paragraphs = String(text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean); const sentences = []; const findings = [];
  paragraphs.forEach((p, pi) => {
    const ss = split(p);
    if (mode === "description" && ss.length > LIMITS.paragraph) findings.push({ rule: "paragraph", severity: "warn", paragraph: pi + 1, message: `${ss.length} sentences in one paragraph; keep it to ${LIMITS.paragraph} or fewer`, suggestion: "Start a new paragraph for a new topic." });
    for (const s of ss) { const r = checkSentence(s, mode); sentences.push({ n: sentences.length + 1, text: s, words: r.words, findings: r.findings }); }
  });
  const flagged = sentences.filter((s) => s.findings.length);
  const score = sentences.length ? Math.round(100 * (sentences.length - flagged.length) / sentences.length) : 100;
  return { source, mode, sentences: sentences.length, flagged: flagged.length, score, paragraph_findings: findings, flagged_sentences: flagged };
}
