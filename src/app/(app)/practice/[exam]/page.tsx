// Exam page — lists the skills for one exam (each → a runner) plus its timed mock(s)
// (RR-446: from MOCK_FORMS, at /mock/<form>). Reading/Listening are free; productive skills carry a Pro badge.

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { examBySlug, SKILL_LABELS } from "@/lib/is/registry";
import { MOCK_FORMS } from "@/lib/is/mocks";
import { isFreeSkill } from "@/lib/is/types";
import type { IcelandicSkill, IcelandicTrack } from "@/lib/is/types";

const TRACK_LABEL: Record<IcelandicTrack, string> = {
  CITIZENSHIP: "Citizenship — Ríkisborgarapróf",
  UNIVERSITY: "University of Iceland entrance",
  CEFR: "General Icelandic (CEFR)",
};

export default async function ExamPage({
  params,
}: {
  params: Promise<{ exam: string }>;
}) {
  await requireUser();
  const { exam: examSlug } = await params;
  const exam = examBySlug(examSlug);
  if (!exam) notFound();

  return (
    <div className="space-y-8">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">
          <Link href="/practice" className="hover:underline">
            Choose a test
          </Link>{" "}
          · {TRACK_LABEL[exam.track]}
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-3">
          <h1 className="text-3xl font-semibold text-almi-ink">{exam.name}</h1>
          <span className="rounded-full bg-almi-teal/15 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-almi-teal">
            {exam.cefr}
          </span>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-almi-text">{exam.blurb}</p>
      </header>

      <section>
        <h2 className="text-lg font-semibold text-almi-ink">Practise by skill</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {exam.skills.map((skill: IcelandicSkill) => {
            const free = isFreeSkill(skill);
            const label = SKILL_LABELS[skill];
            return (
              <Link
                key={skill}
                href={`/practice/${exam.slug}/${skill.toLowerCase()}`}
                className="flex flex-col rounded-2xl border border-almi-bg-peach bg-almi-paper p-5 shadow-sm transition hover:border-almi-coral"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-base font-semibold text-almi-ink">{label.en}</h3>
                  {free ? (
                    <span className="rounded-full bg-almi-teal/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-almi-teal">
                      Free
                    </span>
                  ) : (
                    <span className="rounded-full bg-almi-coral px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-almi-ink">
                      Pro
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-almi-text-muted">{label.is}</p>
                <p className="mt-3 text-sm font-semibold text-almi-coral">Practise →</p>
              </Link>
            );
          })}
        </div>
      </section>

      {MOCK_FORMS.filter((f) => f.examSlug === exam.slug).map((f) => (
        <Link
          key={f.slug}
          href={`/mock/${f.slug}`}
          className="block rounded-2xl border border-almi-coral/40 bg-almi-coral/10 p-6 shadow-sm transition hover:border-almi-coral"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span aria-hidden className="text-xl">🏁</span>
                <h2 className="text-lg font-semibold text-almi-ink">{f.name}</h2>
                <span className="rounded-full bg-almi-coral px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-almi-ink">
                  Pro
                </span>
              </div>
              <p className="mt-2 max-w-xl text-sm text-almi-text">
                {f.sections.map((s) => `${s.label} ${s.minutes} min`).join(" · ")}, with a visible countdown; at zero your
                answers are submitted. Raw results at the end: practice, not a real result.
              </p>
            </div>
            <span className="text-sm font-semibold text-almi-coral">Start the mock →</span>
          </div>
        </Link>
      ))}

      <p className="text-xs text-almi-text-muted">
        Original to AlmiIcelandic — never copied from official test material. Every readout is a
        practice estimate.
      </p>
    </div>
  );
}
