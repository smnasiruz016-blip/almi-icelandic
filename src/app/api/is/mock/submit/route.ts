// RR-446 · mock marking. PAID ONLY, like every AlmiIcelandic mock (the full mock is never part of the free 48 hours).
//
// The browser posts { form, answers: {itemId: {questionId: optionId}} } ONCE, at Finish. The objective questions are
// marked here against the server-held keys (lib/is/mocks.ts), and only then does the reply carry the review material:
// right answers, explanations and listening transcripts. Writing/speaking answers are NOT marked here: the runner sends each one to the existing AI grader
// (/api/is/grade), with its existing limits and free-AI rules.
//
// The old untimed mock posted each item to /api/is/submit; it is retired. A body without a known `form` is a 404 with no
// answer in it, so this route cannot be used as an answer oracle.
//
// One IcelandicAttempt per objective item is saved (best-effort: a database failure never costs the learner the result,
// but it is LOGGED as a clear server error, never swallowed).
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasPaidAccess } from "@/lib/billing/plans";
import { lockedCopy } from "@/lib/billing/free-access";
import { prisma } from "@/lib/prisma";
import { gradeMockObjective, mockFormBySlug } from "@/lib/is/mocks";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  if (!hasPaidAccess(user)) {
    const c = lockedCopy(user);
    return NextResponse.json({ ok: false, error: `${c.title}. ${c.line}`, upgradeUrl: "/pricing" }, { status: 402 });
  }

  let body: { form?: string; answers?: Record<string, Record<string, string>> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 });
  }
  const form = mockFormBySlug(String(body.form ?? ""));
  if (!form) return NextResponse.json({ ok: false, error: "Unknown mock" }, { status: 404 });

  const { marks, reveal } = gradeMockObjective(form, body.answers && typeof body.answers === "object" ? body.answers : {});

  const byItem = new Map<string, { points: number; max: number; response: Record<string, string | null> }>();
  for (const m of marks) {
    const e = byItem.get(m.itemId) ?? { points: 0, max: 0, response: {} };
    e.points += m.correct ? 1 : 0;
    e.max += 1;
    e.response[m.questionId] = m.chosen;
    byItem.set(m.itemId, e);
  }
  if (byItem.size) {
    try {
      await prisma.icelandicAttempt.createMany({
        data: [...byItem].map(([itemId, e]) => ({
          userId: user.id,
          itemId,
          status: "SCORED" as const,
          response: e.response,
          points: e.points,
          maxPoints: e.max,
          readiness: null,
          submittedAt: new Date(),
        })),
      });
    } catch (e) {
      console.error("[is/mock/submit] IcelandicAttempt insert FAILED: the learner's history did not save", e instanceof Error ? e.message : String(e));
    }
  }

  return NextResponse.json({ ok: true, marks, reveal });
}
