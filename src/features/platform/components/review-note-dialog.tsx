"use client";

import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { REVIEW_NOTE_MAX, validateReviewNote } from "../../../../convex/lib/platformRules";
import type { PlatformOrg } from "../api/use-platform-orgs";
import { useReviewOrg } from "../api/use-review-org";
import { REVIEW_ACTIONS, type NoteAction } from "../review";
import { reviewErrorMessage } from "./review-error";

const NOTE_LABELS: Record<NoteAction, { label: string; hint: string }> = {
  reject: {
    label: "Note to the admin",
    hint: "Say what to fix, e.g. the legal business name.",
  },
  suspend: {
    label: "Reason",
    hint: "For platform admins only.",
  },
};

interface ReviewNoteDialogProps {
  org: PlatformOrg;
  action: NoteAction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on success, so `finalFocus` can
  // already tell a save from a cancel.
  onDone: (message: string) => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Reject or suspend: both need a note. Focus starts in the note. The form is
// keyed by org and action, so a new target always starts with an empty note,
// even when it opens during the previous one's close animation. On failure
// the dialog stays open with the note kept. It can't be dismissed while
// saving.
export const ReviewNoteDialog = ({
  org,
  action,
  open,
  onOpenChange,
  onDone,
  finalFocus,
}: ReviewNoteDialogProps) => {
  const { withNote, isPending } = useReviewOrg();
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const copy = REVIEW_ACTIONS[action];

  const onOpenChangeUnlessSaving = (next: boolean) => {
    if (isPending) return;
    onOpenChange(next);
  };

  const onSubmit = async (note: string) => {
    await withNote(action, org._id, note);
    onDone(copy.done(org.name));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSaving}>
      <DialogContent className="sm:max-w-md" initialFocus={noteRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{copy.title(org.name)}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <NoteForm
          key={`${org._id}:${action}`}
          action={action}
          noteRef={noteRef}
          isPending={isPending}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  );
};

type ServerError = { field: "note" | "form"; message: string };

// Note errors carry field "note" and show under the textarea; anything else
// (e.g. a status race) belongs to the whole dialog.
function toServerError(err: unknown): ServerError {
  if (getErrorField(err) === "note") {
    return { field: "note", message: getErrorMessage(err) };
  }
  return { field: "form", message: reviewErrorMessage(err) };
}

interface NoteFormProps {
  action: NoteAction;
  noteRef: RefObject<HTMLTextAreaElement | null>;
  isPending: boolean;
  // Rejects with the server error, which the form maps.
  onSubmit: (note: string) => Promise<void>;
}

const NoteForm = ({ action, noteRef, isPending, onSubmit }: NoteFormProps) => {
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<ServerError | null>(null);
  const copy = REVIEW_ACTIONS[action];
  const { label, hint } = NOTE_LABELS[action];

  const noteError = validateReviewNote(note);
  const noteMessage =
    (submitted ? noteError : null) ??
    (serverError?.field === "note" ? serverError.message : null);
  const formMessage = serverError?.field === "form" ? serverError.message : null;

  // Focus after the textarea re-enables, not inside the rejected promise.
  useEffect(() => {
    if (serverError?.field === "note") noteRef.current?.focus();
  }, [serverError, noteRef]);

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (noteError !== null) {
      noteRef.current?.focus();
      return;
    }
    onSubmit(note.trim()).catch((err: unknown) => setServerError(toServerError(err)));
  };

  return (
    <form className="space-y-5" onSubmit={onFormSubmit} noValidate>
      {formMessage && <FormAlert>{formMessage}</FormAlert>}

      <div className="space-y-1.5">
        <label htmlFor="review-note" className="text-sm font-medium">
          {label}
        </label>
        <Textarea
          ref={noteRef}
          id="review-note"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (serverError?.field === "note") setServerError(null);
          }}
          disabled={isPending}
          maxLength={REVIEW_NOTE_MAX}
          rows={4}
          aria-invalid={noteMessage !== null}
          aria-describedby={
            noteMessage ? "review-note-error review-note-hint" : "review-note-hint"
          }
          className="min-h-24"
        />
        {noteMessage && (
          <p id="review-note-error" className="text-xs text-destructive">
            {noteMessage}
          </p>
        )}
        <p id="review-note-hint" className="flex justify-between gap-3 text-xs text-muted-foreground">
          <span>{hint}</span>
          <span className="shrink-0 tabular-nums">
            {note.length}/{REVIEW_NOTE_MAX}
          </span>
        </p>
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" variant="destructive" size="lg" className="h-11" disabled={isPending}>
          {isPending ? copy.pendingLabel : copy.label}
        </Button>
      </DialogFooter>
    </form>
  );
};
