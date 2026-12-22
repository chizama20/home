import { describe, expect, it } from "vitest";

import { summaryRequests } from "./my-requests-summary";

const NOW = Date.UTC(2026, 11, 22, 17, 0);
const DAY = 24 * 3_600_000;

const row = (
  id: string,
  kind: "claim" | "drop",
  status: "pending" | "approved" | "denied" | "cancelled" | "expired",
  decidedAt: number | null = null,
) => ({ id, kind, status, closedBecause: null, decidedAt });

describe("summaryRequests", () => {
  it("keeps drops still waiting, not claims", () => {
    const out = summaryRequests(
      { pending: [row("a", "drop", "pending"), row("b", "claim", "pending")], recent: [] },
      NOW,
    );
    expect(out.pending.map((r) => r.id)).toEqual(["a"]);
  });

  it("shows drops answered this week, with their outcome, newest first as given", () => {
    const out = summaryRequests(
      {
        pending: [],
        recent: [
          row("a", "drop", "approved", NOW - DAY),
          row("b", "claim", "approved", NOW - DAY),
          row("c", "drop", "denied", NOW - 2 * DAY),
          row("d", "drop", "denied", NOW - 8 * DAY),
        ],
      },
      NOW,
    );
    expect(out.answered.map(({ request, outcome }) => [request.id, outcome.label])).toEqual([
      ["a", "Approved"],
      ["c", "Not approved"],
    ]);
  });

  it("leaves out ones the person cancelled, and caps the list", () => {
    const recent = [
      row("x", "drop", "cancelled", NOW - DAY),
      ...["a", "b", "c", "d"].map((id) => row(id, "drop", "approved", NOW - DAY)),
    ];
    const out = summaryRequests({ pending: [], recent }, NOW);
    expect(out.answered.map(({ request }) => request.id)).toEqual(["a", "b", "c"]);
  });
});
