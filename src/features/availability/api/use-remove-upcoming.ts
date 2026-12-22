import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Removes the upcoming change (the caller's own when memberId is omitted).
// Rethrows server errors (CONFLICT when there is none) for the caller.
export const useRemoveUpcoming = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.availability.removeUpcoming);
  const [isPending, setIsPending] = useState(false);

  const removeUpcoming = useCallback(
    async (memberId?: Id<"members">) => {
      setIsPending(true);
      try {
        await mutation({ orgId, ...(memberId === undefined ? {} : { memberId }) });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { removeUpcoming, isPending };
};
