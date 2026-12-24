import { useCallback, useMemo } from "react";
import { useConvexAuth, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { AddArgs, EditArgs, PunchExpected } from "../lib/punch-edit";

export type PunchDetail = FunctionReturnType<typeof api.punches.get>;

// One punch for Edit punch (Step 8b §5.5): its times, home, shift choices,
// history and any fix waiting on it. Admins only. Errors come back as
// values (NOT_FOUND once it's gone). Skipped with no punch.
export const usePunch = (punchId: string | null): { data: PunchDetail | undefined; error: Error | null } => {
  const { orgId, role } = useCurrentOrg();
  const { isAuthenticated } = useConvexAuth();
  const request = useMemo(() => {
    const r: RequestForQueries = {};
    if (isAuthenticated && role === "admin" && punchId !== null) {
      r.punch = { query: api.punches.get, args: { orgId, punchId: punchId as Id<"punches"> } };
    }
    return r;
  }, [isAuthenticated, role, orgId, punchId]);
  const result = useQueries(request).punch as PunchDetail | Error | undefined;
  if (result instanceof Error) return { data: undefined, error: result };
  return { data: result, error: null };
};

// The admin punch changes (§5.5). `expected` is the punch as the admin
// saw it when the form opened (lib/punch-edit expectedOf), never the live
// query: CONFLICT "This punch changed. Review it again." when it moved on.
// Each rejects with the server error for the dialog to show.
export const usePunchEdits = () => {
  const { orgId } = useCurrentOrg();
  const editMutation = useMutation(api.punches.edit);
  const addMutation = useMutation(api.punches.add);
  const voidMutation = useMutation(api.punches.voidPunch);

  const edit = useCallback(
    async (args: EditArgs) => {
      await editMutation({
        orgId,
        punchId: args.punchId as Id<"punches">,
        expected: args.expected,
        clockInAt: args.clockInAt,
        ...(args.clockOutAt === undefined ? {} : { clockOutAt: args.clockOutAt }),
        homeId: args.homeId as Id<"homes">,
        shiftId: args.shiftId as Id<"shifts"> | null,
        note: args.note,
      });
    },
    [orgId, editMutation],
  );

  const voidPunch = useCallback(
    async (punchId: string, expected: PunchExpected, note: string) => {
      await voidMutation({ orgId, punchId: punchId as Id<"punches">, expected, note });
    },
    [orgId, voidMutation],
  );

  const add = useCallback(
    async (args: AddArgs) => {
      await addMutation({
        orgId,
        memberId: args.memberId as Id<"members">,
        homeId: args.homeId as Id<"homes">,
        shiftId: args.shiftId as Id<"shifts"> | null,
        clockInAt: args.clockInAt,
        clockOutAt: args.clockOutAt,
        note: args.note,
      });
    },
    [orgId, addMutation],
  );

  return { edit, voidPunch, add };
};
