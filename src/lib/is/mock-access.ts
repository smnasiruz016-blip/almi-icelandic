// RR-458 · who may sit a mock, decided in ONE place for the mock page (the marking route uses the same hasPaidAccess).
// The mocks are paid-only and never part of the free 48 hours. A free account sees an honest "subscription needed" card
// that quotes the price from the offer (PRICE_MONTHLY), never a runner that would fail at Finish.
import type { User } from "@prisma/client";
import { hasPaidAccess } from "@/lib/billing/plans";
import { PRICE_MONTHLY, UNLOCK_LABEL } from "@/lib/billing/offer";

export type MockAccess = "signed-out" | "subscription-needed" | "open";
type AccessUser = Pick<User, "email" | "emailVerified" | "subscriptionStatus" | "subscriptionCurrentPeriodEnd" | "compProUntil">;

export function mockAccess(user: AccessUser | null): MockAccess {
  if (!user) return "signed-out";
  return hasPaidAccess(user) ? "open" : "subscription-needed";
}

/** The words of the card a learner sees instead of the runner. */
export function mockLockedCopy(access: Exclude<MockAccess, "open">) {
  return access === "signed-out"
    ? {
        title: "Sign in to sit the mock",
        line: `The mock tests are part of the AlmiIcelandic subscription, ${PRICE_MONTHLY}. Cancel anytime.`,
        cta: "Log in",
        href: "/login",
      }
    : {
        title: "A subscription is needed for the mock tests",
        line: `Your account is on the free plan. The mock tests are part of the AlmiIcelandic subscription, ${PRICE_MONTHLY}, with every practice skill; they are not part of the free 48 hours. Cancel anytime.`,
        cta: UNLOCK_LABEL,
        href: "/pricing",
      };
}
