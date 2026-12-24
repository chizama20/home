import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { Member } from "./use-members";

// Changes an active member's role (admins only; the server checks and
// refuses to demote the last admin). Rethrows server errors for the caller
// to map.
export const useSetMemberRole = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.members.setRole);
  const [isPending, setIsPending] = useState(false);

  const setMemberRole = useCallback(
    async (memberId: Id<"members">, role: Member["role"]) => {
      setIsPending(true);
      try {
        await mutation({ orgId, memberId, role });
      } finally {
        setIsPending(false);
      }
    },
    [mutation, orgId],
  );

  return { setMemberRole, isPending };
};
