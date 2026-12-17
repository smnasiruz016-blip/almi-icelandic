// RR-446 · practice gate: bank reach (every item AND every task type), bundled practice audio, no browser speech, the
// old mock retired, honest copy, and the header's sign-in state.
//
//   npx tsx scripts/gates/rr446-practice.mts             GREEN on the real sources, or exit 1
//   npx tsx scripts/gates/rr446-practice.mts --red=all   inject each fault; exit 0 only if EVERY fault is caught by
//                                                        ITS OWN rule (faults that restore old files read them from
//                                                        commit c70cd20, main before this change)
//
//  P1 REACH    for every exam × skill, a learner's rounds 0 … ⌈pool ÷ n⌉−1 together show EVERY item of the pool, so all
//              270 items can appear (it used to be 112 of 270), and every task type of the bank appears (MATCHING and
//              CLOZE never did)
//  P2 VARIED   two learners do not get the same first set, and the next round is a different set
//  P3 PAGES    no page calls the unseeded pickPractice(); the practice page calls pickPracticeFor with the learner's
//              id and the day + "Next set" round
//  P4 AUDIO    every practice listening item has a non-empty clip at public/audio/is/practice/<id>.mp3, and the player
//              points at it
//  P5 NO TTS   no source file uses the browser speech API or the old TtsAudio player: listening audio is never made at
//              runtime
//  P6 COPY     /practice/<slug>/mock only redirects; no user-facing text claims the old "full timed mock",
//              "full-length" practice or "progress tracking"; every "AI feedback on writing and speaking" line says
//              speaking is typed and graded as text
//  P7 HEADER   the header has no fixed "Log in" link: signed in it shows Account (not Log in), signed out Log in; the
//              session probe /api/me says only whether someone is signed in
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { getItems, pickPracticeFor, stableItemId, type IcelandicItemSeed } from "../../src/lib/is/items";
import { ALL_EXAMS, examBySlug } from "../../src/lib/is/registry";
import { isFreeSkill, type IcelandicExam, type IcelandicSkill } from "../../src/lib/is/types";
import { navFor } from "../../src/components/header-nav";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BEFORE = "c70cd20";
const SKILL_PAGE = "src/app/(app)/practice/[exam]/[skill]/page.tsx";
const OLD_MOCK_PAGE = "src/app/(app)/practice/[exam]/mock/page.tsx";
const LEARNERS = ["learner-a", "cm0zq9x1p0000abcd", "learner-c"];
const CLAIM = /full[ -]timed mock|full-length|start full mock|full mock|progress tracking/i;
const AI_SPEAKING = /AI feedback on (writing|Writing) (and|&amp;|&) (speaking|Speaking)|Writing (and|&amp;|&) Speaking (get|are graded with) [^."]*AI[^."]*|Writing (&amp;|&) Speaking AI[^."]*/g;
const BANK_TYPES = () => new Set(getItems({}).map((i) => i.taskType));

type Pick = (exam: IcelandicExam, skill: IcelandicSkill, n: number, learner: string, round: number) => IcelandicItemSeed[];
type Nav = (signedIn: boolean) => readonly { label: string; href: string }[];
type World = { pick: Pick; files: Map<string, string>; missingClip: Set<string>; clipUrl: (id: string) => string; nav: Nav };

function sourceFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(n)) out.set(relative(ROOT, p).replace(/\\/g, "/"), readFileSync(p, "utf8"));
    }
  };
  walk(join(ROOT, "src"));
  return out;
}
/** code only: block comments, JSX comments and // line comments removed (so prose about the old player is allowed) */
const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const clipUrlFromSource = (): ((id: string) => string) => {
  const src = readFileSync(join(ROOT, "src/components/is/PracticeAudio.tsx"), "utf8");
  const m = src.match(/practiceClipUrl = \(itemId: string\) => `([^`]*)`/);
  return (id) => (m ? m[1].replace("${itemId}", id) : "(no practiceClipUrl in PracticeAudio.tsx)");
};

function check(w: World): string[] {
  const f: string[] = [];
  // P1 + P2
  let reach = 0, total = 0;
  const types = new Map<string, number>();
  for (const e of ALL_EXAMS) for (const s of e.skills) {
    const pool = getItems({ exam: e.exam, skill: s });
    const n = isFreeSkill(s) ? 8 : 4;
    total += pool.length;
    const rounds = Math.ceil(pool.length / n);
    const all = new Set(pool.map(stableItemId));
    for (const L of LEARNERS) {
      const seen = new Set<string>();
      for (let r = 0; r < rounds; r++) for (const it of w.pick(e.exam, s, n, L, 1000 + r)) seen.add(stableItemId(it));
      const missing = [...all].filter((id) => !seen.has(id));
      if (missing.length) f.push(`P1 REACH    ${e.slug} ${s}: learner ${L} never sees ${missing.length} of ${all.size} items in ${rounds} rounds`);
      if (L === LEARNERS[0]) {
        reach += seen.size;
        for (const it of pool) if (seen.has(stableItemId(it))) types.set(it.taskType, (types.get(it.taskType) ?? 0) + 1);
      }
    }
    if (pool.length > n) {
      const first = LEARNERS.map((L) => w.pick(e.exam, s, n, L, 1000).map(stableItemId).join(","));
      if (new Set(first).size === 1) f.push(`P2 VARIED   ${e.slug} ${s}: every learner gets the same set`);
      const a = w.pick(e.exam, s, n, LEARNERS[0], 1000).map(stableItemId).join(",");
      const b = w.pick(e.exam, s, n, LEARNERS[0], 1001).map(stableItemId).join(",");
      if (a === b) f.push(`P2 VARIED   ${e.slug} ${s}: the next round is the same set`);
    }
  }
  if (reach !== total) f.push(`P1 REACH    a learner can reach ${reach} of ${total} practice items`);
  for (const t of BANK_TYPES()) if (!types.get(t)) f.push(`P1 REACH    task type ${t} never appears`);
  reached = { reach, total, types };
  // P3
  for (const [p, s] of w.files) if (p.startsWith("src/app/") && /\bpickPractice\(/.test(code(s))) f.push(`P3 PAGES    ${p} calls the unseeded pickPractice()`);
  const page = code(w.files.get(SKILL_PAGE) ?? "");
  if (!/pickPracticeFor\([^)]*user\.id,\s*practiceDay\(\)\s*\+\s*setNo\)/.test(page)) f.push("P3 PAGES    the practice page does not call pickPracticeFor(…, user.id, practiceDay() + setNo)");
  // P4
  for (const it of getItems({}).filter((i) => i.skill === "LISTENING")) {
    const id = stableItemId(it);
    const url = w.clipUrl(id);
    const file = join(ROOT, "public", url.replace(/^\//, ""));
    if (url !== `/audio/is/practice/${id}.mp3`) f.push(`P4 AUDIO    ${it.title}: the player points at ${url}`);
    else if (w.missingClip.has(id) || !existsSync(file) || statSync(file).size === 0) f.push(`P4 AUDIO    ${it.title} (${id}) has no clip at ${url}`);
  }
  // P5
  for (const [p, s] of w.files) {
    const c = code(s);
    if (/\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/.test(c)) f.push(`P5 NO TTS   ${p} uses the browser speech API`);
    if (/\bTtsAudio\b/.test(c)) f.push(`P5 NO TTS   ${p} uses the old TtsAudio player`);
    if (/from\s+["'](@\/lib\/ai\/openai|\.\.?\/(?:[\w-]+\/)*openai)["']/.test(c) && !p.endsWith("lib/ai/openai.ts")) f.push(`P5 NO TTS   ${p} imports the OpenAI speech helper`);
  }
  if (w.files.has("src/components/is/TtsAudio.tsx")) f.push("P5 NO TTS   src/components/is/TtsAudio.tsx still exists");
  // P6
  const old = code(w.files.get(OLD_MOCK_PAGE) ?? "");
  if (!/permanentRedirect\(/.test(old) || /pickPractice|MockRunner|<\w+Runner/.test(old)) f.push("P6 COPY     /practice/<slug>/mock is not a plain redirect to the new mocks");
  for (const [p, s] of w.files) {
    if (!(p.startsWith("src/app/") || p.startsWith("src/components/") || p.startsWith("src/lib/seo/"))) continue;
    const m = code(s).match(CLAIM);
    if (m) f.push(`P6 COPY     ${p} still says "${m[0]}"`);
    if (p.startsWith("src/app/admin/")) continue;
    for (const a of code(s).matchAll(AI_SPEAKING)) {
      const after = code(s).slice(a.index!, a.index! + 220);
      if (!/typed/.test(after)) f.push(`P6 COPY     ${p}: "${a[0]}" does not say speaking answers are typed and graded as text`);
    }
  }
  // P7
  const header = code(w.files.get("src/components/GlobalHeader.tsx") ?? "");
  if (/href=["']\/login["']|label:\s*["']Log in["']/.test(header) || !/<HeaderAuthNav\s*\/>/.test(header)) f.push("P7 HEADER   GlobalHeader has a fixed Log in link instead of the session-aware HeaderAuthNav");
  const menu = code(w.files.get("src/components/HeaderMobileMenu.tsx") ?? "");
  if (!/navFor\(signedIn\)/.test(menu) || !/useSignedIn\(\)/.test(menu)) f.push("P7 HEADER   the mobile menu does not follow the sign-in state");
  const inn = w.nav(true).map((x) => x.href), out = w.nav(false).map((x) => x.href);
  if (inn.includes("/login") || !inn.includes("/account")) f.push(`P7 HEADER   signed in, the header shows ${inn.join(", ")} (Log in, or no Account)`);
  if (!out.includes("/login") || out.includes("/account")) f.push(`P7 HEADER   signed out, the header shows ${out.join(", ")}`);
  const me = code(w.files.get("src/app/api/me/route.ts") ?? "");
  if (!/NextResponse\.json\(\s*\{\s*loggedIn:\s*Boolean\(user\)\s*\}/.test(me) || /email|user\.id/.test(me.replace(/getCurrentUser/g, ""))) f.push("P7 HEADER   /api/me is missing or says more than whether someone is signed in");
  return f;
}
let reached: { reach: number; total: number; types: Map<string, number> } = { reach: 0, total: 0, types: new Map() };

const world = (): World => ({ pick: pickPracticeFor, files: sourceFiles(), missingClip: new Set(), clipUrl: clipUrlFromSource(), nav: navFor });
const before = (p: string) => execFileSync("git", ["show", `${BEFORE}:${p}`], { cwd: ROOT, encoding: "utf8", windowsHide: true });
const firstListening = () => stableItemId(getItems({}).find((i) => i.skill === "LISTENING")!);

const FAULTS: Record<string, [string, (w: World) => void]> = {
  "frozen-round": ["P1", (w) => { w.pick = (e, s, n, L) => pickPracticeFor(e, s, n, L, 0); }],
  "first-n": ["P1", (w) => { w.pick = (e, s, n) => getItems({ exam: e, skill: s }).slice(0, n); }],
  "no-matching": ["P1", (w) => { w.pick = (e, s, n, L, r) => pickPracticeFor(e, s, n, L, r).filter((i) => i.taskType !== "MATCHING"); }],
  "same-for-all": ["P2", (w) => { w.pick = (e, s, n, _L, r) => pickPracticeFor(e, s, n, "everyone", r); }],
  "unseeded-page": ["P3", (w) => { w.files.set(SKILL_PAGE, before(SKILL_PAGE)); }],
  "missing-clip": ["P4", (w) => { w.missingClip.add(firstListening()); }],
  "wrong-url": ["P4", (w) => { w.clipUrl = (id) => `/audio/is/${id}.mp3`; }],
  "speech-api": ["P5", (w) => { const p = "src/components/is/PracticeAudio.tsx"; w.files.set(p, w.files.get(p)! + "\nwindow.speechSynthesis.speak(new SpeechSynthesisUtterance(transcript));"); }],
  "tts-player": ["P5", (w) => { w.files.set("src/components/is/TtsAudio.tsx", before("src/components/is/TtsAudio.tsx")); }],
  "old-mock-page": ["P6", (w) => { w.files.set(OLD_MOCK_PAGE, before(OLD_MOCK_PAGE)); }],
  "old-card": ["P6", (w) => { const p = "src/app/(app)/practice/[exam]/page.tsx"; w.files.set(p, before(p)); }],
  "old-pricing": ["P6", (w) => { const p = "src/app/pricing/page.tsx"; w.files.set(p, before(p)); }],
  "old-home": ["P6", (w) => { const p = "src/app/page.tsx"; w.files.set(p, before(p)); }],
  "untyped-speaking": ["P6", (w) => { const p = "src/lib/seo/content.ts"; w.files.set(p, w.files.get(p)!.replace("Writing and Speaking get AI feedback labelled an estimate (speaking answers are typed and graded as text).", "Writing and Speaking get AI feedback labelled an estimate.")); }],
  "old-header": ["P7", (w) => { const p = "src/components/GlobalHeader.tsx"; w.files.set(p, before(p)); }],
  "old-menu": ["P7", (w) => { const p = "src/components/HeaderMobileMenu.tsx"; w.files.set(p, before(p)); }],
  "login-when-in": ["P7", (w) => { w.nav = () => [{ label: "Practice", href: "/practice" }, { label: "Log in", href: "/login" }]; }],
  "me-leaks": ["P7", (w) => { const p = "src/app/api/me/route.ts"; w.files.set(p, w.files.get(p)!.replace("{ loggedIn: Boolean(user) }", "{ loggedIn: Boolean(user), email: user?.email }")); }],
};

const red = process.argv.find((a) => a.startsWith("--red="))?.slice(6);
if (!red) {
  const fails = check(world());
  const listening = getItems({}).filter((i) => i.skill === "LISTENING").length;
  console.log(`\n=== RR-446 practice gate — ${getItems({}).length} practice items · reach ${reached.reach}/${reached.total} (${[...reached.types].map(([t, n]) => `${t} ${n}`).join(", ")}) · ${listening} practice clips · ${sourceFiles().size} source files ===`);
  if (fails.length) { for (const x of fails.slice(0, 40)) console.error(`  ✗ ${x}`); console.error(`\n✗ ${fails.length} failure(s)`); process.exit(1); }
  console.log("✓ P1 every item and task type reachable · P2 varied per learner and round · P3 pages seeded · P4 practice clips · P5 no runtime/browser TTS · P6 honest copy, old mock retired · P7 header follows sign-in");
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
  if (hit.length) console.log(`RED   --red=${n.padEnd(15)} → ${hit[0]}`);
  else { missed++; console.error(`GREEN --red=${n} — NOT caught by ${rule} (the gate is blind to this fault)`); }
}
if (missed) { console.error(`\n✗ ${missed} injected fault(s) were not caught`); process.exit(1); }
console.log(`\n✓ all ${names.length} injected fault(s) turned the gate RED by their own rule`);
