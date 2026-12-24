import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Platform review actions. The server enforces the status machine and throws
// CONFLICT when an org's status changed underneath; errors are rethrown for
// the caller to map.
export const useReviewOrg = () => {
  const approveOrg = useMutation(api.platform.approveOrg);
  const rejectOrg = useMutation(api.platform.rejectOrg);
  const suspendOrg = useMutation(api.platform.suspendOrg);
  const reinstateOrg = useMutation(api.platform.reinstateOrg);
  const [isPending, setIsPending] = useState(false);

  // approve: pending | rejected -> approved. reinstate: suspended -> approved.
  const confirm = useCallback(
    async (action: "approve" | "reinstate", orgId: Id<"orgs">) => {
      setIsPending(true);
      try {
        await (action === "approve" ? approveOrg : reinstateOrg)({ orgId });
      } finally {
        setIsPending(false);
      }
    },
    [approveOrg, reinstateOrg],
  );

  // reject: pending -> rejected. suspend: approved -> suspended.
  const withNote = useCallback(
    async (action: "reject" | "suspend", orgId: Id<"orgs">, note: string) => {
      setIsPending(true);
      try {
        await (action === "reject" ? rejectOrg : suspendOrg)({ orgId, note });
      } finally {
        setIsPending(false);
      }
    },
    [rejectOrg, suspendOrg],
  );

  return { confirm, withNote, isPending };
};
