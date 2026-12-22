import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { TimeOffArgs } from "../lib/time-off-form";

// Asks for time off for the caller. Rethrows server errors for the form to
// map.
export const useRequestTimeOff = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.timeOff.request);
  const [isPending, setIsPending] = useState(false);

  const requestTimeOff = useCallback(
    async (args: TimeOffArgs) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, ...args });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { requestTimeOff, isPending };
};
