import { describe, expect, it } from "vitest";

import {
  draftHint,
  publishButtonLabel,
  publishConfirmText,
  publishCounts,
  publishSummaryText,
} from "./publish-copy";

const preview = (overrides: Partial<Parameters<typeof publishConfirmText>[0]> = {}) => ({
  weekStartDate: "2026-12-21",
  draftCount: 21,
  needsNewTimeCount: 0,
  peopleToNotify: 8,
  warningCount: 0,
  truncated: false,
  ...overrides,
});

const shift = (status: "draft" | "published", needsNewTime = false) => ({ status, needsNewTime });

describe("publishCounts", () => {
  it("tells an empty, draft, mixed and published week apart", () => {
    expect(publishCounts([])).toEqual({ state: "empty", drafts: 0, ready: 0 });
    expect(publishCounts([shift("draft"), shift("draft", true)])).toEqual({
      state: "draft",
      drafts: 2,
      ready: 1,
    });
    expect(publishCounts([shift("published"), shift("draft")])).toEqual({
      state: "mixed",
      drafts: 1,
      ready: 1,
    });
    expect(publishCounts([shift("published")])).toEqual({ state: "published", drafts: 0, ready: 0 });
  });
});

describe("publishButtonLabel", () => {
  it("shows the ready count", () => {
    expect(publishButtonLabel(21)).toBe("Publish (21)");
    expect(publishButtonLabel(0)).toBe("Publish");
  });
});

describe("draftHint", () => {
  it("explains drafts, and flags drafts in a published week", () => {
    expect(draftHint(publishCounts([shift("draft")]))).toBe(
      "Dashed shifts are drafts. Only admins can see them.",
    );
    expect(draftHint(publishCounts([shift("published"), shift("draft"), shift("draft")]))).toBe(
      "2 drafts not published yet. Staff can't see dashed shifts until you publish.",
    );
    expect(draftHint(publishCounts([shift("published"), shift("draft")]))).toMatch(/^1 draft not/);
    expect(draftHint(publishCounts([shift("published")]))).toBeNull();
    expect(draftHint(publishCounts([]))).toBeNull();
  });

  it("counts ready drafts like the button, and names the ones held back", () => {
    expect(
      draftHint(publishCounts([shift("published"), shift("draft"), shift("draft", true)])),
    ).toBe(
      "1 draft not published yet (1 more needs a new time). Staff can't see dashed shifts until you publish.",
    );
    expect(draftHint(publishCounts([shift("draft"), shift("draft", true), shift("draft", true)]))).toBe(
      "Dashed shifts are drafts. Only admins can see them. 2 shifts need a new time.",
    );
  });

  it("says only what to fix when every draft needs a new time", () => {
    expect(draftHint(publishCounts([shift("draft", true), shift("draft", true)]))).toBe(
      "2 shifts need a new time. Open each amber shift to fix it.",
    );
    expect(draftHint(publishCounts([shift("published"), shift("draft", true)]))).toBe(
      "1 shift needs a new time. Open each amber shift to fix it.",
    );
  });
});

describe("publishConfirmText", () => {
  it("says how many shifts and people", () => {
    expect(publishConfirmText(preview())).toEqual({
      canPublish: true,
      title: "Publish 21 shifts for the week of Dec 21?",
      description: "8 people will be notified.",
      confirmLabel: "Publish 21 shifts",
    });
    expect(publishConfirmText(preview({ draftCount: 1, peopleToNotify: 1 }))).toMatchObject({
      title: "Publish 1 shift for the week of Dec 21?",
      description: "1 person will be notified.",
    });
  });

  it("adds the shifts left out for a new time", () => {
    expect(publishConfirmText(preview({ needsNewTimeCount: 2 })).description).toBe(
      "8 people will be notified. 2 shifts need a new time and won't be published.",
    );
    expect(publishConfirmText(preview({ needsNewTimeCount: 1 })).description).toContain(
      "1 shift needs a new time",
    );
  });

  it("says when no one hears about it", () => {
    expect(publishConfirmText(preview({ peopleToNotify: 0 })).description).toBe(
      "No one will be notified.",
    );
  });

  it("refuses when nothing is ready or the week is too big", () => {
    expect(publishConfirmText(preview({ draftCount: 0, needsNewTimeCount: 2 }))).toEqual({
      canPublish: false,
      title: "Nothing ready to publish",
      description: "2 shifts need a new time first. Open each amber shift to fix it.",
    });
    expect(publishConfirmText(preview({ draftCount: 0 }))).toMatchObject({
      canPublish: false,
      title: "Nothing to publish",
    });
    expect(publishConfirmText(preview({ truncated: true }))).toMatchObject({
      canPublish: false,
      title: "Too many shifts to publish",
    });
  });
});

describe("publishSummaryText", () => {
  it("lists only what happened", () => {
    expect(publishSummaryText({ published: 21, notified: 8, skippedNeedsNewTime: 0 })).toBe(
      "21 shifts published · 8 people notified",
    );
    expect(publishSummaryText({ published: 1, notified: 1, skippedNeedsNewTime: 1 })).toBe(
      "1 shift published · 1 person notified · 1 needs a new time (not published)",
    );
    expect(publishSummaryText({ published: 3, notified: 0, skippedNeedsNewTime: 0 })).toBe(
      "3 shifts published",
    );
    expect(publishSummaryText({ published: 0, notified: 0, skippedNeedsNewTime: 2 })).toBe(
      "Nothing was published.",
    );
  });
});

describe("publishConfirmText warnings", () => {
  it("mentions shifts with warnings without blocking the publish", () => {
    expect(publishConfirmText(preview({ warningCount: 2 }))).toMatchObject({
      canPublish: true,
      description: "8 people will be notified. 2 shifts have warnings.",
    });
    expect(publishConfirmText(preview({ warningCount: 1 })).description).toBe(
      "8 people will be notified. 1 shift has warnings.",
    );
    expect(publishConfirmText(preview()).description).toBe("8 people will be notified.");
  });
});
