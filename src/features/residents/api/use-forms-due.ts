import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type DueDates = FunctionReturnType<typeof api.residents.dueDatesForHome>;

// The admin Dash's due dates for one home: no ids, no names, not logged.
// Errors are values (the Dash card is a convenience; the Residents page
// explains failures). Nothing for staff.
export function useFormsDue(homeId: Id<"homes"> | null) {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && role === "admin" && homeId !== null) {
      request.due = { query: api.residents.dueDatesForHome, args: { orgId, homeId } };
    }
    return request;
  }, [isAuthenticated, role, orgId, homeId]);
  const result = useQueries(queries).due as DueDates | Error | undefined;
  return result instanceof Error ? undefined : result;
}
