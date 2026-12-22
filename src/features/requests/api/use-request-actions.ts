import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// A mutation with its own in-flight flag, so each row's buttons disable on
// their own. Rethrows server errors for the caller to map.
export function usePending<Args extends unknown[], Result>(run: (...args: Args) => Promise<Result>) {
  const [isPending, setIsPending] = useState(false);
  const call = useCallback(
    async (...args: Args) => {
      setIsPending(true);
      try {
        return await run(...args);
      } finally {
        setIsPending(false);
      }
    },
    [run],
  );
  return { call, isPending };
}

// "Request" on an open shift, for the caller. Any member, admins included.
export const useClaimShift = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shiftRequests.claim);
  const run = useCallback(
    (shiftId: Id<"shifts">) => mutation({ orgId, shiftId }),
    [mutation, orgId],
  );
  const { call, isPending } = usePending(run);
  return { claimShift: call, isPending };
};

// "Can't make it" on the caller's own shift, with an optional reason
// (admins only see it).
export const useDropShift = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shiftRequests.drop);
  const run = useCallback(
    (shiftId: Id<"shifts">, reason: string) =>
      mutation({ orgId, shiftId, ...(reason.trim() === "" ? {} : { reason }) }),
    [mutation, orgId],
  );
  const { call, isPending } = usePending(run);
  return { dropShift: call, isPending };
};

// Withdraws one of the caller's own pending requests.
export const useCancelRequest = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.shiftRequests.cancel);
  const run = useCallback(
    (requestId: Id<"shiftRequests">) => mutation({ orgId, requestId }),
    [mutation, orgId],
  );
  const { call, isPending } = usePending(run);
  return { cancelRequest: call, isPending };
};

// Approve or deny a pending request (admins only; the server checks).
// Approving a claim fills the shift and the server declines the other
// claims on it in the same step.
export const useDecideRequest = () => {
  const { orgId } = useCurrentOrg();
  const approve = useMutation(api.shiftRequests.approve);
  const deny = useMutation(api.shiftRequests.deny);
  const run = useCallback(
    (requestId: Id<"shiftRequests">, decision: "approve" | "deny") =>
      (decision === "approve" ? approve : deny)({ orgId, requestId }),
    [approve, deny, orgId],
  );
  const { call, isPending } = usePending(run);
  return { decide: call, isPending };
};
