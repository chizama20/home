import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Archives a home (admins only; the server checks and refuses the last active
// home). Rethrows server errors for the caller to map.
export const useArchiveHome = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.homes.archive);
  const [isPending, setIsPending] = useState(false);

  const archiveHome = useCallback(
    async (homeId: Id<"homes">) => {
      setIsPending(true);
      try {
        await mutation({ orgId, homeId });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { archiveHome, isPending };
};
