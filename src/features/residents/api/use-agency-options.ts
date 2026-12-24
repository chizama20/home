import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type AgencyOptions = FunctionReturnType<typeof api.agencySettings.options>;

// The funding agencies a resident's Details can show and pick from (hidden
// ones flagged) and the org default. Lean: no resident counts. Admins only
// (the server checks); skipped for staff and while signed out.
export const useAgencyOptions = () => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.agencySettings.options, isAuthenticated && role === "admin" ? { orgId } : "skip");
  return { data };
};
