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
import { buildVoidNote, toPunchFormError } from "../lib/punch-edit";
import { PunchNoteField } from "./punch-note-field";

interface VoidPunchDialogProps {
  // "Jane Doe · Tue, Dec 1, 6:58 AM – 3:04 PM".
  summary: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown here.
  onVoid: (note: string) => Promise<void>;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before voiding a punch (Edit punch → More options), with
// the required note. Allowed past the edit cap. An open punch may be
// voided ("clocked in by mistake"); the person can then clock in again.
// Failures show here and the dialog stays open; it can't be dismissed
// while voiding.
export const VoidPunchDialog = ({ summary, open, onOpenChange, onVoid, finalFocus }: VoidPunchDialogProps) => {
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ field: "note" | "form"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const onOpenChangeAndReset = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setError(null);
      setNote("");
    }
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    const checked = buildVoidNote(note);
    if (!checked.ok) {
      setError({ field: "note", message: checked.error });
      document.getElementById("void-punch-note")?.focus();
      return;
    }
    setBusy(true);
    onVoid(checked.note)
      .then(() => onOpenChangeAndReset(false))
      .catch((err: unknown) => setError(toPunchFormError(err, ["note"] as const, "Could not void the punch. Try again.")))
      .finally(() => setBusy(false));
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Void this punch?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {summary}. It stops counting toward hours and stays in the history.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error?.field === "form" && <FormAlert>{error.message}</FormAlert>}
        <PunchNoteField
          id="void-punch-note"
          value={note}
          onChange={(value) => {
            setNote(value);
            if (error?.field === "note") setError(null);
          }}
          error={error?.field === "note" ? error.message : null}
          disabled={busy}
        />
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={busy}>
            Keep punch
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" size="lg" className="h-11" onClick={onConfirm} disabled={busy}>
            {busy ? "Voiding…" : "Void punch"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
