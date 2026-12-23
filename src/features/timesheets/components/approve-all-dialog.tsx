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
import { approveConfirmText } from "../lib/timesheet-view";
import type { PeriodInfo } from "../types";

interface ApproveAllDialogProps {
  count: number;
  period: Pick<PeriodInfo, "start" | "end">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error; all or nothing, so nobody was approved.
  onApprove: () => Promise<void>;
  toMessage: (err: unknown) => string;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// "Approve 12 people?" before Approve all. A failure (hours changed, a new
// blocker) shows here with nothing approved, and the dialog stays open; it
// can't be dismissed while approving.
export const ApproveAllDialog = ({
  count,
  period,
  open,
  onOpenChange,
  onApprove,
  toMessage,
  finalFocus,
}: ApproveAllDialogProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = approveConfirmText(count, period);

  const change = (next: boolean) => {
    if (busy) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const confirm = () => {
    setError(null);
    setBusy(true);
    onApprove()
      .then(() => {
        setBusy(false);
        onOpenChange(false);
      })
      .catch((err: unknown) => {
        setBusy(false);
        setError(toMessage(err));
      });
  };

  return (
    <AlertDialog open={open} onOpenChange={change}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.title}</AlertDialogTitle>
          <AlertDialogDescription>{text.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error !== null && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={busy}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction size="lg" className="h-11" onClick={confirm} disabled={busy}>
            {busy ? "Approving…" : text.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
