import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import { formatMonthDay } from "../../../../convex/lib/shiftFormat";
import { MAX_SHIFTS_PER_HOME_WEEK } from "../../../../convex/lib/shiftRules";

// Words for "Publish": the toolbar button and hints (from the week on
// screen), the confirm before (from publishWeekPreview) and the summary
// after (from publishWeek).

export type PublishPreview = FunctionReturnType<typeof api.shifts.publishWeekPreview>;

export type PublishResult = FunctionReturnType<typeof api.shifts.publishWeek>;

const shifts = (n: number) => `${n} ${n === 1 ? "shift" : "shifts"}`;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const needVerb = (n: number) => (n === 1 ? "needs" : "need");

// Where a week stands, from the shifts starting in it.
// - empty: nothing to publish or show.
// - draft: only drafts (never published).
// - mixed: published, plus drafts added since.
// - published: every shift is published.
export type PublishState = "empty" | "draft" | "mixed" | "published";

export type PublishCounts = {
  state: PublishState;
  // Every draft, including those that still need a new time.
  drafts: number;
  // Drafts publishWeek would publish (not needing a new time).
  ready: number;
};

export function publishCounts(
  weekShifts: readonly { status: "draft" | "published"; needsNewTime: boolean }[],
): PublishCounts {
  const drafts = weekShifts.filter((s) => s.status === "draft");
  const ready = drafts.filter((s) => !s.needsNewTime).length;
  const published = weekShifts.length - drafts.length;
  const state: PublishState =
    weekShifts.length === 0
      ? "empty"
      : drafts.length === 0
        ? "published"
        : published === 0
          ? "draft"
          : "mixed";
  return { state, drafts: drafts.length, ready };
}

// The toolbar button: "Publish (21)", or plain "Publish" when only shifts
// that need a new time are left (the button is then quiet, and the confirm
// explains).
export const publishButtonLabel = (ready: number) => (ready > 0 ? `Publish (${ready})` : "Publish");

// The muted line above the week, counted like the button: what drafts mean,
// in a week that's already out that staff aren't seeing everything yet, and
// any drafts held back for a new time.
export function draftHint(counts: PublishCounts): string | null {
  const { state, drafts, ready } = counts;
  if (drafts === 0) return null;
  const needsNew = drafts - ready;
  if (ready === 0) {
    return `${shifts(needsNew)} ${needVerb(needsNew)} a new time. Open each amber shift to fix it.`;
  }
  if (state === "mixed") {
    const noun = ready === 1 ? "draft" : "drafts";
    const held = needsNew > 0 ? ` (${needsNew} more ${needVerb(needsNew)} a new time)` : "";
    return `${ready} ${noun} not published yet${held}. Staff can't see dashed shifts until you publish.`;
  }
  const held = needsNew > 0 ? ` ${shifts(needsNew)} ${needVerb(needsNew)} a new time.` : "";
  return `Dashed shifts are drafts. Only admins can see them.${held}`;
}

export type PublishConfirm =
  | { canPublish: false; title: string; description: string }
  | { canPublish: true; title: string; description: string; confirmLabel: string };

export function publishConfirmText(preview: PublishPreview): PublishConfirm {
  const { draftCount, needsNewTimeCount, peopleToNotify } = preview;
  if (preview.truncated) {
    return {
      canPublish: false,
      title: "Too many shifts to publish",
      description: `This week has more than ${MAX_SHIFTS_PER_HOME_WEEK} shifts, more than can be published at once.`,
    };
  }
  if (draftCount === 0) {
    return needsNewTimeCount > 0
      ? {
          canPublish: false,
          title: "Nothing ready to publish",
          description: `${shifts(needsNewTimeCount)} ${needVerb(needsNewTimeCount)} a new time first. Open each amber shift to fix it.`,
        }
      : {
          canPublish: false,
          title: "Nothing to publish",
          description: "Every shift this week is already published.",
        };
  }
  const parts = [
    peopleToNotify > 0
      ? `${people(peopleToNotify)} will be notified.`
      : "No one will be notified.",
  ];
  if (needsNewTimeCount > 0) {
    parts.push(
      `${shifts(needsNewTimeCount)} ${needVerb(needsNewTimeCount)} a new time and won't be published.`,
    );
  }
  // Information only (warn, never block): publishing still goes ahead.
  // Counts shifts outside free hours or during approved time off.
  if (preview.warningCount > 0) {
    parts.push(`${shifts(preview.warningCount)} ${preview.warningCount === 1 ? "has" : "have"} warnings.`);
  }
  return {
    canPublish: true,
    title: `Publish ${shifts(draftCount)} for the week of ${formatMonthDay(preview.weekStartDate)}?`,
    description: parts.join(" "),
    confirmLabel: `Publish ${shifts(draftCount)}`,
  };
}

// "21 shifts published · 8 people notified · 2 need a new time (not
// published)".
export function publishSummaryText(result: PublishResult): string {
  if (result.published === 0) return "Nothing was published.";
  const parts = [`${shifts(result.published)} published`];
  if (result.notified > 0) parts.push(`${people(result.notified)} notified`);
  if (result.skippedNeedsNewTime > 0) {
    parts.push(
      `${result.skippedNeedsNewTime} ${needVerb(result.skippedNeedsNewTime)} a new time (not published)`,
    );
  }
  return parts.join(" · ");
}
