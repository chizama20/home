import { useCallback, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ShiftArgs } from "../lib/shift-form";

// Adds a draft shift (no shiftId) or replaces an existing shift's person,
// times and note (an omitted person opens it, an omitted note clears it).
// Admins only (the server checks). Rethrows server errors for the form.
// `notify` (edits only): whether people on a published shift also get an
// email (false when no email would go out); the in-app notice is always
// sent. Always sent explicitly, never left to the server's default.
export const useSaveShift = () => {
  const { orgId } = useCurrentOrg();
  const create = useMutation(api.shifts.create);
  const update = useMutation(api.shifts.update);
  const [isPending, setIsPending] = useState(false);

  const saveShift = useCallback(
    async (homeId: Id<"homes">, args: ShiftArgs, shiftId: Id<"shifts"> | undefined, notify: boolean) => {
      setIsPending(true);
      try {
        if (shiftId === undefined) {
          await create({ orgId, homeId, ...args });
        } else {
          await update({ orgId, homeId, shiftId, ...args, notify });
        }
      } finally {
        setIsPending(false);
      }
    },
    [create, update, orgId],
  );

  return { saveShift, isPending };
};
