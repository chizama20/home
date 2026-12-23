import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { keepPreviousList, type KeptList } from "@/features/shifts/lib/open-shifts-query";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { MyHours, PunchList } from "../types";

type Loaded<T> = {
  // While another week loads, the last one stays (isStale) so the page
  // doesn't flash a skeleton.
  data: T | undefined;
  isStale: boolean;
  error: Error | null;
};

// One query with errors as values and the last result kept while the
// arguments change, scoped by `key` (never another home's list).
function useKeptQuery<T>(name: string, request: RequestForQueries, key: string): Loaded<T> {
  const result = useQueries(request)[name] as T | Error | undefined;
  const [kept, setKept] = useState<KeptList<T>>(null);
  const shown = keepPreviousList(result, kept, key);
  if (shown.kept !== kept) setKept(shown.kept);
  return { data: shown.data, isStale: result === undefined && shown.data !== undefined, error: shown.error };
}

// "My hours": the caller's punches in the org week containing `date`.
// Any member. Skipped while signed out.
export const useMyHours = (date: string): Loaded<MyHours> => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const request = useMemo(() => {
    const r: RequestForQueries = {};
    if (isAuthenticated) r.mine = { query: api.punches.mine, args: { orgId, date } };
    return r;
  }, [isAuthenticated, orgId, date]);
  return useKeptQuery<MyHours>("mine", request, orgId);
};

// The admin punch list: one home's punches in the org week containing
// `date`. Admins only (the server checks). Skipped with no home.
export const usePunchList = (homeId: Id<"homes"> | null, date: string): Loaded<PunchList> => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const request = useMemo(() => {
    const r: RequestForQueries = {};
    if (isAuthenticated && role === "admin" && homeId !== null) {
      r.list = { query: api.punches.list, args: { orgId, homeId, date } };
    }
    return r;
  }, [isAuthenticated, role, orgId, homeId, date]);
  return useKeptQuery<PunchList>("list", request, `${orgId}:${homeId ?? ""}`);
};
