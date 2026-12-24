import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";

export type PlatformOrg = FunctionReturnType<typeof api.platform.listOrgs>[number];
export type OrgStatus = PlatformOrg["status"];

// Orgs in one review status, newest first, capped by the server at
// PLATFORM_ORGS_CAP (../review.ts). Platform admins only: the server throws
// FORBIDDEN for anyone else, so render this only after usePlatformViewer
// says yes.
export const usePlatformOrgs = (status: OrgStatus) => {
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(
    api.platform.listOrgs,
    isAuthenticated ? { status } : "skip",
  );
  const isLoading = data === undefined;

  return { data, isLoading };
};
