// RR-446 · the old untimed, self-rated mock is retired. Each exam's timed mock now lives at /mock/<form> (a countdown,
// auto-submit, listening that plays once, AI-graded writing and speaking). This address redirects there.
import { permanentRedirect } from "next/navigation";
import { MOCK_FORMS } from "@/lib/is/mocks";

export default async function OldMockPage({ params }: { params: Promise<{ exam: string }> }) {
  const { exam } = await params;
  const form = MOCK_FORMS.find((f) => f.examSlug === exam);
  permanentRedirect(form ? `/mock/${form.slug}` : "/mock");
}
