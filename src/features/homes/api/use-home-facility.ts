import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type HomeFacility = FunctionReturnType<typeof api.homes.facility>;

// A home's facility details (admins only; the server checks). Loaded only
// while `homeId` is set, i.e. while the dialog is open.
export const useHomeFacility = (homeId: Id<"homes"> | null) => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(
    api.homes.facility,
    isAuthenticated && role === "admin" && homeId !== null ? { orgId, homeId } : "skip",
  );
  return { data };
};
