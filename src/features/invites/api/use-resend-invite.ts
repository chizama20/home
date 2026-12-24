import { useCallback } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Sends a pending invite again with a new link and a new 7-day expiry; the
// old link stops working (admins only; the server checks and rate-limits).
// Rethrows server errors. Callers track which invite is resending, since a
// list can resend several at once.
export const useResendInvite = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.invites.resend);

  const resendInvite = useCallback(
    async (inviteId: Id<"invites">) => {
      await mutation({ orgId, inviteId });
    },
    [mutation, orgId],
  );

  return { resendInvite };
};
