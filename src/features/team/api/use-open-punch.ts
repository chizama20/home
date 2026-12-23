import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type MemberOpenPunch = FunctionReturnType<typeof api.punches.openOf>;

// A member's open clock-in (punches.openOf), for the deactivate dialog's
// warning. Admins only; skipped with no member. undefined while loading.
// A failed read gives null: the warning is advice, and deactivating works
// (and flags the punch) either way.
export const useOpenPunch = (memberId: Id<"members"> | null): MemberOpenPunch | undefined => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && role === "admin" && memberId !== null) {
      request.openOf = { query: api.punches.openOf, args: { orgId, memberId } };
    }
    return request;
  }, [isAuthenticated, role, orgId, memberId]);
  const result = useQueries(queries).openOf as MemberOpenPunch | Error | undefined;
  return result instanceof Error ? null : result;
};
