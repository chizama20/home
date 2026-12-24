import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Sets a member's credentials, their title on signatures (admins only; the
// server checks). null or blank goes back to "DCW". Rethrows server errors
// for the caller to map.
export const useSetCredentials = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.members.setCredentials);
  const [isPending, setIsPending] = useState(false);

  const setCredentials = useCallback(
    async (memberId: Id<"members">, credentials: string | null) => {
      setIsPending(true);
      try {
        await mutation({ orgId, memberId, credentials });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { setCredentials, isPending };
};
