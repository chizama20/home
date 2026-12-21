import type { Doc } from "../../../../convex/_generated/dataModel";

// /onboarding/home for one org: the first-home step after approval.
export const ONBOARDING_HOME_PARAM = "org";

export const onboardingHomePath = (slug: string) =>
  `/onboarding/home?${ONBOARDING_HOME_PARAM}=${encodeURIComponent(slug)}`;

export type OnboardingOrg =
  | { kind: "loading" }
  | { kind: "org"; slug: string }
  // No org this step can be for: back to "/", which routes them on.
  | { kind: "root" };

interface Membership {
  slug: string;
  role: Doc<"members">["role"];
  status: Doc<"orgs">["status"];
}

// Which org /onboarding/home adds the first home to. Only an approved org
// the person administers qualifies. A ?org= slug must be one of those; one
// that isn't (stale, mistyped, someone else's) goes to "/" rather than
// quietly switching orgs. Without a slug, the single qualifying org is the
// obvious one. With none, or several, there is nothing safe to guess
// (PLAN.md §12 Step 5).
export function pickOnboardingOrg(
  // undefined while loading.
  memberships: readonly Membership[] | undefined,
  slug: string | undefined,
): OnboardingOrg {
  if (memberships === undefined) return { kind: "loading" };
  const eligible = memberships.filter(
    (membership) => membership.role === "admin" && membership.status === "approved",
  );
  if (slug !== undefined) {
    const requested = eligible.find((membership) => membership.slug === slug);
    return requested ? { kind: "org", slug: requested.slug } : { kind: "root" };
  }
  const [only] = eligible;
  if (eligible.length === 1 && only) return { kind: "org", slug: only.slug };
  return { kind: "root" };
}
