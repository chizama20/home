import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Ends a member's access to the org right away (admins only; the server
// checks and refuses the last admin). Rethrows server errors for the caller
// to map.
export const useDeactivateMember = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.members.deactivate);
  const [isPending, setIsPending] = useState(false);

  const deactivateMember = useCallback(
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

  return { deactivateMember, isPending };
};
