import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import {
  keepPreviousList,
  nextQueryNow,
  type KeptList,
} from "@/features/shifts/lib/open-shifts-query";
import { api } from "../../../../convex/_generated/api";
import { inboxExpiries, liveInboxItems, markSelf } from "../lib/inbox";

export type Inbox = FunctionReturnType<typeof api.requests.inbox>;
// Each row with `isSelf`: the admin's own request (markSelf).
export type InboxRow = Inbox["items"][number] & { isSelf: boolean };
export type ShiftRequestRow = Extract<InboxRow, { type: "shift" }>;
export type TimeOffRow = Extract<InboxRow, { type: "timeOff" }>;

// The admin Requests inbox, live: pending shift requests and time off,
// soonest first. Admins only (the server checks; staff skip it).
// `clientNow` is the page's clock: items that have run out (a shift that
// started, time off that ended) are hidden by it on every tick. The
// server's `now` starts at the clock on mount and only moves to the
// client clock once the soonest item has run out (nextQueryNow), so the
// subscription isn't replaced each minute (the Open shifts pattern). While
// a new one loads, the last list stays up. The admin's own requests are
// marked (`isSelf`). Errors come back as values so the inbox explains a
// failure in place.
export const useInbox = (clientNow: number) => {
  const { orgId, role, memberId } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const [queryNow, setQueryNow] = useState(clientNow);
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated && role === "admin") {
      request.inbox = { query: api.requests.inbox, args: { orgId, now: queryNow } };
    }
    return request;
  }, [isAuthenticated, role, orgId, queryNow]);
  const result = useQueries(queries).inbox as Inbox | Error | undefined;

  const [kept, setKept] = useState<KeptList<Inbox>>(null);
  const shown = keepPreviousList(result, kept, orgId);
  if (shown.kept !== kept) setKept(shown.kept);

  const next = nextQueryNow(
    queryNow,
    clientNow,
    shown.data === undefined ? undefined : inboxExpiries(shown.data.items),
  );
  if (next !== queryNow) setQueryNow(next);

  if (shown.data === undefined) return { data: undefined, error: shown.error };
  return {
    data: { ...shown.data, items: markSelf(liveInboxItems(shown.data.items, clientNow), memberId) },
    error: null,
  };
};
