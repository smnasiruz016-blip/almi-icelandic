// RR-446 · the list of AlmiIcelandic timed mocks: Ríkisborgarapróf-style A and B, and one short timed mock per language
// exam (HÍ entrance, CEFR A1–C1). Public page (no sign-in needed to read it). The mocks themselves are part of the paid plan.
import Link from "next/link";
import type { Metadata } from "next";
import { MOCK_FORMS, mockItemsOf } from "@/lib/is/mocks";
import { CourseLink } from "@/components/CourseLink";

export const metadata: Metadata = {
  alternates: { canonical: "/mock" },
  title: "Ríkisborgarapróf-style practice tests and timed Icelandic mocks",
  description:
    "Two practice tests in the style of the Icelandic test for citizenship (A1–A2): Hlustun, Lestur, Ritun and Tal, timed, with model answers. Plus short timed mocks for the University of Iceland entrance exam and CEFR A1–C1. Original AlmiIcelandic material.",
};

export default function MockListPage() {
  return (
    <div className="flex flex-1 flex-col bg-almi-bg">
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <p className="text-xs font-bold uppercase tracking-wider text-almi-accent-deep">Mock tests</p>
        <h1 className="mt-2 text-3xl font-semibold text-almi-ink">Ríkisborgarapróf practice tests and timed Icelandic mocks</h1>
        <p className="mt-3 text-sm text-almi-text">
          Timed mocks with a visible countdown; when it reaches zero your answers are submitted. Listening clips play once.
          Speaking answers are typed and graded as text. At the end you see your raw result with the right answers. All
          material is original AlmiIcelandic content. The mocks are part of the $15/month plan; they are practice tests in the
          style of the real ones, not real results.
        </p>
        <div className="mt-5">
          <CourseLink />
        </div>
        <div className="mt-8 space-y-4">
          {MOCK_FORMS.map((f) => {
            const its = mockItemsOf(f);
            const q = its.reduce((n, i) => n + (i.questions?.length ?? 0), 0);
            const t = its.filter((i) => !i.questions).length;
            return (
              <Link key={f.slug} href={`/mock/${f.slug}`} className="block rounded-2xl border border-almi-bg-peach bg-almi-paper p-5 shadow-sm transition hover:border-almi-coral">
                <p className="font-semibold text-almi-ink">{f.name}</p>
                <p className="mt-1 text-sm text-almi-text">
                  {q ? `${q} questions` : ""}
                  {q && t ? " + " : ""}
                  {t ? `${t} writing and speaking tasks` : ""} · {f.sections.map((s) => `${s.label} ${s.minutes} min`).join(" · ")}
                </p>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
