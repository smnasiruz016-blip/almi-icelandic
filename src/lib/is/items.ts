// Bundled item loader for AlmiIcelandic practice.
//
// Items are authored as JSON bundles under src/data/items/*.json (one per
// surface). The content pipeline may still be generating them, so the loader is
// defensive: any missing, empty, or malformed file falls back to [] rather than
// throwing. Files are read from disk at module load (Node runtime) so we don't
// need every bundle to exist at build/tsc time.

import fs from "fs";
import path from "path";
import type {
  IcelandicTrack,
  IcelandicExam,
  IcelandicSkill,
  IcelandicTaskType,
  IcelandicDifficulty,
  CefrLevel,
  ObjectiveAnswer,
} from "./types";

/** A single authored item, matching the IcelandicItem content fields (no DB id). */
export interface IcelandicItemSeed {
  track: IcelandicTrack;
  exam: IcelandicExam;
  skill: IcelandicSkill;
  taskType: IcelandicTaskType;
  difficulty: IcelandicDifficulty;
  /** The CEFR level this task is pitched at (optional). Feeds the goal-readiness band
   *  and the level-aware AI grader. Absent = UNDECLARED (never counted as at-goal). */
  cefr?: CefrLevel;
  title: string;
  prompt: string;
  payload: unknown;
  answer: ObjectiveAnswer | null;
  maxPoints: number;
}

const BUNDLE_FILES = [
  "citizenship-reading.json",
  "citizenship-listening.json",
  "citizenship-productive.json",
  "university-reading.json",
  "university-listening.json",
  "university-productive.json",
  "cefr-a1.json",
  "cefr-a2.json",
  "cefr-b1.json",
  "cefr-b2.json",
  "cefr-c1.json",
  // ≥15/skill top-up supplements (Writing/Speaking on the exams; full ladder on CEFR)
  "citizenship-productive-2.json",
  "university-productive-2.json",
  "cefr-a1-2.json",
  "cefr-a2-2.json",
  "cefr-b1-2.json",
  "cefr-b2-2.json",
  "cefr-c1-2.json",
];

const ITEMS_DIR = path.join(process.cwd(), "src", "data", "items");

function loadBundle(file: string): IcelandicItemSeed[] {
  try {
    const full = path.join(ITEMS_DIR, file);
    if (!fs.existsSync(full)) return [];
    const raw = fs.readFileSync(full, "utf8").trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as IcelandicItemSeed[];
  } catch {
    // Malformed / partially-written bundle — tolerate and skip.
    return [];
  }
}

let cache: IcelandicItemSeed[] | null = null;

function allItems(): IcelandicItemSeed[] {
  if (cache) return cache;
  cache = BUNDLE_FILES.flatMap(loadBundle);
  return cache;
}

/** Filtered item lookup by any combination of track / exam / skill. */
export function getItems(filter: {
  track?: IcelandicTrack;
  exam?: IcelandicExam;
  skill?: IcelandicSkill;
} = {}): IcelandicItemSeed[] {
  return allItems().filter(
    (it) =>
      (filter.track === undefined || it.track === filter.track) &&
      (filter.exam === undefined || it.exam === filter.exam) &&
      (filter.skill === undefined || it.skill === filter.skill),
  );
}

// ── SERVER-SIDE ITEM IDENTITY ───────────────────────────────────────────────
// Items are bundle-served with NO database id. That absence was not a cosmetic gap: it
// was the ROOT of this product's grading P0. With nothing to re-load by, /api/is/submit
// had no way to find an item server-side, so it graded whatever answer key the browser
// posted — `gradeObjective(body.answer, body.response)` — and /api/is/grade took the
// CEFR level, title, prompt and criteria off the request too. Both were forgeable, and
// the productive one failed silently: a B2 HÍ-entrance task tagged `cefr: "A1"` came
// back with fluent, confident feedback against the easier standard.
//
// An id has to exist before grading can be server-authoritative. It is the first fix,
// not a later hardening step.
//
// The id hashes the FULL identifying tuple — track|exam|skill|title — because titles are
// only unique within a surface, and this bank genuinely reuses them across the CEFR
// ladder (an "Introduce yourself" speaking task exists at A1, A2, B1 and in
// Ríkisborgarapróf). assertNoIdCollisions() proves the tuple is unique at build time; a
// collision would make getItemById() return the WRONG item and grade a learner against a
// different task's key, silently.

/** Stable, content-derived id for a bundle item — the handle the client posts back. */
export function stableItemId(
  it: Pick<IcelandicItemSeed, "track" | "exam" | "skill" | "title">,
): string {
  return hashSeed(`${it.track}|${it.exam}|${it.skill}|${it.title}`).toString(36);
}

/** Re-load the full item, INCLUDING its answer key, by its stable id — server-side only.
 *  This is the function that makes grading authoritative: the route calls it instead of
 *  believing the request. */
export function getItemById(id: string): IcelandicItemSeed | undefined {
  return allItems().find((it) => stableItemId(it) === id);
}

/**
 * Build-time guard: no two items may share a stable id. A collision would make
 * getItemById() return the wrong item, so the submit route would grade a learner's
 * answer against a DIFFERENT item's key — with no error and a plausible score.
 *
 * SEEN RED: duplicate a (track,exam,skill,title) tuple in any bundle and this throws.
 */
export function assertNoIdCollisions(): void {
  const seen = new Map<string, string>();
  for (const it of allItems()) {
    const id = stableItemId(it);
    const key = `${it.track}|${it.exam}|${it.skill}|${it.title}`;
    const prior = seen.get(id);
    if (prior) {
      throw new Error(
        `stableItemId collision: "${key}" and "${prior}" both hash to ${id} — grading would key against the wrong item`,
      );
    }
    seen.set(id, key);
  }
}

/**
 * Deterministic stable string hash → 32-bit int. Used as a fallback seed so the
 * pick is varied but reproducible without Math.random at module/build scope.
 */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32) for a stable shuffle from a numeric seed. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stableShuffle<T>(arr: T[], seed: number): T[] {
  const out = arr.slice();
  const rng = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Deterministically pick up to n practice items for an exam + skill. With no
 * seed the natural (authored) order is preserved; a numeric seed produces a
 * stable reshuffle for variety. Never uses Math.random.
 */
export function pickPractice(
  exam: IcelandicExam,
  skill: IcelandicSkill,
  n: number,
  seed?: number,
): IcelandicItemSeed[] {
  const pool = getItems({ exam, skill });
  const ordered =
    seed === undefined
      ? pool
      : stableShuffle(pool, seed ^ hashSeed(`${exam}:${skill}`));
  return ordered.slice(0, Math.max(0, n));
}

/**
 * RR-446 · a learner's practice set: the exam+skill pool in a learner-specific order (seeded by the learner id), walked in
 * consecutive windows of n by `round` (the day number plus the "Next set" count). Over ⌈pool ÷ n⌉ rounds a learner sees
 * EVERY item of the pool, so every item and every task type can appear; two learners get different sets. Before, every
 * page called pickPractice() without a seed and every learner saw the same first items (168 of 420 reachable).
 */
export function pickPracticeFor(
  exam: IcelandicExam,
  skill: IcelandicSkill,
  n: number,
  learnerId: string,
  round: number,
): IcelandicItemSeed[] {
  const pool = stableShuffle(getItems({ exam, skill }), hashSeed(`${learnerId}|${exam}:${skill}`));
  const size = Math.min(Math.max(0, n), pool.length);
  if (!size) return [];
  const r = Math.max(0, Math.floor(round));
  const start = ((r % pool.length) * size) % pool.length;
  return Array.from({ length: size }, (_, i) => pool[(start + i) % pool.length]);
}

/** The day number used as the base practice round: it changes once a day (UTC). */
export const practiceDay = (now: Date = new Date()) => Math.floor(now.getTime() / 86_400_000);
