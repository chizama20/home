import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { getErrorCode } from "@/lib/errors";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

// The view grant (spec §6): opening a list or a profile is logged by a
// mutation first, and the queries stay skipped until it resolves (they
// refuse without the access row). It runs again whenever the key changes
// (another home, another resident) and on every mount: the idle gate and
// the "Open the resident again" button remount the section to re-open.
// A remount starts a fresh ref, so it always opens again.

type GrantState = { key: string; error: unknown } | null;

function useGrant(key: string | null, open: () => Promise<unknown>) {
  const [done, setDone] = useState<GrantState>(null);
  const [attempt, setAttempt] = useState(0);
  // The open in flight for `${key}#${attempt}`: Strict Mode's second effect
  // run reuses it instead of logging a second access row.
  const inFlight = useRef<{ id: string; promise: Promise<unknown> } | null>(null);

  useEffect(() => {
    if (key === null) return;
    const id = `${key}#${attempt}`;
    if (inFlight.current?.id !== id) {
      // A FORBIDDEN grant (a race with a session refresh) re-opens once
      // before the error shows (spec §6.3).
      const promise = open().catch((error: unknown) => {
        if (getErrorCode(error) !== "FORBIDDEN") throw error;
        return open();
      });
      inFlight.current = { id, promise };
    }
    let live = true;
    inFlight.current.promise
      .then(() => live && setDone({ key, error: null }))
      .catch((error: unknown) => live && setDone({ key, error }));
    return () => {
      live = false;
    };
    // `open` is rebuilt every render; the key says what is being opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const settled = done !== null && done.key === key;
  return {
    ready: settled && done.error === null,
    error: settled ? done.error : null,
    retry: () => {
      setDone(null);
      setAttempt((n) => n + 1);
    },
  };
}

// Opening a home's Residents list or register.
export function useListGrant(homeId: Id<"homes">) {
  const { orgId } = useCurrentOrg();
  const openList = useMutation(api.residents.openList);
  return useGrant(`${orgId}:${homeId}`, () => openList({ orgId, homeId }));
}

// Opening one resident's profile; idle while none is open.
export function useProfileGrant(residentId: Id<"residents"> | null) {
  const { orgId } = useCurrentOrg();
  const openProfile = useMutation(api.residents.openProfile);
  return useGrant(residentId === null ? null : `${orgId}:${residentId}`, () =>
    residentId === null ? Promise.resolve() : openProfile({ orgId, residentId }),
  );
}
