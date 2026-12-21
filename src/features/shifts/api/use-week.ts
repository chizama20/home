import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type Week = FunctionReturnType<typeof api.shifts.listWeek>;

type WeekState = {
  // The week to draw. While another week of the same home loads, the last
  // one stays here (with isStale) so the grid doesn't flash a skeleton.
  data: Week | undefined;
  isStale: boolean;
  // Set when the query failed (e.g. NOT_FOUND: the home was archived).
  error: Error | null;
};

// One home's schedule week containing `date` (any local day of it). Admins
// get drafts too; staff get published shifts only (the server decides).
// Errors come back as values, not thrown, so the screen can explain a home
// that was archived while it was open. Skipped while signed out or with no
// home.
export const useWeek = (homeId: Id<"homes"> | null, date: string): WeekState => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && homeId !== null) {
      request.week = { query: api.shifts.listWeek, args: { orgId, homeId, date } };
    }
    return request;
  }, [isAuthenticated, homeId, orgId, date]);
  const result = useQueries(queries).week as Week | Error | undefined;

  const [last, setLast] = useState<{ homeId: Id<"homes">; week: Week } | null>(null);
  if (homeId !== null && result !== undefined && !(result instanceof Error) && last?.week !== result) {
    setLast({ homeId, week: result });
  }

  if (result instanceof Error) return { data: undefined, isStale: false, error: result };
  if (result !== undefined) return { data: result, isStale: false, error: null };
  const previous = last !== null && last.homeId === homeId ? last.week : undefined;
  return { data: previous, isStale: previous !== undefined, error: null };
};
