// RR-446 · one mock. Signed out: what the mock is, and sign in. Signed in without the paid plan: the unlock card (mocks
// are never part of the free 48 hours, as before RR-446). Paid: the runner, which receives the items WITHOUT keys,
// explanations or transcripts (toClientItem).
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { mockAccess } from "@/lib/is/mock-access";
import { MockLockedCard } from "@/components/is/MockLockedCard";
import { LISTEN_READ_SECONDS, MOCK_FORMS, PRACTICE_LINE, mockFormBySlug, mockItemsOf, toClientItem } from "@/lib/is/mocks";
import { MockFormRunner } from "@/components/is/MockFormRunner";

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return MOCK_FORMS.map((f) => ({ form: f.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ form: string }> }): Promise<Metadata> {
  const f = mockFormBySlug((await params).form);
  return f ? { title: `${f.name} · ${f.kind}`, description: `${f.name} · ${f.kind}: a timed practice test with original AlmiIcelandic tasks. Practice only, never a result of the real exam.`, alternates: { canonical: `/mock/${f.slug}` } } : {};
}

export default async function MockFormPage({ params }: { params: Promise<{ form: string }> }) {
  const form = mockFormBySlug((await params).form);
  if (!form) notFound();
  const user = await getCurrentUser();
  const access = mockAccess(user);
  const items = mockItemsOf(form);
  const total = form.sections.reduce((n, s) => n + s.minutes, 0);
  const citizenship = form.practiceLine;
  const qCount = items.reduce((n, i) => n + (i.questions?.length ?? 0), 0);

  return (
    <div className="flex flex-1 flex-col bg-almi-bg">
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          <Link href="/mock" className="hover:underline">Mock tests</Link> · {form.name}
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-almi-ink">{form.name}</h1>
        {citizenship ? (
          <p className="mt-3 text-sm text-almi-text">
            A practice test in the style of the Icelandic test for citizenship (Íslenskupróf vegna ríkisborgararéttar, A1–A2), in
            its order: Hlustun, Lestur, Ritun, Tal. {qCount} questions with three options plus 2 writing and 4 speaking tasks,
            {" "}{total}{" "}minutes of practice timing (not the real test&rsquo;s minutes). A visible countdown per part; at zero the
            part moves on. At the end: your result per part with the right answers and explanations, AI feedback on your
            writing and speaking, and a model answer for each task. {PRACTICE_LINE.text} Original AlmiIcelandic material;
            never an official result.
          </p>
        ) : (
          <p className="mt-3 text-sm text-almi-text">
            {form.sections.length} timed parts, {total}{" "}minutes in all: a short practice mock, not the length of the real
            test. A visible countdown per part; at zero your answers are submitted. Raw results at the end, with the right
            answers and AI feedback on your writing and speaking. Practice only: not a real result and not a pass or fail.
          </p>
        )}
        <ul className="mt-3 space-y-0.5 text-sm text-almi-text">
          {form.sections.map((s) => {
            const its = items.filter((i) => i.skill === s.skill);
            const q = its.reduce((n, i) => n + (i.questions?.length ?? 0), 0);
            return (
              <li key={s.skill}>
                {s.labelIs} · {s.label}: {q ? `${q} questions` : `${its.length} tasks`}, {s.minutes} minutes
              </li>
            );
          })}
        </ul>
        {form.sections.some((s) => s.skill === "LISTENING") ? (
          <p className="mt-3 text-xs text-almi-text-muted">Listening is audio only and each clip plays once.</p>
        ) : null}
        {form.sections.some((s) => s.skill === "SPEAKING") ? (
          <p className="mt-3 text-xs text-almi-text-muted">
            Speaking answers are typed: you write what you would say, and the AI grades it as text (not your pronunciation).
          </p>
        ) : null}

        <div className="mt-8">
          {/* RR-458: mockAccess() is the paid-access check, the same one /api/is/mock/submit makes */}
          {access === "open" ? (
            <MockFormRunner form={form} items={items.map(toClientItem)} readSeconds={LISTEN_READ_SECONDS} />
          ) : (
            <MockLockedCard access={access} />
          )}
        </div>
      </main>
    </div>
  );
}
