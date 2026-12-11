// ste_check gate: plain-language rules fire where they should, stay quiet where they should, and the command refuses bad input.
import assert from "assert/strict";
import { checkText, checkSentence, LIMITS } from "../src/docs/ste.js";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";

const rules = (text, mode) => checkSentence(text, mode).findings.map((f) => f.rule);

// quiet on clean text
assert.deepEqual(rules("Close the valve.", "procedure"), []);
assert.deepEqual(rules("The duct passes below the beam at grid C.", "description"), []);
assert.equal(checkText("Close the valve.\nCheck the gauge.", "procedure").score, 100);

// sentence length uses the mode's limit
const twentyOne = Array(21).fill("word").join(" ") + ".";
assert.ok(rules(twentyOne, "procedure").includes("length"), "21 words is too long for a step");
assert.ok(!rules(twentyOne, "description").includes("length"), "21 words is fine for a description");
assert.ok(rules(Array(26).fill("word").join(" ") + ".", "description").includes("length"));
assert.equal(LIMITS.procedure, 20); assert.equal(LIMITS.description, 25);

// simpler words, with the suggestion
const w = checkSentence("The contractor must utilize the drawing prior to fabrication.").findings;
assert.deepEqual(w.map((f) => f.suggestion).sort(), ["before", "use"]);
assert.ok(rules("Approximately 20 bolts are missing.").includes("word"), "word list is case-insensitive");
assert.ok(!rules("The additionally of this word is not a real word.").includes("word"), "whole words only");

// passive voice (heuristic) and contractions
assert.ok(rules("The valve was installed by the contractor.").includes("passive"));
assert.ok(rules("The pressure has been verified.").includes("passive"));
assert.ok(!rules("The contractor installs the valve.").includes("passive"));
assert.ok(rules("Don't open the vent.").includes("contraction"));
assert.ok(!rules("The engineer's drawing shows the vent.").includes("contraction"), "a possessive is not a contraction");

// one instruction per step applies to procedures only
assert.ok(rules("Close the valve; check the gauge.", "procedure").includes("one-instruction"));
assert.ok(rules("Close the valve and then check the gauge.", "procedure").includes("one-instruction"));
assert.ok(!rules("Close the valve; check the gauge.", "description").includes("one-instruction"));
assert.ok(rules("Close the valve, then check the gauge.", "procedure").includes("one-instruction"));
assert.ok(!rules("Then check the gauge.", "procedure").includes("one-instruction"), "a leading Then opens one instruction");
assert.ok(!rules("If the gauge reads zero, then close the valve.", "procedure").includes("one-instruction"), "a conditional step is one instruction");
assert.equal(checkText("Close the valve. Then check the gauge reads zero.", "procedure").score, 100, "the registry example is clean");

// sentence splitting: abbreviations and lines
assert.equal(checkText("Use a fixing, e.g. a bolt, at each end. Check it.").sentences, 2);
assert.equal(checkText("Close the valve.\nCheck the gauge.\nRecord the value.", "procedure").sentences, 3);
assert.equal(checkText("Inspect the beam. Check the fixing.", "procedure").sentences, 2, "a word ending in m is not an abbreviation");
assert.equal(checkText("Cover is 25 mm. Spec needs 40 mm.").sentences, 2, "a unit can end a sentence");
assert.equal(checkText("Fit bolts, washers etc. Check them.").sentences, 2, "etc. before a capital ends a sentence");
assert.equal(checkText("Fit washers etc. at each end. Check them.").sentences, 2);
assert.equal(checkText("See dwg. no. 12 for the detail. Check it.").sentences, 2);
assert.equal(checkText("Tighten the piano. Check it.").sentences, 2, "abbreviations match whole tokens only");

// paragraph length (description only)
const para = Array(7).fill("The wall is dry.").join(" ");
assert.equal(checkText(para, "description").paragraph_findings.length, 1);
assert.equal(checkText(para, "procedure").paragraph_findings.length, 0);

// deterministic
assert.deepEqual(checkText(twentyOne + " It was done."), checkText(twentyOne + " It was done."));

// through the bus: refusals, and scanning real site records
const bus = installCore(new Bus()); await bus.scanReady;
const run = (name, args) => bus.execute({ name, args, actor: "agent:test", apply: true });
const refusal = (r) => (r.ok ? "none" : r.refusals[0].code);
assert.equal(refusal(run("ste_check", {})), "bad_arg", "needs something to check");
assert.equal(refusal(run("ste_check", { text: "x", mode: "paragraph" })), "bad_arg");
assert.equal(refusal(run("ste_check", { text: 42 })), "bad_arg");
assert.equal(refusal(run("ste_check", { texts: ["ok", 3] })), "bad_arg");
assert.equal(refusal(run("ste_check", { text: "x".repeat(20001) })), "bad_arg");
assert.equal(refusal(run("ste_check", { records: true })), "bad_arg", "no site records yet");

assert.ok(run("field_record", { type: "rfi", title: "Slab edge detail at grid C", description: "The contractor must utilize the approved detail prior to casting. It was not shown on the drawings." }).ok);
assert.ok(run("field_record", { type: "ncr", title: "Cover to reinforcement", description: "Cover is 25 mm. Spec needs 40 mm." }).ok);
const rec = run("ste_check", { records: true });
assert.ok(rec.ok); assert.equal(rec.data.texts, 2);
assert.ok(rec.data.flagged >= 2 && rec.data.score < 100);
assert.ok(rec.data.results.every((r) => /RFI|NCR/.test(r.source)), "each result names its record");
assert.ok(rec.data.notice.includes("not the ASD-STE100 standard"));

// a read command changes nothing
assert.equal(run("describe", {}).rev, rec.rev);

console.log("ok ste: rules fire and stay quiet where they should, procedure and description limits differ, records scanned, bad input refused");
