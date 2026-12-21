import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Gives a deactivated member access again with their previous role and
// primary home (cleared if archived), and revokes any pending invite for
// their email in this org. Admins only; the server checks. Rethrows server
// errors for the caller to map.
export const useReactivateMember = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.members.reactivate);
  const [isPending, setIsPending] = useState(false);

  const reactivateMember = useCallback(
    async (memberId: Id<"members">) => {
      setIsPending(true);
      try {
        await mutation({ orgId, memberId });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { reactivateMember, isPending };
};
