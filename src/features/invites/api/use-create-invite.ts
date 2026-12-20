import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

// What invites.create takes, minus orgId.
export type InviteInput = Omit<FunctionArgs<typeof api.invites.create>, "orgId">;

// Invites an email address to the current org and sends the email (admins
// only; the server checks). Resolves to the invite's ID and rethrows server
// errors for the caller to map.
export const useCreateInvite = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.invites.create);
  const [isPending, setIsPending] = useState(false);

  const createInvite = useCallback(
    async (input: InviteInput) => {
      setIsPending(true);
      try {
        return await mutation({ orgId, ...input });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { createInvite, isPending };
};
