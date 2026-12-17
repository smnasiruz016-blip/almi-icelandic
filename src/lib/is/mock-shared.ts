// RR-446 · constants the mock RUNNER (a client component) needs. Kept apart from mocks.ts, which reads the item bundles
// from disk (fs) and must never be bundled for the browser.

/** The PRACTICE line (AlmiIcelandic's own, stated on the page; the real test publishes no number): an objective part is
 *  "on track for a pass" at 70% or more; writing and speaking when every task's AI estimate is CLEAR or BORDERLINE. */
export const PRACTICE_LINE = {
  objectiveShare: 0.7,
  text: "AlmiIcelandic's practice line: 7 of 10 (70%) or more in Lestur and Hlustun, and every Ritun and Tal task CLEAR or BORDERLINE in the AI estimate. The real test gives no grade, only pass or not pass, and publishes no fixed number of correct answers.",
};
