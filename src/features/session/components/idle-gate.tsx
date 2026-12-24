"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { LockIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shortName } from "@/lib/names";
import { useIdle } from "./idle-provider";

interface IdleGateProps {
  // The signed-in user; null while unknown (shows the placeholder).
  userId: string | null;
  // "Jane Doe" → "Are you Jane D.?".
  name: string | null;
  onSignOut: () => void;
  children: ReactNode;
}

// Wraps a section that shows resident data (Residents in Step 10, daily
// logs in Step 11). After 15 minutes with no input on this device (any
// tab; IdleProvider keeps the clock and the lock) the content unmounts, so
// its subscriptions end and its data leaves the page, and this asks who
// is here. The lock holds across pages, tabs and reloads until answered.
// Until the clock can be read it shows a placeholder, so nothing behind it
// mounts (or opens an access grant) early. "Yes, continue" mounts it again
// (its screens open their grants again); "No, sign out" signs out. A
// convenience on a shared tablet, not the security control: the server
// session is.
export const IdleGate = ({ userId, name, onSignOut, children }: IdleGateProps) => {
  const { ready, locked, unlock, registerGate } = useIdle();
  const yesRef = useRef<HTMLButtonElement>(null);

  useEffect(() => registerGate(), [registerGate]);

  // Land on the answer when the gate appears.
  useEffect(() => {
    if (ready && locked) yesRef.current?.focus();
  }, [ready, locked]);

  if (!ready || userId === null) {
    return (
      <div aria-busy="true" className="space-y-3">
        <span role="status" className="sr-only">
          Loading
        </span>
        <Skeleton className="h-8 w-full max-w-sm" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!locked) return children;

  const who = shortName(name);
  return (
    <section
      aria-labelledby="idle-gate-heading"
      aria-describedby="idle-gate-reason"
      className="flex min-h-80 flex-col items-center justify-center gap-4 rounded-lg border border-border bg-card px-4 py-8 text-center"
    >
      <LockIcon aria-hidden="true" className="size-6 text-muted-foreground" />
      <div className="w-full max-w-sm min-w-0 space-y-1">
        <h2 id="idle-gate-heading" className="text-xl font-semibold break-words">
          {who === "you" ? "Is this still you?" : `Are you ${who}?`}
        </h2>
        <p id="idle-gate-reason" className="text-sm text-muted-foreground">
          This page was hidden because nobody used it for 15 minutes.
        </p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-2 sm:w-auto sm:max-w-none sm:flex-row">
        <Button ref={yesRef} size="lg" className="h-11" onClick={unlock}>
          Yes, continue
        </Button>
        <Button variant="outline" size="lg" className="h-11" onClick={onSignOut}>
          No, sign out
        </Button>
      </div>
    </section>
  );
};
