import { useCallback } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// The Timesheets page's writes (Step 9a §5.4–5.7). Admins only (the server
// checks). Each rethrows the server error for the caller to show in words;
// the page updates through its live queries.
export const useTimesheetActions = () => {
  const { orgId } = useCurrentOrg();
  const approveMutation = useMutation(api.timesheets.approve);
  const reopenMutation = useMutation(api.timesheets.reopen);
  const didntWorkMutation = useMutation(api.timesheets.markDidntWork);
  const undoMutation = useMutation(api.timesheets.undoDidntWork);
  const exportMutation = useMutation(api.timesheets.exportCsv);

  // One person's Approve and Approve all: all or nothing.
  const approve = useCallback(
    async (periodStart: string, expected: readonly { memberId: string; checksum: string }[]) => {
      const result = await approveMutation({
        orgId,
        periodStart,
        expected: expected.map((e) => ({ memberId: e.memberId as Id<"members">, checksum: e.checksum })),
      });
      return result.approved;
    },
    [approveMutation, orgId],
  );

  const reopen = useCallback(
    async (memberId: string, periodStart: string, note: string) => {
      await reopenMutation({ orgId, memberId: memberId as Id<"members">, periodStart, note });
    },
    [reopenMutation, orgId],
  );

  const markDidntWork = useCallback(
    async (shiftId: string) => {
      await didntWorkMutation({ orgId, shiftId: shiftId as Id<"shifts"> });
    },
    [didntWorkMutation, orgId],
  );

  const undoDidntWork = useCallback(
    async (shiftId: string) => {
      await undoMutation({ orgId, shiftId: shiftId as Id<"shifts"> });
    },
    [undoMutation, orgId],
  );

  // Approved hours, one row per person, the basic CSV: the only download
  // in 9a (other formats, layouts and drafts come in 9b).
  const exportApproved = useCallback(
    (periodStart: string) =>
      exportMutation({ orgId, periodStart, format: "generic", layout: "period", draft: false }),
    [exportMutation, orgId],
  );

  return { approve, reopen, markDidntWork, undoDidntWork, exportApproved };
};
