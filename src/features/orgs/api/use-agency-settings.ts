import { useConvexAuth, useQuery } from "convex/react";

import { useCurrentOrg } from "../components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

// The org's funding agencies as admins edit them: the resolved list, the
// default, the preset and its overrides, and residents per agency. Admins
// only (the server checks); skipped for staff and while signed out.
export const useAgencySettings = () => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.agencySettings.get, isAuthenticated && role === "admin" ? { orgId } : "skip");
  return { data };
};
