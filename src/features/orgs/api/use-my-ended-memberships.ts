import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

// Names of the orgs where the signed-in user's membership was deactivated,
// for the access-ended screen at "/". Skipped while signed out, like
// useMyMemberships.
export const useMyEndedMemberships = () => {
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.orgs.myEndedMemberships, isAuthenticated ? {} : "skip");
  const isLoading = data === undefined;

  return { data, isLoading };
};
