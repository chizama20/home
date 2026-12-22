import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

// What the availability form loads: the saved pattern (null: never saved,
// so free at all times) and the zone a save would use.
export type AvailabilityData = FunctionReturnType<typeof api.availability.mine>;

// The caller's own availability (My availability). Any member. Errors throw
// to the page's error boundary. Skipped while signed out.
export const useMyAvailability = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.availability.mine, isAuthenticated ? { orgId } : "skip");
  return { data };
};
