import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { HomeInput } from "../validation";

// Adds a home to the current org (admins only; the server checks). Resolves
// to the new home's ID and rethrows server errors for the caller to map.
export const useCreateHome = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.homes.create);
  const [isPending, setIsPending] = useState(false);

  const createHome = useCallback(
    async (input: HomeInput) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, ...input });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { createHome, isPending };
};
