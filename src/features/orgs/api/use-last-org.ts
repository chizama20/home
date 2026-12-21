import { useUserId } from "@/features/auth/api/use-user-id";
import { useDeviceStorage } from "@/lib/device-storage";

// The org this person last landed in on this device, so "/" can skip the
// picker (PLAN.md §11, Dec 20). Keyed by user, so people sharing a house
// tablet don't inherit each other's org. `lastOrgId` is undefined until it
// can be read (the user is still loading) and null when nothing is saved or
// no one is signed in; it may name an org the person no longer belongs to,
// which pickRootRoute ignores.
export const useLastOrg = () => {
  const userId = useUserId();
  const [stored, rememberOrg] = useDeviceStorage(
    userId ? `home:last-org:${userId}` : null,
  );
  const lastOrgId = userId === undefined ? undefined : userId === null ? null : stored;
  return { lastOrgId, rememberOrg };
};
