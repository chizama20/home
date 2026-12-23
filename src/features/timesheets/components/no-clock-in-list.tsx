"use client";

import { useState } from "react";
import { CheckIcon, LockIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { lockedShiftText, noClockInText, unscheduledPunchText } from "../lib/timesheet-view";
import type { NoClockInItem } from "../types";

interface NoClockInListProps {
  items: readonly NoClockInItem[];
  // Show each person's name (the period-wide list); the person view hides it.
  showNames: boolean;
  // Open the Step 8 dialogs: Add punch with "Use scheduled times", or Edit
  // punch to tie the unlinked punch to this shift.
  onAddClockIn: (item: NoClockInItem) => void;
  onLinkIt: (item: NoClockInItem) => void;
  // Each rejects with the server error, shown on the item.
  onDidntWork: (item: NoClockInItem) => Promise<void>;
  onUndo: (item: NoClockInItem) => Promise<void>;
  toMessage: (err: unknown) => string;
}

// Published shifts nobody clocked in to (§4.3): each needs "Add clock-in"
// or "Didn't work" before approval, and "Link it" first when the person
// clocked in at that time without the shift. "Didn't work" can be undone
// until the period is approved.
export const NoClockInList = ({
  items,
  showNames,
  onAddClockIn,
  onLinkIt,
  onDidntWork,
  onUndo,
  toMessage,
}: NoClockInListProps) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ shiftId: string; message: string } | null>(null);

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Every shift in this period has a clock-in.</p>;
  }

  const run = (item: NoClockInItem, action: (item: NoClockInItem) => Promise<void>) => {
    setError(null);
    setBusy(item.shiftId);
    action(item)
      .catch((err: unknown) => setError({ shiftId: item.shiftId, message: toMessage(err) }))
      .finally(() => setBusy(null));
  };

  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {items.map((item) => {
        const when = noClockInText(item);
        const unlinked = unscheduledPunchText(item);
        const working = busy === item.shiftId;
        const who = showNames ? `${item.name} · ${when}` : when;
        return (
          <li key={item.shiftId} className="space-y-2 px-4 py-3">
            <p className="text-sm break-words">
              {showNames && <span className="font-medium">{item.name}</span>}
              <span className={showNames ? "text-muted-foreground" : undefined}>
                {showNames && " · "}
                {when}
              </span>
            </p>
            {unlinked !== null && !item.settled && <p className="text-xs text-muted-foreground">{unlinked}</p>}
            {item.locked === true ? (
              <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <LockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                {item.settled && "Marked didn't work. "}
                {lockedShiftText(item.lockedByLabel)}
              </p>
            ) : item.settled ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="flex items-center gap-1.5 text-sm">
                  <CheckIcon aria-hidden="true" className="size-4 text-success" />
                  Marked didn&apos;t work
                </p>
                <Button
                  variant="ghost"
                  size="lg"
                  className="h-11 md:h-8"
                  disabled={working}
                  aria-label={`Undo didn't work: ${who}`}
                  onClick={() => run(item, onUndo)}
                >
                  {working ? "Undoing…" : "Undo"}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {item.unscheduledPunch !== null && (
                  <Button
                    size="lg"
                    className="h-11 md:h-8"
                    disabled={working}
                    aria-label={`Link it: ${who}`}
                    onClick={() => onLinkIt(item)}
                  >
                    Link it
                  </Button>
                )}
                <Button
                  variant={item.unscheduledPunch === null ? "default" : "outline"}
                  size="lg"
                  className="h-11 md:h-8"
                  disabled={working}
                  aria-label={`Add clock-in: ${who}`}
                  onClick={() => onAddClockIn(item)}
                >
                  Add clock-in
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="h-11 md:h-8"
                  disabled={working}
                  aria-label={`Didn't work: ${who}`}
                  onClick={() => run(item, onDidntWork)}
                >
                  {working ? "Saving…" : "Didn't work"}
                </Button>
              </div>
            )}
            {error?.shiftId === item.shiftId && (
              <p role="alert" className="text-xs text-destructive">
                {error.message}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
};
