import type { Id } from "../../../../convex/_generated/dataModel";
import { useCurrentUser } from "./use-current-user";

// The signed-in user's id: undefined while loading, null while signed out.
// Only for keying per-person choices on this device (shared house tablets).
// Never pass it to a Convex function; the server knows who is calling.
export const useUserId = (): Id<"users"> | null | undefined => {
  const { data: user } = useCurrentUser();
  return user === undefined ? undefined : (user?.userId ?? null);
};
