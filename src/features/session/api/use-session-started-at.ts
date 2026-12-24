import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";

import { api } from "../../../../convex/_generated/api";

// When the current sign-in began (users.sessionStartedAt): undefined while
// loading, null when unknown (signed out, or a failed read: the idle
// clock then falls back to the stored value, never blocks).
export const useSessionStartedAt = (): number | null | undefined => {
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) request.started = { query: api.users.sessionStartedAt, args: {} };
    return request;
  }, [isAuthenticated]);
  const result = useQueries(queries).started as number | null | Error | undefined;
  return result instanceof Error ? null : result;
};
