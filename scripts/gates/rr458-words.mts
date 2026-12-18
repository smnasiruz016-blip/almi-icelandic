// RR-458b · AlmiIcelandic writing counters and the AI floor (Decisions 1 and 2).
//
//   W1 UNIT   every writing task's target is in words and its counter counts words with the word rule: the practice
//             composer (all 105 bank writing tasks, every exam and level) and the mock runner (every writing task of all 8
//             mocks) show "N words · target/aim for a–b words", never "characters". The real Ríkisborgarapróf sets no
//             word or character limit, only "at least 5 sentences" per writing task (sample test on island.is, read
//             18 Dec 2026): its tasks show that rule beside the practice target
//   W2 RANGE  every target is a true word range: 0 < min < max ≤ 600
//   W3 FLOOR  a real-words minimum before AI feedback, on the server AND on screen, as almi-danish #22: gradableLength +
//             MIN_GRADE_CHARS (20); a row of dashes or dots is never gradable; /api/is/grade refuses it before any AI
//             call; the composer's button and the mock runner use the same isGradable()
//   W4 RULE   a word holds a letter or a digit (Goethe #38): "Ég bý í Reykjavík — það er gott." = 7
//
//   npx tsx scripts/gates/rr458-words.mts             GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr458-words.mts --red=all   each injected fault must turn the gate RED by its own rule
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getItems, stableItemId } from "../../src/lib/is/items";
import { MOCK_FORMS, LISTEN_READ_SECONDS, mockItemsOf, toClientItem } from "../../src/lib/is/mocks";
import { ProductiveComposer } from "../../src/components/is/ProductiveComposer";
import { MockFormRunner } from "../../src/components/is/MockFormRunner";
import * as wordMod from "../../src/lib/is/word-count";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ROOT = join(import.meta.dirname, "..", "..");
const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n"); } catch { return ""; } };
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const SENTENCES = "at least 5 sentences";
const clockMod: Any = await import("../../src/lib/is/mock-clock").catch(() => null);

interface World {
  w: Any;
  files: Map<string, string>;
  composer: (item: Any) => string;
  mockWriting: (slug: string) => string | null;
  bank: Any[];
}

function world(): World {
  const bank = getItems({}).filter((i) => i.skill === "WRITING");
  return {
    w: { ...wordMod },
    files: new Map(["src/app/api/is/grade/route.ts", "src/components/is/ProductiveComposer.tsx", "src/components/is/MockFormRunner.tsx"].map((p) => [p, read(p)])),
    bank,
    composer: (it) =>
      renderToStaticMarkup(createElement(ProductiveComposer, {
        examName: it.exam, skill: it.skill,
        items: [{ id: stableItemId(it), title: it.title, prompt: it.prompt, exam: it.exam, skill: it.skill, taskType: it.taskType, cefr: it.cefr, payload: it.payload }] as never,
      })),
    mockWriting: (slug) => {
      if (!clockMod?.makeReducer) return null;
      const form = MOCK_FORMS.find((f) => f.slug === slug)!;
      const items = mockItemsOf(form).map(toClientItem);
      const steps = form.sections.map((s) => ({ key: s.skill, seconds: s.minutes * 60, itemIds: items.filter((i) => i.skill === s.skill).map((i) => i.id) }));
      const reduce = clockMod.makeReducer(steps);
      let s = reduce(clockMod.initialRun(), { t: "start", now: 1 });
      while (form.sections[s.idx].skill !== "WRITING") s = reduce(s, { t: "end-part", now: 2 });
      return renderToStaticMarkup(createElement(MockFormRunner as Any, { form, items, readSeconds: LISTEN_READ_SECONDS, startState: s }));
    },
  };
}

function check(x: World): [string, string][] {
  const bad: [string, string][] = [];
  const no = (r: string, m: string) => bad.push([r, m]);
  const { w } = x;
  // W1 + W2 · practice composer, every bank writing task
  let seen = 0;
  for (const it of x.bank) {
    const band = (it.payload as Any).charBand as { min: number; max: number } | undefined;
    if (!band) { no("W1", `${it.exam} "${it.title}" has no target`); continue; }
    if (!(band.min > 0 && band.max > band.min && band.max <= 600)) no("W2", `${it.exam} "${it.title}" target ${band.min}–${band.max} is not a word range`);
    const t = text(x.composer(it));
    seen++;
    if (!t.includes(`0 words · target ${band.min}–${band.max} words`)) no("W1", `practice ${it.exam} "${it.title}": the counter reads "${(/\d+ (characters|words)[^·]*·[^·]*/.exec(t) ?? ["(none)"])[0].trim()}", expected "0 words · target ${band.min}–${band.max} words"`);
    if (/\d+ characters/.test(t)) no("W1", `practice ${it.exam} "${it.title}" still counts characters`);
    if (it.exam === "RIKISBORGARAPROF_A2" && !t.includes(SENTENCES)) no("W1", `practice Ríkisborgarapróf "${it.title}" does not show the real test's rule (${SENTENCES})`);
  }
  if (seen !== 105) no("W1", `${seen} bank writing tasks rendered, expected 105`);
  // W1 + W2 · mock runner, every writing task of every mock
  for (const f of MOCK_FORMS) {
    const html = x.mockWriting(f.slug);
    if (html === null) { no("W1", `${f.slug}: the mock's writing part cannot be opened for checking (no clock state machine)`); continue; }
    const t = text(html);
    for (const it of mockItemsOf(f).map(toClientItem).filter((i) => i.skill === "WRITING")) {
      const r = it.wordRange ?? (it.charBand ? [it.charBand.min, it.charBand.max] : null);
      if (!r) { no("W1", `${f.slug} "${it.title}" has no target`); continue; }
      if (!(r[0] > 0 && r[1] > r[0] && r[1] <= 600)) no("W2", `${f.slug} "${it.title}" target ${r[0]}–${r[1]} is not a word range`);
      if (!t.includes(`0 words · aim for ${r[0]}–${r[1]} words`)) no("W1", `mock ${f.slug} "${it.title}": no "0 words · aim for ${r[0]}–${r[1]} words"`);
    }
    if (/\d+ characters/.test(t)) no("W1", `mock ${f.slug}: a writing counter still counts characters`);
    if (f.exam === "RIKISBORGARAPROF_A2" && !t.includes(SENTENCES)) no("W1", `mock ${f.slug} does not show the real test's rule (${SENTENCES})`);
  }
  // W3 · the floor
  if (typeof w.gradableLength !== "function" || typeof w.isGradable !== "function" || w.MIN_GRADE_CHARS !== 20) no("W3", "lib/is/word-count.ts has no gradableLength / isGradable / MIN_GRADE_CHARS = 20");
  else {
    const junk = ["— — — — — — — — — — — — — — — — — — — —", "- . - . - . - . - . - . - . - . - . - . - .", "••••••••••••••••••••••••", "  ...  ---  ***  ___  ===  ~~~  "];
    for (const j of junk) if (w.isGradable(j)) no("W3", `${JSON.stringify(j.slice(0, 24))}… would be sent to the AI`);
    if (!w.isGradable("Ég bý í Reykjavík og vinn í búð.")) no("W3", "a real 7-word answer is refused");
    if (w.gradableLength("Ég — bý") !== 5) no("W3", `gradableLength("Ég — bý") = ${w.gradableLength("Ég — bý")}, expected 5`);
  }
  const route = strip(x.files.get("src/app/api/is/grade/route.ts")!);
  const iFloor = route.search(/if \(gradableLength\(response\) < MIN_GRADE_CHARS\)/);
  const iAi = route.indexOf("messages.create(");
  if (iFloor < 0 || iAi < 0 || iFloor > iAi) no("W3", "/api/is/grade does not refuse an answer under MIN_GRADE_CHARS of real words before the AI call");
  if (/response\.length\s*<\s*20/.test(route)) no("W3", "/api/is/grade still measures raw characters (response.length < 20)");
  const comp = strip(x.files.get("src/components/is/ProductiveComposer.tsx")!);
  if (!/const canGrade = isGradable\(text\);/.test(comp)) no("W3", "the composer's AI button does not use isGradable()");
  if (!/at least \{MIN_GRADE_CHARS\} characters of real words/.test(comp)) no("W3", "the composer does not say on screen why AI feedback is not offered yet");
  const run = strip(x.files.get("src/components/is/MockFormRunner.tsx")!);
  const iG = run.search(/if \(!isGradable\(text\)\) \{ setAi/);
  const iP = run.indexOf("await gradeProductive(");
  if (iG < 0 || iP < 0 || iG > iP) no("W3", "the mock runner does not apply isGradable() before sending an answer to the grader");
  if (/text\.length\s*<\s*20/.test(run)) no("W3", "the mock runner still measures raw characters (text.length < 20)");
  // W4
  if (w.countWords("Ég bý í Reykjavík — það er gott.") !== 7) no("W4", `countWords("Ég bý í Reykjavík — það er gott.") = ${w.countWords("Ég bý í Reykjavík — það er gott.")}, expected 7`);
  return bad;
}

const setFile = (x: World, p: string, fn: (s: string) => string) => { const s = x.files.get(p)!; const o = fn(s); if (o === s) throw new Error(`fault did not change ${p}`); x.files.set(p, o); };
const FAULTS: Record<string, [string, (x: World) => void]> = {
  "composer-chars": ["W1", (x) => { const c = x.composer; x.composer = (it) => c(it).replace(/(\d+) words · target/, "$1 characters · target"); }],
  "mock-chars": ["W1", (x) => { const m = x.mockWriting; x.mockWriting = (s) => m(s)?.replace(/(\d+) words · aim for/, "$1 characters · aim for") ?? null; }],
  "no-sentence-rule": ["W1", (x) => { const c = x.composer; x.composer = (it) => c(it).replaceAll(SENTENCES, ""); }],
  "char-range": ["W2", (x) => { x.bank = x.bank.map((it, i) => (i === 0 ? { ...it, payload: { ...it.payload, charBand: { min: 400, max: 1200 } } } : it)); }],
  "dash-floor": ["W3", (x) => { x.w.isGradable = (t: string) => t.trim().length >= 20; }],
  "route-raw": ["W3", (x) => setFile(x, "src/app/api/is/grade/route.ts", (s) => s.replace("if (gradableLength(response) < MIN_GRADE_CHARS)", "if (response.length < 20)"))],
  "route-after-ai": ["W3", (x) => setFile(x, "src/app/api/is/grade/route.ts", (s) => s.replace("if (gradableLength(response) < MIN_GRADE_CHARS)", "if (false)") + "\nif (gradableLength(response) < MIN_GRADE_CHARS) {}")],
  "composer-raw": ["W3", (x) => setFile(x, "src/components/is/ProductiveComposer.tsx", (s) => s.replace("const canGrade = isGradable(text);", "const canGrade = text.trim().length >= 20;"))],
  "runner-raw": ["W3", (x) => setFile(x, "src/components/is/MockFormRunner.tsx", (s) => s.replace("if (!isGradable(text)) { setAi", "if (text.length < 20) { setAi"))],
  "dash-word": ["W4", (x) => { x.w.countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0); }],
};

const red = process.argv.find((a) => a.startsWith("--red="))?.slice(6);
if (red) {
  const names = red === "all" ? Object.keys(FAULTS) : red.split(",");
  let ok = 0;
  for (const n of names) {
    const [rule, inject] = FAULTS[n];
    const x = world();
    inject(x);
    const hit = check(x).filter(([r]) => r === rule);
    if (hit.length) { ok++; console.log(`RED   --red=${n.padEnd(16)} → ${rule}  ${hit[0][1]}`); } else console.log(`✗ --red=${n} did NOT turn ${rule} red`);
  }
  if (ok !== names.length) process.exit(1);
  console.log(`✓ all ${ok} injected fault(s) turned the gate RED by their own rule`);
} else {
  const x = world();
  console.log(`=== RR-458b words gate — ${x.bank.length} bank writing tasks · ${MOCK_FORMS.length} mocks ===`);
  const bad = check(x);
  if (bad.length) {
    const by = new Map<string, number>();
    for (const [r] of bad) by.set(r, (by.get(r) ?? 0) + 1);
    for (const [r, m] of bad.slice(0, 12)) console.error(`✗ ${r}  ${m}`);
    console.error(`RED — ${bad.length} problem(s): ${[...by].map(([r, k]) => `${r} ×${k}`).join(", ")}`);
    process.exit(1);
  }
  console.log("✓ W1 every writing counter and target in words (105 practice + 16 mock tasks; Ríkisborgarapróf shows its 5-sentence rule) · W2 true word ranges · W3 real-words AI floor on server, composer and mock · W4 word rule");
}
