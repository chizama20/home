import { localDateString } from "../../../../convex/lib/localTime";
import { dayAwareRange } from "./hours-layout";

// "Ask for a fix" status on a staff punch row (Step 8b §5.6): the pending
// request, or the latest answer. Never the reason, note or who answered
// (punchCorrections.mine doesn't return them).

type FixTimes = { clockInAt: number; clockOutAt: number };

export type FixView = {
  _id: string;
  punchId: string;
  timezone: string;
  status: "pending" | "approved" | "denied" | "cancelled" | "closed";
  // The punch's times when asked: a time on another day says which.
  punchBefore: FixTimes;
  requested: FixTimes;
  applied: FixTimes | null;
  closedBecause: "punchEdited" | "punchVoided" | null;
};


// The fix to show on a punch: its pending one, else its newest answer
// (`recent` is newest first).
export function fixFor<F extends FixView>(punchId: string, fixes: { pending: readonly F[]; recent: readonly F[] } | undefined): F | null {
  if (fixes === undefined) return null;
  return fixes.pending.find((f) => f.punchId === punchId) ?? fixes.recent.find((f) => f.punchId === punchId) ?? null;
}

export function fixStatusText(fix: FixView): { text: string; tone: "success" | "muted" } {
  const tz = fix.timezone;
  const day = localDateString(fix.punchBefore.clockInAt, tz);
  const range = (t: FixTimes) => dayAwareRange(t.clockInAt, t.clockOutAt, tz, day);
  switch (fix.status) {
    case "pending":
      return { text: `You asked for ${range(fix.requested)} · Waiting for admin`, tone: "muted" };
    case "approved":
      return fix.applied === null
        ? { text: `Fix approved: ${range(fix.requested)}`, tone: "success" }
        : { text: `Fix approved with changes: ${range(fix.applied)}`, tone: "success" };
    case "denied":
      return { text: "Fix not approved. Talk to your admin if it's still wrong.", tone: "muted" };
    case "cancelled":
      return { text: "You took back your fix request.", tone: "muted" };
    case "closed":
      return {
        text:
          fix.closedBecause === "punchVoided"
            ? "An admin removed this punch, so your fix request closed."
            : "An admin edited this punch, so your fix request closed.",
        tone: "muted",
      };
  }
}
