"use client";

import { createContext, use, useMemo, type ReactNode } from "react";

import { useDeviceStorage } from "@/lib/device-storage";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useHomes, type Home } from "../api/use-homes";

type CurrentHome = {
  // Undefined while loading.
  homes: Home[] | undefined;
  // The selected home; null while loading or when the org has no homes.
  currentHome: Home | null;
  selectHome: (homeId: Id<"homes">) => void;
};

const CurrentHomeContext = createContext<CurrentHome | null>(null);

// The selection is per device and per membership, never in the URL (PLAN.md
// §12). Keyed by member, not org, so people sharing a house tablet don't
// inherit each other's pick.
const storageKey = (memberId: Id<"members">) => `home:current-home:${memberId}`;

// The home everything under /[orgSlug] is looking at. One home at a time for
// every role (no "All homes", PLAN.md §11). A saved choice that is no longer
// an active home (archived, or from another device's stale state) silently
// falls back to the member's primary home if that is active, then to the
// first active home.
export const CurrentHomeProvider = ({ children }: { children: ReactNode }) => {
  const { memberId, primaryHomeId } = useCurrentOrg();
  const { data: homes } = useHomes();
  const [storedId, selectHome] = useDeviceStorage(storageKey(memberId));

  const value = useMemo<CurrentHome>(() => {
    const currentHome =
      homes?.find((home) => home._id === storedId) ??
      homes?.find((home) => home._id === primaryHomeId) ??
      homes?.[0] ??
      null;
    return { homes, currentHome, selectHome };
  }, [homes, storedId, primaryHomeId, selectHome]);

  return <CurrentHomeContext value={value}>{children}</CurrentHomeContext>;
};

export const useCurrentHome = (): CurrentHome => {
  const value = use(CurrentHomeContext);
  if (value === null) {
    throw new Error("useCurrentHome must be used inside <CurrentHomeProvider>");
  }
  return value;
};
