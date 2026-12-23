import { useCallback } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { PeriodKind } from "../types";

// Saves the org's pay period (Settings → Payroll). Admins only (the server
// checks). Rethrows server errors for the form: VALIDATION on anchorDate,
// "Nothing changed.", CONFLICT "That would change approved hours."
export const useSetPayPeriod = () => {
  const { orgId } = useCurrentOrg();
  const mutation = useMutation(api.payroll.setPayPeriod);
  return useCallback(
    (args: { kind: PeriodKind; anchorDate?: string }) => mutation({ orgId, ...args }),
    [mutation, orgId],
  );
};
