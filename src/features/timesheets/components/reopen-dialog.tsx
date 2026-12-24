"use client";

import { useState, type ComponentProps } from "react";
import { TriangleAlertIcon } from "lucide-react";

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
import { getErrorField } from "@/lib/errors";
import { PunchNoteField } from "@/features/time-clock/components/punch-note-field";
import { buildReopenNote, periodTitle, REOPEN_CHIPS, reopenWarning } from "../lib/timesheet-view";
import type { LastExport, PeriodInfo } from "../types";

interface ReopenDialogProps {
  name: string;
  period: Pick<PeriodInfo, "start" | "end">;
  lastExport: LastExport | null;
  // The payroll zone, for the download date.
  timezone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown here.
  onReopen: (note: string) => Promise<void>;
  toMessage: (err: unknown) => string;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Reopen an approved timesheet (§5.5): a note is required (admins only see
// it), the approved version is kept, and a warning shows when the period
// already went to payroll. Can't be dismissed while reopening.
export const ReopenDialog = ({
  name,
  period,
  lastExport,
  timezone,
  open,
  onOpenChange,
  onReopen,
  toMessage,
  finalFocus,
}: ReopenDialogProps) => {
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ field: "note" | "form"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const warning = reopenWarning(lastExport, timezone);

  const change = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setError(null);
      setNote("");
    }
    onOpenChange(next);
  };

  const confirm = () => {
    setError(null);
    const checked = buildReopenNote(note);
    if (!checked.ok) {
      setError({ field: "note", message: checked.error });
      document.getElementById("reopen-note")?.focus();
      return;
    }
    setBusy(true);
    onReopen(checked.note)
      .then(() => {
        setBusy(false);
        change(false);
      })
      .catch((err: unknown) => {
        setBusy(false);
        setError({ field: getErrorField(err) === "note" ? "note" : "form", message: toMessage(err) });
      });
  };

  return (
    <AlertDialog open={open} onOpenChange={change}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Reopen {name}&apos;s timesheet?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            Their hours for {periodTitle(period)} can be changed again, then approved again. The approved version
            stays in the history.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {warning !== null && (
          <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm text-foreground">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            {warning}
          </p>
        )}
        {error?.field === "form" && <FormAlert>{error.message}</FormAlert>}
        <PunchNoteField
          id="reopen-note"
          value={note}
          onChange={(value) => {
            setNote(value);
            if (error?.field === "note") setError(null);
          }}
          error={error?.field === "note" ? error.message : null}
          disabled={busy}
          chips={REOPEN_CHIPS}
        />
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={busy}>
            Keep approved
          </AlertDialogCancel>
          <AlertDialogAction size="lg" className="h-11" onClick={confirm} disabled={busy}>
            {busy ? "Reopening…" : "Reopen"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
