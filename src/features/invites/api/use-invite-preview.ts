import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { api } from "../../../../convex/_generated/api";

export type InvitePreview = NonNullable<FunctionReturnType<typeof api.inviteLinks.preview>>;

// What an invite link shows: undefined while loading, null when the link
// isn't live (unknown, revoked, accepted, or the org isn't approved; the
// server doesn't say which). Public: works signed out. Live, so it turns
// null the moment the invite is accepted or revoked. Pass null to skip.
export const useInvitePreview = (token: string | null) => {
  const data = useQuery(api.inviteLinks.preview, token === null ? "skip" : { token });
  const isLoading = token !== null && data === undefined;

  return { data, isLoading };
};
