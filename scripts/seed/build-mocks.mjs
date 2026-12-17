// RR-446 · AlmiIcelandic mocks builder: Ríkisborgarapróf-style mock A and B (Hlustun 15, Lestur 10, Ritun 2, Tal 4).
//
// Reads the canonical pack scripts/seed/raw/mocks/almiicelandic_mocks_content.json (a byte-copy of the owner's file) and
// writes src/data/mocks.json: one flat array of the pack's items in the pack's own order. Items are copied VERBATIM:
// this builder never edits a text, option, answer, script, model answer or explanation. It only checks, and fails loud.
//
// Why a separate file: the 420 practice items in src/data/items/*.json stay the practice bank exactly as they are
// (RR-446 goal 2). The mocks are fixed forms; the practice pages never list these items.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const SRC = join(__dirname, "raw", "mocks", "almiicelandic_mocks_content.json");
const OUT = join(ROOT, "src", "data", "mocks.json");
const BANK_DIR = join(ROOT, "src", "data", "items");

const EXAM = "RIKISBORGARAPROF_A2";
/** Per form: questions (READING, LISTENING) or tasks (WRITING, SPEAKING). */
const PER_FORM = { READING: 10, LISTENING: 15, WRITING: 2, SPEAKING: 4 };
const PART = { READING: "Lestur", LISTENING: "Hlustun", WRITING: "Ritun", SPEAKING: "Tal" };
const TASK = { READING: "MCQ_SINGLE", LISTENING: "MCQ_SINGLE", WRITING: "WRITING_PROMPT", SPEAKING: "SPEAKING_PROMPT" };
const OPTIONS = 3;
const FORMS = ["A", "B"];

const pack = JSON.parse(readFileSync(SRC, "utf8"));
const errors = [];
const fail = (m) => errors.push(m);

const seen = new Set();
for (const f of readdirSync(BANK_DIR).filter((f) => f.endsWith(".json")))
  for (const it of JSON.parse(readFileSync(join(BANK_DIR, f), "utf8"))) seen.add(it.title);
const practiceTitles = seen.size;

const items = pack.items?.[EXAM];
const sum = pack.summary?.[EXAM];
if (!Array.isArray(items)) fail(`${EXAM}: no items`);
const counts = {};
const perForm = {};
const positions = { a: 0, b: 0, c: 0 };
for (const it of items ?? []) {
  const where = `"${it.title}"`;
  if (it.exam !== EXAM) fail(`${where}: exam ${it.exam}`);
  if (!(it.skill in PER_FORM)) fail(`${where}: skill ${it.skill}`);
  if (it.taskType !== TASK[it.skill]) fail(`${where}: taskType ${it.taskType}`);
  if (it.part !== PART[it.skill]) fail(`${where}: part ${it.part}`);
  if (!FORMS.includes(it.mockForm)) fail(`${where}: mockForm ${it.mockForm}`);
  if (seen.has(it.title)) fail(`${where}: duplicate title (with the practice bank or within the pack)`);
  seen.add(it.title);
  const p = it.payload ?? {};
  const k = `${it.mockForm}:${it.skill}`;
  if (it.skill === "READING" || it.skill === "LISTENING") {
    const qs = p.questions ?? [];
    if (!qs.length) fail(`${where}: no questions`);
    for (const q of qs) {
      counts[it.skill] = (counts[it.skill] ?? 0) + 1;
      perForm[k] = (perForm[k] ?? 0) + 1;
      if (!q.id || !q.stem) fail(`${where} ${q.id}: missing id/stem`);
      if (!Array.isArray(q.options) || q.options.length !== OPTIONS) fail(`${where} ${q.id}: ${q.options?.length} options, expected ${OPTIONS}`);
      else if (!q.options.some((o) => o.id === q.answer)) fail(`${where} ${q.id}: answer "${q.answer}" is not an option`);
      if (q.answer in positions) positions[q.answer]++;
      if (!q.explanation) fail(`${where} ${q.id}: no explanation`);
    }
    if (it.skill === "READING" && !(p.passages ?? []).every((x) => x.title && x.body)) fail(`${where}: a passage without title/body`);
    if (it.skill === "READING" && !(p.passages ?? []).length) fail(`${where}: no passage`);
    if (it.skill === "LISTENING") {
      if (!p.audioScript) fail(`${where}: no audio script`);
      if (p.playCount !== 1) fail(`${where}: playCount ${p.playCount}, expected 1`);
      const roles = new Set((p.speakers ?? []).map((s) => s.role));
      for (const line of String(p.audioScript ?? "").split("\n").filter(Boolean)) {
        const role = line.match(/^([^:]{1,20}):\s/)?.[1];
        if (!role || !roles.has(role)) fail(`${where}: script line without a listed speaker label: "${line.slice(0, 40)}"`);
      }
    }
  } else {
    counts[it.skill] = (counts[it.skill] ?? 0) + 1;
    perForm[k] = (perForm[k] ?? 0) + 1;
    if (!p.task) fail(`${where}: no task`);
    if (!p.modelAnswer?.text) fail(`${where}: no model answer`);
    if (!(p.modelAnswer?.markingPoints ?? []).length) fail(`${where}: no marking points`);
    if (it.skill === "WRITING" && !(Array.isArray(p.wordRange) && p.wordRange.length === 2)) fail(`${where}: no word range`);
    if (it.skill === "SPEAKING" && !(p.speakSeconds > 0 && p.prepSeconds >= 0)) fail(`${where}: speaking without prep/speak seconds`);
  }
}
for (const s of Object.keys(PER_FORM)) if ((counts[s] ?? 0) !== sum?.counts?.[s]) fail(`${s}: ${counts[s] ?? 0}, summary says ${sum?.counts?.[s]}`);
for (const f of FORMS) for (const [s, want] of Object.entries(PER_FORM)) if (perForm[`${f}:${s}`] !== want) fail(`form ${f} ${s}: ${perForm[`${f}:${s}`]}, expected ${want}`);
const pictures = (items ?? []).filter((i) => i.payload?.kind === "mynd").map((i) => `${i.mockForm}:${i.title}`);
for (const f of FORMS) if (pictures.filter((p) => p.startsWith(`${f}:`)).length !== 1) fail(`form ${f}: ${pictures.filter((p) => p.startsWith(`${f}:`)).length} picture tasks, expected 1`);
const pos = Object.values(positions);
if (Math.max(...pos) - Math.min(...pos) > 2) fail(`answer positions unbalanced: ${JSON.stringify(positions)}`);
console.log(`${EXAM}: ${items?.length ?? 0} items · ${Object.keys(PER_FORM).map((s) => `${s} ${counts[s] ?? 0}`).join(" · ")} · positions ${JSON.stringify(positions)} · pictures ${pictures.join(", ")}`);

if (errors.length) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error(`\n✗ ${errors.length} problem(s); src/data/mocks.json NOT written`);
  process.exit(1);
}
writeFileSync(OUT, JSON.stringify(items, null, 2) + "\n");
const back = JSON.parse(readFileSync(OUT, "utf8"));
const verbatim = JSON.stringify(back) === JSON.stringify(Object.values(pack.items).flat());
console.log(`✓ ${items.length} items written to src/data/mocks.json (verbatim: ${verbatim}; ${practiceTitles} practice titles, none reused)`);
if (!verbatim) process.exit(1);
