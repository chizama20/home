import { weekRangeLabel } from "./shift-format";

// Words for "Copy last week": the confirm before (from copyWeekPreview) and
// the summary after (from copyWeek).

// copyWeek refuses a source week over this many shifts (convex/shifts.ts).
export const COPY_WEEK_MAX = 500;

export type CopyPreview = {
  fromWeekStartDate: string;
  toWeekStartDate: string;
  sourceCount: number;
  targetCount: number;
};

export type CopyResult = {
  copied: number;
  openedDueToClash: number;
  needsNewTime: number;
  openedInactive: number;
};

const shifts = (n: number) => `${n} ${n === 1 ? "shift" : "shifts"}`;

const countText = (n: number) => (n > COPY_WEEK_MAX ? `more than ${COPY_WEEK_MAX} shifts` : shifts(n));

export type CopyConfirm =
  | { canCopy: false; title: string; description: string }
  | { canCopy: true; title: string; description: string; confirmLabel: string };

export function copyConfirmText(preview: CopyPreview): CopyConfirm {
  const from = weekRangeLabel(preview.fromWeekStartDate);
  const { sourceCount, targetCount } = preview;
  if (sourceCount === 0) {
    return {
      canCopy: false,
      title: "Nothing to copy",
      description: `${from} has no shifts.`,
    };
  }
  if (sourceCount > COPY_WEEK_MAX) {
    return {
      canCopy: false,
      title: "Too many shifts to copy",
      description: `${from} has more than ${COPY_WEEK_MAX} shifts, more than can be copied at once.`,
    };
  }
  const confirmLabel = `Copy ${shifts(sourceCount)}`;
  if (targetCount === 0) {
    return {
      canCopy: true,
      title: `Copy ${shifts(sourceCount)} from ${from} as drafts?`,
      description: "Anyone already booked at that time is left open. Only admins see drafts.",
      confirmLabel,
    };
  }
  return {
    canCopy: true,
    title: `This week already has ${countText(targetCount)}`,
    description: `Copying adds ${shifts(sourceCount)} from ${from} as drafts. Nothing is replaced, and anyone already booked at that time is left open.`,
    confirmLabel,
  };
}

// "21 shifts copied as drafts · 2 left open (already booked) · 1 needs a
// new time (left open)".
export function copySummaryText(result: CopyResult): string {
  if (result.copied === 0) return "Nothing was copied.";
  const parts = [`${shifts(result.copied)} copied as drafts`];
  if (result.openedDueToClash > 0) parts.push(`${result.openedDueToClash} left open (already booked)`);
  if (result.openedInactive > 0) parts.push(`${result.openedInactive} left open (no longer active)`);
  if (result.needsNewTime > 0) {
    parts.push(`${result.needsNewTime} ${result.needsNewTime === 1 ? "needs" : "need"} a new time (left open)`);
  }
  return parts.join(" · ");
}
