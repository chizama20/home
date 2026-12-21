import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Copies one week of a home into the next as drafts. `expectedTargetCount`
// is the target count the admin confirmed; the server refuses with CONFLICT
// if the week changed since. Returns what happened; rethrows server errors.
export const useCopyWeek = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shifts.copyWeek);
  const [isPending, setIsPending] = useState(false);

  const copyWeek = useCallback(
    async (homeId: Id<"homes">, fromDate: string, expectedTargetCount: number) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, homeId, fromDate, expectedTargetCount });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { copyWeek, isPending };
};
