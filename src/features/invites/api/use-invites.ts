import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type InviteList = FunctionReturnType<typeof api.invites.list>;
export type PendingInvite = InviteList["invites"][number];

// The current org's pending invites (expired ones included), newest first,
// capped at 500 by the server; `truncated` is true when there are more.
// Admins only (the server checks). Skipped while signed out, like useHomes.
export const useInvites = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.invites.list, isAuthenticated ? { orgId } : "skip");
  const isLoading = data === undefined;

  return { data, isLoading };
};
