import { useCallback, useSyncExternalStore } from "react";

// Small per-device choices (the selected home, the last org) kept in
// localStorage and shared live across tabs. One pattern for all of them.

// localStorage only fires "storage" in other tabs; this tells this one.
const CHANGE_EVENT = "home:device-storage-change";

const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
};

// Storage can throw (blocked site data, some private modes, a full quota).
// Then the value lives in memory for this page load instead, and memory wins
// over whatever stale value localStorage still holds.
const memory = new Map<string, string>();

const readStored = (key: string): string | null => {
  const remembered = memory.get(key);
  if (remembered !== undefined) return remembered;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStored = (key: string, value: string) => {
  if (readStored(key) === value) return;
  try {
    window.localStorage.setItem(key, value);
    // Storage works again: drop any value kept from an earlier failure, or
    // it would keep winning over what was just saved.
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

const getServerSnapshot = () => undefined;

// The value under `key` on this device: undefined until it can be read (on
// the server, during hydration, or while `key` is null), then the stored
// string or null. Writes are ignored while `key` is null.
export const useDeviceStorage = (key: string | null) => {
  const value = useSyncExternalStore(
    subscribe,
    () => (key === null ? undefined : readStored(key)),
    getServerSnapshot,
  );

  const write = useCallback(
    (next: string) => {
      if (key !== null) writeStored(key, next);
    },
    [key],
  );

  return [value, write] as const;
};
