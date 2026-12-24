"use client";

import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode, type RefObject } from "react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { TIME_OFF_NOTE_MAX } from "../../../../convex/lib/requestRules";
import { MAX_DAYS_AHEAD } from "../../../../convex/lib/timeOffRules";
import { addLocalDays } from "../../../../convex/lib/localTime";
import { useRequestTimeOff } from "../api/use-request-time-off";
import {
  emptyTimeOffForm,
  previewText,
  toFormError,
  toRequestArgs,
  validateTimeOff,
  withStartDate,
  type FormError,
  type TimeOffField,
  type TimeOffForm,
} from "../lib/time-off-form";

// The order fields are checked in, for where focus goes on an error.
const FIELD_ORDER: readonly TimeOffField[] = ["startDate", "startTime", "endDate", "endTime", "note"];

interface RequestTimeOffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The member's today ("YYYY-MM-DD") in the zone requests are made in.
  today: string;
  // An admin's own request: answered in Requests, not by "your admin".
  isAdmin: boolean;
  // Called just before the dialog closes on success.
  onSent: () => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// "Request time off" (§9a). Simple first: today is picked as one whole day,
// so a day off today is open → Send. Another day is one date change; a few
// days, the last day too. More options holds "Specific hours" (start and
// end times, overnight allowed) and a note for the admin. The form only
// mounts while open, so it starts fresh each time; on failure it stays
// open with the input. It can't be dismissed while sending.
export const RequestTimeOffDialog = ({
  open,
  onOpenChange,
  today,
  isAdmin,
  onSent,
  finalFocus,
}: RequestTimeOffDialogProps) => {
  const { requestTimeOff, isPending } = useRequestTimeOff();
  const startRef = useRef<HTMLInputElement>(null);

  const onOpenChangeUnlessSending = (next: boolean) => {
    if (isPending) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSending}>
      <DialogContent className="sm:max-w-md" initialFocus={startRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Request time off</DialogTitle>
          <DialogDescription>
            {isAdmin ? "Approve or deny it from Requests." : "Your admin approves or denies it."}
          </DialogDescription>
        </DialogHeader>
        <RequestForm
          today={today}
          isAdmin={isAdmin}
          isPending={isPending}
          startRef={startRef}
          onSubmit={async (form) => {
            await requestTimeOff(toRequestArgs(form));
            onSent();
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

interface RequestFormProps {
  today: string;
  isAdmin: boolean;
  isPending: boolean;
  startRef: RefObject<HTMLInputElement | null>;
  // Rejects with the server error, which the form shows in place.
  onSubmit: (form: TimeOffForm) => Promise<void>;
}

const RequestForm = ({ today, isAdmin, isPending, startRef, onSubmit }: RequestFormProps) => {
  const [form, setForm] = useState<TimeOffForm>(() => emptyTimeOffForm(today));
  const [moreOpen, setMoreOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<FormError | null>(null);
  // A new object each time, so the same field can be focused again.
  const [focusRequest, setFocusRequest] = useState<{ field: TimeOffField } | null>(null);

  useEffect(() => {
    if (focusRequest !== null) document.getElementById(`time-off-${focusRequest.field}`)?.focus();
  }, [focusRequest]);

  const clientErrors = submitted ? validateTimeOff(form, today) : {};
  const messageFor = (field: TimeOffField) =>
    serverError?.field === field ? serverError.message : (clientErrors[field] ?? null);
  const describedBy = (field: TimeOffField, ...extra: (string | false)[]) =>
    [messageFor(field) !== null && `time-off-${field}-error`, ...extra].filter(Boolean).join(" ") ||
    undefined;

  const update = (next: TimeOffForm) => {
    setServerError(null);
    setForm(next);
  };
  const set = (field: Exclude<keyof TimeOffForm, "specificHours">) => (value: string) =>
    update(field === "startDate" ? withStartDate(form, value) : { ...form, [field]: value });

  const preview = previewText(form);
  const hours = form.specificHours;

  const onFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError(null);
    const errors = validateTimeOff(form, today);
    const first = FIELD_ORDER.find((field) => errors[field] !== undefined);
    if (first !== undefined) {
      setSubmitted(true);
      if (first === "note") setMoreOpen(true);
      setFocusRequest({ field: first });
      return;
    }
    onSubmit(form).catch((err: unknown) => {
      const error = toFormError(err, form.specificHours);
      setServerError(error);
      if (error.field !== "form") {
        if (error.field === "note") setMoreOpen(true);
        setFocusRequest({ field: error.field });
      }
    });
  };

  const dateInput = (field: "startDate" | "endDate", label: string) => (
    <Field id={`time-off-${field}`} label={label} error={messageFor(field)}>
      <Input
        ref={field === "startDate" ? startRef : undefined}
        id={`time-off-${field}`}
        type="date"
        className="h-11"
        value={form[field]}
        min={field === "startDate" ? today : form.startDate || today}
        max={addLocalDays(today, MAX_DAYS_AHEAD)}
        onChange={(e) => set(field)(e.target.value)}
        disabled={isPending}
        required
        aria-invalid={messageFor(field) !== null}
        aria-describedby={describedBy(field, preview !== null && "time-off-preview")}
      />
    </Field>
  );

  const timeInput = (field: "startTime" | "endTime", label: string) => (
    <Field id={`time-off-${field}`} label={label} error={messageFor(field)}>
      <Input
        id={`time-off-${field}`}
        type="time"
        className="h-11"
        value={form[field]}
        onChange={(e) => set(field)(e.target.value)}
        disabled={isPending}
        required
        aria-invalid={messageFor(field) !== null}
        aria-describedby={describedBy(field, preview !== null && "time-off-preview")}
      />
    </Field>
  );

  return (
    <form className="@container space-y-4" onSubmit={onFormSubmit} noValidate>
      {serverError?.field === "form" && <FormAlert>{serverError.message}</FormAlert>}

      {/* Pairs side by side once the form itself is 20rem wide, not the
          window: a date input needs about 9rem before its text clips. */}
      <div className="grid grid-cols-1 gap-3 @xs:grid-cols-2">
        {hours ? (
          <>
            {dateInput("startDate", "Start date")}
            {timeInput("startTime", "Start time")}
            {dateInput("endDate", "End date")}
            {timeInput("endTime", "End time")}
          </>
        ) : (
          <>
            {dateInput("startDate", "First day")}
            {dateInput("endDate", "Last day")}
          </>
        )}
      </div>
      <div className="-mt-2 space-y-1 text-xs text-muted-foreground">
        <p id="time-off-preview" aria-live="polite" className="tabular-nums">
          {preview ?? (hours ? "\u00a0" : "One day off? Leave both the same.")}
        </p>
        {!hours && <p>Overnight shift? Include the day it starts, or use specific hours.</p>}
      </div>

      <div>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? "time-off-more" : undefined}
          onClick={() => setMoreOpen((prev) => !prev)}
        >
          More options
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("transition-transform", moreOpen && "rotate-180")}
          />
        </Button>
        {moreOpen && (
          <div id="time-off-more" className="mt-2 space-y-4">
            <label
              htmlFor="time-off-specificHours"
              className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm"
            >
              <input
                id="time-off-specificHours"
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
                checked={hours}
                onChange={(e) => update({ ...form, specificHours: e.target.checked })}
                disabled={isPending}
              />
              <span className="space-y-0.5">
                <span className="block font-medium">Specific hours</span>
                <span className="block text-xs text-muted-foreground">
                  For part of a day, or overnight.
                </span>
              </span>
            </label>
            <Field
              id="time-off-note"
              label={isAdmin ? "Note for admins" : "Note for your admin"}
              optional error={messageFor("note")}>
              <Textarea
                id="time-off-note"
                value={form.note}
                maxLength={TIME_OFF_NOTE_MAX}
                onChange={(e) => set("note")(e.target.value)}
                disabled={isPending}
                aria-invalid={messageFor("note") !== null}
                aria-describedby={describedBy("note", "time-off-note-hint")}
              />
            </Field>
            <p id="time-off-note-hint" className="-mt-2 text-xs text-muted-foreground">
              Only admins see this. Don&apos;t include medical details or resident information.
            </p>
          </div>
        )}
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={isPending}>
          {isPending ? "Sending…" : "Send request"}
        </Button>
      </DialogFooter>
    </form>
  );
};

interface FieldProps {
  id: string;
  label: string;
  optional?: boolean;
  error: string | null;
  children: ReactNode;
}

const Field = ({ id, label, optional, error, children }: FieldProps) => (
  <div className="min-w-0 space-y-1.5">
    <label htmlFor={id} className="text-sm font-medium">
      {label}
      {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
    </label>
    {children}
    {error && (
      <p id={`${id}-error`} className="text-xs text-destructive">
        {error}
      </p>
    )}
  </div>
);
