// RR-446 · AlmiIcelandic timed mocks.
//
// Two kinds of form, one runner:
//   1. Ríkisborgarapróf-style mock A and B from the owner's pack (src/data/mocks.json, built VERBATIM by
//      scripts/seed/build-mocks.mjs), in the real test's order: Hlustun (15 questions on 1 conversation + 2 short texts,
//      each clip played once), Lestur (2 texts × 5 questions), Ritun (a picture task and an email), Tal (4 tasks, typed).
//      Writing and speaking go to the EXISTING AI grader; the pack's model answer is shown after Finish.
//      The real test gives no grade, only pass / not pass, and publishes no number of correct answers. This practice uses
//      a stated PRACTICE line (PRACTICE_LINE) and words the result "on track for a pass" / "not yet": never "passed",
//      never a grade, never "official".
//   2. The language mocks (HÍ entrance, CEFR A1–C1): a FIXED form per exam drawn from the practice bank (the same items,
//      unchanged), now with a countdown per part, listening that plays once, and writing/speaking graded by the existing
//      AI grader. Objective tasks in a language mock are the bank's MCQ_SINGLE and TRUE_FALSE items (matching, cloze and
//      ordering stay in practice, where every one of them can now appear).
// Content is never changed here: this module only ADAPTS shapes.
//   - toSeed(): the IcelandicItemSeed view of a pack item (the DB write, and the AI grader's server-side lookup).
//   - toClientItem(): what a mock page may send to the browser: no key, no explanation, no transcript, no model answer.
//   - gradeMockObjective(): marks one form against the server-held keys and only then returns the review material.
import mocksJson from "@/data/mocks.json";
import { getItems, stableItemId, type IcelandicItemSeed } from "./items";
import { optionsOf, type CefrLevel, type IcelandicExam, type IcelandicSkill, type IcelandicTaskType } from "./types";

export type MockSkill = IcelandicSkill;
export interface MockOption { id: string; text: string }
export interface MockQuestion { id: string; stem: string; options: MockOption[]; answer: string; explanation: string }
export interface ModelAnswer { text: string; markingPoints: string[] }
/** One pack item, exactly as in the owner's file. */
export interface PackItem {
  title: string;
  exam: "RIKISBORGARAPROF_A2";
  skill: MockSkill;
  taskType: "MCQ_SINGLE" | "WRITING_PROMPT" | "SPEAKING_PROMPT";
  part: string;
  mockForm: "A" | "B";
  payload: {
    questions?: MockQuestion[];
    passages?: { id: string; title: string; body: string }[];
    audioScript?: string;
    speakers?: { role: string; voice: "male" | "female" }[];
    playCount?: number;
    task?: string;
    kind?: string;
    modelAnswer?: ModelAnswer;
    wordRange?: [number, number];
    prepSeconds?: number;
    speakSeconds?: number;
  };
}
export const PACK_ITEMS: PackItem[] = mocksJson as PackItem[];

/** The pack's picture task (kind "mynd"): one simple ORIGINAL illustration per form, drawn for RR-446 from the words of
 *  the task (no web images, no real people). The task's own words are the alt text. */
export const pictureUrl = (title: string) => `/mock/is/${title}.svg`;

/** One task of a form, whichever its source. `id` is the id the rest of the app already uses for it. */
export interface MockItem {
  id: string;
  source: "pack" | "bank";
  title: string;
  exam: IcelandicExam;
  skill: MockSkill;
  taskType: IcelandicTaskType;
  /** Pack: the part (Hlustun, Lestur, Ritun, Tal). Bank: the skill. */
  part: string;
  cefr?: CefrLevel;
  questions?: MockQuestion[];
  passage?: string;
  transcript?: string;
  /** Writing/speaking. */
  prompt?: string;
  stimulus?: string;
  criteria?: string[];
  charBand?: { min: number; max: number };
  minSeconds?: number;
  wordRange?: [number, number];
  picture?: { src: string; alt: string };
  modelAnswer?: ModelAnswer;
}

export interface MockSectionMeta { skill: MockSkill; labelIs: string; label: string; minutes: number }
export interface MockFormMeta {
  slug: string;
  exam: IcelandicExam;
  form: "A" | "B" | null;
  name: string;
  kind: string;
  /** The practice exam page this mock belongs to. */
  examSlug: string;
  /** Word each part's result "on track for a pass" / "not yet" against PRACTICE_LINE (Ríkisborgarapróf forms). */
  practiceLine: boolean;
  sections: MockSectionMeta[];
}

export { PRACTICE_LINE } from "./mock-shared";

const L = (minutes: number): MockSectionMeta => ({ skill: "LISTENING", labelIs: "Hlustun", label: "Listening", minutes });
const R = (minutes: number): MockSectionMeta => ({ skill: "READING", labelIs: "Lestur", label: "Reading", minutes });
const W = (minutes: number): MockSectionMeta => ({ skill: "WRITING", labelIs: "Ritun", label: "Writing", minutes });
const S = (minutes: number): MockSectionMeta => ({ skill: "SPEAKING", labelIs: "Tal", label: "Speaking (typed)", minutes });

const citizenship = (form: "A" | "B"): MockFormMeta => ({
  slug: `rikisborgaraprof-${form.toLowerCase()}`, exam: "RIKISBORGARAPROF_A2", form, name: `Ríkisborgarapróf-style mock ${form}`,
  kind: "Icelandic test for citizenship (A1–A2)", examSlug: "rikisborgaraprof", practiceLine: true,
  // the real test's order; practice timing (directional, not the real test's minutes)
  sections: [L(20), R(25), W(30), S(10)],
});
const lang = (exam: IcelandicExam, slug: string, name: string, sections: MockSectionMeta[]): MockFormMeta => ({
  slug: `${slug}-timed`, exam, form: null, name: `${name} timed practice mock`, kind: sections.map((s) => s.label).join(", "),
  examSlug: slug, practiceLine: false, sections,
});

/** All section minutes are PRACTICE timings for these short forms. They are NOT the real exams' durations, and no page
 *  says they are. */
export const MOCK_FORMS: MockFormMeta[] = [
  citizenship("A"),
  citizenship("B"),
  lang("HI_ENTRANCE", "university-entrance", "University of Iceland entrance", [R(30), L(20), W(45), S(12)]),
  lang("CEFR_A1", "cefr-a1", "Icelandic A1", [R(15), L(12), W(20), S(8)]),
  lang("CEFR_A2", "cefr-a2", "Icelandic A2", [R(20), L(15), W(30), S(10)]),
  lang("CEFR_B1", "cefr-b1", "Icelandic B1", [R(25), L(20), W(40), S(10)]),
  lang("CEFR_B2", "cefr-b2", "Icelandic B2", [R(30), L(20), W(45), S(12)]),
  lang("CEFR_C1", "cefr-c1", "Icelandic C1", [R(35), L(25), W(50), S(15)]),
];
/** Tasks per language-mock section. */
export const LANG_COUNTS: Record<MockSkill, number> = { READING: 6, LISTENING: 6, WRITING: 2, SPEAKING: 2 };

/** Seconds of reading time before each listening clip plays. */
export const LISTEN_READ_SECONDS = 20;

export const mockFormBySlug = (slug: string) => MOCK_FORMS.find((f) => f.slug === slug);
/** Objective in a mock: single-choice and true/false (both are "pick one option"). */
export const isObjectiveMock = (it: Pick<MockItem, "taskType">) => it.taskType === "MCQ_SINGLE" || it.taskType === "TRUE_FALSE";

// ── pack items ──────────────────────────────────────────────────────────────
/** The IcelandicItemSeed view of a pack item (the DB write; and the AI grader's server-side lookup for Ritun/Tal). The
 *  keys stay in payload.questions; the model answer stays in payload.modelAnswer. `criteria` is the pack's marking
 *  points, under the name the grader reads. */
export function toSeed(it: PackItem): IcelandicItemSeed {
  const productive = it.skill === "WRITING" || it.skill === "SPEAKING";
  return {
    track: "CITIZENSHIP",
    exam: it.exam,
    skill: it.skill,
    taskType: it.taskType,
    difficulty: "CORE",
    cefr: "A2",
    title: it.title,
    prompt: productive ? it.payload.task ?? it.part : it.part,
    payload: productive
      ? { ...it.payload, criteria: it.payload.modelAnswer?.markingPoints ?? [], mockForm: it.mockForm, part: it.part }
      : { ...it.payload, mockForm: it.mockForm, part: it.part },
    answer: null,
    maxPoints: productive ? 1 : (it.payload.questions ?? []).length,
  };
}
export const MOCK_SEEDS: IcelandicItemSeed[] = PACK_ITEMS.map(toSeed);
export const packId = (it: PackItem) => stableItemId(toSeed(it));
const SEED_BY_ID = new Map(MOCK_SEEDS.map((s) => [stableItemId(s), s]));
/** A pack item id: objective ones are marked ONLY by the whole-form mock route (the practice route refuses them). */
export const isMockItemId = (id: string) => SEED_BY_ID.has(id);
/** Server-side only: a pack WRITING/SPEAKING task by id, for the existing AI grader (/api/is/grade). Objective pack
 *  items are never returned (they are marked only by /api/is/mock/submit). */
export function getMockProductiveById(id: string): IcelandicItemSeed | undefined {
  const s = SEED_BY_ID.get(id);
  return s && (s.taskType === "WRITING_PROMPT" || s.taskType === "SPEAKING_PROMPT") ? s : undefined;
}

function fromPack(it: PackItem): MockItem {
  const p = it.payload;
  const base = { id: packId(it), source: "pack" as const, title: it.title, exam: it.exam, skill: it.skill, taskType: it.taskType, part: it.part, cefr: "A2" as CefrLevel };
  if (it.skill === "READING")
    return { ...base, questions: p.questions, passage: (p.passages ?? []).map((x) => `${x.title}\n\n${x.body}`).join("\n\n") };
  if (it.skill === "LISTENING") return { ...base, questions: p.questions, transcript: p.audioScript };
  return {
    ...base,
    prompt: p.task,
    criteria: p.modelAnswer?.markingPoints ?? [],
    wordRange: p.wordRange,
    minSeconds: p.speakSeconds,
    picture: p.kind === "mynd" && p.task ? { src: pictureUrl(it.title), alt: p.task } : undefined,
    modelAnswer: p.modelAnswer,
  };
}

// ── bank-drawn language forms ───────────────────────────────────────────────
const LETTERS = ["a", "b", "c", "d", "e", "f"];
function fromBank(it: IcelandicItemSeed): MockItem {
  const p = (it.payload ?? {}) as {
    passage?: string; transcript?: string; question?: string; options?: string[];
    stimulus?: string; criteria?: string[]; charBand?: { min: number; max: number }; minSeconds?: number;
  };
  const base = {
    id: stableItemId(it), source: "bank" as const, title: it.title, exam: it.exam, skill: it.skill,
    taskType: it.taskType, part: it.skill, cefr: it.cefr,
  };
  if (isObjectiveMock(it)) {
    const a = it.answer;
    const key = a && (a.type === "MCQ_SINGLE" || a.type === "TRUE_FALSE") ? LETTERS[a.correctIndex] : "";
    return {
      ...base,
      passage: p.passage,
      transcript: p.transcript,
      questions: [{
        id: "q1",
        stem: p.question ?? it.prompt,
        options: optionsOf(it.taskType, p).map((text, i) => ({ id: LETTERS[i], text })),
        answer: key,
        // The bank has no explanations; the review shows the right answer (and the transcript for listening).
        explanation: "",
      }],
    };
  }
  return { ...base, prompt: it.prompt, stimulus: p.stimulus, criteria: p.criteria ?? [], charBand: p.charBand, minSeconds: p.minSeconds };
}

// FNV-1a + mulberry32: a FIXED order per exam and skill, so a form is the same for everyone and the server can mark it.
function seeded(s: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function fixedPick<T>(pool: T[], n: number, seed: string): T[] {
  const out = pool.slice();
  const rnd = seeded(seed);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out.slice(0, n);
}

const formCache = new Map<string, MockItem[]>();
export function mockItemsOf(f: MockFormMeta): MockItem[] {
  const hit = formCache.get(f.slug);
  if (hit) return hit;
  let items: MockItem[];
  if (f.form) {
    // the pack's own order inside each part; parts in the form's order
    const mine = PACK_ITEMS.filter((i) => i.exam === f.exam && i.mockForm === f.form);
    items = f.sections.flatMap((s) => mine.filter((i) => i.skill === s.skill).map(fromPack));
  } else {
    items = f.sections.flatMap((s) => {
      const objective = s.skill === "READING" || s.skill === "LISTENING";
      const pool = getItems({ exam: f.exam, skill: s.skill }).filter((it) => !objective || isObjectiveMock(it));
      return fixedPick(pool, LANG_COUNTS[s.skill], `mock:${f.slug}:${s.skill}`).map(fromBank);
    });
  }
  formCache.set(f.slug, items);
  return items;
}

// ── to the browser ──────────────────────────────────────────────────────────
/** What a mock page may send to the browser: no key, no explanation, no transcript, no model answer. */
export interface MockClientItem {
  id: string;
  title: string;
  exam: IcelandicExam;
  skill: MockSkill;
  taskType: IcelandicTaskType;
  part: string;
  objective: boolean;
  cefr?: CefrLevel;
  passage?: string;
  questions?: { id: string; stem: string; options: MockOption[] }[];
  audioUrl?: string;
  prompt?: string;
  stimulus?: string;
  /** What the answer should do: the item's own criteria (the pack's marking points), as sent to the AI grader. */
  criteria?: string[];
  charBand?: { min: number; max: number };
  minSeconds?: number;
  wordRange?: [number, number];
  picture?: { src: string; alt: string };
}

/** The pre-rendered clip of a listening item, bank or pack (RR-446; scripts/audio). */
export const practiceClipUrl = (id: string) => `/audio/is/practice/${id}.mp3`;

export function toClientItem(it: MockItem): MockClientItem {
  return {
    id: it.id,
    title: it.title,
    exam: it.exam,
    skill: it.skill,
    taskType: it.taskType,
    part: it.part,
    objective: isObjectiveMock(it),
    cefr: it.cefr,
    passage: it.passage,
    questions: it.questions?.map((q) => ({ id: q.id, stem: q.stem, options: q.options })),
    audioUrl: it.skill === "LISTENING" ? practiceClipUrl(it.id) : undefined,
    prompt: it.prompt,
    stimulus: it.stimulus,
    criteria: it.criteria,
    charBand: it.charBand,
    minSeconds: it.minSeconds,
    wordRange: it.wordRange,
    picture: it.picture,
  };
}

// ── marking ─────────────────────────────────────────────────────────────────
export interface MockMark { itemId: string; questionId: string; chosen: string | null; correct: boolean; answer: string }
export interface MockReveal {
  itemId: string;
  questions?: { id: string; answer: string; explanation: string }[];
  transcript?: string;
  modelAnswer?: ModelAnswer;
}

/** Mark every objective question of one form against the server-held keys. `answers` is {itemId: {questionId:
 *  optionId}} from the browser; nothing else from the request is used. A question left blank is wrong. */
export function gradeMockObjective(f: MockFormMeta, answers: Record<string, Record<string, string>>) {
  const marks: MockMark[] = [];
  const reveal: MockReveal[] = [];
  for (const it of mockItemsOf(f)) {
    if (isObjectiveMock(it)) {
      for (const q of it.questions ?? []) {
        const chosen = answers?.[it.id]?.[q.id];
        const valid = typeof chosen === "string" && q.options.some((o) => o.id === chosen) ? chosen : null;
        marks.push({ itemId: it.id, questionId: q.id, chosen: valid, correct: valid === q.answer, answer: q.answer });
      }
    }
    reveal.push({
      itemId: it.id,
      questions: it.questions?.map((q) => ({ id: q.id, answer: q.answer, explanation: q.explanation })),
      transcript: it.transcript,
      modelAnswer: it.modelAnswer,
    });
  }
  return { marks, reveal };
}
