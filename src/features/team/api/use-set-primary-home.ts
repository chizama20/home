import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Sets an active member's primary home, or clears it with null (admins only;
// the server checks and refuses an archived home). Rethrows server errors
// for the caller to map.
export const useSetPrimaryHome = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.members.setPrimaryHome);
  const [isPending, setIsPending] = useState(false);

  const setPrimaryHome = useCallback(
    async (memberId: Id<"members">, homeId: Id<"homes"> | null) => {
      setIsPending(true);
      try {
        await mutation({ orgId, memberId, ...(homeId === null ? {} : { homeId }) });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { setPrimaryHome, isPending };
};
