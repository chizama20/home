import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { HomeFacility } from "./use-home-facility";

// Saves the facility fields given (admins only; the server checks). Left
// out = unchanged; null clears. Rethrows server errors for the caller.
export const useUpdateFacility = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.homes.updateFacility);
  const [isPending, setIsPending] = useState(false);

  const updateFacility = useCallback(
    async (homeId: Id<"homes">, change: Partial<HomeFacility>) => {
      setIsPending(true);
      try {
        await mutation({ orgId, homeId, ...change });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { updateFacility, isPending };
};
