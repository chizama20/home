import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";

export type Notification = FunctionReturnType<typeof api.notifications.list>[number];
type UnreadCount = FunctionReturnType<typeof api.notifications.unreadCount>;

// The bell lives in the shell header, outside every page's error boundary,
// so both hooks return errors as values instead of throwing: a failed query
// (e.g. access ended mid-session) must not take the shell down.

// The caller's unread count for the badge (at most 99, `more` past that).
// Live for every member; skipped while signed out.
export const useUnreadCount = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.unread = { query: api.notifications.unreadCount, args: { orgId } };
    }
    return request;
  }, [isAuthenticated, orgId]);
  const result = useQueries(queries).unread as UnreadCount | Error | undefined;

  return result instanceof Error ? undefined : result;
};

// The caller's newest 50 notifications, newest first, with the text already
// rendered. The bell's panel only mounts while open, so it's only
// subscribed then.
export const useNotifications = () => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.list = { query: api.notifications.list, args: { orgId } };
    }
    return request;
  }, [isAuthenticated, orgId]);
  const result = useQueries(queries).list as Notification[] | Error | undefined;

  if (result instanceof Error) return { data: undefined, error: result };
  return { data: result, error: null };
};
