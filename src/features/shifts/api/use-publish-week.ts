import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Publishes one home-week's drafts and notifies the people on them.
// `expectedDraftCount` is the count the admin confirmed; the server refuses
// with CONFLICT if the week changed since (or on a double click). Returns
// what happened; rethrows server errors.
export const usePublishWeek = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shifts.publishWeek);
  const [isPending, setIsPending] = useState(false);

  const publishWeek = useCallback(
    async (homeId: Id<"homes">, date: string, expectedDraftCount: number) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, homeId, date, expectedDraftCount });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { publishWeek, isPending };
};
