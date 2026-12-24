import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type MyRequests = FunctionReturnType<typeof api.shiftRequests.mine>;
export type MyRequest = MyRequests["pending"][number];

// The caller's pending shift requests and their 20 most recently closed
// ones, live. Any member. Errors come back as values so the section can
// explain a failure without taking the page down. Skipped while signed out.
export const useMyRequests = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.mine = { query: api.shiftRequests.mine, args: { orgId } };
    }
    return request;
  }, [isAuthenticated, orgId]);
  const result = useQueries(queries).mine as MyRequests | Error | undefined;

  if (result instanceof Error) return { data: undefined, error: result };
  return { data: result, error: null };
};
