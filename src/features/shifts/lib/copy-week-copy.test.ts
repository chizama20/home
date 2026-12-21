import { describe, expect, it } from "vitest";

import { copyConfirmText, copySummaryText } from "./copy-week-copy";

const preview = (sourceCount: number, targetCount: number) => ({
  fromWeekStartDate: "2026-12-13",
  toWeekStartDate: "2026-12-20",
  sourceCount,
  targetCount,
});

describe("copyConfirmText", () => {
  it("asks once when the week is empty", () => {
    expect(copyConfirmText(preview(21, 0))).toEqual({
      canCopy: true,
      title: "Copy 21 shifts from Dec 13 – 19, 2026 as drafts?",
      description: "Anyone already booked at that time is left open. Only admins see drafts.",
      confirmLabel: "Copy 21 shifts",
    });
  });

  it("warns with both counts when the week has shifts", () => {
    const text = copyConfirmText(preview(1, 5));
    expect(text.title).toBe("This week already has 5 shifts");
    expect(text.description).toContain("adds 1 shift from Dec 13 – 19, 2026");
    expect(text.description).toContain("Nothing is replaced");
  });

  it("refuses an empty or oversized source week", () => {
    expect(copyConfirmText(preview(0, 0))).toMatchObject({ canCopy: false, title: "Nothing to copy" });
    expect(copyConfirmText(preview(501, 0))).toMatchObject({
      canCopy: false,
      title: "Too many shifts to copy",
    });
  });

  it("says 'more than 500' for a capped target count", () => {
    expect(copyConfirmText(preview(3, 501)).title).toBe(
      "This week already has more than 500 shifts",
    );
  });
});

describe("copySummaryText", () => {
  it("lists only what happened", () => {
    expect(
      copySummaryText({ copied: 21, openedDueToClash: 2, needsNewTime: 1, openedInactive: 0 }),
    ).toBe("21 shifts copied as drafts · 2 left open (already booked) · 1 needs a new time (left open)");
    expect(
      copySummaryText({ copied: 1, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0 }),
    ).toBe("1 shift copied as drafts");
    expect(
      copySummaryText({ copied: 4, openedDueToClash: 0, needsNewTime: 2, openedInactive: 1 }),
    ).toBe("4 shifts copied as drafts · 1 left open (no longer active) · 2 need a new time (left open)");
  });

  it("handles an empty copy", () => {
    expect(
      copySummaryText({ copied: 0, openedDueToClash: 0, needsNewTime: 0, openedInactive: 0 }),
    ).toBe("Nothing was copied.");
  });
});
