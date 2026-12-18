// RR-458 · the card shown instead of the mock runner: signed out, or signed in on the free plan ("subscription needed",
// with the price from the offer). Words from mockLockedCopy (lib/is/mock-access.ts).
import Link from "next/link";
import { mockLockedCopy, type MockAccess } from "@/lib/is/mock-access";

export function MockLockedCard({ access }: { access: Exclude<MockAccess, "open"> }) {
  const c = mockLockedCopy(access);
  return (
    <div className="rounded-2xl border border-almi-bg-peach bg-almi-paper p-6" data-mock-access={access}>
      <p className="font-semibold text-almi-ink">{c.title}</p>
      <p className="mt-1 text-sm text-almi-text">{c.line}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Link href={c.href} className="rounded-full bg-almi-coral px-5 py-2 font-semibold text-almi-ink">{c.cta}</Link>
        {access === "signed-out" ? (
          <Link href="/pricing" className="rounded-full border border-almi-bg-peach px-5 py-2 font-semibold text-almi-ink">See pricing</Link>
        ) : null}
      </div>
    </div>
  );
}
