import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { HomeInput } from "../validation";

// Saves a home's name, time zone and address (admins only; the server checks).
// Leaving out the address clears it. Rethrows server errors for the caller.
export const useUpdateHome = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.homes.update);
  const [isPending, setIsPending] = useState(false);

  const updateHome = useCallback(
    async (homeId: Id<"homes">, input: HomeInput) => {
      setIsPending(true);
      try {
        await mutation({ orgId, homeId, ...input });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { updateHome, isPending };
};
