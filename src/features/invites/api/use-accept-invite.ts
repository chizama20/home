import { useCallback } from "react";
import { useMutation } from "convex/react";

import { api } from "../../../../convex/_generated/api";

// Joins the org an invite is for, as the signed-in user. Resolves to the
// org's slug and rethrows server errors (EMAIL_UNVERIFIED, FORBIDDEN, ...)
// for the caller to map. No pending flag: the invite page keeps its own,
// because success should stay "joining" until navigation finishes.
export const useAcceptInvite = () => {
  const mutation = useMutation(api.inviteLinks.accept);

  const acceptInvite = useCallback(
    async (token: string) => {
      const { slug } = await mutation({ token });
      return slug;
    },
    [mutation],
  );

  return { acceptInvite };
};
