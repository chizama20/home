"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";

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
import { useNow } from "@/lib/use-now";
import { PUNCH_NOTE_MAX } from "../../../../convex/lib/punchRules";
import { formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import {
  buildFixArgs,
  fixFormOf,
  toPunchFormError,
  type FixArgs,
  type FixForm,
  type FixPunch,
} from "../lib/punch-edit";
import { PunchTimeField, punchTimeFocusId } from "./punch-time-field";

// Re-read the clock each minute (times can't be in the future).
const CLOCK_TICK_MS = 60_000;

type FixField = "clockInAt" | "clockOutAt" | "reason";
const SERVER_FIELDS: readonly FixField[] = ["clockInAt", "clockOutAt", "reason"];

interface AskFixDialogProps {
  punch: FixPunch & { homeName: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown in place. The caller shows "Sent
  // to your admin" after it resolves.
  onSend: (args: FixArgs) => Promise<void>;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// "Ask for a fix" (staff, Step 8b §11a: a row's More options in My hours):
// the times they say are right, prefilled with the recorded ones, and an
// optional reason only admins see. It changes nothing until an admin
// approves. The form mounts while open; on failure it stays open with the
// input. It can't be dismissed while sending.
export const AskFixDialog = ({ punch, open, onOpenChange, onSend, finalFocus }: AskFixDialogProps) => {
  const [busy, setBusy] = useState(false);
  const day = formatShortDate(localDateString(punch.clockInAt, punch.timezone));
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Ask for a fix</DialogTitle>
          <DialogDescription className="break-words">
            {day} · {punch.homeName}. Your admin checks it before anything changes.
          </DialogDescription>
        </DialogHeader>
        <FixFormFields
          punch={punch}
          busy={busy}
          onBusyChange={setBusy}
          onSend={async (args) => {
            await onSend(args);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

interface FixFormFieldsProps {
  punch: FixPunch;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onSend: (args: FixArgs) => Promise<void>;
}

const FixFormFields = ({ punch, busy, onBusyChange, onSend }: FixFormFieldsProps) => {
  const now = useNow(CLOCK_TICK_MS);
  const [form, setForm] = useState<FixForm>(() => fixFormOf(punch));
  const [errors, setErrors] = useState<Partial<Record<FixField | "form", string>>>({});
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (focusRequest !== null) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  const update = (next: Partial<FixForm>, clears: FixField) => {
    setForm((prev) => ({ ...prev, ...next }));
    setErrors((prev) => {
      const rest = { ...prev };
      delete rest[clears];
      delete rest.form;
      return rest;
    });
  };

  const showErrors = (next: Partial<Record<FixField | "form", string>>) => {
    setErrors(next);
    const order: [FixField, string][] = [
      ["clockInAt", "fix-in-date"],
      ["clockOutAt", "fix-out-date"],
      ["reason", "fix-reason"],
    ];
    const first = order.find(([field]) => next[field] !== undefined);
    if (first === undefined) return;
    // A time field's error focuses its date, or its EDT/EST choice.
    const isTime = first[0] === "clockInAt" || first[0] === "clockOutAt";
    setFocusRequest({ id: isTime ? punchTimeFocusId(first[1].replace(/-date$/, ""), next[first[0]]) : first[1] });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const built = buildFixArgs(punch, form, now);
    if (!built.ok) {
      showErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    onSend(built.args)
      .catch((err: unknown) => {
        const error = toPunchFormError(err, SERVER_FIELDS, "Could not send your request. Try again.");
        showErrors({ [error.field]: error.message });
      })
      .finally(() => onBusyChange(false));
  };

  return (
    <form className="@container space-y-4" onSubmit={onSubmit} noValidate>
      {errors.form && <FormAlert>{errors.form}</FormAlert>}
      <PunchTimeField
        id="fix-in"
        label="Clock-in"
        value={form.clockIn}
        onChange={(clockIn) => update({ clockIn }, "clockInAt")}
        timeZone={punch.timezone}
        error={errors.clockInAt ?? null}
        disabled={busy}
      />
      <PunchTimeField
        id="fix-out"
        label="Clock-out"
        value={form.clockOut}
        onChange={(clockOut) => update({ clockOut }, "clockOutAt")}
        timeZone={punch.timezone}
        error={errors.clockOutAt ?? null}
        disabled={busy}
      />
      <div className="space-y-1.5">
        <label htmlFor="fix-reason" className="text-sm font-medium">
          Reason <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea
          id="fix-reason"
          value={form.reason}
          onChange={(e) => update({ reason: e.target.value }, "reason")}
          disabled={busy}
          maxLength={PUNCH_NOTE_MAX}
          rows={2}
          aria-invalid={errors.reason !== undefined}
          aria-describedby={errors.reason ? "fix-reason-error fix-reason-hint" : "fix-reason-hint"}
        />
        {errors.reason && (
          <p id="fix-reason-error" className="text-xs text-destructive">
            {errors.reason}
          </p>
        )}
        <p id="fix-reason-hint" className="text-xs text-muted-foreground">
          Only admins see this. Don&apos;t include resident information.
        </p>
      </div>
      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={busy}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={busy}>
          {busy ? "Sending…" : "Send to admin"}
        </Button>
      </DialogFooter>
    </form>
  );
};
