import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Cancels one of the caller's requests: pending before it ends, approved
// before it starts (the server refuses otherwise with CONFLICT). Rethrows
// for the caller to map. Each row has its own, so buttons disable alone.
export const useCancelTimeOff = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.timeOff.cancel);
  const [isPending, setIsPending] = useState(false);

  const cancelTimeOff = useCallback(
    async (timeOffId: Id<"timeOff">) => {
      setIsPending(true);
      try {
        await mutation({ orgId, timeOffId });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { cancelTimeOff, isPending };
};
