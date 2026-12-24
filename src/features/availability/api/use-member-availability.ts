import { useConvexAuth, useQuery } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// A member's availability for Team → "Availability" (admins only; the
// server checks). Loads only while `enabled` (the dialog is open). Skipped
// while signed out.
//
// Errors throw to the Team page's error boundary, taking the page with
// them. Accepted: the only ways this fails are losing admin access or the
// org going inactive, and members.list (the Team page's own adminQuery)
// fails the same way at the same moment; members are never deleted, so a
// listed member's id never goes NOT_FOUND.
export const useMemberAvailability = (memberId: Id<"members">, enabled: boolean) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(
    api.availability.ofMember,
    isAuthenticated && enabled ? { orgId, memberId } : "skip",
  );
  return { data };
};
