import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Deletes a shift, past or future (admins only; the server checks).
// Rethrows server errors for the caller to map. `notify`: whether people on
// a published shift also get an email (false when no email would go out);
// the in-app notice is always sent. Always sent explicitly, never left to
// the server's default.
export const useRemoveShift = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shifts.remove);
  const [isPending, setIsPending] = useState(false);

  const removeShift = useCallback(
    async (shiftId: Id<"shifts">, notify: boolean) => {
      setIsPending(true);
      try {
        await mutation({ orgId, shiftId, notify });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { removeShift, isPending };
};
