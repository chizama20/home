import { useEffect, useState } from "react";

// The client clock, re-read every `intervalMs` so things like "Expired" flip
// on their own while a page stays open. Queries can't read the clock, so
// time-based states (an invite's expiry) are decided here.
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}
