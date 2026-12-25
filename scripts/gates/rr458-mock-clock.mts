// RR-458 · AlmiIcelandic mock: the countdown standard and the entitlement message, proved WITHOUT signing in, without
// Stripe and without a database. The real runner (MockFormRunner) is rendered with states driven through the real clock
// machine (lib/is/mock-clock.ts) on a FAKE clock, and the real access check (mockAccess → hasPaidAccess) is asked about
// test users: a free account, one inside its free 48 hours, a comped test entitlement, and nobody.
//
//   C1 MOCKS     every exam the site offers (ALL_EXAMS) has a mock; every mock part has minutes
//   C2 COUNTDOWN a started part shows its countdown (role="timer") at the part's full time, and it ticks: +1 s and +61 s
//                later the rendered clock says one second / one minute and one second less
//   C3 ZERO      at 0:00 with the learner present: the part locks (every input disabled, answers ignored), the page says
//                "Time is up for this section", answers already given are kept; the mock then moves on to the next part on
//                a fresh clock, and after the last part it goes to marking
//   C4 RELOAD    the run is stored with its deadline; reading it back and resuming keeps the SAME deadline (not reset,
//                not stretched) and the same answers
//   C5 AWAY      a part whose deadline passed while the learner was away is never submitted by itself: resuming shows
//                "Time ran out for this section while you were away" with "Submit what I had" and "Start this section
//                again"; time passing does nothing; only the learner's choice moves it on; "Start this section again"
//                gives a fresh clock and clears only that part's answers
//   C6 RESUME    the start page offers "Resume mock" and "Start a new mock" for an unfinished mock (and only "Start the
//                mock" without one)
//   C7 RESULT    the result page renders after marking: raw result "x of N" per objective part from the server marking,
//                the right answers and the model answers
//   C8 ACCESS    a free account (also inside its free 48 hours) gets "A subscription is needed for the mock tests" with
//                the exact price from the code (PRICE_MONTHLY, which is the price in OFFER_LINE), never the runner; a test
//                entitlement (comp) gets the runner; signed out gets "Sign in"
//
//   npx tsx scripts/gates/rr458-mock-clock.mts              GREEN, or RED with the rule that failed
//   npx tsx scripts/gates/rr458-mock-clock.mts --red=all    each injected fault must turn the gate RED by its own rule
//
// Each module is loaded on its own; a module that does not exist yet (the code before RR-458) fails its rule, not the run.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const tryImport = async (p: string): Promise<Any | null> => { try { return await import(p); } catch { return null; } };

const mocks = await import("../../src/lib/is/mocks");
const registry = await import("../../src/lib/is/registry");
const runnerMod = await import("../../src/components/is/MockFormRunner");
const clockMod = await tryImport("../../src/lib/is/mock-clock");
const accessMod = await tryImport("../../src/lib/is/mock-access");
const cardMod = await tryImport("../../src/components/is/MockLockedCard");
const offer = await import("../../src/lib/billing/offer");

const FORM = mocks.mockFormBySlug("rikisborgaraprof-a")!;
const ITEMS = mocks.mockItemsOf(FORM).map(mocks.toClientItem);
const T0 = Date.UTC(2026, 11, 18, 9, 0, 0);
const MIN = 60_000;

interface World {
  forms: Any[];
  exams: Any[];
  clock: Any | null;
  access: ((u: Any) => string) | null;
  card: ((access: string) => string) | null;
  grade: (f: Any, a: Any) => { marks: Any[]; reveal: Any[] };
  price: string | null;
}

function world(): World {
  return {
    forms: mocks.MOCK_FORMS.map((f) => ({ ...f, sections: f.sections.map((s) => ({ ...s })) })),
    exams: registry.ALL_EXAMS,
    clock: clockMod ? { ...clockMod } : null,
    access: accessMod ? accessMod.mockAccess : null,
    card: cardMod ? (a: string) => renderToStaticMarkup(createElement(cardMod.MockLockedCard, { access: a })) : null,
    grade: mocks.gradeMockObjective,
    price: (offer as Any).PRICE_MONTHLY ?? null,
  };
}

const render = (state?: Any) =>
  renderToStaticMarkup(createElement(runnerMod.MockFormRunner as Any, { form: FORM, items: ITEMS, readSeconds: mocks.LISTEN_READ_SECONDS, startState: state }));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, " ");
const timer = (html: string) => /role="timer"[^>]*>([^<]*)</.exec(html)?.[1] ?? null;
const controls = (html: string) => (html.match(/<(input|textarea)\b[^>]*>/g) ?? []);

function check(w: World): [string, string][] {
  const bad: [string, string][] = [];
  const no = (rule: string, msg: string) => bad.push([rule, msg]);

  // C1
  for (const e of w.exams) if (!w.forms.some((f) => f.exam === e.exam)) no("C1", `the offered exam ${e.name} has no mock`);
  for (const f of w.forms) for (const s of f.sections) if (!(s.minutes > 0)) no("C1", `${f.slug} ${s.skill} has no minutes`);

  // what the runner's own source must hold, whatever the state machine says
  if (!/localStorage/.test(runnerSrc) || !/storageKey\(form\.slug\)/.test(runnerSrc)) no("C4", "the runner does not keep the run in localStorage under the mock's key (a reload starts the clock again)");
  if (!/\{AWAY_NOTICE\}/.test(runnerSrc) || !/\{AWAY_SUBMIT_LABEL\}/.test(runnerSrc) || !/\{AWAY_RESTART_LABEL\}/.test(runnerSrc)) no("C5", "the runner has no \"Time ran out for this section while you were away\" choice");
  if (!/\{RESUME_LABEL\}/.test(runnerSrc) || !/\{NEW_MOCK_LABEL\}/.test(runnerSrc)) no("C6", "the runner never offers \"Resume mock\" / \"Start a new mock\"");
  if (!/\{TIME_UP_NOTICE\}/.test(runnerSrc)) no("C3", "the runner never says \"Time is up for this section\"");

  const c = w.clock;
  if (!c?.makeReducer) {
    for (const r of ["C2", "C3", "C4", "C5", "C6"]) no(r, "the runner has no clock state machine (lib/is/mock-clock.ts makeReducer is missing)");
  } else {
    const steps = FORM.sections.map((s) => ({ key: s.skill, seconds: s.minutes * 60, itemIds: ITEMS.filter((i) => i.skill === s.skill).map((i) => i.id) }));
    const reduce = c.makeReducer(steps);
    const s0 = reduce(c.initialRun(), { t: "start", now: T0 });
    // C2
    const h0 = render(s0);
    if (timer(h0) !== "20:00") no("C2", `a started Hlustun part shows ${JSON.stringify(timer(h0))}, expected "20:00"`);
    const s1 = reduce(s0, { t: "tick", now: T0 + 1000 });
    const s61 = reduce(s1, { t: "tick", now: T0 + 61_000 });
    if (timer(render(s1)) !== "19:59" || timer(render(s61)) !== "18:59") no("C2", `the countdown does not tick: +1 s shows ${timer(render(s1))}, +61 s shows ${timer(render(s61))} (expected 19:59, 18:59)`);
    // C3 · answer one question, then reach 0 with the learner present
    const q = ITEMS.find((i) => i.skill === "LISTENING" && i.questions?.length)!;
    const a1 = reduce(s61, { t: "answer", itemId: q.id, questionId: q.questions![0].id, optionId: q.questions![0].options[0].id });
    const z = reduce(a1, { t: "tick", now: T0 + 20 * MIN });
    const hz = render(z);
    if (z.phase !== "timeup") no("C3", `at 0:00 the part is "${z.phase}", expected "timeup" (locked)`);
    if (!text(hz).includes(c.TIME_UP_NOTICE ?? "Time is up for this section") || c.TIME_UP_NOTICE !== "Time is up for this section") no("C3", "at 0:00 the page does not say \"Time is up for this section\"");
    const ctl = controls(hz);
    if (!ctl.length || ctl.some((x) => !/\bdisabled=""/.test(x))) no("C3", `at 0:00 ${ctl.filter((x) => !/\bdisabled=""/.test(x)).length} of ${ctl.length} inputs are still open`);
    const late = reduce(z, { t: "answer", itemId: q.id, questionId: q.questions![1].id, optionId: q.questions![1].options[0].id });
    if (late.answers[q.id]?.[q.questions![1].id]) no("C3", "an answer given after 0:00 was accepted");
    if (z.answers[q.id]?.[q.questions![0].id] !== q.questions![0].options[0].id) no("C3", "the answer given before 0:00 was lost");
    const n = reduce(z, { t: "end-part", now: T0 + 20 * MIN + 2500 });
    if (n.phase !== "running" || n.idx !== 1 || n.endsAt !== T0 + 20 * MIN + 2500 + 25 * MIN) no("C3", `after "Time is up" the mock is ${n.phase} part ${n.idx}, deadline +${(n.endsAt - T0) / MIN} min; expected running part 1 (Lestur) on a fresh 25-minute clock`);
    if (n.answers[q.id]?.[q.questions![0].id] !== q.questions![0].options[0].id) no("C3", "moving on dropped the answers already given");
    let L: Any = n;
    for (let i = 1; i < steps.length; i++) { L = reduce(L, { t: "tick", now: L.endsAt }); L = reduce(L, { t: "end-part", now: L.now + 2500 }); }
    if (L.phase !== "marking") no("C3", `after the last part reaches 0 the mock is "${L.phase}", expected "marking"`);
    // C4 · stored, read back after a reload 5 minutes in, resumed: same deadline
    const mid = reduce(a1, { t: "tick", now: T0 + 5 * MIN });
    const raw = JSON.stringify(c.toSaved(mid, FORM.slug, steps));
    const back = c.parseRun(raw, FORM.slug, steps);
    if (!back || back.endsAt !== mid.endsAt) no("C4", `the stored run does not keep the deadline (stored ${raw?.slice(0, 60)}, read back ${JSON.stringify(back?.endsAt)})`);
    else {
      const intro = reduce(c.initialRun(), { t: "found", run: back });
      const r = reduce(intro, { t: "resume", now: T0 + 6 * MIN });
      if (r.phase !== "running" || r.endsAt !== mid.endsAt || timer(render(r)) !== "14:00") no("C4", `after a reload the part is ${r.phase}, clock ${timer(render(r))}; expected running with 14:00 left (deadline kept)`);
      if (r.answers[q.id]?.[q.questions![0].id] !== q.questions![0].options[0].id) no("C4", "after a reload the answers are gone");
    }
    if (c.parseRun("{\"v\":1,\"form\":\"cefr-a1-timed\",\"idx\":0}", FORM.slug, steps) !== null) no("C4", "a stored run of another mock is accepted");
    // C5 · the deadline passed while away (the learner comes back 3 hours later)
    if (back) {
      const intro = reduce(c.initialRun(), { t: "found", run: back });
      const aw = reduce(intro, { t: "resume", now: T0 + 180 * MIN });
      const ha = render(aw);
      if (aw.phase !== "away") no("C5", `coming back after the deadline the mock is "${aw.phase}", expected "away" (ask, never submit)`);
      for (const want of ["Time ran out for this section while you were away", "Submit what I had", "Start this section again"])
        if (!text(ha).includes(want)) no("C5", `coming back after the deadline the page does not show "${want}"`);
      if (/Finish &amp; see my results|End this part/.test(ha)) no("C5", "the away screen still offers Finish / End this part");
      let idle: Any = aw;
      for (const t of [181, 240, 600]) idle = reduce(idle, { t: "tick", now: T0 + t * MIN });
      if (idle.phase !== "away" || idle.idx !== aw.idx) no("C5", `time passing on the away screen moved the mock to ${idle.phase} part ${idle.idx} without the learner's choice`);
      const sub = reduce(aw, { t: "away-submit", now: T0 + 181 * MIN });
      if (sub.phase !== "running" || sub.idx !== 1) no("C5", `"Submit what I had" gives ${sub.phase} part ${sub.idx}, expected the next part running`);
      if (sub.answers[q.id]?.[q.questions![0].id] !== q.questions![0].options[0].id) no("C5", "\"Submit what I had\" dropped the answers");
      const rs = reduce(aw, { t: "away-restart", now: T0 + 181 * MIN });
      if (rs.phase !== "running" || rs.idx !== 0 || rs.endsAt !== T0 + 181 * MIN + 20 * MIN) no("C5", `"Start this section again" gives ${rs.phase} part ${rs.idx}, deadline +${(rs.endsAt - T0) / MIN} min; expected part 0 on a fresh 20-minute clock`);
      if (rs.answers[q.id]) no("C5", "\"Start this section again\" kept the part's old answers");
      // the last part expired while away: still a question, never marking
      const lastRun = { ...back, idx: steps.length - 1, section: steps[steps.length - 1].key };
      const al = reduce(reduce(c.initialRun(), { t: "found", run: lastRun }), { t: "resume", now: back.endsAt + MIN });
      if (al.phase !== "away") no("C5", `the last part expired while away gives "${al.phase}", expected "away" (it was submitted silently)`);
    }
    // C6
    const hi = render(reduce(c.initialRun(), { t: "found", run: back }));
    if (!text(hi).includes("Resume mock") || !text(hi).includes("Start a new mock")) no("C6", "an unfinished mock is not offered as \"Resume mock\" / \"Start a new mock\"");
    const fresh = render(c.initialRun());
    if (!text(fresh).includes("Start the mock") || text(fresh).includes("Resume mock")) no("C6", "the start page without an unfinished mock is wrong");
  }

  // C7
  const ans: Record<string, Record<string, string>> = {};
  let right = 0;
  for (const it of mocks.mockItemsOf(FORM)) for (const qq of it.questions ?? []) { ans[it.id] = { ...(ans[it.id] ?? {}), [qq.id]: qq.answer }; right++; }
  const { marks, reveal } = w.grade(FORM, ans);
  const Review = (runnerMod as Any).Review;
  if (!Review) no("C7", "the result view (Review) cannot be rendered on its own");
  else {
    const hr = text(renderToStaticMarkup(createElement(Review, { form: FORM, items: ITEMS, marks, reveal: new Map(reveal.map((r: Any) => [r.itemId, r])), ai: {}, answers: ans, texts: {} })));
    if (!hr.includes("your raw results")) no("C7", "the result page does not render");
    for (const s of FORM.sections) {
      const its = ITEMS.filter((i) => i.skill === s.skill && i.objective);
      const nq = its.reduce((k, i) => k + (i.questions?.length ?? 0), 0);
      if (nq && !hr.includes(`${nq} of ${nq}`)) no("C7", `${s.labelIs}: the result does not show "${nq} of ${nq}" for an all-right answer sheet`);
    }
    if (marks.length !== right) no("C7", `the server marked ${marks.length} questions, expected ${right}`);
    if (!hr.includes("(right answer)") || !hr.includes("Model answer")) no("C7", "the result page shows no right answers or model answers");
  }

  // C8
  if (!w.access || !w.card) no("C8", "there is no single mock access check with its own \"subscription needed\" card (lib/is/mock-access.ts, MockLockedCard)");
  else {
    const now = Date.now();
    const base = { email: "learner@example.test", emailVerified: new Date(now - 30 * 86400000), subscriptionStatus: null, subscriptionCurrentPeriodEnd: null, compProUntil: null };
    const free = { ...base, createdAt: new Date(now - 30 * 86400000) };
    const taste = { ...base, createdAt: new Date(now - 3600000) };
    const comp = { ...base, createdAt: new Date(now - 30 * 86400000), compProUntil: new Date(now + 86400000) };
    if (w.access(free) !== "subscription-needed") no("C8", `a free account gets "${w.access(free)}", expected "subscription-needed"`);
    if (w.access(taste) !== "subscription-needed") no("C8", `an account inside its free 48 hours gets "${w.access(taste)}" (the mocks are not part of the free 48 hours)`);
    if (w.access(comp) !== "open") no("C8", `a test entitlement (comp) gets "${w.access(comp)}", expected "open"`);
    if (w.access(null) !== "signed-out") no("C8", `nobody signed in gets "${w.access(null)}", expected "signed-out"`);
    const price = w.price;
    if (!price || !offer.OFFER_LINE.includes(`Then ${price}.`)) no("C8", `the price constant ${JSON.stringify(price)} is not the price in the offer line "${offer.OFFER_LINE}"`);
    const card = text(w.card("subscription-needed"));
    if (!card.includes("A subscription is needed for the mock tests")) no("C8", "the free plan's card does not say a subscription is needed");
    if (!price || !card.includes(price)) no("C8", `the free plan's card does not show the price ${price}: "${card.trim().slice(0, 160)}"`);
    if (!card.includes("not part of the free 48 hours")) no("C8", "the free plan's card does not say the mocks are not in the free 48 hours");
    if (/Start the mock|role="timer"/.test(card)) no("C8", "the free plan's card holds the runner");
    if (!text(w.card("signed-out")).includes("Sign in to sit the mock")) no("C8", "signed out, the card does not ask to sign in");
  }
  return bad;
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
const runnerSrc = readFileSync(join(import.meta.dirname, "..", "..", "src", "components", "is", "MockFormRunner.tsx"), "utf8");

const wrap = (w: World, fn: (reduce: Any) => Any) => { const mk = w.clock.makeReducer; w.clock.makeReducer = (steps: Any) => fn(mk(steps)); };
const FAULTS: Record<string, [string, (w: World) => void]> = {
  "exam-no-mock": ["C1", (w) => { w.forms = w.forms.filter((f) => f.exam !== "CEFR_B2"); }],
  "no-minutes": ["C1", (w) => { w.forms[3].sections[1].minutes = 0; }],
  "clock-frozen": ["C2", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "tick" && a.now < s.endsAt ? s : r(s, a)))],
  "no-zero": ["C3", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "tick" ? { ...s, now: a.now } : r(s, a)))],
  "late-answer": ["C3", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "answer" ? { ...s, answers: { ...s.answers, [a.itemId]: { ...(s.answers[a.itemId] ?? {}), [a.questionId]: a.optionId } } } : r(s, a)))],
  "zero-submits": ["C3", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "end-part" ? { ...s, phase: "marking" } : r(s, a)))],
  "reload-resets": ["C4", (w) => { const p = w.clock.parseRun; w.clock.parseRun = (...x: Any[]) => { const r = p(...x); return r && { ...r, endsAt: r.endsAt + 5 * MIN }; }; }],
  "no-save": ["C4", (w) => { w.clock.toSaved = () => null; }],
  "away-submits": ["C5", (w) => wrap(w, (r) => (s: Any, a: Any) => { const o = r(s, a); return o.phase === "away" ? { ...o, phase: "marking" } : o; })],
  "away-ticks-on": ["C5", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "tick" && s.phase === "away" ? r(s, { t: "away-submit", now: a.now }) : r(s, a)))],
  "restart-old-clock": ["C5", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "away-restart" ? { ...r(s, a), endsAt: s.endsAt } : r(s, a)))],
  "no-resume": ["C6", (w) => wrap(w, (r) => (s: Any, a: Any) => (a.t === "found" ? s : r(s, a)))],
  "no-result": ["C7", (w) => { w.grade = (f, a) => ({ ...mocks.gradeMockObjective(f, a), marks: [] }); }],
  "free-gets-runner": ["C8", (w) => { const a = w.access!; w.access = (u) => (u ? "open" : a(u)); }],
  "price-drift": ["C8", (w) => { const c = w.card!; w.card = (a) => c(a).replace(/\$15\/month/g, "$10/month"); }],
  "no-access-check": ["C8", (w) => { w.access = null; }],
};

const red = process.argv.find((a) => a.startsWith("--red="))?.slice(6);
if (red) {
  const names = red === "all" ? Object.keys(FAULTS) : red.split(",");
  let ok = 0;
  for (const n of names) {
    const [rule, inject] = FAULTS[n];
    const w = world();
    inject(w);
    const hit = check(w).filter(([r]) => r === rule);
    if (hit.length) { ok++; console.log(`RED   --red=${n.padEnd(17)} → ${rule}  ${hit[0][1]}`); } else console.log(`✗ --red=${n} did NOT turn ${rule} red`);
  }
  if (ok !== names.length) process.exit(1);
  console.log(`✓ all ${ok} injected fault(s) turned the gate RED by their own rule`);
} else {
  const w = world();
  console.log(`=== RR-458 mock clock + access gate — ${w.exams.length} offered exams · ${w.forms.length} mocks · runner driven on a fake clock (${FORM.slug}) ===`);
  const bad = check(w);
  if (bad.length) { for (const [r, m] of bad.slice(0, 40)) console.error(`✗ ${r}  ${m}`); console.error(`RED — ${bad.length} problem(s)`); process.exit(1); }
  console.log("✓ C1 every exam has a timed mock · C2 countdown shown and ticking · C3 zero locks, says so, moves on, marks · C4 deadline survives a reload · C5 away-expiry asks, never submits · C6 Resume / Start new · C7 result page · C8 free plan sees \"subscription needed\" + price, test entitlement gets the runner");
}
