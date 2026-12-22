import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { AvailabilityRange } from "../../../../convex/lib/availabilityRules";

export type SaveAvailabilityArgs = {
  // Omitted: the caller's own. Another member's: admins only.
  memberId?: Id<"members">;
  ranges: AvailabilityRange[];
  // A later local date for an upcoming change; omitted applies from today.
  startsOn?: string;
};

// Saves a weekly pattern. Resolves with the date it applies from; rethrows
// server errors for the form to map.
export const useSaveAvailability = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.availability.set);
  const [isPending, setIsPending] = useState(false);

  const saveAvailability = useCallback(
    async (args: SaveAvailabilityArgs) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, ...args });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { saveAvailability, isPending };
};
