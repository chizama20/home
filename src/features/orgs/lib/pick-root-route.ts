// Where "/" sends a signed-in user.
export type RootRoute =
  | { kind: "loading" }
  | { kind: "org"; slug: string }
  | { kind: "accessEnded"; orgNames: string[] }
  | { kind: "onboarding" };

// Active memberships first: any one goes straight to its org without waiting
// for the ended list. With none, wait for both lists, so someone whose access
// ended never sees onboarding flash first (PLAN.md §11, Dec 20: access-ended
// screen, not onboarding). The org picker for several orgs is Step 5.3.
export function pickRootRoute(
  // undefined while loading.
  memberships: readonly { slug: string }[] | undefined,
  ended: readonly { name: string }[] | undefined,
): RootRoute {
  const first = memberships?.[0];
  if (first) return { kind: "org", slug: first.slug };
  if (memberships === undefined || ended === undefined) return { kind: "loading" };
  if (ended.length > 0) return { kind: "accessEnded", orgNames: ended.map((org) => org.name) };
  return { kind: "onboarding" };
}
