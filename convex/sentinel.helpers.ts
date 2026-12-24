/// <reference types="vite/client" />
// The PHI sentinel check (docs/step-10-phase0-domain-model.md §10), for the
// resident test suites from 10a on. Seed residents whose fields hold
// markers (marker("allergies"), a marker DOB, a marker phone...), capture
// console output and thrown errors while running every resident function,
// then assert no marker reached a channel that must never hold resident
// data: audit rows, notifications, platform audit rows, scheduled-function
// arguments, error messages, ConvexError.data or console.*.
//
// The two dots keep the Convex bundler from deploying this file (it skips
// multi-dot names); vitest only collects *.test.ts.
import { expect, vi } from "vitest";
import type { Test } from "./test.helpers";

export const SENTINEL = "ZZSENTINEL";

// A unique text marker for one field: "ZZSENTINEL-allergies".
export function marker(field: string): string {
  return `${SENTINEL}-${field}`;
}

// The paths inside `value` where any marker appears, e.g. "after.changed[0]".
// Walks objects, arrays and Error objects (message and ConvexError data).
export function findMarkers(value: unknown, markers: readonly string[] = [SENTINEL], path = ""): string[] {
  if (typeof value === "string") return markers.some((m) => value.includes(m)) ? [path || "(value)"] : [];
  // A number leaks only as itself (a weight): exact match, so ids and
  // timestamps never collide with it.
  if (typeof value === "number") return markers.includes(String(value)) ? [path || "(value)"] : [];
  if (value instanceof Error) {
    return [
      ...findMarkers(value.message, markers, `${path}.message`),
      ...findMarkers((value as { data?: unknown }).data, markers, `${path}.data`),
    ];
  }
  if (Array.isArray(value)) return value.flatMap((item, i) => findMarkers(item, markers, `${path}[${i}]`));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      findMarkers(item, markers, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

export type ConsoleCapture = { calls: () => { method: string; args: unknown[] }[]; restore: () => void };

// Silences and records console.* until restore().
export function captureConsole(): ConsoleCapture {
  const spies = CONSOLE_METHODS.map((method) => ({
    method,
    spy: vi.spyOn(console, method).mockImplementation(() => {}),
  }));
  return {
    calls: () => spies.flatMap(({ method, spy }) => spy.mock.calls.map((args) => ({ method, args }))),
    restore: () => spies.forEach(({ spy }) => spy.mockRestore()),
  };
}

// The error `promise` rejects with, or null when it resolves: for running
// error paths and keeping what they threw.
export async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
}

// Rows read per channel: far above any test's data.
const SCAN_LIMIT = 2000;

// Every place a marker leaked, as "channel[index].path". Empty means clean.
export async function sentinelLeaks(
  t: Test,
  options: { markers?: readonly string[]; console?: ConsoleCapture; errors?: readonly unknown[] } = {},
): Promise<string[]> {
  const markers = options.markers ?? [SENTINEL];
  const channels = await t.run(async (ctx) => ({
    auditLog: await ctx.db.query("auditLog").take(SCAN_LIMIT),
    notifications: await ctx.db.query("notifications").take(SCAN_LIMIT),
    platformAuditLog: await ctx.db.query("platformAuditLog").take(SCAN_LIMIT),
    scheduledFunctions: (await ctx.db.system.query("_scheduled_functions").take(SCAN_LIMIT)).map((job) => ({
      name: job.name,
      args: job.args,
    })),
  }));
  const leaks: string[] = [];
  for (const [channel, rows] of Object.entries(channels)) {
    rows.forEach((row, i) => leaks.push(...findMarkers(row, markers).map((path) => `${channel}[${i}].${path}`)));
  }
  options.console?.calls().forEach(({ method, args }, i) => {
    leaks.push(...findMarkers(args, markers).map((path) => `console.${method}#${i}${path}`));
  });
  options.errors?.forEach((error, i) => {
    leaks.push(...findMarkers(error, markers).map((path) => `errors[${i}]${path}`));
  });
  return leaks;
}

// Asserts sentinelLeaks finds nothing, listing every leak when it does.
export async function expectNoSentinel(
  t: Test,
  options: Parameters<typeof sentinelLeaks>[1] = {},
): Promise<void> {
  expect(await sentinelLeaks(t, options)).toEqual([]);
}
