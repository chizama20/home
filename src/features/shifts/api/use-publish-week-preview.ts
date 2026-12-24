import { useMemo } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type PublishPreview = FunctionReturnType<typeof api.shifts.publishWeekPreview>;

// What "Publish" would do for one home-week (drafts, how many need a new
// time, how many people hear about it), live while `enabled` (the confirm
// is open) so a change by another admin shows at once. `now` is the client
// clock captured when the confirm opened, held fixed while it's open so the
// subscription isn't replaced every tick; null skips the query. Admins
// only (the server checks). Errors come back as values, like useWeek, so
// the confirm can explain them.
export const usePublishWeekPreview = (
  homeId: Id<"homes">,
  date: string,
  now: number | null,
  enabled: boolean,
) => {
  const { orgId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && enabled && now !== null) {
      request.preview = {
        query: api.shifts.publishWeekPreview,
        args: { orgId, homeId, date, now },
      };
    }
    return request;
  }, [isAuthenticated, enabled, orgId, homeId, date, now]);
  const result = useQueries(queries).preview as PublishPreview | Error | undefined;

  if (result instanceof Error) return { data: undefined, error: result };
  return { data: result, error: null };
};
