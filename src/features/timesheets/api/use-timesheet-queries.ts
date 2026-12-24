import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { keepPreviousList, type KeptList } from "@/features/shifts/lib/open-shifts-query";
import { useNow } from "@/lib/use-now";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { toQuarter } from "../lib/period-nav";
import type { PayrollSettings, PersonPeriod, PrintSummaryData, TimesheetPeriod } from "../types";

export type Loaded<T> = {
  // While other arguments load, the last result stays (isStale) so the page
  // doesn't flash a skeleton.
  data: T | undefined;
  isStale: boolean;
  error: Error | null;
};

// The `now15` every timesheet query takes, re-read each minute but only
// moving every 15 (so subscriptions are replaced rarely).
export const useNow15 = () => toQuarter(useNow(60_000));

// One admin query with errors as values (a bad ?period= shows in the page,
// not the error boundary) and the last result kept per `key`.
function useAdminQuery<T>(request: RequestForQueries, key: string): Loaded<T> {
  const result = useQueries(request).q as T | Error | undefined;
  const [kept, setKept] = useState<KeptList<T>>(null);
  const shown = keepPreviousList(result, kept, key);
  if (shown.kept !== kept) setKept(shown.kept);
  return { data: shown.data, isStale: result === undefined && shown.data !== undefined, error: shown.error };
}

// Builds the request only for a signed-in admin with every argument known.
function useRequest(build: ((orgId: Id<"orgs">) => RequestForQueries["q"]) | null): {
  request: RequestForQueries;
  orgId: string;
} {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const request = useMemo(() => {
    const r: RequestForQueries = {};
    if (isAuthenticated && role === "admin" && build !== null) r.q = build(orgId);
    return r;
  }, [isAuthenticated, role, orgId, build]);
  return { request, orgId };
}

// payroll.settings: the pay period and workweek rules.
export const usePayrollSettings = (): Loaded<PayrollSettings> => {
  const now15 = useNow15();
  const build = useMemo(
    () => (orgId: Id<"orgs">) => ({ query: api.payroll.settings, args: { orgId, now15 } }),
    [now15],
  );
  const { request, orgId } = useRequest(build);
  return useAdminQuery<PayrollSettings>(request, orgId);
};

// timesheets.period: everyone's hours for a period (null: the most recent
// one that has ended). `enabled` false (a person's timesheet is open)
// drops the subscription; the last list stays for when they come back.
export const useTimesheetPeriod = (periodStart: string | null, enabled: boolean): Loaded<TimesheetPeriod> => {
  const now15 = useNow15();
  const build = useMemo(
    () =>
      enabled
        ? (orgId: Id<"orgs">) => ({ query: api.timesheets.period, args: { orgId, periodStart, now15 } })
        : null,
    [enabled, periodStart, now15],
  );
  const { request, orgId } = useRequest(build);
  return useAdminQuery<TimesheetPeriod>(request, orgId);
};

// timesheets.person: one person's period. Skipped until both are known;
// the last result is kept only for the same person.
export const useTimesheetPerson = (memberId: string | null, periodStart: string | null): Loaded<PersonPeriod> => {
  const now15 = useNow15();
  const build = useMemo(
    () =>
      memberId === null || periodStart === null
        ? null
        : (orgId: Id<"orgs">) => ({
            query: api.timesheets.person,
            args: { orgId, memberId: memberId as Id<"members">, periodStart, now15 },
          }),
    [memberId, periodStart, now15],
  );
  const { request, orgId } = useRequest(build);
  return useAdminQuery<PersonPeriod>(request, `${orgId}:${memberId ?? ""}`);
};

// timesheets.printSummary (9a: no daily detail).
export const usePrintSummary = (periodStart: string | null): Loaded<PrintSummaryData> => {
  const now15 = useNow15();
  const build = useMemo(
    () =>
      periodStart === null
        ? null
        : (orgId: Id<"orgs">) => ({
            query: api.timesheets.printSummary,
            args: { orgId, periodStart, detail: false, now15 },
          }),
    [periodStart, now15],
  );
  const { request, orgId } = useRequest(build);
  return useAdminQuery<PrintSummaryData>(request, `${orgId}:${periodStart ?? ""}`);
};
