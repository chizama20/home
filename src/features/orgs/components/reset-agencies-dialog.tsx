"use client";

import { useState, type ComponentProps } from "react";

import { FormAlert } from "@/components/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getErrorMessage } from "@/lib/errors";
import { changesText, isStaleSettings } from "../lib/agency-settings";

// The changes listed before "and N more".
const LISTED = 8;

// What a reset would do, as read at `rev`. The rev and count go to the
// server, so a change made meanwhile is refused, not lost.
export type ResetPlan = {
  presetLabel: string;
  rev: number;
  count: number;
  labels: string[];
  // "12 residents with no agency chosen will use DWIHN.", when the default
  // changes back.
  defaultNote: string | null;
};

interface ResetAgenciesDialogProps {
  // Frozen when the dialog opened.
  plan: ResetPlan;
  // The plan as it stands now: shown instead after someone else saved.
  livePlan: ResetPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown here; the dialog stays open.
  onConfirm: (plan: ResetPlan) => Promise<unknown>;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm before going back to the preset: how many changes, and which.
// The list holds still while it's open; if another admin saved first, the
// server refuses, and the dialog shows the new list to confirm instead.
// Mounted only while there's a plan, and keyed per opening by the caller.
export const ResetAgenciesDialog = ({ plan, livePlan, open, onOpenChange, onConfirm, finalFocus }: ResetAgenciesDialogProps) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const shown = stale ? livePlan : plan;
  const more = shown.labels.length - LISTED;

  const confirm = () => {
    setError(null);
    setPending(true);
    onConfirm(shown)
      .then(() => onOpenChange(false))
      .catch((err: unknown) => {
        if (isStaleSettings(err)) setStale(true);
        setError(getErrorMessage(err, "Could not reset the agencies. Try again."));
      })
      .finally(() => setPending(false));
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Reset to the preset?</AlertDialogTitle>
          <AlertDialogDescription>
            This undoes {changesText(shown.count)} and goes back to the {shown.presetLabel} preset. Agencies you added
            are removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <ul className="list-disc space-y-0.5 pl-5 text-sm" aria-label="Changes that will be undone">
          {shown.labels.slice(0, LISTED).map((label) => (
            <li key={label} className="break-words">
              {label}
            </li>
          ))}
          {more > 0 && <li className="text-muted-foreground">and {more} more</li>}
        </ul>
        {shown.defaultNote && <p className="text-sm">{shown.defaultNote}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={confirm}
            disabled={pending || shown.count === 0}
          >
            {pending ? "Resetting…" : "Reset to preset"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
