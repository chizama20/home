import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Marks one of the caller's own notifications read (already read: no-op).
// Rethrows server errors.
export const useMarkRead = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.notifications.markRead);

  return useCallback(
    (notificationId: Id<"notifications">) => mutation({ orgId, notificationId }),
    [mutation, orgId],
  );
};

// Marks all the caller's notifications read. The server clears up to 500
// per call and says when more remain, so this calls again until done, at
// most MAX_ROUNDS times (a backstop: the badge shows anything left).
// Rethrows server errors (whatever was marked before stays marked).
const MAX_ROUNDS = 20;

export const useMarkAllRead = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.notifications.markAllRead);
  const [isPending, setIsPending] = useState(false);

  const markAllRead = useCallback(async () => {
    setIsPending(true);
    try {
      let more = true;
      for (let round = 0; more && round < MAX_ROUNDS; round++) {
        ({ more } = await mutation({ orgId }));
      }
    } finally {
      setIsPending(false);
    }
  }, [mutation, orgId]);

  return { markAllRead, isPending };
};
