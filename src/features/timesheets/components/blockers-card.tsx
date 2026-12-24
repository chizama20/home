"use client";

import { TriangleAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { blockerLines, type BlockerLine } from "../lib/timesheet-view";
import type { TimesheetPeriod } from "../types";

interface BlockersCardProps {
  blockers: TimesheetPeriod["blockers"];
  // Set clock-out / Check / Review: the page opens the right place. A
  // shift still going on has no action.
  onAction: (code: BlockerLine["code"]) => void;
}

// What must be settled before approval, one line each with its action
// (§11a). Shown only when there is something; amber, always with words.
export const BlockersCard = ({ blockers, onAction }: BlockersCardProps) => {
  const lines = blockerLines(blockers);
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby="blockers-heading" className="space-y-2 rounded-md bg-warning/10 p-3">
      <h3 id="blockers-heading" className="flex items-center gap-1.5 text-sm font-medium">
        <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning" />
        Fix before approving
      </h3>
      <ul className="space-y-1">
        {lines.map((line) => (
          <li key={line.code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-sm">{line.text}</span>
            {line.action !== null && (
              <Button
                variant="outline"
                size="lg"
                className="h-11 shrink-0 bg-background md:h-8"
                aria-label={`${line.action}: ${line.text}`}
                onClick={() => onAction(line.code)}
              >
                {line.action}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
