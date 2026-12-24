import { useMemo } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "../components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { AgencyOverrides } from "../../../../convex/lib/agencyValidators";

// Funding agency writes (admins; the server checks). Each takes the `rev`
// the screen read (expectedRev) and the confirmDiffCount it worked out; a
// stale one rejects with CONFLICT "Settings changed. Review again." and the
// reactive query brings the new values. Rejections carry the server error
// for the caller to show.
export const useAgencyActions = () => {
  const { orgId } = useCurrentOrg();
  const save = useMutation(api.agencySettings.save);
  const resetToPreset = useMutation(api.agencySettings.resetToPreset);
  const materialize = useMutation(api.agencySettings.materialize);

  return useMemo(
    () => ({
      save: (overrides: AgencyOverrides, expectedRev: number, confirmDiffCount: number) =>
        save({ orgId, overrides, expectedRev, confirmDiffCount }),
      resetToPreset: (expectedRev: number, confirmDiffCount: number) =>
        resetToPreset({ orgId, expectedRev, confirmDiffCount }),
      materialize: () => materialize({ orgId, confirm: true }),
    }),
    [orgId, save, resetToPreset, materialize],
  );
};
