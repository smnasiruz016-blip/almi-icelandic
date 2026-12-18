"use client";

// RR-446 · the runner for every AlmiIcelandic timed mock: Ríkisborgarapróf-style mock A and B (Hlustun, Lestur, Ritun,
// Tal) and the HÍ entrance and CEFR A1–C1 language mocks.
//
// - The mock runs part by part, each on its own countdown to a fixed end time (a slow tab cannot stretch it).
// - RR-458 · the countdown standard, as a pure state machine in lib/is/mock-clock.ts (gate rr458-mock-clock):
//   · the run (open part, its deadline, answers) is kept in localStorage under the mock's key, so a reload neither
//     resets nor stretches the clock;
//   · at 0:00 with the learner on the page, the part's inputs lock, "Time is up for this section" shows, and the mock
//     moves on by itself (after the last part it is marked). Answers already given count;
//   · if the part's time ran out while the learner was away (reload or new visit), nothing is submitted: the learner
//     chooses "Submit what I had" or "Start this section again";
//   · an unfinished mock is offered as "Resume mock" or "Start a new mock".
//   The learner may end a part early.
// - Listening: each clip plays ONCE after a short reading time (PlayOnceFragment); the questions are shown. No transcript
//   during the mock.
// - Speaking answers are TYPED (what you would say) and graded as text, as everywhere in AlmiIcelandic. The page says so.
// - Nothing is marked until Finish. Then /api/is/mock/submit marks the objective questions against server-held keys and
//   returns the review material (right answers, explanations, transcripts, model answers); each writing/speaking answer
//   goes to the EXISTING AI grader (/api/is/grade), with its existing limits. No self-rating.
// - The review shows raw results per part. Ríkisborgarapróf forms word each part "on track for a pass" or "not yet"
//   against AlmiIcelandic's stated practice line (the real test gives only pass / not pass and publishes no number):
//   never a grade, never "official", never "passed".
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { MockClientItem, MockFormMeta, MockMark, MockReveal } from "@/lib/is/mocks";
import { PRACTICE_LINE } from "@/lib/is/mock-shared";
import {
  AWAY_NOTICE, AWAY_RESTART_LABEL, AWAY_SUBMIT_LABEL, NEW_MOCK_LABEL, RESUME_LABEL, TIME_UP_NOTICE, TIME_UP_PAUSE_MS,
  initialRun, inputsOpen, makeReducer, parseRun, secondsLeft, storageKey, toSaved, type ClockStep, type RunState,
} from "@/lib/is/mock-clock";
import { PlayOnceFragment } from "./PlayOnceFragment";
import { gradeProductive, type AiFeedback } from "./shared";
import { BAND_UNIT, CITIZENSHIP_WRITING_RULE, MIN_GRADE_CHARS, countWords, isGradable } from "@/lib/is/word-count";

type AiResult = { status: "graded"; feedback: AiFeedback } | { status: "unavailable" } | { status: "error"; message: string } | { status: "short" } | { status: "empty" };
interface Step extends ClockStep { label: string; items: MockClientItem[] }

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

const store = {
  read(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  write(key: string, value: string | null) {
    try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* private mode: the clock still runs, it just does not survive a reload */ }
  },
};

export function MockFormRunner({
  form,
  items,
  readSeconds,
  startState,
}: {
  form: MockFormMeta;
  items: MockClientItem[];
  readSeconds: number;
  /** For the render gate only (a state driven by the pure clock); the page never passes it. */
  startState?: RunState;
}) {
  const sections = form.sections;
  const steps = useMemo<Step[]>(
    () =>
      sections.map((s, i) => {
        const its = items.filter((it) => it.skill === s.skill);
        return { key: s.skill, label: `${s.labelIs} (${i + 1}/${sections.length})`, seconds: s.minutes * 60, items: its, itemIds: its.map((it) => it.id) };
      }),
    [items, sections],
  );
  const reducer = useMemo(() => makeReducer(steps), [steps]);
  const [st, dispatch] = useReducer(reducer, startState ?? initialRun());
  const hasListening = sections.some((s) => s.skill === "LISTENING");
  const hasSpeaking = sections.some((s) => s.skill === "SPEAKING");
  const hasProductive = items.some((i) => !i.objective);
  const key = storageKey(form.slug);

  const [marks, setMarks] = useState<MockMark[]>([]);
  const [reveal, setReveal] = useState<Map<string, MockReveal>>(new Map());
  const [ai, setAi] = useState<Record<string, AiResult>>({});
  const stRef = useRef(st);
  stRef.current = st;
  const posting = useRef(false);

  const { phase, idx, answers, texts, plays } = st;
  const step = steps[idx];
  const remaining = phase === "running" || phase === "timeup" ? secondsLeft(st.endsAt, st.now) : 0;
  const last = idx === steps.length - 1;
  const open = inputsOpen(st);

  // an unfinished mock in this browser → the intro offers Resume / Start a new mock
  useEffect(() => {
    if (startState) return;
    dispatch({ t: "found", run: parseRun(store.read(key), form.slug, steps) });
  }, [form.slug, key, startState, steps]);

  // keep the run (deadline + answers) so a reload resumes it; drop it once the mock is marked
  useEffect(() => {
    if (startState) return;
    if (phase === "done") { store.write(key, null); return; }
    const saved = toSaved(st, form.slug, steps);
    if (saved) store.write(key, JSON.stringify(saved));
  }, [form.slug, key, phase, st, startState, steps]);

  // the clock: one tick a second while a part runs; at 0 the reducer locks the part ("timeup")
  useEffect(() => {
    if (phase !== "running") return;
    const t = setInterval(() => dispatch({ t: "tick", now: Date.now() }), 1000);
    return () => clearInterval(t);
  }, [phase]);
  // "Time is up for this section" stays a moment, then the mock moves on by itself (the learner is here)
  useEffect(() => {
    if (phase !== "timeup" || startState) return;
    const t = setTimeout(() => { dispatch({ t: "end-part", now: Date.now() }); window.scrollTo({ top: 0 }); }, TIME_UP_PAUSE_MS);
    return () => clearTimeout(t);
  }, [phase, startState]);

  const finish = useCallback(async () => {
    if (posting.current) return;
    posting.current = true;
    try {
      const res = await fetch("/api/is/mock/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form: form.slug, answers: stRef.current.answers }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; marks?: MockMark[]; reveal?: MockReveal[] } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "The mock could not be marked. Your answers are still here; try again.");
      setMarks(data.marks ?? []);
      setReveal(new Map((data.reveal ?? []).map((r) => [r.itemId, r])));
      dispatch({ t: "marked" });
      // each writing/speaking answer → the existing AI grader (same route, same limits as practice), a few at a time
      const queue = items.filter((i) => !i.objective);
      const work = async () => {
        for (let it = queue.shift(); it; it = queue.shift()) {
          const id = it.id;
          const text = (stRef.current.texts[id] ?? "").trim();
          if (!text) { setAi((a) => ({ ...a, [id]: { status: "empty" } })); continue; }
          // RR-458b D2: the floor counts real words only, as the grade route does
          if (!isGradable(text)) { setAi((a) => ({ ...a, [id]: { status: "short" } })); continue; }
          // The existing grader re-loads the task by id on the server (level, criteria, text), with its existing limits.
          const r = await gradeProductive({ itemId: it.id, response: text });
          setAi((a) => ({ ...a, [id]: r }));
        }
      };
      await Promise.all([work(), work(), work()]);
    } catch (e) {
      dispatch({ t: "mark-failed", error: e instanceof Error ? e.message : String(e) });
    } finally {
      posting.current = false;
    }
  }, [form.slug, items]);

  // the mock is marked when the last part closes (on time, early, or "Submit what I had")
  useEffect(() => {
    if (phase === "marking" && !startState) void finish();
  }, [finish, phase, startState]);

  if (phase === "intro") {
    return (
      <div className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-6">
        <p className="font-semibold text-almi-ink">{form.name} · {form.kind}</p>
        <ul className="mt-3 space-y-1 text-sm text-almi-text">
          {sections.map((s) => (
            <li key={s.skill}>
              {s.labelIs} · {s.label}: {countOf(items.filter((i) => i.skill === s.skill))}, {s.minutes} minutes
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-almi-text">
          {sections.length > 1 ? "Each part has its own clock, which starts when the part opens." : "The clock starts when you press Start."}{" "}
          When it reaches 0:00 the part locks{sections.length > 1 ? " and the next one opens; after the last part " : " and "}your
          answers are submitted. The clock keeps running if you reload or leave; if a part&rsquo;s time runs out while you are
          away, nothing is sent until you choose what to do.{" "}
          {hasListening ? `In Hlustun each clip plays once, after ${readSeconds} seconds of reading time, with no replay and no transcript; the questions are on the screen. ` : ""}
          {hasSpeaking ? "Speaking answers are typed: write what you would say. They are graded as text, not as speech. " : ""}
          Nothing is marked until the end. Then you see your raw result per part with the right answers
          {hasListening ? ", the transcripts" : ""}
          {hasProductive ? ", AI feedback on your writing and speaking and a model answer for each task" : ""}. This is practice in the style of the
          real test, not a real result.{form.practiceLine ? ` ${PRACTICE_LINE.text}` : ""}
        </p>
        {st.saved ? (
          <div className="mt-5 rounded-xl border border-almi-coral/50 p-4" data-mock-unfinished>
            <p className="text-sm font-semibold text-almi-ink">You have an unfinished {form.name} in this browser ({steps[st.saved.idx].label}).</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button onClick={() => dispatch({ t: "resume", now: Date.now() })} className="rounded-full bg-almi-coral px-6 py-2.5 font-semibold text-almi-ink hover:bg-almi-coral-deep">
                {RESUME_LABEL}
              </button>
              <button onClick={() => { store.write(key, null); dispatch({ t: "start", now: Date.now() }); }} className="rounded-full border border-almi-bg-peach px-6 py-2.5 font-semibold text-almi-ink">
                {NEW_MOCK_LABEL}
              </button>
            </div>
          </div>
        ) : (
          <button onClick={() => dispatch({ t: "start", now: Date.now() })} className="mt-5 rounded-full bg-almi-coral px-7 py-3 font-semibold text-almi-ink hover:bg-almi-coral-deep">
            Start the mock
          </button>
        )}
      </div>
    );
  }

  if (phase === "done") return <Review form={form} items={items} marks={marks} reveal={reveal} ai={ai} answers={answers} texts={texts} />;

  const list = step.items;
  const busy = Object.values(plays).some((s) => s === "reading" || s === "starting" || s === "playing");
  return (
    <div>
      <div className="sticky top-0 z-10 mb-5 flex items-center justify-between gap-3 rounded-xl border border-almi-bg-peach bg-almi-paper/95 px-4 py-3 backdrop-blur">
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          {form.name} · {step.label}
        </p>
        <span role="timer" aria-label="Time left in this part" className="font-mono text-lg font-semibold text-almi-ink">
          {clock(remaining)}
        </span>
      </div>
      {phase === "timeup" ? (
        <p role="status" className="mb-5 rounded-xl bg-almi-coral/15 px-4 py-3 text-sm font-semibold text-almi-ink" data-mock-timeup>
          {TIME_UP_NOTICE}. {last ? "Your answers are being sent for marking." : `Your answers are kept; ${sections[idx + 1].labelIs} opens next.`}
        </p>
      ) : null}
      {phase === "away" ? (
        <div role="alertdialog" aria-label={AWAY_NOTICE} className="mb-5 rounded-xl border border-almi-coral bg-almi-paper p-4" data-mock-away>
          <p className="font-semibold text-almi-ink">{AWAY_NOTICE}.</p>
          <p className="mt-1 text-sm text-almi-text">Nothing has been sent. Submit the answers you had given in this part, or start the part again on a fresh clock (its answers are cleared).</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button onClick={() => dispatch({ t: "away-submit", now: Date.now() })} className="rounded-full bg-almi-coral px-6 py-2.5 font-semibold text-almi-ink hover:bg-almi-coral-deep">
              {AWAY_SUBMIT_LABEL}
            </button>
            <button onClick={() => dispatch({ t: "away-restart", now: Date.now() })} className="rounded-full border border-almi-bg-peach px-6 py-2.5 font-semibold text-almi-ink">
              {AWAY_RESTART_LABEL}
            </button>
          </div>
        </div>
      ) : null}
      <div className="space-y-5">
        {list.map((it, i) => (
          <div key={it.id} className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-5">
            <p className="mb-2 text-xs text-almi-text-muted">
              {i + 1} / {list.length}
            </p>
            {it.audioUrl ? (
              <PlayOnceFragment
                src={it.audioUrl}
                readSeconds={readSeconds}
                state={plays[it.id] ?? "ready"}
                onState={(s) => dispatch({ t: "play", itemId: it.id, state: s })}
                otherBusy={!open || (busy && !["reading", "starting", "playing"].includes(plays[it.id] ?? "ready"))}
              />
            ) : null}
            {it.passage ? <p className="mb-3 whitespace-pre-line rounded-lg bg-almi-bg-peach/30 p-3 text-sm text-almi-text">{it.passage}</p> : null}
            {it.objective ? (
              it.questions?.map((q) => (
                <fieldset key={q.id} className="mb-1">
                  <legend className="text-sm font-medium text-almi-ink">{q.stem}</legend>
                  <div className="mt-2 grid gap-1.5">
                    {q.options.map((o) => (
                      <label key={o.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${answers[it.id]?.[q.id] === o.id ? "border-almi-coral" : "border-almi-bg-peach"}`}>
                        <input
                          type="radio"
                          name={`${it.id}:${q.id}`}
                          checked={answers[it.id]?.[q.id] === o.id}
                          disabled={!open}
                          onChange={() => dispatch({ t: "answer", itemId: it.id, questionId: q.id, optionId: o.id })}
                        />
                        <span className="text-almi-text">{o.text}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))
            ) : (
              <ProductiveTask it={it} text={texts[it.id] ?? ""} disabled={!open} onText={(t) => dispatch({ t: "text", itemId: it.id, text: t })} />
            )}
          </div>
        ))}
      </div>
      {st.error && <p className="mt-5 rounded-xl bg-almi-coral/10 px-4 py-3 text-sm text-almi-coral-deep">{st.error}</p>}
      {phase === "error" ? (
        <button onClick={() => dispatch({ t: "retry" })} className="mt-6 rounded-full bg-almi-coral px-7 py-3 font-semibold text-almi-ink hover:bg-almi-coral-deep">
          Try marking again
        </button>
      ) : phase === "away" ? null : (
        <button
          onClick={() => { dispatch({ t: "end-part", now: Date.now() }); window.scrollTo({ top: 0 }); }}
          disabled={!open}
          className="mt-6 rounded-full bg-almi-coral px-7 py-3 font-semibold text-almi-ink hover:bg-almi-coral-deep disabled:opacity-40"
        >
          {phase === "marking" ? "Marking…" : last ? "Finish & see my results" : `End this part · next: ${sections[idx + 1].labelIs}`}
        </button>
      )}
    </div>
  );
}

function countOf(list: MockClientItem[]): string {
  const q = list.reduce((n, i) => n + (i.objective ? (i.questions?.length ?? 0) : 0), 0);
  const t = list.filter((i) => !i.objective).length;
  return q ? `${q} questions` : `${t} tasks`;
}

const words = countWords; // RR-456: a word must contain a letter or a digit

function ProductiveTask({ it, text, disabled, onText }: { it: MockClientItem; text: string; disabled: boolean; onText: (t: string) => void }) {
  const speaking = it.skill === "SPEAKING";
  const target = it.wordRange ?? (it.charBand ? ([it.charBand.min, it.charBand.max] as const) : null);
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-almi-ink">{it.title}</p>
      {it.picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={it.picture.src} alt={it.picture.alt} width={480} height={320} className="h-auto w-full max-w-md rounded-lg border border-almi-bg-peach" />
      ) : null}
      {it.prompt ? <p className="text-sm text-almi-text">{it.prompt}</p> : null}
      {it.stimulus ? <p className="whitespace-pre-line rounded-lg bg-almi-bg-peach/30 p-3 text-sm text-almi-ink">{it.stimulus}</p> : null}
      {speaking ? (
        <p className="text-xs text-almi-text-muted">
          {it.minSeconds ? `Aim for about ${it.minSeconds} seconds of speech. ` : ""}Type what you would say; it is graded as text, not your pronunciation.
        </p>
      ) : null}
      <textarea
        value={text}
        disabled={disabled}
        onChange={(e) => onText(e.target.value)}
        rows={speaking ? 4 : 8}
        placeholder={speaking ? "Type what you would say" : "Type your answer"}
        className="w-full rounded-lg border border-almi-bg-peach bg-almi-paper p-3 text-sm text-almi-ink"
      />
      <p className="text-xs text-almi-text-muted">
        {/* RR-458b D1: every target is in words (the pack's wordRange and the bank's charBand alike) */}
        {target ? `${words(text)} words · aim for ${target[0]}–${target[1]} ${BAND_UNIT}` : `${words(text)} words`}
        {!speaking && it.exam === "RIKISBORGARAPROF_A2" ? ` · ${CITIZENSHIP_WRITING_RULE}` : ""}
      </p>
      {text.trim() && !isGradable(text) ? (
        <p className="text-xs text-almi-text-muted">AI feedback needs at least {MIN_GRADE_CHARS} characters of real words (dashes and dots do not count).</p>
      ) : null}
    </div>
  );
}

export function Review({
  form,
  items,
  marks,
  reveal,
  ai,
  answers,
  texts,
}: {
  form: MockFormMeta;
  items: MockClientItem[];
  marks: MockMark[];
  reveal: Map<string, MockReveal>;
  ai: Record<string, AiResult>;
  answers: Record<string, Record<string, string>>;
  texts: Record<string, string>;
}) {
  const markOf = (itemId: string, q: string) => marks.find((m) => m.itemId === itemId && m.questionId === q);
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-6">
        <p className="font-semibold text-almi-ink">{form.name} · your raw results</p>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {form.sections.map((s) => {
              const its = items.filter((i) => i.skill === s.skill);
              if (its.some((i) => i.objective)) {
                const ms = marks.filter((m) => its.some((i) => i.id === m.itemId));
                const right = ms.filter((m) => m.correct).length;
                return (
                  <tr key={s.skill} className="border-t border-almi-bg-peach">
                    <td className="py-2 font-semibold text-almi-ink">{s.labelIs}</td>
                    <td className="py-2 text-right font-mono font-semibold text-almi-ink">
                      {right} of {ms.length}
                      {form.practiceLine && ms.length ? <OnTrack yes={right >= Math.ceil(ms.length * PRACTICE_LINE.objectiveShare)} /> : null}
                    </td>
                  </tr>
                );
              }
              const rs = its.map((i) => ai[i.id]);
              const done = rs.filter((r) => r && r.status === "graded") as { status: "graded"; feedback: AiFeedback }[];
              const band = (b: string) => done.filter((r) => r.feedback.band === b).length;
              const waiting = rs.filter((r) => !r).length;
              return (
                <tr key={s.skill} className="border-t border-almi-bg-peach">
                  <td className="py-2 font-semibold text-almi-ink">{s.labelIs}</td>
                  <td className="py-2 text-right text-almi-ink">
                    {waiting ? `AI feedback: ${its.length - waiting} of ${its.length} ready… ` : ""}
                    {done.length ? `CLEAR ${band("CLEAR")} · BORDERLINE ${band("BORDERLINE")} · BELOW ${band("BELOW")}` : waiting ? "" : "no AI feedback"}
                    {form.practiceLine && !waiting ? <OnTrack yes={done.length === its.length && band("BELOW") === 0} /> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-almi-text-muted">
          Raw practice results{items.some((i) => !i.objective) ? " and AI estimates" : ""} for study, from a practice test in the style of the real one.
          {form.practiceLine ? ` ${PRACTICE_LINE.text} "On track for a pass" is a practice estimate, not a result.` : " This is not a pass or a fail."}
        </p>
      </div>

      {items.map((it) => {
        const r = reveal.get(it.id);
        return (
          <div key={it.id} className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-5 text-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">{it.part} · {it.title}</p>
            {it.audioUrl ? <audio controls preload="none" src={it.audioUrl} className="my-2 min-h-[40px] w-full" /> : null}
            {r?.transcript ? (
              <details className="my-2">
                <summary className="cursor-pointer text-almi-text-muted">Transcript</summary>
                <p className="mt-2 whitespace-pre-wrap text-almi-text">{r.transcript}</p>
              </details>
            ) : null}
            {it.objective
              ? it.questions?.map((q) => {
                  const m = markOf(it.id, q.id);
                  const ex = r?.questions?.find((x) => x.id === q.id);
                  return (
                    <div key={q.id} className="mt-3">
                      <p className="font-medium text-almi-ink">{m?.correct ? "✓" : "✗"} {q.stem}</p>
                      <ul className="mt-1 space-y-0.5">
                        {q.options.map((o) => (
                          <li key={o.id} className={o.id === ex?.answer ? "font-semibold text-almi-teal" : answers[it.id]?.[q.id] === o.id ? "text-almi-coral-deep line-through" : "text-almi-text"}>
                            {o.id}. {o.text}
                            {o.id === ex?.answer ? " (right answer)" : answers[it.id]?.[q.id] === o.id ? " (your answer)" : ""}
                          </li>
                        ))}
                      </ul>
                      {ex?.explanation ? <p className="mt-1 text-almi-text-muted">{ex.explanation}</p> : null}
                    </div>
                  );
                })
              : (
                <div className="mt-2 space-y-2">
                  {it.stimulus ? <p className="whitespace-pre-line text-almi-ink">{it.stimulus}</p> : null}
                  <p className="text-almi-text"><span className="font-semibold">Your answer:</span> {texts[it.id]?.trim() || "(no answer)"}</p>
                  <AiLine r={ai[it.id]} />
                  {r?.modelAnswer ? (
                    <div className="rounded-lg border border-almi-teal/40 p-3">
                      <p className="font-semibold text-almi-ink">Model answer</p>
                      <p className="mt-1 whitespace-pre-line text-almi-text">{r.modelAnswer.text}</p>
                    </div>
                  ) : null}
                  {it.criteria?.length ? (
                    <div className="rounded-lg bg-almi-bg-peach/30 p-3">
                      <p className="font-semibold text-almi-ink">What the answer should do</p>
                      <ul className="list-disc pl-5 text-almi-text">
                        {it.criteria.map((c) => <li key={c}>{c}</li>)}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
          </div>
        );
      })}
    </div>
  );
}

function OnTrack({ yes }: { yes: boolean }) {
  return <span className={`ml-2 font-sans text-xs font-semibold ${yes ? "text-almi-teal" : "text-almi-coral-deep"}`}>{yes ? "on track for a pass" : "not yet"}</span>;
}

function AiLine({ r }: { r?: AiResult }) {
  if (!r) return <p className="text-almi-text-muted">AI feedback: on its way…</p>;
  if (r.status === "empty") return <p className="text-almi-text-muted">AI feedback: no answer was written.</p>;
  if (r.status === "short") return <p className="text-almi-text-muted">AI feedback: the answer is too short to grade (under {MIN_GRADE_CHARS} characters of real words).</p>;
  if (r.status === "unavailable") return <p className="text-almi-text-muted">AI feedback is not available right now. Compare your answer with the points below.</p>;
  if (r.status === "error") return <p className="text-almi-coral-deep">AI feedback: {r.message}</p>;
  const f = r.feedback;
  return (
    <div className="rounded-lg border border-almi-bg-peach p-3">
      <p className="font-semibold text-almi-ink">AI estimate: {f.band}</p>
      <p className="mt-1 text-almi-text">{f.summary}</p>
      {f.strengths.length ? <p className="mt-1 text-almi-text"><span className="font-semibold">Strengths:</span> {f.strengths.join(" · ")}</p> : null}
      {f.improvements.length ? <p className="mt-1 text-almi-text"><span className="font-semibold">To improve:</span> {f.improvements.join(" · ")}</p> : null}
    </div>
  );
}
