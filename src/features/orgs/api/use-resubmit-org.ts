import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Sends a rejected org back for review (rejected -> pending), optionally
// renamed. Admins of the org only; the server checks. Rethrows server errors
// for the caller to map.
export const useResubmitOrg = () => {
  const mutation = useMutation(api.orgs.resubmit);
  const [isPending, setIsPending] = useState(false);

  const resubmitOrg = useCallback(
    async (args: { orgId: Id<"orgs">; name?: string }) => {
      setIsPending(true);
      try {
        await mutation(args);
      } finally {
        setIsPending(false);
      }
    },
    [mutation],
  );

  return { resubmitOrg, isPending };
};
