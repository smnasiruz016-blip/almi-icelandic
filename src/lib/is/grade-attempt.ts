// Server-authoritative grading for one practice attempt.
//
// The client posts an itemId and its response. Nothing else is believed. The item — and
// its answer key — is re-loaded here by id (getItemById), so a client-supplied key is
// never trusted and the key never has to ship in the served payload at all.
//
// WHAT THIS REPLACED. /api/is/submit used to destructure `answer` straight off the
// request body and call `gradeObjective(answer, response)`. The browser posted the key
// and the server marked against it, so any POST could score 100% — and `maxPoints` came
// from the body too, so the client set both the score and its denominator. Every
// IcelandicAttempt.points ever written by that path was client-asserted. (In practice none
// were: the runner never sent an itemId, so the persistence branch was dead code — the
// grading was forgeable AND nothing was recorded.)
//
// The item's correct answer is returned to the CALLER, which decides whether to
// disclose it. On the practice path it is revealed after the learner commits; a mock
// route would withhold it. That split is decided by WHICH ROUTE runs, never by a
// client flag — a flag is just another thing the browser gets to choose.

import { hasPaidAccess } from "@/lib/billing/plans";
import { hasPracticeAccess, lockedCopy } from "@/lib/billing/free-access";
import { prisma } from "@/lib/prisma";
import { gradeObjective } from "@/lib/is/grading";
import { getItemById } from "@/lib/is/items";
import { isMockItemId } from "@/lib/is/mocks";
import { isObjectiveTask, isFreeSkill } from "@/lib/is/types";
import type { ObjectiveAnswer } from "@/lib/is/types";

type PaidUser = Parameters<typeof hasPaidAccess>[0] & { id: string };

/** EVERYTHING THE CLIENT MAY SAY: which item, what the learner did, and — for a
 *  productive task the learner grades themselves — their own honest rating.
 *  No key, no maxPoints, no taskType, no exam. Those are the server's to know. */
export interface AttemptBody {
  itemId?: string;
  response?: unknown;
  selfScore?: number | string | null;
}

export type GradeOutcome =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      points: number;
      maxPoints: number;
      correct: boolean;
      selfScore: number | string | null;
      /** The item's correct answer — callers reveal this ONLY on the practice path. */
      correctAnswer: ObjectiveAnswer | null;
    };

export async function gradeAttempt(body: AttemptBody, user: PaidUser): Promise<GradeOutcome> {
  const itemId = typeof body.itemId === "string" ? body.itemId : "";
  if (!itemId) return { ok: false, status: 400, error: "Missing itemId" };

  // RR-446: a knowledge-test mock question is marked only by /api/is/mock/submit, as part of its whole form (which reveals
  // nothing before Finish). Posted here it would be a per-question answer oracle, so it is refused.
  if (isMockItemId(itemId)) return { ok: false, status: 400, error: "This task belongs to a mock; finish the mock to see results." };

  const item = getItemById(itemId);
  if (!item) return { ok: false, status: 404, error: "Unknown item" };

  // Derived from the SERVER-LOADED item, not from the request. These drove the paid
  // gate as well as the scoring, so a client that declared `skill: "READING"` on a
  // productive task used to walk straight through the Pro check.
  const objective = isObjectiveTask(item.taskType);
  const productive = !objective || !isFreeSkill(item.skill);

  // RR-397: saving a productive answer with the learner's OWN rating uses no AI, so it is open to paid users and inside the
  // free 48 hours (no card). AI feedback has its own door (aiGate in /api/is/grade). Reading/Listening stay free, as before.
  if (productive && !hasPracticeAccess(user)) {
    const c = lockedCopy(user);
    return { ok: false, status: 402, error: `${c.title}. ${c.line}` };
  }

  let points = 0;
  let maxPoints = 0;
  let correct = false;
  let readiness: string | null = null;
  const selfScore = body.selfScore ?? null;

  if (objective && item.answer) {
    // Graded against the SERVER-held key. The response is the only thing from the body.
    const graded = gradeObjective(item.answer, body.response);
    points = graded.points;
    maxPoints = graded.maxPoints;
    correct = maxPoints > 0 && points === maxPoints;
    readiness = correct ? "CLEAR" : "BELOW";
  } else {
    readiness = typeof selfScore === "string" ? selfScore : null;
  }

  // Persistence uses the VALIDATED id: by this point it has resolved to a real served
  // item, so an attempt row cannot record an id the bank does not have. RR-399 A1:
  // itemId is a plain id (no foreign key), so this write saves the learner's history.
  // A database failure is logged loudly and never costs the learner their result.
  try {
    await prisma.icelandicAttempt.create({
      data: {
        userId: user.id,
        itemId,
        status: objective ? "SCORED" : "EVALUATED",
        response: (body.response ?? { selfScore }) as object,
        points: objective ? points : null,
        maxPoints: objective ? maxPoints : null,
        readiness,
        submittedAt: new Date(),
      },
    });
  } catch (e) {
    console.error("[is/submit] ATTEMPT NOT SAVED", { userId: user.id, itemId, error: e instanceof Error ? e.message : String(e) });
  }

  return { ok: true, points, maxPoints, correct, selfScore, correctAnswer: objective ? item.answer : null };
}
