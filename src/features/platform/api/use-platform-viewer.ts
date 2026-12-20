import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

// Whether the signed-in user is a platform admin. For showing and routing to
// /admin/orgs only; every platform function checks on the server. Skipped
// while signed out, so `isLoading` stays true through sign-out.
export const usePlatformViewer = () => {
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.platform.viewer, isAuthenticated ? {} : "skip");
  const isLoading = data === undefined;

  return { data, isLoading };
};
