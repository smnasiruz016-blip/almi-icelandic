// RR-446 · AlmiIcelandic mocks gate. Reads what production consumes: src/data/mocks.json (through PACK_ITEMS), the
// practice bundles, public/audio/is/practice, public/mock/is, the mock page modules, lib/is/mocks.ts, lib/is/play-once.ts.
//
//   npx tsx scripts/gates/rr446-mock.mts             GREEN on the real sources, or exit 1
//   npx tsx scripts/gates/rr446-mock.mts --red=all   inject each fault in memory; exit 0 only if EVERY fault is caught
//                                                    by ITS OWN rule
//
//  D1 COUNTS    Ríkisborgarapróf A and B: Hlustun 15 questions, Lestur 10, Ritun 2 tasks, Tal 4, in that order (the real
//               test's); each HÍ/CEFR mock has 6 reading, 6 listening, 2 writing and 2 speaking tasks
//  D2 OPTIONS   every pack question has 3 options and its answer is one of them; answer positions balanced (max−min ≤ 2)
//  D3 MODEL     every pack Ritun/Tal task has a model answer, shown in the review after Finish; each form has ONE picture
//               task with an original illustration (a file in public/mock/is, no embedded or linked image) and the task's
//               words as alt text
//  D4 AUDIO     EVERY listening item (the 105 practice items and the 6 mock scripts) has a non-empty
//               public/audio/is/practice/<id>.mp3, and the pages point at it
//  D5 ONCE      a clip plays once, after the reading time (the state machine driven through every event); the live view
//               uses PlayOnceFragment and no <audio>; the player has no controls, loop or seek and asks mayPlay(); no
//               transcript in the live view, transcripts in the review
//  D6 WORDING   the Ríkisborgarapróf page says "practice test in the style of" and states the practice line; "official" is
//               used only in "never an official …" style disclaimers
//  D7 UNIQUE    no two items share exam + skill + title (bank and pack), no pack title is a practice title, no id collision
//  D8 NO TTS    no module reachable from the mock pages uses the browser speech API, TtsAudio, or a TTS/AI SDK; no
//               "nl-NL" and no speechSynthesis anywhere in src
//  D9 NO LEAK   what a mock page sends holds no answer, explanation, transcript, script or model answer
//  D10 ACCESS   the mock page and its marking route check hasPaidAccess; practice /api/is/submit refuses pack items
//  D11 TIMES    Hlustun 20, Lestur 25, Ritun 30, Tal 10 (practice timing); every HÍ/CEFR part has its own minutes
//  D12 CLOCK    the runner shows a countdown (role="timer"), ends a part when it reaches 0, and the last part's end
//               submits the mock; the mock route is posted once, with the whole form (RR-458: through the pure clock in
//               lib/is/mock-clock.ts, whose behaviour gate rr458-mock-clock drives step by step)
//  D13 RESULT   raw results per part ("x of N"); "on track for a pass" / "not yet" only against the stated practice line,
//               never a grade and never "you passed"
//  D14 AI       writing/speaking answers go to the existing AI grader (gradeProductive → /api/is/grade), which loads a
//               pack task by id on the server (getMockProductiveById); no self-rating
//  D15 SAVE     every attempt write (practice submit, AI grade, mock submit) logs a clear server error when it fails
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LISTEN_READ_SECONDS, MOCK_FORMS, MOCK_SEEDS, PACK_ITEMS, PRACTICE_LINE, gradeMockObjective, mockItemsOf, toClientItem,
  type MockFormMeta, type MockItem, type PackItem,
} from "../../src/lib/is/mocks";
import { nextPlayState, type PlayEvent, type PlayState } from "../../src/lib/is/play-once";
import { getItems, stableItemId, type IcelandicItemSeed } from "../../src/lib/is/items";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGE_ENTRIES = ["src/app/mock/page.tsx", "src/app/mock/[form]/page.tsx"];
const RUNNER = "src/components/is/MockFormRunner.tsx";
const PLAYER = "src/components/is/PlayOnceFragment.tsx";
const FORM_PAGE = "src/app/mock/[form]/page.tsx";
const LIVE_IMPORT = /^(@anthropic-ai\/sdk|openai|@ai-sdk\/|ai$|edge-tts|microsoft-cognitiveservices-speech-sdk|@google-cloud\/text-to-speech|elevenlabs)/;
const SPEECH_API = /\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/;
const CIT = "LISTENING 15q/READING 10q/WRITING 2/SPEAKING 4";
const FOUR = "READING 6/LISTENING 6/WRITING 2/SPEAKING 2";
const SECTIONS: Record<string, string> = {
  "rikisborgaraprof-a": CIT, "rikisborgaraprof-b": CIT,
  "university-entrance-timed": FOUR, "cefr-a1-timed": FOUR, "cefr-a2-timed": FOUR, "cefr-b1-timed": FOUR, "cefr-b2-timed": FOUR, "cefr-c1-timed": FOUR,
};
const MINUTES: Record<string, string> = {
  "rikisborgaraprof-a": "20/25/30/10", "rikisborgaraprof-b": "20/25/30/10",
  "university-entrance-timed": "30/20/45/12", "cefr-a1-timed": "15/12/20/8", "cefr-a2-timed": "20/15/30/10",
  "cefr-b1-timed": "25/20/40/10", "cefr-b2-timed": "30/20/45/12", "cefr-c1-timed": "35/25/50/15",
};
const findIdCollisions = (items: IcelandicItemSeed[]) => {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const it of items) { const id = stableItemId(it); const p = seen.get(id); if (p) out.push(`"${p}" and "${it.title}" both hash to ${id}`); else seen.set(id, it.title); }
  return out;
};
const SRC_FILES = (() => {
  const out: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p); } };
  walk(join(ROOT, "src"));
  return out;
})();
const practiceTitles = new Set(getItems({}).map((i) => i.title));

function pageSources(): Map<string, string> {
  const out = new Map<string, string>();
  const queue = PAGE_ENTRIES.map((p) => join(ROOT, p));
  while (queue.length) {
    const file = queue.shift()!;
    if (out.has(file)) continue;
    const src = readFileSync(file, "utf8");
    out.set(file, src);
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const spec = m[1] ?? m[2];
      let base: string | null = null;
      if (spec.startsWith("@/")) base = join(ROOT, "src", spec.slice(2));
      else if (spec.startsWith(".")) base = resolve(dirname(file), spec);
      if (!base) { out.set(`${file}::${spec}`, `__PACKAGE__ ${spec}`); continue; }
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
        if (existsSync(cand) && statSync(cand).isFile() && /\.(ts|tsx)$/.test(cand)) { queue.push(cand); break; }
      }
    }
  }
  return out;
}

type World = {
  pack: PackItem[];
  bank: IcelandicItemSeed[];
  forms: MockFormMeta[];
  items: Map<string, MockItem[]>;
  missingAudio: Set<string>;
  sources: Map<string, string>;
  next: (s: PlayState, e: PlayEvent) => PlayState;
  readSeconds: number;
  project: (it: MockItem) => unknown;
  files: Map<string, string>;
  ids: () => string[];
  src: Map<string, string>;
  svg: Map<string, string>;
};

const EVENTS: PlayEvent[] = ["press", "readDone", "started", "ended", "failed"];
function reach(next: World["next"], from: PlayState): Set<PlayState> {
  const seen = new Set<PlayState>([from]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of EVENTS) { const t = next(cur, e); if (!seen.has(t)) { seen.add(t); queue.push(t); } }
  }
  return seen;
}
const norm = (p: string) => p.replace(/\\/g, "/");
const fileOf = (w: World, tail: string) => [...w.sources.entries()].find(([p]) => norm(p).endsWith(tail));
const between = (src: string, a: string, b: string) => { const i = src.indexOf(a); if (i < 0) return ""; const j = src.indexOf(b, i + 1); return src.slice(i, j < 0 ? undefined : j); };
const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const flat = (s: string) => s.replace(/\{"\s*"\}/g, " ").replace(/\s+/g, " ");
const clipPath = (id: string) => join(ROOT, "public", "audio", "is", "practice", `${id}.mp3`);

function check(w: World): string[] {
  const f: string[] = [];
  const all = [...w.items.values()].flat();
  // D1
  for (const form of w.forms) {
    const its = w.items.get(form.slug) ?? [];
    const got = form.sections.map((s) => {
      const xs = its.filter((i) => i.skill === s.skill);
      return form.form && (s.skill === "READING" || s.skill === "LISTENING") ? `${s.skill} ${xs.reduce((k, i) => k + (i.questions?.length ?? 0), 0)}q` : `${s.skill} ${xs.length}`;
    }).join("/");
    if (got !== SECTIONS[form.slug]) f.push(`D1 COUNTS    ${form.slug}: ${got}, expected ${SECTIONS[form.slug]}`);
    if (form.form && its.some((i) => i.source !== "pack" || (i as MockItem).title.indexOf(`-M${form.form}-`) < 0)) f.push(`D1 COUNTS    ${form.slug} holds an item from another form or the bank`);
  }
  // D2
  const pos: Record<string, number> = {};
  for (const it of all) for (const q of it.questions ?? []) {
    if (it.source === "pack") { if (q.options.length !== 3) f.push(`D2 OPTIONS   ${it.title} ${q.id} has ${q.options.length} options, expected 3`); pos[q.answer] = (pos[q.answer] ?? 0) + 1; }
    if (it.source === "bank" && q.options.length < 2) f.push(`D2 OPTIONS   ${it.title} has ${q.options.length} options`);
    if (!q.options.some((o) => o.id === q.answer)) f.push(`D2 OPTIONS   ${it.title} ${q.id} answer "${q.answer}" is not an option`);
  }
  const pv = Object.values(pos);
  if (pv.length && Math.max(...pv) - Math.min(...pv) > 2) f.push(`D2 OPTIONS   answer positions unbalanced ${JSON.stringify(pos)}`);
  // D3
  const runner = fileOf(w, RUNNER)?.[1] ?? "";
  const review = between(runner, "function Review", "function OnTrack");
  for (const form of w.forms.filter((x) => x.form)) {
    const its = w.items.get(form.slug) ?? [];
    for (const it of its.filter((i) => i.skill === "WRITING" || i.skill === "SPEAKING")) if (!it.modelAnswer?.text) f.push(`D3 MODEL     ${it.title} has no model answer`);
    const rev = gradeMockObjective(form, {}).reveal;
    for (const it of its.filter((i) => i.modelAnswer)) if (!rev.find((r) => r.itemId === it.id)?.modelAnswer) f.push(`D3 MODEL     ${it.title}: the review does not receive its model answer`);
    const pics = its.filter((i) => i.picture);
    if (pics.length !== 1) f.push(`D3 MODEL     ${form.slug} has ${pics.length} picture tasks with an illustration, expected 1`);
    for (const p of pics) {
      const file = p.picture!.src.replace(/^\//, "");
      const svg = w.svg.get(file);
      if (!svg) f.push(`D3 MODEL     ${p.title}: no illustration at public/${file}`);
      else if (/<image\b|xlink:href|href\s*=\s*["']https?:/i.test(svg)) f.push(`D3 MODEL     ${p.title}: the illustration embeds or links an image`);
      if (p.picture!.alt !== p.prompt) f.push(`D3 MODEL     ${p.title}: the alt text is not the task's words`);
    }
  }
  if (!/r\?\.modelAnswer/.test(review)) f.push("D3 MODEL     the review does not show the model answer");
  // D4
  const listening = [
    ...w.bank.filter((i) => i.skill === "LISTENING").map((i) => ({ id: stableItemId(i), title: i.title })),
    ...all.filter((i) => i.skill === "LISTENING" && i.source === "pack").map((i) => ({ id: i.id, title: i.title })),
  ];
  for (const it of listening) {
    const p = clipPath(it.id);
    if (w.missingAudio.has(it.id) || !existsSync(p) || statSync(p).size === 0) f.push(`D4 AUDIO     ${it.title} has no clip at public/audio/is/practice/${it.id}.mp3`);
  }
  if (listening.length !== 111) f.push(`D4 AUDIO     ${listening.length} listening items, expected 111 (105 practice + 6 mock)`);
  for (const it of all.filter((i) => i.skill === "LISTENING")) {
    const url = (w.project(it) as { audioUrl?: string }).audioUrl;
    if (url !== `/audio/is/practice/${it.id}.mp3`) f.push(`D4 AUDIO     ${it.title}: the page points at ${url}`);
  }
  // D5 (a) the state machine
  const canStartAudio = (s: PlayState) => w.next(s, "readDone") === "starting" && s !== "starting";
  for (const st of ["playing", "played"] as PlayState[])
    for (const r of reach(w.next, st)) if (r === "ready" || r === "reading" || r === "starting" || canStartAudio(r)) f.push(`D5 ONCE      after "${st}" the clip can reach "${r}" and play again (a replay)`);
  for (const e of EVENTS) if (e !== "readDone" && w.next("ready", e) === "starting") f.push(`D5 ONCE      "${e}" starts the audio with no reading time`);
  const path: PlayState[] = ["ready"];
  for (const e of ["press", "readDone", "started", "ended"] as PlayEvent[]) path.push(w.next(path[path.length - 1], e));
  if (path.join(">") !== "ready>reading>starting>playing>played") f.push(`D5 ONCE      a clip runs ${path.join(">")}, expected ready>reading>starting>playing>played`);
  if (w.readSeconds < 10 || w.readSeconds > 40) f.push(`D5 ONCE      reading time is ${w.readSeconds} s, expected 10–40`);
  // D5 (b) the sources
  const live = between(runner, "export function MockFormRunner", "function countOf") + between(runner, "function ProductiveTask", "function Review");
  if (!runner) f.push("D5 ONCE      MockFormRunner.tsx is not reachable from the mock page");
  if (/<audio\b/.test(live)) f.push("D5 ONCE      the live mock view renders an <audio> element (it can be replayed)");
  if (!/<PlayOnceFragment\b/.test(live)) f.push("D5 ONCE      the live mock view does not use PlayOnceFragment");
  if (/\.transcript\b|\btranscript\s*=|<TtsAudio|<PracticeAudio|modelAnswer/.test(code(live))) f.push("D5 ONCE      the live mock view refers to a transcript or model answer");
  if (!/r\?\.transcript/.test(review)) f.push("D5 ONCE      the review no longer shows transcripts");
  const player = code(fileOf(w, PLAYER)?.[1] ?? "");
  if (!player) f.push("D5 ONCE      PlayOnceFragment.tsx is not reachable from the mock page");
  if (/<audio\b|\bcontrols\b|\bloop\b|currentTime\s*=(?!=)|playbackRate/.test(player)) f.push("D5 ONCE      PlayOnceFragment has a control, loop, seek or speed change");
  if (!/mayPlay\(/.test(player)) f.push("D5 ONCE      PlayOnceFragment does not ask mayPlay() before playing");
  // D6
  const page = flat(fileOf(w, FORM_PAGE)?.[1] ?? "");
  if (!page.includes("A practice test in the style of the Icelandic test for citizenship")) f.push("D6 WORDING   the Ríkisborgarapróf page does not say \"practice test in the style of\"");
  if (!/\{PRACTICE_LINE\.text\}/.test(page)) f.push("D6 WORDING   the Ríkisborgarapróf page does not state the practice line");
  if (!/no grade, only pass or not pass/.test(PRACTICE_LINE.text)) f.push("D6 WORDING   the practice line does not say the real test gives only pass or not pass");
  const OK_OFFICIAL = /never (an |a )?official[^."`]*|not (an |a )?(real result|official[^."`]*)|not official[^."`]*|never an official[^."`]*|not the official test/gi;
  for (const [file, src] of w.sources) if (!src.startsWith("__PACKAGE__ ") && /\bofficial\b/i.test(code(src).replace(OK_OFFICIAL, ""))) f.push(`D6 WORDING   ${file.replace(ROOT, ".")} uses "official" for something other than a disclaimer`);
  for (const form of w.forms) if (/\bofficial\b/i.test(form.name + " " + form.kind)) f.push(`D6 WORDING   ${form.slug} is named official`);
  // D7
  const keys = new Set<string>();
  for (const it of [...w.bank, ...w.pack]) {
    const k = `${it.exam}|${it.skill}|${it.title}`;
    if (keys.has(k)) f.push(`D7 UNIQUE    duplicate exam+skill+title ${k}`);
    keys.add(k);
  }
  for (const it of w.pack) if (practiceTitles.has(it.title)) f.push(`D7 UNIQUE    pack title ${it.title} is also a practice title`);
  for (const c of w.ids()) f.push(`D7 UNIQUE    ${c}`);
  // D8
  for (const [file, src] of w.sources) {
    if (src.startsWith("__PACKAGE__ ")) {
      const spec = src.slice(12);
      if (LIVE_IMPORT.test(spec)) f.push(`D8 NO TTS    ${file.split("::")[0].replace(ROOT, ".")} imports ${spec}`);
      continue;
    }
    if (SPEECH_API.test(src)) f.push(`D8 NO TTS    ${file.replace(ROOT, ".")} uses the browser speech API`);
    if (/TtsAudio/.test(code(src))) f.push(`D8 NO TTS    ${file.replace(ROOT, ".")} uses the TtsAudio player`);
  }
  for (const [file, src] of w.src) {
    if (/["'`]nl-NL["'`]/.test(src)) f.push(`D8 NO TTS    ${file.replace(ROOT, ".")} still names the Dutch voice nl-NL`);
    if (SPEECH_API.test(code(src))) f.push(`D8 NO TTS    ${file.replace(ROOT, ".")} uses the browser speech API`);
  }
  // D9
  for (const it of all) {
    const sent = JSON.stringify(w.project(it));
    for (const key of ['"answer"', '"explanation"', '"transcript"', '"audioScript"', '"modelAnswer"', '"markingPoints"'])
      if (sent.includes(key)) f.push(`D9 NO LEAK   ${it.title}: the mock page would send ${key}`);
  }
  // D10
  // RR-458: the page asks mockAccess(user) (lib/is/mock-access.ts, which is hasPaidAccess) and runs the mock only when "open"
  const pageCode = code(fileOf(w, FORM_PAGE)?.[1] ?? "");
  const accessCode = code(fileOf(w, "src/lib/is/mock-access.ts")?.[1] ?? "");
  if (!/mockAccess\(user\)/.test(pageCode) || !/access === "open" \? \(\s*<MockFormRunner/.test(pageCode) || !/return hasPaidAccess\(user\) \? "open" : "subscription-needed"/.test(accessCode))
    f.push("D10 ACCESS   the mock page does not check hasPaidAccess");
  const route = w.files.get("src/app/api/is/mock/submit/route.ts") ?? "";
  if (!/hasPaidAccess\(user\)/.test(route)) f.push("D10 ACCESS   /api/is/mock/submit does not check hasPaidAccess");
  const ga = w.files.get("src/lib/is/grade-attempt.ts") ?? "";
  if (!/if \(isMockItemId\(itemId\)\) return \{ ok: false/.test(ga)) f.push("D10 ACCESS   practice /api/is/submit does not refuse mock items");
  // D11
  for (const form of w.forms) {
    const got = form.sections.map((s) => s.minutes).join("/");
    if (got !== MINUTES[form.slug]) f.push(`D11 TIMES    ${form.slug} minutes ${got}, expected ${MINUTES[form.slug]}`);
  }
  const rc = code(runner);
  if (!/seconds:\s*s\.minutes\s*\*\s*60\b/.test(rc)) f.push("D11 TIMES    a part's clock is not its minutes");
  // D12
  if (!/role="timer"/.test(rc)) f.push("D12 CLOCK    the runner shows no countdown (role=\"timer\")");
  // RR-458: the clock is the pure machine in lib/is/mock-clock.ts (driven step by step by gate rr458-mock-clock); here the
  // runner must use it, move on after "Time is up", and mark the mock when the last part closes
  const clk = code(fileOf(w, "src/lib/is/mock-clock.ts")?.[1] ?? "");
  if (!/useReducer\(reducer,/.test(rc) || !/makeReducer\(steps\)/.test(rc) || !/a\.now >= s\.endsAt \? \{ \.\.\.s, now: a\.now, phase: "timeup" \}/.test(clk) || !/phase !== "timeup"[^\n]*\n[^\n]*dispatch\(\{ t: "end-part"/.test(rc))
    f.push("D12 CLOCK    the part does not end on its own when the clock reaches 0");
  if (!/s\.idx >= last\s*\?\s*\{ \.\.\.s, phase: "marking"/.test(clk) || !/phase === "marking" && !startState\) void finish\(\)/.test(rc)) f.push("D12 CLOCK    ending the last part does not submit the mock");
  if ((rc.match(/fetch\("\/api\/is\/mock\/submit"/g) ?? []).length !== 1 || !/form:\s*form\.slug,\s*answers:\s*stRef\.current\.answers/.test(rc)) f.push("D12 CLOCK    the mock is not posted once with the whole form");
  // D13
  if (!/\{right\} of \{ms\.length\}/.test(review)) f.push("D13 RESULT   the review does not show \"x of N\" per part");
  if (!/form\.practiceLine && ms\.length \? <OnTrack yes=\{right >= Math\.ceil\(ms\.length \* PRACTICE_LINE\.objectiveShare\)\}/.test(review)) f.push("D13 RESULT   an objective part is not worded against the practice line");
  const onTrack = between(runner, "function OnTrack", "function AiLine");
  if (!/"on track for a pass" : "not yet"/.test(onTrack)) f.push("D13 RESULT   the part wording is not \"on track for a pass\" / \"not yet\"");
  const verdict = /\b(you (have )?passed|you (have )?failed|stóðst|féllst|pass(ed)? the (mock|test)|would (have )?pass(ed)?|grade:)\b/i;
  for (const [file, src] of w.sources) if (!src.startsWith("__PACKAGE__ ") && verdict.test(code(src))) f.push(`D13 RESULT   ${file.replace(ROOT, ".")} gives a pass/fail verdict or a grade`);
  // D14
  if (!/gradeProductive\(/.test(rc)) f.push("D14 AI       writing/speaking answers are not sent to the AI grader");
  if (/self-rat|selfScore|RATINGS\b/i.test(rc)) f.push("D14 AI       the mock still asks for a self-rating");
  const shared = w.files.get("src/components/is/shared.ts") ?? "";
  if (!/fetch\("\/api\/is\/grade"/.test(shared)) f.push("D14 AI       gradeProductive does not call the existing /api/is/grade route");
  const gr = w.files.get("src/app/api/is/grade/route.ts") ?? "";
  if (!/getItemById\(itemId\) \?\? getMockProductiveById\(itemId\)/.test(gr)) f.push("D14 AI       /api/is/grade cannot find a mock Ritun/Tal task");
  // D15
  for (const p of ["src/lib/is/grade-attempt.ts", "src/app/api/is/grade/route.ts", "src/app/api/is/mock/submit/route.ts"]) {
    const t = w.files.get(p) ?? "";
    if (!/prisma\.icelandicAttempt\.create(Many)?\(/.test(t)) f.push(`D15 SAVE     ${p} does not save the attempt`);
    if (!/catch \(e\) \{\s*console\.error\(/.test(t)) f.push(`D15 SAVE     ${p} swallows a failed attempt write without a clear server error`);
  }
  return f;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const SVG_DIR = join(ROOT, "public", "mock", "is");
const world = (): World => ({
  pack: clone(PACK_ITEMS),
  bank: clone(getItems({})),
  forms: clone(MOCK_FORMS),
  items: new Map(MOCK_FORMS.map((f) => [f.slug, clone(mockItemsOf(f))])),
  missingAudio: new Set(),
  sources: pageSources(),
  next: nextPlayState,
  readSeconds: LISTEN_READ_SECONDS,
  project: toClientItem,
  files: new Map(
    ["src/app/api/is/mock/submit/route.ts", "src/lib/is/grade-attempt.ts", "src/components/is/shared.ts", "src/app/api/is/grade/route.ts"].map((p) => [p, readFileSync(join(ROOT, p), "utf8")] as [string, string]),
  ),
  ids: () => findIdCollisions([...getItems({}), ...MOCK_SEEDS]),
  src: new Map(SRC_FILES.map((p) => [p, readFileSync(p, "utf8")])),
  svg: new Map(existsSync(SVG_DIR) ? readdirSync(SVG_DIR).filter((n) => n.endsWith(".svg")).map((n) => [`mock/is/${n}`, readFileSync(join(SVG_DIR, n), "utf8")]) : []),
});
const patch = (w: World, tail: string, fn: (s: string) => string) => {
  const hit = fileOf(w, tail);
  if (!hit) throw new Error(`${tail} is not among the page sources`);
  const out = fn(hit[1]);
  if (out === hit[1]) throw new Error(`the fault did not change ${tail}`);
  w.sources.set(hit[0], out);
};
const formItems = (w: World, slug: string) => w.items.get(slug)!;
const firstOf = (w: World, skill: string, source?: string) => [...w.items.values()].flat().find((i) => i.skill === skill && (!source || i.source === source))!;
const setFile = (w: World, p: string, fn: (s: string) => string) => {
  const s = w.files.get(p) ?? "";
  const out = fn(s);
  if (out === s) throw new Error(`the fault did not change ${p}`);
  w.files.set(p, out);
};

const FAULTS: Record<string, [string, (w: World) => void]> = {
  count: ["D1", (w) => { formItems(w, "rikisborgaraprof-a").find((i) => i.skill === "LISTENING")!.questions!.pop(); }],
  order: ["D1", (w) => { const s = w.forms.find((f) => f.slug === "rikisborgaraprof-b")!.sections; [s[0], s[1]] = [s[1], s[0]]; }],
  "other-form": ["D1", (w) => { const a = formItems(w, "rikisborgaraprof-a"); const b = formItems(w, "rikisborgaraprof-b"); a[a.length - 1] = clone(b[b.length - 1]); }],
  "lang-count": ["D1", (w) => { const xs = formItems(w, "cefr-c1-timed"); xs.splice(xs.findIndex((i) => i.skill === "LISTENING"), 1); }],
  options: ["D2", (w) => { firstOf(w, "READING", "pack").questions![0].options.push({ id: "d", text: "x" }); }],
  answer: ["D2", (w) => { firstOf(w, "LISTENING", "pack").questions![1].answer = "z"; }],
  positions: ["D2", (w) => { for (const it of formItems(w, "rikisborgaraprof-a")) for (const q of it.questions ?? []) q.answer = "a"; }],
  "no-model": ["D3", (w) => { delete formItems(w, "rikisborgaraprof-b").find((i) => i.skill === "SPEAKING")!.modelAnswer; }],
  "no-picture": ["D3", (w) => { delete formItems(w, "rikisborgaraprof-a").find((i) => i.picture)!.picture; }],
  "web-image": ["D3", (w) => { const k = [...w.svg.keys()][0]; w.svg.set(k, w.svg.get(k)!.replace("</svg>", '<image href="https://example.com/x.jpg"/></svg>')); }],
  "no-model-review": ["D3", (w) => patch(w, RUNNER, (s) => s.replace("{r?.modelAnswer ? (", "{false ? ("))],
  audio: ["D4", (w) => { w.missingAudio.add(firstOf(w, "LISTENING", "pack").id); }],
  "audio-bank": ["D4", (w) => { w.missingAudio.add(stableItemId(w.bank.find((i) => i.skill === "LISTENING" && i.exam === "CEFR_C1" && i.taskType === "CLOZE")!)); }],
  "audio-url": ["D4", (w) => { w.project = (it) => ({ ...toClientItem(it), audioUrl: it.skill === "LISTENING" ? "/x.mp3" : undefined }); }],
  replay: ["D5", (w) => { w.next = (s, e) => (e === "press" && s === "played" ? "reading" : nextPlayState(s, e)); }],
  "no-reading": ["D5", (w) => { w.next = (s, e) => (e === "press" && s === "ready" ? "starting" : nextPlayState(s, e)); }],
  controls: ["D5", (w) => patch(w, RUNNER, (s) => s.replace("<PlayOnceFragment", "<audio controls src={it.audioUrl} /><PlayOnceFragment"))],
  "live-transcript": ["D5", (w) => patch(w, RUNNER, (s) => s.replace("{it.passage ? <p", "{(it as any).transcript}{it.passage ? <p"))],
  seek: ["D5", (w) => patch(w, PLAYER, (s) => s.replace("a.play()", "a.currentTime = 0; a.play()"))],
  "style-wording": ["D6", (w) => patch(w, FORM_PAGE, (s) => s.replace("A practice test in the style of the Icelandic test for citizenship", "The Icelandic test for citizenship"))],
  "no-practice-line": ["D6", (w) => patch(w, FORM_PAGE, (s) => s.replace("{PRACTICE_LINE.text} Original", "Original"))],
  official: ["D6", (w) => patch(w, FORM_PAGE, (s) => s.replace("<h1 className", "<p>The official Ríkisborgarapróf</p><h1 className"))],
  duplicate: ["D7", (w) => { w.pack.push(clone(w.pack[0])); }],
  "practice-title": ["D7", (w) => { w.pack[0].title = [...practiceTitles][0]; }],
  "id-collision": ["D7", (w) => { w.ids = () => ["\"x\" and \"y\" both hash to 0 (injected)"]; }],
  tts: ["D8", (w) => patch(w, RUNNER, (s) => s + "\nwindow.speechSynthesis.speak(u);")],
  "tts-player": ["D8", (w) => patch(w, RUNNER, (s) => s.replace('import { PlayOnceFragment } from "./PlayOnceFragment";', 'import { PlayOnceFragment } from "./PlayOnceFragment";\nimport { TtsAudio } from "./TtsAudio";'))],
  "dutch-voice": ["D8", (w) => { w.src.set(join(ROOT, "src", "components", "is", "shared.ts"), 'export function ttsLang() { return "nl-NL"; }'); }],
  leak: ["D9", (w) => { w.project = (it) => ({ ...toClientItem(it), questions: it.questions }); }],
  "leak-transcript": ["D9", (w) => { w.project = (it) => ({ ...toClientItem(it), transcript: it.transcript }); }],
  "leak-model": ["D9", (w) => { w.project = (it) => ({ ...toClientItem(it), modelAnswer: it.modelAnswer }); }],
  access: ["D10", (w) => setFile(w, "src/app/api/is/mock/submit/route.ts", (s) => s.replace("hasPaidAccess(user)", "true"))],
  "practice-door": ["D10", (w) => setFile(w, "src/lib/is/grade-attempt.ts", (s) => s.replace("if (isMockItemId(itemId)) return", "if (false) return"))],
  minutes: ["D11", (w) => { w.forms[0].sections[0].minutes = 30; }],
  "part-clock": ["D11", (w) => patch(w, RUNNER, (s) => s.replace("seconds: s.minutes * 60", "seconds: 600"))],
  "no-timer": ["D12", (w) => patch(w, RUNNER, (s) => s.replace('role="timer"', 'role="status"'))],
  "no-auto-end": ["D12", (w) => patch(w, "src/lib/is/mock-clock.ts", (s) => s.replace('a.now >= s.endsAt ? { ...s, now: a.now, phase: "timeup" }', 'false ? { ...s, now: a.now, phase: "timeup" }'))],
  "no-auto-submit": ["D12", (w) => patch(w, RUNNER, (s) => s.replace('phase === "marking" && !startState) void finish()', 'phase === "marking" && !startState) void 0'))],
  "per-item-post": ["D12", (w) => patch(w, RUNNER, (s) => s.replace("body: JSON.stringify({ form: form.slug, answers: stRef.current.answers })", "body: JSON.stringify({ itemId: items[0].id })"))],
  "page-door": ["D10", (w) => patch(w, FORM_PAGE, (s) => s.replace('access === "open" ? (', 'true ? ('))],
  verdict: ["D13", (w) => patch(w, RUNNER, (s) => s.replace("your raw results</p>", "your raw results</p><p>{marks.length > 20 ? \"You passed\" : \"You failed\"}</p>"))],
  "no-line": ["D13", (w) => patch(w, RUNNER, (s) => s.replace("right >= Math.ceil(ms.length * PRACTICE_LINE.objectiveShare)", "right >= 1"))],
  "pass-word": ["D13", (w) => patch(w, RUNNER, (s) => s.replace('"on track for a pass" : "not yet"', '"PASS" : "FAIL"'))],
  "self-rating": ["D14", (w) => patch(w, RUNNER, (s) => s.replace("const r = await gradeProductive({", "const r = await selfRate({ selfScore: 1,"))],
  "grader-blind": ["D14", (w) => setFile(w, "src/app/api/is/grade/route.ts", (s) => s.replace("getItemById(itemId) ?? getMockProductiveById(itemId)", "getItemById(itemId)"))],
  swallow: ["D15", (w) => setFile(w, "src/app/api/is/mock/submit/route.ts", (s) => s.replace(/catch \(e\) \{\s*console\.error\(/, "catch (e) { void ("))],
  "no-save": ["D15", (w) => setFile(w, "src/app/api/is/grade/route.ts", (s) => s.replace("prisma.icelandicAttempt.create(", "prisma.icelandicAttempt.findFirst("))],
};

const red = process.argv.find((a) => a.startsWith("--red="))?.slice(6);
if (!red) {
  const fails = check(world());
  const perForm = MOCK_FORMS.map((f) => `${f.slug} ${mockItemsOf(f).length}`).join(" · ");
  console.log(`\n=== RR-446 mock gate — ${PACK_ITEMS.length} pack items · forms: ${perForm} · ${pageSources().size} page modules ===`);
  if (fails.length) { for (const x of fails.slice(0, 40)) console.error(`  ✗ ${x}`); console.error(`\n✗ ${fails.length} failure(s)`); process.exit(1); }
  console.log("✓ D1 counts + order · D2 options · D3 model answers + pictures · D4 audio (111) · D5 plays once · D6 wording · D7 unique · D8 no TTS / no nl-NL · D9 no leak · D10 access · D11 times · D12 countdown + auto-submit · D13 raw result + practice line · D14 AI grading · D15 attempts save");
  process.exit(0);
}
const names = red === "all" ? Object.keys(FAULTS) : [red];
let missed = 0;
for (const n of names) {
  if (!FAULTS[n]) { console.error(`unknown fault ${n}; known: ${Object.keys(FAULTS).join(", ")}`); process.exit(2); }
  const [rule, inject] = FAULTS[n];
  const w = world();
  inject(w);
  const hit = check(w).filter((x) => x.startsWith(rule + " "));
  if (hit.length) console.log(`RED   --red=${n.padEnd(16)} → ${hit[0]}`);
  else { missed++; console.error(`GREEN --red=${n} — NOT caught by ${rule} (the gate is blind to this fault)`); }
}
if (missed) { console.error(`\n✗ ${missed} injected fault(s) were not caught`); process.exit(1); }
console.log(`\n✓ all ${names.length} injected fault(s) turned the gate RED by their own rule`);
