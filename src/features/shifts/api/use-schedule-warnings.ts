import { useMemo, useState } from "react";
import { useConvexAuth, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { nextShown, type Kept, type PickerTag } from "../lib/schedule-warnings";

// Availability and time-off warnings for admins (Steps 7a, 7b). All three are live and admin
// only (the server checks; staff never subscribe: a coworker's hours stay
// private). Errors come back as values and are dropped: a warning that
// can't load simply doesn't show, since warnings never block anything.

export type WeekMarkers = FunctionReturnType<typeof api.scheduleWarnings.weekMarkers>;
type PickerTags = FunctionReturnType<typeof api.scheduleWarnings.pickerTags>;
export type AssignmentWarning = FunctionReturnType<
  typeof api.scheduleWarnings.assignmentCheck
>["warnings"][number];

type Window = { startsAt: number; endsAt: number } | null;

// Whether this viewer may load warnings at all.
const useCanLoad = () => {
  const { isAuthenticated } = useConvexAuth();
  const { role } = useCurrentOrg();
  return isAuthenticated && role === "admin";
};

const valueOf = <T,>(result: unknown): T | undefined =>
  result instanceof Error ? undefined : (result as T | undefined);

// The week grid's "Not free" / "Free 7a–3p" markers and the chips outside
// someone's free hours, for one home-week.
export const useWeekMarkers = (homeId: Id<"homes">, date: string) => {
  const { orgId } = useCurrentOrg();
  const canLoad = useCanLoad();
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (canLoad) {
      request.markers = { query: api.scheduleWarnings.weekMarkers, args: { orgId, homeId, date } };
    }
    return request;
  }, [canLoad, orgId, homeId, date]);
  return valueOf<WeekMarkers>(useQueries(queries).markers);
};

// Keep-last state for a live answer (see nextShown).
function useKeepLast<T>(key: string | null, result: T | undefined): T | undefined {
  const [last, setLast] = useState<Kept<T> | null>(null);
  const { shown, keep } = nextShown(last, key, result);
  if (keep !== last) setLast(keep);
  return shown;
}

// The shift dialog's warnings for putting `memberId` on the window.
// Empty with no person or no valid times (the form only mounts while the
// dialog is open, so it's only subscribed then). While new times load,
// the same person's last answer stays so the note and Save label don't
// flicker on every keystroke.
export const useAssignmentCheck = (memberId: Id<"members"> | null, window: Window) => {
  const { orgId } = useCurrentOrg();
  const canLoad = useCanLoad();
  const startsAt = window?.startsAt;
  const endsAt = window?.endsAt;
  const active = canLoad && memberId !== null && startsAt !== undefined && endsAt !== undefined;
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (active) {
      request.check = {
        query: api.scheduleWarnings.assignmentCheck,
        args: { orgId, memberId, startsAt, endsAt },
      };
    }
    return request;
  }, [active, orgId, memberId, startsAt, endsAt]);
  const result = valueOf<{ warnings: AssignmentWarning[] }>(useQueries(queries).check);
  return useKeepLast(active ? memberId : null, result?.warnings) ?? NO_WARNINGS;
};

const NO_WARNINGS: AssignmentWarning[] = [];
const NO_TAGS: ReadonlyMap<string, PickerTag> = new Map();

// The picker's tags by memberId ("Not free then", "Off (approved)",
// "Asked for time off") for the window; null skips (no valid times, or
// the picker isn't showing). Keeps the last tags while new times load.
export const usePickerTags = (window: Window): ReadonlyMap<string, PickerTag> => {
  const { orgId } = useCurrentOrg();
  const canLoad = useCanLoad();
  const startsAt = window?.startsAt;
  const endsAt = window?.endsAt;
  const active = canLoad && startsAt !== undefined && endsAt !== undefined;
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (active) {
      request.tags = { query: api.scheduleWarnings.pickerTags, args: { orgId, startsAt, endsAt } };
    }
    return request;
  }, [active, orgId, startsAt, endsAt]);
  const result = valueOf<PickerTags>(useQueries(queries).tags);
  const tags = useMemo(
    () =>
      result === undefined
        ? undefined
        : new Map<string, PickerTag>(
            result.members.map((m) => [m.memberId, { outsideHours: m.outsideHours, timeOff: m.timeOff }]),
          ),
    [result],
  );
  return useKeepLast(active ? "tags" : null, tags) ?? NO_TAGS;
};
