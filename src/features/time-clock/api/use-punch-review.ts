import { useCallback } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { ClockOutToCheck } from "../types";

// The admin review actions (Step 8a §5.4), shaped for the review dialog in
// clock-outs-to-check.tsx: Set clock-out on an open punch; on a closed one,
// Check ("these times are right") or Change clock-out. `clockOutAt` is UTC
// ms (the dialog reads the typed time in the punch's home zone). Each
// needs a note. Each rejects with the server's error for the dialog to show.
export const usePunchReview = () => {
  const { orgId } = useCurrentOrg();
  const setClockOutMutation = useMutation(api.punches.setClockOut);
  const confirmMutation = useMutation(api.punches.confirm);
  const changeClockOutMutation = useMutation(api.punches.changeClockOut);

  const setClockOut = useCallback(
    async (item: ClockOutToCheck, clockOutAt: number, note: string) => {
      await setClockOutMutation({ orgId, punchId: item.punchId, clockOutAt, note });
    },
    [orgId, setClockOutMutation],
  );

  const confirm = useCallback(
    async (item: ClockOutToCheck, note: string) => {
      if (item.clockOutAt === null) {
        throw new ConvexError({ code: "CONFLICT", message: "This punch is still open. Set its clock-out instead." });
      }
      await confirmMutation({
        orgId,
        punchId: item.punchId,
        expected: { clockInAt: item.clockInAt, clockOutAt: item.clockOutAt },
        note,
      });
    },
    [orgId, confirmMutation],
  );

  // "Change clock-out" in Check: a closed, flagged punch gets a new
  // clock-out. `expected` is what the admin was shown (CONFLICT if it
  // changed meanwhile).
  const changeClockOut = useCallback(
    async (item: ClockOutToCheck, clockOutAt: number, note: string) => {
      if (item.clockOutAt === null) {
        throw new ConvexError({ code: "CONFLICT", message: "This punch is still open. Set its clock-out instead." });
      }
      await changeClockOutMutation({
        orgId,
        punchId: item.punchId,
        expected: { clockInAt: item.clockInAt, clockOutAt: item.clockOutAt },
        clockOutAt,
        note,
      });
    },
    [orgId, changeClockOutMutation],
  );

  return { setClockOut, confirm, changeClockOut };
};
