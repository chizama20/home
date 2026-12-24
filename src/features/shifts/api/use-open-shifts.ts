import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import {
  keepPreviousList,
  nextQueryNow,
  upcomingOpenShifts,
  type KeptList,
} from "../lib/open-shifts-query";

export type OpenShifts = FunctionReturnType<typeof api.shifts.openShifts>;

// The org's upcoming published open shifts at every home, soonest first
// (at most 100, `truncated` past that), each with the caller's pending
// claim and a "You're working then" hint. `clientNow` is the page's clock;
// started shifts are hidden by it on every tick. The server's `now` only
// moves once the soonest shift has started (nextQueryNow), so the
// subscription isn't replaced each minute; while a new one loads, the last
// list stays up. Errors come back as values so the screen can explain them
// in place. Skipped while signed out.
export const useOpenShifts = (clientNow: number) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const [queryNow, setQueryNow] = useState(clientNow);
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.open = { query: api.shifts.openShifts, args: { orgId, now: queryNow } };
    }
    return request;
  }, [isAuthenticated, orgId, queryNow]);
  const result = useQueries(queries).open as OpenShifts | Error | undefined;

  const [kept, setKept] = useState<KeptList<OpenShifts>>(null);
  const shown = keepPreviousList(result, kept, orgId);
  if (shown.kept !== kept) setKept(shown.kept);

  const next = nextQueryNow(queryNow, clientNow, shown.data?.shifts);
  if (next !== queryNow) setQueryNow(next);

  if (shown.data === undefined) return { data: undefined, error: shown.error };
  return {
    data: { ...shown.data, shifts: upcomingOpenShifts(shown.data.shifts, clientNow) },
    error: null,
  };
};
