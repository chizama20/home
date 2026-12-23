import { useMemo } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// Weight writes (admins). A mistyped weight is removed, never edited.
export function useWeightActions() {
  const { orgId } = useCurrentOrg();
  const add = useMutation(api.residentWeights.add);
  const voidWeight = useMutation(api.residentWeights.voidWeight);
  return useMemo(
    () => ({
      add: (residentId: Id<"residents">, measuredOn: string, pounds: number) =>
        add({ orgId, residentId, measuredOn, pounds }),
      voidWeight: (weightId: Id<"residentWeights">) => voidWeight({ orgId, weightId }),
    }),
    [orgId, add, voidWeight],
  );
}
