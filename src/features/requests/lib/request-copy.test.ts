import { describe, expect, it } from "vitest";

import {
  askedAgo,
  approveLabel,
  decideLabel,
  decisionText,
  groupSummary,
  inboxTitle,
  pendingLabel,
  requestOutcome,
  requestContext,
  requesterLine,
  requestsBadge,
  seeAllText,
  shiftHeading,
  spokenShift,
} from "./request-copy";

const TZ = "America/Detroit";
// Sun Dec 27, 2026, 7:00 AM – 3:00 PM Eastern (UTC-5).
const SUN_7AM = Date.UTC(2026, 11, 27, 12, 0);
const SUN_3PM = Date.UTC(2026, 11, 27, 20, 0);
const shift = { startsAt: SUN_7AM, endsAt: SUN_3PM, timezone: TZ, homeName: "Maple House" };

describe("shift names", () => {
  it("reads a shift aloud in its home's zone", () => {
    expect(spokenShift(shift)).toBe("Sun, Dec 27, 7 AM shift at Maple House");
    expect(spokenShift({ ...shift, startsAt: SUN_7AM + 30 * 60_000 })).toBe(
      "Sun, Dec 27, 7:30 AM shift at Maple House",
    );
  });

  it("heads a shift with its date, times and home", () => {
    expect(shiftHeading(shift)).toBe("Sun, Dec 27 · 7:00 AM – 3:00 PM · Maple House");
  });

  it("names both days for an overnight", () => {
    const overnight = { ...shift, startsAt: SUN_3PM + 8 * 3_600_000, endsAt: SUN_3PM + 16 * 3_600_000 };
    expect(shiftHeading(overnight)).toBe("Sun, Dec 27 · Sun 11:00 PM – Mon 7:00 AM · Maple House");
  });
});

describe("pendingLabel", () => {
  it("says what the person is waiting on", () => {
    expect(pendingLabel("claim")).toBe("Requested");
    expect(pendingLabel("drop")).toBe("Asked to drop");
  });
});

describe("requestOutcome", () => {
  const closed = (
    kind: "claim" | "drop",
    status: "pending" | "approved" | "denied" | "cancelled" | "expired",
    closedBecause:
      | "shiftFilled"
      | "shiftChanged"
      | "shiftRemoved"
      | "memberDeactivated"
      | "timeOffApproved"
      | null = null,
  ) => requestOutcome({ kind, status, closedBecause });

  it("leaves out pending requests and ones the person cancelled", () => {
    expect(closed("claim", "pending")).toBeNull();
    expect(closed("drop", "cancelled")).toBeNull();
  });

  it("marks approvals green", () => {
    expect(closed("claim", "approved")).toEqual({
      label: "Approved",
      detail: "You're on this shift.",
      tone: "success",
    });
    expect(closed("drop", "approved")?.detail).toBe("You're off this shift.");
  });

  it("warns when a drop wasn't approved: they still work it", () => {
    expect(closed("drop", "denied")).toEqual({
      label: "Not approved",
      detail: "You're still on this shift.",
      tone: "warning",
    });
    expect(closed("drop", "expired")).toMatchObject({ label: "No answer", tone: "warning" });
    expect(closed("claim", "denied")).toEqual({ label: "Not approved", detail: null, tone: "muted" });
    expect(closed("claim", "expired")).toMatchObject({ label: "No answer", tone: "muted" });
  });

  it("explains requests closed by something else", () => {
    expect(closed("claim", "denied", "shiftFilled")?.detail).toBe("Someone else got this shift.");
    expect(closed("claim", "cancelled", "shiftChanged")?.detail).toBe(
      "The shift changed. Ask again if you still need to.",
    );
    expect(closed("drop", "cancelled", "shiftRemoved")).toEqual({
      label: "Closed",
      detail: "The shift was removed.",
      tone: "muted",
    });
    expect(closed("claim", "cancelled", "memberDeactivated")).toMatchObject({ label: "Closed" });
    expect(closed("claim", "cancelled", "timeOffApproved")?.detail).toBe(
      "Your time off then was approved.",
    );
  });
});

describe("inbox lines", () => {
  it("names claimers, and says when someone can't make it", () => {
    expect(requesterLine({ kind: "claim", requesterName: "Jo Park" })).toBe("Jo Park wants this shift");
    expect(requesterLine({ kind: "drop", requesterName: "Jo Park" })).toBe("Jo Park can't make it");
    expect(requesterLine({ kind: "drop", requesterName: null })).toBe("Unnamed member can't make it");
  });

  it("counts the people who asked for an open shift", () => {
    expect(groupSummary([{ kind: "claim" }])).toBe("1 person asked");
    expect(groupSummary([{ kind: "claim" }, { kind: "claim" }, { kind: "claim" }])).toBe("3 people asked");
    expect(groupSummary([{ kind: "drop" }])).toBeNull();
  });

  it("says when a request came in", () => {
    const now = SUN_7AM;
    expect(askedAgo(now - 10_000, now, TZ)).toBe("Asked just now");
    expect(askedAgo(now - 2 * 3_600_000, now, TZ)).toBe("Asked 2 hr ago");
    expect(askedAgo(now - 30 * 3_600_000, now, TZ)).toBe("Asked yesterday");
    expect(askedAgo(now - 20 * 86_400_000, now, TZ)).toBe("Asked Dec 7");
  });
});

describe("decide buttons", () => {
  const at = "the Sun, Dec 27, 7 AM shift at Maple House";

  it("says approving a drop opens the shift", () => {
    expect(approveLabel("claim")).toBe("Approve");
    expect(approveLabel("drop")).toBe("Approve: shift becomes open");
  });

  it("names the person and shift, starting with the visible words", () => {
    const claim = { kind: "claim" as const, requesterName: "Jo Park" };
    const drop = { kind: "drop" as const, requesterName: "Jo Park" };
    expect(decideLabel("approve", claim, shift)).toBe(`Approve Jo Park's request for ${at}`);
    expect(decideLabel("deny", claim, shift)).toBe(`Deny Jo Park's request for ${at}`);
    expect(decideLabel("approve", drop, shift)).toBe(
      `Approve: shift becomes open. Jo Park can't make ${at}`,
    );
    expect(decideLabel("deny", drop, shift)).toBe(`Deny Jo Park's request for ${at}`);
  });
});

describe("your own requests", () => {
  const at = "the Sun, Dec 27, 7 AM shift at Maple House";
  const claim = { kind: "claim" as const, requesterName: "Jo Park", isSelf: true };
  const drop = { kind: "drop" as const, requesterName: "Jo Park", isSelf: true };

  it("speaks to you", () => {
    expect(requesterLine(claim)).toBe("You want this shift");
    expect(requesterLine(drop)).toBe("You can't make it");
    expect(decideLabel("approve", claim, shift)).toBe(`Approve your request for ${at}`);
    expect(decideLabel("approve", drop, shift)).toBe(`Approve: shift becomes open. You can't make ${at}`);
    expect(decisionText("approve", claim, shift, 1)).toBe(
      `Approved. You're now on ${at}. 1 other request was denied.`,
    );
    expect(decisionText("approve", drop, shift, 0)).toBe(`Approved. You're off ${at}. It's now an open shift.`);
    expect(decisionText("deny", claim, shift, 0)).toBe(`Denied your request for ${at}.`);
    expect(decisionText("deny", drop, shift, 0)).toBe(`Denied. You're still on ${at}.`);
  });
});

describe("decisionText", () => {
  const claim = { kind: "claim" as const, requesterName: "Jo Park" };
  const drop = { kind: "drop" as const, requesterName: "Jo Park" };
  const at = "the Sun, Dec 27, 7 AM shift at Maple House";

  it("confirms an approved claim and the others it denied", () => {
    expect(decisionText("approve", claim, shift, 0)).toBe(`Approved. Jo Park is now on ${at}.`);
    expect(decisionText("approve", claim, shift, 1)).toBe(
      `Approved. Jo Park is now on ${at}. 1 other request was denied.`,
    );
    expect(decisionText("approve", claim, shift, 2)).toBe(
      `Approved. Jo Park is now on ${at}. 2 other requests were denied.`,
    );
  });

  it("says an approved drop leaves the shift open", () => {
    expect(decisionText("approve", drop, shift, 0)).toBe(`Approved. Jo Park is off ${at}. It's now an open shift.`);
  });

  it("confirms denials", () => {
    expect(decisionText("deny", claim, shift, 2)).toBe(`Denied Jo Park's request for ${at}.`);
    expect(decisionText("deny", drop, shift, 0)).toBe(`Denied. Jo Park is still on ${at}.`);
  });
});

describe("the inbox", () => {
  it("links to the full inbox with the count", () => {
    expect(seeAllText({ count: 12, more: false })).toBe("See all 12 requests");
    expect(seeAllText({ count: 100, more: true })).toBe("See all 100+ requests");
  });

  it("says which request a refusal was about", () => {
    expect(requestContext({ kind: "claim", requesterName: "Jo Park" }, shift)).toBe(
      "Jo Park wants this shift · Sun, Dec 27 · 7:00 AM – 3:00 PM · Maple House",
    );
  });

  it("titles the card with the pending count", () => {
    expect(inboxTitle({ count: 0, more: false })).toBe("Requests");
    expect(inboxTitle({ count: 3, more: false })).toBe("Requests (3)");
    expect(inboxTitle({ count: 100, more: true })).toBe("Requests (100+)");
  });

  it("badges the Dash item only when something is pending", () => {
    expect(requestsBadge({ count: 0, more: false })).toBeNull();
    expect(requestsBadge({ count: 1, more: false })).toEqual({
      text: "1",
      label: "1 pending request",
    });
    expect(requestsBadge({ count: 3, more: false })?.label).toBe(
      "3 pending requests",
    );
    expect(requestsBadge({ count: 100, more: true })).toEqual({
      text: "99+",
      label: "99+ pending requests",
    });
  });
});
