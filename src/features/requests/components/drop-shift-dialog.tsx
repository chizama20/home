"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { ChevronDownIcon } from "lucide-react";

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
import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import { REQUEST_REASON_MAX } from "../../../../convex/lib/requestRules";
import { useDropShift } from "../api/use-request-actions";
import { shiftHeading } from "../lib/request-copy";

type DropShift = {
  _id: Id<"shifts">;
  homeName: string;
  timezone: string;
  startsAt: number;
  endsAt: number;
};

interface DropShiftDialogProps {
  shift: DropShift;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes once the request is in.
  onDropped: () => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// "Can't make it" on one of the caller's own shifts: asks an admin to take
// them off it. Simple first: one button; a reason (admins only see it) is
// behind "Add a reason". They stay on the shift until an admin says yes.
export const DropShiftDialog = ({
  shift,
  open,
  onOpenChange,
  onDropped,
  finalFocus,
}: DropShiftDialogProps) => {
  const { dropShift, isPending } = useDropShift();
  const submitRef = useRef<HTMLButtonElement>(null);
  // A new form each time it opens, so it starts blank; it stays mounted
  // while the dialog animates closed.
  const [formKey, setFormKey] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFormKey((key) => key + 1);
  }

  const onOpenChangeUnlessBusy = (next: boolean) => {
    if (isPending) return;
    onOpenChange(next);
  };

  const onSubmit = async (reason: string) => {
    await dropShift(shift._id, reason);
    onDropped();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessBusy}>
      <DialogContent className="sm:max-w-md" initialFocus={submitRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Can&apos;t make this shift?</DialogTitle>
          <DialogDescription className="break-words">
            {shiftHeading(shift)}. An admin needs to approve this. Until then, you&apos;re still
            on the shift.
          </DialogDescription>
        </DialogHeader>
        <DropForm key={formKey} submitRef={submitRef} isPending={isPending} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  );
};

type ServerError = { field: "reason" | "form"; message: string };

function toServerError(err: unknown): ServerError {
  const message = getErrorMessage(err, "Could not send your request. Try again.");
  return { field: getErrorField(err) === "reason" ? "reason" : "form", message };
}

interface DropFormProps {
  submitRef: React.RefObject<HTMLButtonElement | null>;
  isPending: boolean;
  // Rejects with the server error, which the form maps.
  onSubmit: (reason: string) => Promise<void>;
}

// Keyed per opening, so each starts blank. On failure the reason stays as
// typed.
const DropForm = ({ submitRef, isPending, onSubmit }: DropFormProps) => {
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<ServerError | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  // Focus the reason when "Add a reason" opens it.
  useEffect(() => {
    if (reasonOpen) reasonRef.current?.focus();
  }, [reasonOpen]);

  // And once it's enabled again after the server refused it.
  useEffect(() => {
    if (error?.field === "reason") reasonRef.current?.focus();
  }, [error]);

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    onSubmit(reasonOpen ? reason : "").catch((err: unknown) => {
      const next = toServerError(err);
      if (next.field === "reason") setReasonOpen(true);
      setError(next);
    });
  };

  const reasonMessage = error?.field === "reason" ? error.message : null;

  return (
    <form className="space-y-4" onSubmit={onFormSubmit} noValidate>
      {error?.field === "form" && <FormAlert>{error.message}</FormAlert>}

      <div>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          aria-expanded={reasonOpen}
          aria-controls="drop-reason-field"
          onClick={() => setReasonOpen((prev) => !prev)}
          disabled={isPending}
        >
          Add a reason
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("transition-transform", reasonOpen && "rotate-180")}
          />
        </Button>
        {reasonOpen && (
          <div id="drop-reason-field" className="mt-2 space-y-1.5">
            <label htmlFor="drop-reason" className="text-sm font-medium">
              Reason <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Textarea
              ref={reasonRef}
              id="drop-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error?.field === "reason") setError(null);
              }}
              disabled={isPending}
              maxLength={REQUEST_REASON_MAX}
              rows={3}
              aria-invalid={reasonMessage !== null}
              aria-describedby={
                reasonMessage ? "drop-reason-error drop-reason-hint" : "drop-reason-hint"
              }
            />
            {reasonMessage && (
              <p id="drop-reason-error" className="text-xs text-destructive">
                {reasonMessage}
              </p>
            )}
            <p
              id="drop-reason-hint"
              className="flex justify-between gap-3 text-xs text-muted-foreground"
            >
              <span>Only admins see this. Don&apos;t include resident information.</span>
              <span className="shrink-0 tabular-nums">
                {reason.length}/{REQUEST_REASON_MAX}
              </span>
            </p>
          </div>
        )}
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Keep shift
        </DialogClose>
        <Button ref={submitRef} type="submit" size="lg" className="h-11" disabled={isPending}>
          {isPending ? "Sending…" : "Ask to drop"}
        </Button>
      </DialogFooter>
    </form>
  );
};
