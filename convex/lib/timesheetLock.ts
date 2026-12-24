// The approved-hours lock (Step 9a, docs/step-9-phase0-domain-model.md §6):
// a punch can't change while an approved timesheet of its member covers it,
// "covers" meaning its interval overlaps that approval's stored
// [windowStartAt, periodEndAt). Compares instants only, so it holds whatever
// the pay rules are or become. An open punch is [clockInAt, ∞).
//
// OCC: every check reads the member's approved range on
// by_memberId_and_status_and_periodEndAt, which approve inserts into, so an
// edit and an approval racing for the same hours serialise (§7.3).
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { formatPeriod } from "./payPeriods";

// Approvals of one member covering one range: 1–3 in practice.
const RANGE_CAP = 10;

export type Interval = { from: number; to: number };

// A punch's interval for the lock.
export function punchInterval(punch: { clockInAt: number; clockOutAt?: number }): Interval {
  return { from: punch.clockInAt, to: punch.clockOutAt ?? Number.POSITIVE_INFINITY };
}

// The member's approved rows whose [windowStartAt, periodEndAt) overlaps
// [from, to), ascending by periodEndAt. Reads by async iteration and stops
// at the first row whose window starts at or after `to` (windows start
// later as periodEndAt grows, so no later row can overlap). `complete` is
// false when the cap stopped the read first.
export async function approvedRangesOf(
  ctx: QueryCtx,
  memberId: Id<"members">,
  range: Interval,
): Promise<{ rows: Doc<"timesheets">[]; complete: boolean }> {
  const rows: Doc<"timesheets">[] = [];
  const query = ctx.db
    .query("timesheets")
    .withIndex("by_memberId_and_status_and_periodEndAt", (q) =>
      q.eq("memberId", memberId).eq("status", "approved").gt("periodEndAt", range.from),
    );
  for await (const row of query) {
    if (row.windowStartAt >= range.to) return { rows, complete: true };
    if (rows.length === RANGE_CAP) return { rows, complete: false };
    rows.push(row);
  }
  return { rows, complete: true };
}

function overlaps(interval: Interval, from: number, to: number): boolean {
  return interval.from < to && interval.to > from;
}

// The approval's label: "Dec 1 – 15, 2026".
export function approvalLabel(row: Doc<"timesheets">): string {
  return formatPeriod({ start: row.periodStart, end: row.periodEnd });
}

// CONFLICT when any interval overlaps one of the member's approvals,
// preferring an approval whose own dates it touches: "These hours are
// approved (Dec 1 – 15, 2026). Reopen the timesheet first."; else (only the
// earlier part of an approval's first workweek) "These hours count toward
// overtime on the approved Dec 16 – 31, 2026 timesheet. Reopen it first."
export async function assertHoursUnlocked(
  ctx: QueryCtx,
  memberId: Id<"members">,
  intervals: readonly Interval[],
): Promise<void> {
  for (const interval of intervals) {
    // Every row returned overlaps the interval's [from, to).
    const { rows } = await approvedRangesOf(ctx, memberId, interval);
    const own = rows.find((row) => overlaps(interval, row.snapshot.periodStartAt, row.periodEndAt));
    if (own !== undefined) {
      throw appError("CONFLICT", `These hours are approved (${approvalLabel(own)}). Reopen the timesheet first.`);
    }
    if (rows[0] !== undefined) {
      throw appError(
        "CONFLICT",
        `These hours count toward overtime on the approved ${approvalLabel(rows[0])} timesheet. Reopen it first.`,
      );
    }
  }
}

// For lists: one range read per distinct member (from its items' earliest
// instant to their latest), then an in-memory overlap test per item. Each
// item gets the first approval covering it (null when none). `locked` is
// also true past a capped read (fails closed, with row null).
export async function lockedBy(
  ctx: QueryCtx,
  items: readonly ({ memberId: Id<"members"> } & Interval)[],
): Promise<{ locked: boolean; row: Doc<"timesheets"> | null }[]> {
  const spans = new Map<Id<"members">, Interval>();
  for (const item of items) {
    const span = spans.get(item.memberId);
    spans.set(
      item.memberId,
      span === undefined
        ? { from: item.from, to: item.to }
        : { from: Math.min(span.from, item.from), to: Math.max(span.to, item.to) },
    );
  }
  const ranges = new Map<Id<"members">, { rows: Doc<"timesheets">[]; complete: boolean }>();
  for (const [memberId, span] of spans) {
    ranges.set(memberId, await approvedRangesOf(ctx, memberId, span));
  }
  return items.map((item) => {
    const { rows, complete } = ranges.get(item.memberId)!;
    const row = rows.find((r) => overlaps(item, r.windowStartAt, r.periodEndAt)) ?? null;
    if (row !== null) return { locked: true, row };
    const last = rows[rows.length - 1];
    return { locked: !complete && last !== undefined && item.to > last.periodEndAt, row: null };
  });
}

// lockedBy's flags only.
export async function lockedFlags(
  ctx: QueryCtx,
  items: readonly ({ memberId: Id<"members"> } & Interval)[],
): Promise<boolean[]> {
  return (await lockedBy(ctx, items)).map((item) => item.locked);
}
