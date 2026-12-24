import { useCallback, useMemo } from "react";
import { useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { usePending } from "./use-request-actions";

export type ApprovePreview = FunctionReturnType<typeof api.timeOff.approvePreview>;
export type ApproveResult = FunctionReturnType<typeof api.timeOff.approve>;

// What approving a time-off request would do (its shifts, coverage gaps),
// live. Subscribed only while `timeOffId` is set (the dialog is open);
// `now` is the clock captured when it opened. Errors come back as values.
export const useApprovePreview = (timeOffId: Id<"timeOff"> | null, now: number) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && timeOffId !== null) {
      request.preview = { query: api.timeOff.approvePreview, args: { orgId, timeOffId, now } };
    }
    return request;
  }, [isAuthenticated, orgId, timeOffId, now]);
  const result = useQueries(queries).preview as ApprovePreview | Error | undefined;
  if (result instanceof Error) return { data: undefined, error: result };
  return { data: result, error: null };
};

// Approves time off: the preview's shift ids go back as expectedShiftIds
// (the server refuses with CONFLICT if the schedule changed since).
// `keepShifts` leaves those shifts assigned. Admins only.
export const useApproveTimeOff = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.timeOff.approve);
  const run = useCallback(
    (timeOffId: Id<"timeOff">, expectedShiftIds: Id<"shifts">[], keepShifts: boolean) =>
      mutation({ orgId, timeOffId, expectedShiftIds, ...(keepShifts ? { keepShifts } : {}) }),
    [mutation, orgId],
  );
  const { call, isPending } = usePending(run);
  return { approveTimeOff: call, isPending };
};

// Denies time off in one tap. Admins only.
export const useDenyTimeOff = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.timeOff.deny);
  const run = useCallback((timeOffId: Id<"timeOff">) => mutation({ orgId, timeOffId }), [mutation, orgId]);
  const { call, isPending } = usePending(run);
  return { denyTimeOff: call, isPending };
};
