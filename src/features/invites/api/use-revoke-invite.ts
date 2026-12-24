import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Withdraws a pending invite; its link stops working (admins only; the
// server checks). Rethrows server errors for the caller to map.
export const useRevokeInvite = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.invites.revoke);
  const [isPending, setIsPending] = useState(false);

  const revokeInvite = useCallback(
    async (inviteId: Id<"invites">) => {
      setIsPending(true);
      try {
        await mutation({ orgId, inviteId });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { revokeInvite, isPending };
};
