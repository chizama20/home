"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useUserId } from "@/features/auth/api/use-user-id";
import { useDeviceStorage } from "@/lib/device-storage";
import { useSessionStartedAt } from "../api/use-session-started-at";
import { useIdleClock } from "../hooks/use-idle-clock";
import { countsAsInput, idleDecision, lockedAtKey, parseLastInput, shouldWriteInput } from "../lib/idle";

type IdleState = {
  // False until the stored clock and lock can be read: gates show a
  // placeholder until then, so nothing behind them mounts (or opens an
  // access grant) before we know whether to lock.
  ready: boolean;
  locked: boolean;
  // "Yes, continue": counts as input and clears the lock in every tab.
  unlock: () => void;
  // A gate on screen registers itself; input on the lock question
  // doesn't count (countsAsInput).
  registerGate: () => () => void;
};

const IdleContext = createContext<IdleState | null>(null);

const INPUT_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel"] as const;

// One idle clock for everything under /[orgSlug] (Step 10 §9), mounted in
// its layout. It records input into the shared clock (at most every 30 s;
// opening the page isn't input), signs out after 12 hours with no input
// since the later of the last input and this sign-in, and holds the
// 15-minute lock that IdleGate shows. The lock is stored per user on this
// device, so moving to another page, another tab or reloading never skips
// "Are you Jane D.?". A convenience on a shared tablet; the server session
// is the security control.
export const IdleProvider = ({ children }: { children: ReactNode }) => {
  const userId = useUserId() ?? null;
  const { signOut } = useAuthFlows();
  const sessionStartedAt = useSessionStartedAt();
  const { ready: clockReady, lastInputAt, now, markActive } = useIdleClock(userId);
  const [lockRaw, writeLock] = useDeviceStorage(userId === null ? null : lockedAtKey(userId));
  const [firstPass, setFirstPass] = useState(true);
  const [gates, setGates] = useState(0);

  const ready = clockReady && lockRaw !== undefined;
  const decision = idleDecision({
    lastInputAt,
    sessionStartedAt,
    lockedAt: parseLastInput(lockRaw),
    now,
    firstPass,
  });
  const locked = ready && decision.locked;
  // The first ready pass ends once there's nothing left to reset (the
  // effect below writes now, and the next pass sees a fresh value).
  if (ready && firstPass && !decision.reset) setFirstPass(false);

  // Act on the decision once the clock can be read.
  const signedOut = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (decision.reset) {
      markActive();
      writeLock("");
    }
    if (decision.startLock) writeLock(String(Date.now()));
    if (decision.signOut && !signedOut.current) {
      signedOut.current = true;
      signOut();
    }
  }, [ready, decision.reset, decision.startLock, decision.signOut, markActive, writeLock, signOut]);

  // Input, read through refs so the listeners stay put.
  const live = useRef({ lastInputAt, locked, gates, signOut: decision.signOut });
  useEffect(() => {
    live.current = { lastInputAt, locked, gates, signOut: decision.signOut };
  });
  useEffect(() => {
    if (!ready) return;
    const record = () => {
      const at = Date.now();
      const { lastInputAt: last, locked: isLocked, gates: shown, signOut: leaving } = live.current;
      if (signedOut.current || leaving || !countsAsInput(isLocked, shown > 0)) return;
      if (shouldWriteInput(last, at)) markActive();
    };
    for (const name of INPUT_EVENTS) window.addEventListener(name, record, { passive: true });
    return () => {
      for (const name of INPUT_EVENTS) window.removeEventListener(name, record);
    };
  }, [ready, markActive]);

  const unlock = useCallback(() => {
    markActive();
    writeLock("");
  }, [markActive, writeLock]);

  const registerGate = useCallback(() => {
    setGates((n) => n + 1);
    return () => setGates((n) => n - 1);
  }, []);

  const value = useMemo<IdleState>(
    () => ({ ready: ready && !decision.signOut, locked, unlock, registerGate }),
    [ready, decision.signOut, locked, unlock, registerGate],
  );

  return <IdleContext value={value}>{children}</IdleContext>;
};

export const useIdle = (): IdleState => {
  const value = use(IdleContext);
  if (value === null) throw new Error("useIdle must be used inside <IdleProvider>");
  return value;
};
