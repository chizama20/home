import { useCallback } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { FixArgs } from "../lib/punch-edit";

export type MyFixes = FunctionReturnType<typeof api.punchCorrections.mine>;
export type MyFix = MyFixes["pending"][number];

// The caller's own "Ask for a fix" requests (§5.6): pending ones and the
// most recent answers. Any member. Skipped while signed out.
export const useMyFixes = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.punchCorrections.mine, isAuthenticated ? { orgId } : "skip");
};

// Staff: ask for a fix on their own closed punch, or take it back. Each
// rejects with the server error (staff-worded) for the dialog to show.
export const useFixRequests = () => {
  const { orgId } = useCurrentOrg();
  const requestMutation = useMutation(api.punchCorrections.request);
  const cancelMutation = useMutation(api.punchCorrections.cancel);

  const request = useCallback(
    async (args: FixArgs) => {
      await requestMutation({
        orgId,
        punchId: args.punchId as Id<"punches">,
        clockInAt: args.clockInAt,
        clockOutAt: args.clockOutAt,
        ...(args.reason === undefined ? {} : { reason: args.reason }),
      });
    },
    [orgId, requestMutation],
  );

  const cancel = useCallback(
    async (correctionId: string) => {
      await cancelMutation({ orgId, correctionId: correctionId as Id<"punchCorrections"> });
    },
    [orgId, cancelMutation],
  );

  return { request, cancel };
};

// Admins: answer a fix from the Requests inbox. Approve takes a note and,
// when the admin changed them, the times to use instead.
export const useFixDecisions = () => {
  const { orgId } = useCurrentOrg();
  const approveMutation = useMutation(api.punchCorrections.approve);
  const denyMutation = useMutation(api.punchCorrections.deny);

  const approve = useCallback(
    async (correctionId: string, note: string, times?: { clockInAt: number; clockOutAt: number }) => {
      await approveMutation({
        orgId,
        correctionId: correctionId as Id<"punchCorrections">,
        note,
        ...(times === undefined ? {} : times),
      });
    },
    [orgId, approveMutation],
  );

  const deny = useCallback(
    async (correctionId: string) => {
      await denyMutation({ orgId, correctionId: correctionId as Id<"punchCorrections"> });
    },
    [orgId, denyMutation],
  );

  return { approve, deny };
};
