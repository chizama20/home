import { requestOutcome, type Outcome } from "./request-copy";

// What the compact "Your requests" on My shifts shows: the member's drop
// requests still waiting, then drops answered in the last week (at most
// SUMMARY_ANSWERED), so someone who tapped "Can't make it" there sees the
// answer there. Claims live on Open shifts, with the full list.

export const SUMMARY_ANSWERED = 3;
const WEEK_MS = 7 * 24 * 3_600_000;

type Row = {
  kind: "claim" | "drop";
  status: "pending" | "approved" | "denied" | "cancelled" | "expired";
  closedBecause: Parameters<typeof requestOutcome>[0]["closedBecause"];
  decidedAt: number | null;
};

export function summaryRequests<R extends Row>(
  data: { pending: readonly R[]; recent: readonly R[] },
  now: number,
): { pending: R[]; answered: { request: R; outcome: Outcome }[] } {
  const pending = data.pending.filter((r) => r.kind === "drop");
  const answered = data.recent
    .filter((r) => r.kind === "drop" && r.decidedAt !== null && now - r.decidedAt < WEEK_MS)
    .flatMap((request) => {
      const outcome = requestOutcome(request);
      return outcome === null ? [] : [{ request, outcome }];
    })
    .slice(0, SUMMARY_ANSWERED);
  return { pending, answered };
}
