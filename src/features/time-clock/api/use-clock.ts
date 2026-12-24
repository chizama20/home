import { useCallback, useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { keepPreviousList, type KeptList } from "@/features/shifts/lib/open-shifts-query";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { myClockEvents, nextClockQueryNow, toMinute } from "../lib/clock-query";
import type { MyClock, WhoIsOn } from "../types";

type Live<T> = { data: T | undefined; error: Error | null };

// One time-clock query: errors as values, the last answer kept (for the
// same `key`) while a new `now` loads, and `now` moved only as
// nextClockQueryNow says so the subscription isn't replaced every minute.
// `build` must be stable (useCallback).
function useClockQuery<T>(
  build: (now: number) => RequestForQueries[string] | null,
  key: string,
  clientNow: number,
  events: (data: T | undefined) => number[],
): Live<T> {
  const [queryNow, setQueryNow] = useState(() => toMinute(clientNow));
  const queries = useMemo<RequestForQueries>(() => {
    const out: RequestForQueries = {};
    const request = build(queryNow);
    if (request !== null) out.q = request;
    return out;
  }, [build, queryNow]);
  const result = useQueries(queries).q as T | Error | undefined;

  const [kept, setKept] = useState<KeptList<T>>(null);
  const shown = keepPreviousList(result, kept, key);
  if (shown.kept !== kept) setKept(shown.kept);

  const next = nextClockQueryNow(queryNow, clientNow, events(shown.data));
  if (next !== queryNow) setQueryNow(next);

  return { data: shown.data, error: shown.error };
}

const noEvents = () => [];

// The caller's clock card (punches.myClock). Any member; skipped while
// signed out.
export const useMyClock = (clientNow: number): Live<MyClock> => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const build = useCallback(
    (now: number) => (isAuthenticated ? { query: api.punches.myClock, args: { orgId, now } } : null),
    [isAuthenticated, orgId],
  );
  return useClockQuery(build, orgId, clientNow, myClockEvents);
};

// Who's on now at one home (punches.whoIsOn). Admins only; skipped with no
// home. Never shows another home's rows while the new one loads.
export const useWhoIsOn = (homeId: Id<"homes"> | null, clientNow: number): Live<WhoIsOn> => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const build = useCallback(
    (now: number) =>
      isAuthenticated && role === "admin" && homeId !== null
        ? { query: api.punches.whoIsOn, args: { orgId, homeId, now } }
        : null,
    [isAuthenticated, role, orgId, homeId],
  );
  return useClockQuery(build, `${orgId}:${homeId}`, clientNow, noEvents);
};

// The clock card's actions. Each resolves with what happened (for the
// confirmation line) or rejects with the server's error.
export const useClockActions = () => {
  const { orgId } = useCurrentOrg();
  const clockInMutation = useMutation(api.punches.clockIn);
  const clockOutMutation = useMutation(api.punches.clockOut);
  const reportLeftAtMutation = useMutation(api.punches.reportLeftAt);

  return useMemo(
    () => ({
      clockIn: () => clockInMutation({ orgId }),
      clockInAnyway: (homeId: Id<"homes">) => clockInMutation({ orgId, unscheduledHomeId: homeId }),
      clockOut: (punchId: Id<"punches">) => clockOutMutation({ orgId, punchId }),
      reportLeftAt: async (punchId: Id<"punches">, leftAt: number) => {
        await reportLeftAtMutation({ orgId, punchId, leftAt });
      },
    }),
    [orgId, clockInMutation, clockOutMutation, reportLeftAtMutation],
  );
};
