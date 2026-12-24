import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getOwned } from "./access";
import { writeAudit } from "./audit";
import { appError } from "./errors";
import { assertHoursUnlocked, punchInterval } from "./timesheetLock";
import { createNotifications, isNotifiable } from "./notifications";
import { memberName, openPunchOf, punchesOfShift, punchMatches, scheduleMissedCheck, shiftOf } from "./punches";
import {
  MAX_PUNCH_EDITS,
  PUNCH_LOOKBACK_MS,
  formatPunchRange,
  missedClockOutDue,
  nonVoidEditCount,
  punchSnapshot,
  validatePunchTimes,
} from "./punchRules";

// Admin punch edits (Step 8b, docs/step-8-phase0-domain-model.md §5.5,
// §5.6): the one path that changes a punch's times, home or shift, shared
// by punches.edit and punchCorrections.approve, plus the pieces add, void
// and the review actions reuse: the overlap check, shift linking,
// shifts.hasPunches upkeep, closing a pending fix, and the person's
// in-app notice. Notes are admins only: never audited or notified. Nothing
// here deletes a punch or a fix (§9).

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };
export type AdminCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

export const CHANGED = "This punch changed. Review it again.";
export const TOO_MANY_EDITS = "This punch has been changed too many times. Void it and add a new one.";

// A punch's home, shift and times, as edits[].before records them.
export function punchTimes(punch: Doc<"punches">) {
  return {
    homeId: punch.homeId,
    ...(punch.shiftId === undefined ? {} : { shiftId: punch.shiftId }),
    clockInAt: punch.clockInAt,
    ...(punch.clockOutAt === undefined ? {} : { clockOutAt: punch.clockOutAt }),
  };
}

// Refuses a change past the edit cap (voids don't count; void itself is
// always allowed).
export function assertCanEdit(punch: Doc<"punches">): void {
  if (nonVoidEditCount(punch.edits) >= MAX_PUNCH_EDITS) throw appError("CONFLICT", TOO_MANY_EDITS);
}

// The member's non-voided punch overlapping [clockInAt, clockOutAt) (open:
// to infinity), other than `exceptId`, or null. The findOverlappingShift
// two-range trick on by_memberId_and_clockInAt: the latest punch starting
// in the look-back before clockInAt (non-voided punches never overlap, so
// only it can reach past clockInAt), then any starting inside the range.
// Both loops skip voided punches and stop at the first other one; the
// ranges are a few days of one member's punches. Plus the member's open
// punch, which may have started before the look-back.
export async function findOverlappingPunch(
  ctx: OrgCtx,
  memberId: Id<"members">,
  clockInAt: number,
  clockOutAt: number | undefined,
  exceptId: Id<"punches"> | null,
): Promise<Doc<"punches"> | null> {
  const end = clockOutAt ?? Infinity;
  const counts = (p: Doc<"punches">) => p.status !== "voided" && p._id !== exceptId;
  const before = ctx.db
    .query("punches")
    .withIndex("by_memberId_and_clockInAt", (q) =>
      q.eq("memberId", memberId).gte("clockInAt", clockInAt - PUNCH_LOOKBACK_MS).lt("clockInAt", clockInAt),
    )
    .order("desc");
  for await (const p of before) {
    if (!counts(p)) continue;
    if ((p.clockOutAt ?? Infinity) > clockInAt) return p;
    break;
  }
  const inside = ctx.db
    .query("punches")
    .withIndex("by_memberId_and_clockInAt", (q) =>
      clockOutAt === undefined
        ? q.eq("memberId", memberId).gte("clockInAt", clockInAt)
        : q.eq("memberId", memberId).gte("clockInAt", clockInAt).lt("clockInAt", clockOutAt),
    );
  for await (const p of inside) {
    if (counts(p)) return p;
  }
  const open = await openPunchOf(ctx, memberId);
  return open !== null && counts(open) && open.clockInAt < end ? open : null;
}

// Throws CONFLICT when the times overlap another of the member's punches:
// "Jane was clocked in at Dixie then (6:58 AM – 3:04 PM)."
export async function assertNoOverlap(
  ctx: OrgCtx,
  memberId: Id<"members">,
  clockInAt: number,
  clockOutAt: number | undefined,
  exceptId: Id<"punches"> | null,
): Promise<void> {
  const other = await findOverlappingPunch(ctx, memberId, clockInAt, clockOutAt, exceptId);
  if (other === null) return;
  const home = await ctx.db.get("homes", other.homeId);
  const name = (await memberName(ctx, memberId)) ?? "They";
  const where =
    home === null ? "" : ` at ${home.name} then (${formatPunchRange(other.clockInAt, other.clockOutAt, home.timezone)})`;
  throw appError("CONFLICT", `${name} was clocked in${where}.`);
}

// The shift a punch at `homeId` is tied to, checked (invariant 5): the
// member's published shift at that home, matching the times as clock-in
// would (lib/punches.ts punchMatches). null = not tied to a shift.
// `kept`: the punch already had this shift, so a mismatch means the new
// times left it ("Unlink it instead", field clockInAt); otherwise field
// shiftId.
export async function linkShift(
  ctx: OrgCtx,
  link: {
    memberId: Id<"members">;
    homeId: Id<"homes">;
    shiftId: Id<"shifts"> | null;
    clockInAt: number;
    clockOutAt?: number;
  },
  now: number,
  kept: boolean,
): Promise<Doc<"shifts"> | null> {
  if (link.shiftId === null) return null;
  const shift = await getOwned(ctx, "shifts", link.shiftId, "shiftId");
  if (shift.status !== "published" || shift.memberId !== link.memberId || shift.homeId !== link.homeId) {
    throw appError("VALIDATION", "Pick one of their published shifts at this home", "shiftId");
  }
  if (!punchMatches(link, shift.startsAt, shift.endsAt, now)) {
    throw kept
      ? appError("VALIDATION", "These times no longer match this shift. Unlink it instead.", "clockInAt")
      : appError("VALIDATION", "That shift doesn't match these times", "shiftId");
  }
  return shift;
}

// Invariant 5 after a punch leaves a shift (unlink or relink; void is
// exempt): if the shift still has punches, one of them must still match
// it. Call after patching the punch.
async function assertOldShiftStillMatched(ctx: AdminCtx, shift: Doc<"shifts">, now: number): Promise<void> {
  const remaining = await punchesOfShift(ctx, shift._id);
  if (remaining.length > 0 && !remaining.some((p) => punchMatches(p, shift.startsAt, shift.endsAt, now))) {
    throw appError(
      "VALIDATION",
      "The shift's other clock-in doesn't match its times, so this one can't leave it. Edit that one first.",
      "shiftId",
    );
  }
}

// Sets shifts.hasPunches on a shift a punch was just tied to.
export async function markShiftPunched(ctx: AdminCtx, shift: Doc<"shifts"> | null): Promise<void> {
  if (shift !== null && shift.hasPunches !== true) {
    await ctx.db.patch("shifts", shift._id, { hasPunches: true });
  }
}

// Clears shifts.hasPunches when no non-voided punch is tied to the shift
// any more. Call after patching the punch (the reads see that write).
export async function syncShiftPunched(ctx: AdminCtx, shiftId: Id<"shifts">): Promise<void> {
  if ((await punchesOfShift(ctx, shiftId)).length > 0) return;
  const shift = await ctx.db.get("shifts", shiftId);
  if (shift !== null && shift.hasPunches === true) {
    await ctx.db.patch("shifts", shiftId, { hasPunches: undefined });
  }
}

// What the audit log records about a fix request. Never the reason.
export function correctionSnapshot(fix: Doc<"punchCorrections">) {
  return {
    memberId: fix.memberId,
    punchId: fix.punchId,
    homeId: fix.homeId,
    status: fix.status,
    punchBefore: fix.punchBefore,
    requested: fix.requested,
    applied: fix.applied,
    closedBecause: fix.closedBecause,
    hasReason: fix.reason !== undefined,
  };
}

// Tells the person how their fix ended (in-app), unless they're the admin
// acting or no longer active.
export async function noticeFixDecided(
  ctx: AdminCtx,
  fix: Doc<"punchCorrections">,
  outcome: "approved" | "changed" | "denied" | "closed",
  times: { clockInAt: number; clockOutAt: number },
): Promise<void> {
  if (!(await isNotifiable(ctx, fix.memberId))) return;
  await createNotifications(ctx, [
    {
      kind: "correctionDecided",
      memberId: fix.memberId,
      homeId: fix.homeId,
      correctionId: fix._id,
      outcome,
      clockInAt: times.clockInAt,
      clockOutAt: times.clockOutAt,
      email: false,
    },
  ]);
}

// An admin edited or voided the punch: its pending fix (if any) is closed,
// audited, and the requester told. One index read.
export async function closePendingFix(
  ctx: AdminCtx,
  punchId: Id<"punches">,
  because: "punchEdited" | "punchVoided",
  now: number,
): Promise<void> {
  const fix = await ctx.db
    .query("punchCorrections")
    .withIndex("by_punchId_and_status", (q) => q.eq("punchId", punchId).eq("status", "pending"))
    .first();
  if (fix === null) return;
  const patch = { status: "closed" as const, closedBecause: because, decidedBy: ctx.member._id, decidedAt: now };
  await ctx.db.patch("punchCorrections", fix._id, patch);
  await writeAudit(ctx, {
    action: "punchCorrections.close",
    table: "punchCorrections",
    docId: fix._id,
    before: correctionSnapshot(fix),
    after: correctionSnapshot({ ...fix, ...patch }),
  });
  await noticeFixDecided(ctx, fix, "closed", fix.punchBefore);
}

// Tells the person an admin changed, added, removed or checked their
// hours (in-app only, never emailed: Baba, Dec 22), unless they're that
// admin or no longer active. `punch` as it is after the change.
export async function noticePunchEdited(
  ctx: AdminCtx,
  punch: Doc<"punches">,
  action: "edited" | "added" | "voided" | "checked",
): Promise<void> {
  if (!(await isNotifiable(ctx, punch.memberId))) return;
  await createNotifications(ctx, [
    {
      kind: "punchEdited",
      memberId: punch.memberId,
      homeId: punch.homeId,
      punchId: punch._id,
      action,
      clockInAt: punch.clockInAt,
      ...(punch.clockOutAt === undefined ? {} : { clockOutAt: punch.clockOutAt }),
      email: false,
    },
  ]);
}

// The punch after an edit.
export type PunchChange = {
  clockInAt: number;
  // Unset keeps an open punch open; a closed punch can't be reopened.
  clockOutAt?: number;
  homeId: Id<"homes">;
  shiftId: Id<"shifts"> | null;
};

// Applies an admin's edit (§5.5) to a punch that isn't voided, after the
// caller has checked its `expected` times and cleaned the note:
// - validatePunchTimes; the edit cap; "Nothing changed.";
// - the home is the org's (archived only for a closed punch);
// - the shift, if any, is linkShift's;
// - no overlap with the member's other punches;
// then writes the times, home and shift, clockOutSource admin when the end
// changed, clears reviewNeeded, records edits (`action`, the times before,
// the note), keeps shifts.hasPunches true on the new shift and recomputed
// on the old, schedules an earlier missed clock-out check if an open
// punch's due moved earlier, and writes one punches.edit audit row (with
// hasNote, and correctionId for an approved fix). Returns the punch after.
// The caller closes a pending fix and sends notices.
export async function applyPunchEdit(
  ctx: AdminCtx,
  punch: Doc<"punches">,
  change: PunchChange,
  entry: { action: "edit" | "approveFix"; note: string; correctionId?: Id<"punchCorrections"> },
  now: number,
): Promise<Doc<"punches">> {
  if (punch.status === "voided") throw appError("CONFLICT", CHANGED);
  if (punch.status === "closed" && change.clockOutAt === undefined) {
    throw appError("VALIDATION", "A closed punch needs a clock-out", "clockOutAt");
  }
  const problem = validatePunchTimes(change, now);
  if (problem !== null) throw appError("VALIDATION", problem.message, problem.field);
  assertCanEdit(punch);
  if (
    change.clockInAt === punch.clockInAt &&
    change.clockOutAt === punch.clockOutAt &&
    change.homeId === punch.homeId &&
    change.shiftId === (punch.shiftId ?? null)
  ) {
    throw appError("VALIDATION", "Nothing changed.");
  }
  // Step 9 lock: moving hours out of or into an approved window both change it.
  await assertHoursUnlocked(ctx, punch.memberId, [punchInterval(punch), punchInterval(change)]);
  const home = await getOwned(ctx, "homes", change.homeId, "homeId");
  if (change.clockOutAt === undefined && home.archivedAt !== undefined) {
    throw appError("CONFLICT", "That home is archived", "homeId");
  }
  const shift = await linkShift(
    ctx,
    { memberId: punch.memberId, ...change },
    now,
    change.shiftId !== null && change.shiftId === punch.shiftId,
  );
  await assertNoOverlap(ctx, punch.memberId, change.clockInAt, change.clockOutAt, punch._id);

  const oldShift = await shiftOf(ctx, punch);
  const patch = {
    homeId: change.homeId,
    shiftId: change.shiftId ?? undefined,
    clockInAt: change.clockInAt,
    clockOutAt: change.clockOutAt,
    status: change.clockOutAt === undefined ? ("open" as const) : ("closed" as const),
    ...(change.clockOutAt === punch.clockOutAt ? {} : { clockOutSource: "admin" as const }),
    reviewNeeded: undefined,
    edits: [
      ...punch.edits,
      {
        at: now,
        by: ctx.member._id,
        action: entry.action,
        before: punchTimes(punch),
        note: entry.note,
        ...(entry.correctionId === undefined ? {} : { correctionId: entry.correctionId }),
      },
    ],
  };
  await ctx.db.patch("punches", punch._id, patch);
  const after: Doc<"punches"> = { ...punch, ...patch };
  await markShiftPunched(ctx, shift);
  if (oldShift !== null && oldShift._id !== shift?._id) {
    await assertOldShiftStillMatched(ctx, oldShift, now);
    await syncShiftPunched(ctx, oldShift._id);
  }
  if (after.status === "open") {
    const due = missedClockOutDue(after, shift);
    if (due < missedClockOutDue(punch, oldShift)) await scheduleMissedCheck(ctx, punch._id, due);
  }
  await writeAudit(ctx, {
    action: "punches.edit",
    table: "punches",
    docId: punch._id,
    before: punchSnapshot(punch),
    after: {
      ...punchSnapshot(after),
      hasNote: true,
      ...(entry.correctionId === undefined ? {} : { correctionId: entry.correctionId }),
    },
  });
  return after;
}
