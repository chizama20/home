import { useCallback, useEffect, useState } from "react";

import { useDeviceStorage } from "@/lib/device-storage";
import { useNow } from "@/lib/use-now";
import { CHECK_EVERY_MS, lastInputKey, parseLastInput } from "../lib/idle";

// The shared idle clock for this user on this device: the last input in
// any tab (localStorage, live across tabs) and the client clock, re-read
// every 30 s and whenever the tab becomes visible again (a device waking
// up). `ready` is false until the stored value can be read (on the
// server and during hydration), so nothing decides on a missing value
// that is really just unread. `markActive` records input now. Read only
// by IdleProvider: every other part of the app asks the provider.
export function useIdleClock(userId: string | null) {
  const [raw, write] = useDeviceStorage(userId === null ? null : lastInputKey(userId));
  const lastInputAt = parseLastInput(raw);
  const ticked = useNow(CHECK_EVERY_MS);
  const [woke, setWoke] = useState(0);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setWoke(Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const markActive = useCallback(() => write(String(Date.now())), [write]);
  return { ready: userId !== null && raw !== undefined, lastInputAt, now: Math.max(ticked, woke), markActive };
}
