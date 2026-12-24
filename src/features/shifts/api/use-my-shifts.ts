import { useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type MyWeekData = FunctionReturnType<typeof api.shifts.mine>;

// The caller's own published shifts across every home for the week
// containing `date`. Any member. While another week loads, the last one
// stays (with isStale) so the list doesn't flash a skeleton. Errors throw
// to the page's error boundary (the date is always valid here, so any
// error is unexpected). Skipped while signed out.
export const useMyShifts = (date: string) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const result = useQuery(api.shifts.mine, isAuthenticated ? { orgId, date } : "skip");

  const [last, setLast] = useState<MyWeekData | null>(null);
  if (result !== undefined && last !== result) setLast(result);

  if (result !== undefined) return { data: result, isStale: false };
  return { data: last ?? undefined, isStale: last !== null };
};
