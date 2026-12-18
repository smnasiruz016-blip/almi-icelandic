// RR-458 · the mock clock, as a pure state machine (no React, no browser), so a gate can drive it with a fake clock.
//
// The countdown standard (RR-458 / RR-460):
// - Each part shows a countdown to its own deadline. The deadline is a fixed time, stored in localStorage under the mock's
//   key with the part it belongs to, so a reload does not reset or stretch the clock.
// - Zero while the learner is on the page: the part's inputs lock, a plain notice says "Time is up for this section",
//   and after a short pause the mock moves on (the last part is marked). Answers already given count.
// - Expired while away: if the learner comes back (reload or new visit) after the part's deadline passed, nothing is
//   submitted. The runner shows "Time ran out for this section while you were away" with two buttons: "Submit what I
//   had" or "Start this section again". Only the learner's press moves it on.
// - An unfinished mock: the start page offers "Resume mock" and "Start a new mock".
// Gate: scripts/gates/rr458-mock-clock.mts.
import type { PlayState } from "./play-once";

export const TIME_UP_NOTICE = "Time is up for this section";
export const AWAY_NOTICE = "Time ran out for this section while you were away";
export const AWAY_SUBMIT_LABEL = "Submit what I had";
export const AWAY_RESTART_LABEL = "Start this section again";
export const RESUME_LABEL = "Resume mock";
export const NEW_MOCK_LABEL = "Start a new mock";
/** how long the "Time is up" notice stays before the mock moves on by itself */
export const TIME_UP_PAUSE_MS = 2500;

export type Phase = "intro" | "running" | "timeup" | "away" | "marking" | "error" | "done";
export type Answers = Record<string, Record<string, string>>;

/** What the runner keeps in localStorage while a mock is under way. */
export interface SavedRun {
  v: 1;
  form: string;
  /** the open part: its index and its skill (the section the deadline belongs to) */
  idx: number;
  section: string;
  /** the open part's deadline, epoch ms */
  endsAt: number;
  answers: Answers;
  texts: Record<string, string>;
  plays: Record<string, PlayState>;
}

export interface ClockStep { key: string; seconds: number; itemIds: string[] }

export interface RunState {
  phase: Phase;
  idx: number;
  endsAt: number;
  now: number;
  answers: Answers;
  texts: Record<string, string>;
  plays: Record<string, PlayState>;
  /** an unfinished mock found in storage when the page opened (offers Resume / Start new) */
  saved: SavedRun | null;
  error: string | null;
}

export type Action =
  | { t: "found"; run: SavedRun | null }
  | { t: "start"; now: number }
  | { t: "resume"; now: number }
  | { t: "tick"; now: number }
  | { t: "end-part"; now: number }
  | { t: "away-submit"; now: number }
  | { t: "away-restart"; now: number }
  | { t: "answer"; itemId: string; questionId: string; optionId: string }
  | { t: "text"; itemId: string; text: string }
  | { t: "play"; itemId: string; state: PlayState }
  | { t: "marked" }
  | { t: "mark-failed"; error: string }
  | { t: "retry" };

export const storageKey = (form: string) => `almi-is-mock:${form}`;

export const initialRun = (): RunState => ({
  phase: "intro", idx: 0, endsAt: 0, now: 0, answers: {}, texts: {}, plays: {}, saved: null, error: null,
});

/** whole seconds left on the open part's clock */
export const secondsLeft = (endsAt: number, now: number) => Math.max(0, Math.ceil((endsAt - now) / 1000));

/** true while the learner may answer: only in a running part with time on the clock */
export const inputsOpen = (s: RunState) => s.phase === "running" && s.now < s.endsAt;

/** A clip that had started before a reload counts as played (it plays once); one still in its reading time may start again. */
function settlePlays(p: Record<string, PlayState>): Record<string, PlayState> {
  const out: Record<string, PlayState> = {};
  for (const [k, v] of Object.entries(p)) out[k] = v === "reading" ? "ready" : v === "starting" || v === "playing" ? "played" : v;
  return out;
}

/** Read a stored run; anything malformed, for another form, or pointing past the last part is ignored. */
export function parseRun(raw: string | null, form: string, steps: ClockStep[]): SavedRun | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<SavedRun>;
    if (r?.v !== 1 || r.form !== form) return null;
    if (!Number.isInteger(r.idx) || r.idx! < 0 || r.idx! >= steps.length) return null;
    if (r.section !== steps[r.idx!].key) return null;
    if (typeof r.endsAt !== "number" || !Number.isFinite(r.endsAt) || r.endsAt <= 0) return null;
    return {
      v: 1, form, idx: r.idx!, section: r.section, endsAt: r.endsAt,
      answers: r.answers && typeof r.answers === "object" ? r.answers : {},
      texts: r.texts && typeof r.texts === "object" ? r.texts : {},
      plays: r.plays && typeof r.plays === "object" ? r.plays : {},
    };
  } catch {
    return null;
  }
}

/** What to store for a state, or null when nothing should be stored (not started, or finished). */
export function toSaved(s: RunState, form: string, steps: ClockStep[]): SavedRun | null {
  if (s.phase !== "running" && s.phase !== "timeup" && s.phase !== "away" && s.phase !== "marking" && s.phase !== "error") return null;
  return { v: 1, form, idx: s.idx, section: steps[s.idx].key, endsAt: s.endsAt, answers: s.answers, texts: s.texts, plays: s.plays };
}

export function makeReducer(steps: ClockStep[]) {
  const last = steps.length - 1;
  // close the open part: the next part opens on a fresh clock, or after the last part the mock goes to marking
  const advance = (s: RunState, now: number): RunState =>
    s.idx >= last
      ? { ...s, phase: "marking", now, error: null }
      : { ...s, phase: "running", idx: s.idx + 1, endsAt: now + steps[s.idx + 1].seconds * 1000, now };

  return function reduce(s: RunState, a: Action): RunState {
    switch (a.t) {
      case "found":
        return s.phase === "intro" ? { ...s, saved: a.run } : s;
      case "start":
        if (s.phase !== "intro") return s;
        return { ...initialRun(), phase: "running", idx: 0, endsAt: a.now + steps[0].seconds * 1000, now: a.now };
      case "resume": {
        const r = s.saved;
        if (s.phase !== "intro" || !r) return s;
        const base = { ...s, saved: null, idx: r.idx, endsAt: r.endsAt, now: a.now, answers: r.answers, texts: r.texts, plays: settlePlays(r.plays) };
        // the deadline passed while the learner was away: never submit, ask
        return a.now >= r.endsAt ? { ...base, phase: "away" } : { ...base, phase: "running" };
      }
      case "tick":
        if (s.phase !== "running") return s;
        // zero while the learner is here: lock the part and say so; the runner moves on after TIME_UP_PAUSE_MS
        return a.now >= s.endsAt ? { ...s, now: a.now, phase: "timeup" } : { ...s, now: a.now };
      case "end-part":
        // the learner ends the part early, or the "Time is up" pause is over
        return s.phase === "running" || s.phase === "timeup" ? advance(s, a.now) : s;
      case "away-submit":
        return s.phase === "away" ? advance(s, a.now) : s;
      case "away-restart": {
        if (s.phase !== "away") return s;
        const ids = new Set(steps[s.idx].itemIds);
        const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => !ids.has(k)));
        return { ...s, phase: "running", endsAt: a.now + steps[s.idx].seconds * 1000, now: a.now, answers: keep(s.answers), texts: keep(s.texts), plays: keep(s.plays) };
      }
      case "answer":
        if (!inputsOpen(s)) return s;
        return { ...s, answers: { ...s.answers, [a.itemId]: { ...(s.answers[a.itemId] ?? {}), [a.questionId]: a.optionId } } };
      case "text":
        if (!inputsOpen(s)) return s;
        return { ...s, texts: { ...s.texts, [a.itemId]: a.text } };
      case "play":
        return { ...s, plays: { ...s.plays, [a.itemId]: a.state } };
      case "marked":
        return s.phase === "marking" ? { ...s, phase: "done" } : s;
      case "mark-failed":
        return s.phase === "marking" ? { ...s, phase: "error", error: a.error } : s;
      case "retry":
        return s.phase === "error" ? { ...s, phase: "marking", error: null } : s;
    }
  };
}
