// Where "/" sends a signed-in user.
export type RootRoute =
  | { kind: "loading" }
  | { kind: "org"; slug: string }
  | { kind: "picker" }
  | { kind: "accessEnded"; orgNames: string[] }
  | { kind: "onboarding" };

interface RootRouteInput {
  // Active memberships; undefined while loading.
  memberships: readonly { orgId: string; slug: string }[] | undefined;
  // Names of orgs whose membership was deactivated; undefined while loading.
  ended: readonly { name: string }[] | undefined;
  // The org this person last landed in on this device: undefined until it
  // can be read, null when there is none.
  lastOrgId: string | null | undefined;
  // "Switch organization" from the account menu: show the picker even when
  // a last org is remembered.
  pick: boolean;
}

// One active membership goes straight to its org, without waiting for the
// ended list or the last org. Several go to the last org used on this device
// if it is still one of them, else to the picker (PLAN.md §11, Dec 20). Orgs
// that aren't approved route like any other; their own URL shows the pending
// org, rejected or suspended screen. With no memberships, wait for both
// lists, so someone whose access ended never sees onboarding flash first.
export function pickRootRoute({
  memberships,
  ended,
  lastOrgId,
  pick,
}: RootRouteInput): RootRoute {
  if (memberships === undefined) return { kind: "loading" };

  const [only] = memberships;
  if (memberships.length === 1 && only) return { kind: "org", slug: only.slug };

  if (memberships.length > 1) {
    if (pick) return { kind: "picker" };
    if (lastOrgId === undefined) return { kind: "loading" };
    const last = memberships.find((membership) => membership.orgId === lastOrgId);
    return last ? { kind: "org", slug: last.slug } : { kind: "picker" };
  }

  if (ended === undefined) return { kind: "loading" };
  if (ended.length > 0) return { kind: "accessEnded", orgNames: ended.map((org) => org.name) };
  return { kind: "onboarding" };
}
