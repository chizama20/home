import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type CopyPreview = FunctionReturnType<typeof api.shifts.copyWeekPreview>;

// What "Copy last week" would do (source and target counts), live while
// `enabled` (the confirm dialog is open), so the counts stay current.
// Admins only (the server checks). Errors come back as values, like
// useWeek, so the dialog can explain them instead of crashing the page.
export const useCopyWeekPreview = (homeId: Id<"homes">, fromDate: string, enabled: boolean) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && enabled) {
      request.preview = { query: api.shifts.copyWeekPreview, args: { orgId, homeId, fromDate } };
    }
    return request;
  }, [isAuthenticated, enabled, orgId, homeId, fromDate]);
  const result = useQueries(queries).preview as CopyPreview | Error | undefined;

  if (result instanceof Error) return { data: undefined, error: result, isLoading: false };
  return { data: result, error: null, isLoading: result === undefined };
};
