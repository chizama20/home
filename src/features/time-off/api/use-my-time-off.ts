import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type MyTimeOff = FunctionReturnType<typeof api.timeOff.mine>;
export type MyTimeOffItem = MyTimeOff["upcoming"][number];

// The caller's own time-off requests: pending and approved (upcoming) and
// the 20 newest closed ones (recent), live. Any member. Errors throw to the
// page's error boundary (this is the page's only list). Skipped while
// signed out.
export const useMyTimeOff = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.timeOff.mine, isAuthenticated ? { orgId } : "skip");
  return { data };
};
