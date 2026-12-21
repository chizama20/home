import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "../components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

// Sets the day the org's schedule week begins, 0 (Sunday) to 6 (Saturday).
// Admins only (the server checks). Rethrows server errors for the caller.
export const useSetWeekStartDay = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.orgs.setWeekStartDay);
  const [isPending, setIsPending] = useState(false);

  const setWeekStartDay = useCallback(
    async (weekStartDay: number) => {
      setIsPending(true);
      try {
        await mutation({ orgId, weekStartDay });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { setWeekStartDay, isPending };
};
