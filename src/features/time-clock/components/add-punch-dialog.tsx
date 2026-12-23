"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import {
  buildAddArgs,
  ADD_NOTE_CHIPS,
  NO_SHIFT,
  shiftChoicesFor,
  toPunchFormError,
  withScheduledTimes,
  type AddArgs,
  type AddPunchForm,
  type PunchEditField,
  type ShiftChoice,
} from "../lib/punch-edit";
import { dayAwareRange } from "../lib/hours-layout";
import { PunchNoteField } from "./punch-note-field";
import { PunchTimeField, punchTimeFocusId } from "./punch-time-field";

// Re-read the clock each minute (times can't be in the future).
const CLOCK_TICK_MS = 60_000;

type AddField = PunchEditField | "memberId";
const SERVER_FIELDS: readonly AddField[] = ["memberId", "clockInAt", "clockOutAt", "homeId", "shiftId", "note"];

const FOCUS_ORDER: readonly [AddField, string][] = [
  ["memberId", "add-punch-person"],
  ["homeId", "add-punch-home"],
  ["shiftId", "add-punch-shift"],
  ["clockInAt", "add-punch-in-date"],
  ["clockOutAt", "add-punch-out-date"],
  ["note", "add-punch-note"],
];

export type AddPunchHome = { _id: string; name: string; timezone: string };
// `active` false: deactivated ("No access"), still payable.
export type AddPunchPerson = { memberId: string; name: string; active: boolean };

interface AddPunchDialogProps {
  // Who it's for, when chosen before opening (deactivated people can have
  // punches added). null: the form starts with a person picker over
  // `people`.
  person: AddPunchPerson | null;
  // undefined while loading (the picker waits).
  people?: readonly AddPunchPerson[];
  // Active homes; undefined while loading (the form waits). The times are
  // read in the chosen home's zone.
  homes: readonly AddPunchHome[] | undefined;
  // The page's home and its zone: the form starts there.
  defaultHomeId: string;
  defaultTimezone: string;
  // Published shifts that week, to tie it to (and "Use scheduled
  // times"); the chosen person's are offered.
  shifts: readonly ShiftChoice[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown in place.
  onAdd: (args: AddArgs) => Promise<void>;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Add a punch (admins, Step 8b §11a: Punches → More options), for someone
// who forgot to clock in at all once the shift is over. It's a finished
// punch: both times, a home, optionally the shift (whose times one tap
// fills), and the required note. The form mounts while open; on failure it
// stays open with the input. It can't be dismissed while saving.
export const AddPunchDialog = ({
  person,
  people,
  homes,
  defaultHomeId,
  defaultTimezone,
  shifts,
  open,
  onOpenChange,
  onAdd,
  finalFocus,
}: AddPunchDialogProps) => {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Add a punch</DialogTitle>
          <DialogDescription className="break-words">
            {person === null ? "For a shift someone" : `${person.name} · For a shift they`} forgot to clock in to.
          </DialogDescription>
        </DialogHeader>
        <AddForm
          person={person}
          people={people}
          homes={homes}
          defaultHomeId={defaultHomeId}
          defaultTimezone={defaultTimezone}
          shifts={shifts}
          busy={busy}
          onBusyChange={setBusy}
          onAdd={async (args) => {
            await onAdd(args);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

interface AddFormProps {
  person: AddPunchPerson | null;
  people?: readonly AddPunchPerson[];
  homes: readonly AddPunchHome[] | undefined;
  defaultHomeId: string;
  defaultTimezone: string;
  shifts: readonly ShiftChoice[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onAdd: (args: AddArgs) => Promise<void>;
}

const AddForm = ({
  person,
  people,
  homes,
  defaultHomeId,
  defaultTimezone,
  shifts,
  busy,
  onBusyChange,
  onAdd,
}: AddFormProps) => {
  const [otherHome, setOtherHome] = useState(false);
  const now = useNow(CLOCK_TICK_MS);
  const [form, setForm] = useState<AddPunchForm>(() => ({
    memberId: person?.memberId ?? "",
    homeId: defaultHomeId,
    shiftId: NO_SHIFT,
    clockIn: { date: "", time: "", occurrence: null },
    clockOut: { date: "", time: "", occurrence: null },
    note: "",
  }));
  const [errors, setErrors] = useState<Partial<Record<AddField | "form", string>>>({});
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (focusRequest !== null) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  const home = homes?.find((h) => h._id === form.homeId);
  // The chosen home's zone, else the page's home's; never the device's.
  const tz = home?.timezone ?? defaultTimezone;
  const waiting = homes === undefined;
  const choices = shiftChoicesFor(shifts, form.memberId, form.homeId);
  const chosenShift = choices.find((s) => s.shiftId === form.shiftId);
  // With the person fixed, a memberId error belongs above the form.
  const formMessage = errors.form ?? (person === null ? undefined : errors.memberId);

  const update = (next: Partial<AddPunchForm>, clears: AddField) => {
    setForm((prev) => ({ ...prev, ...next }));
    setErrors((prev) => {
      const rest = { ...prev };
      delete rest[clears];
      delete rest.form;
      return rest;
    });
  };

  const showErrors = (next: Partial<Record<AddField | "form", string>>) => {
    setErrors(next);
    const first = FOCUS_ORDER.find(([field]) => next[field] !== undefined);
    if (first === undefined) return;
    // A time field's error focuses its date, or its EDT/EST choice.
    const isTime = first[0] === "clockInAt" || first[0] === "clockOutAt";
    setFocusRequest({ id: isTime ? punchTimeFocusId(first[1].replace(/-date$/, ""), next[first[0]]) : first[1] });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const built = buildAddArgs(form, tz, now);
    const personError = form.memberId === "" ? { memberId: "Pick a person" } : {};
    if (!built.ok || form.memberId === "") {
      showErrors({ ...personError, ...(built.ok ? {} : built.errors) });
      return;
    }
    setErrors({});
    onBusyChange(true);
    onAdd(built.args)
      .catch((err: unknown) => {
        const error = toPunchFormError(err, SERVER_FIELDS, "Could not add the punch. Try again.");
        showErrors({ [error.field]: error.message });
      })
      .finally(() => onBusyChange(false));
  };

  return (
    <form className="@container space-y-4" onSubmit={onSubmit} noValidate>
      {formMessage !== undefined && <FormAlert>{formMessage}</FormAlert>}

      {person === null && (
        <div className="space-y-1.5">
          <label htmlFor="add-punch-person" className="text-sm font-medium">
            Person
          </label>
          <NativeSelect
            id="add-punch-person"
            size="lg"
            className="w-full"
            value={form.memberId}
            onChange={(e) => update({ memberId: e.target.value, shiftId: NO_SHIFT }, "memberId")}
            disabled={busy || people === undefined}
            aria-invalid={errors.memberId !== undefined}
            aria-describedby={errors.memberId ? "add-punch-person-error" : undefined}
          >
            <NativeSelectOption value="" disabled>
              {people === undefined ? "Loading people…" : "Choose a person"}
            </NativeSelectOption>
            {people?.map((p) => (
              <NativeSelectOption key={p.memberId} value={p.memberId}>
                {p.name}
                {p.active ? "" : " · No access"}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {errors.memberId && (
            <p id="add-punch-person-error" className="text-xs text-destructive">
              {errors.memberId}
            </p>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="add-punch-shift" className="text-sm font-medium">
          Shift
        </label>
        <NativeSelect
          id="add-punch-shift"
          size="lg"
          className="w-full"
          value={form.shiftId}
          onChange={(e) => {
            const shift = choices.find((s) => s.shiftId === e.target.value);
            // Picking a shift fills its times when none are typed yet.
            const empty = form.clockIn.date === "" && form.clockOut.date === "";
            if (shift && empty) {
              setForm((prev) => withScheduledTimes(prev, shift, tz));
              setErrors({});
            } else {
              update({ shiftId: e.target.value }, "shiftId");
            }
          }}
          disabled={busy}
          aria-invalid={errors.shiftId !== undefined}
          aria-describedby={errors.shiftId ? "add-punch-shift-error" : undefined}
        >
          <NativeSelectOption value={NO_SHIFT}>Not tied to a shift</NativeSelectOption>
          {choices.map((s) => (
            <NativeSelectOption key={s.shiftId} value={s.shiftId}>
              {formatShortDate(localDateString(s.startsAt, tz))}, {dayAwareRange(s.startsAt, s.endsAt, tz)}
              {s.punched ? " · Already clocked in" : ""}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {errors.shiftId && (
          <p id="add-punch-shift-error" className="text-xs text-destructive">
            {errors.shiftId}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <p className="text-sm">
          <span className="text-muted-foreground">Home: </span>
          {home?.name ?? (waiting ? "Loading…" : "Choose a home")}
        </p>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 md:h-8"
          aria-expanded={otherHome}
          aria-controls={otherHome ? "add-punch-more" : undefined}
          disabled={busy || waiting}
          onClick={() => setOtherHome((v) => !v)}
        >
          More options
          <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", otherHome && "rotate-180")} />
        </Button>
        {(otherHome || errors.homeId !== undefined) && (
          <div id="add-punch-more" className="space-y-1.5">
            <label htmlFor="add-punch-home" className="text-sm font-medium">
              Different home
            </label>
            <NativeSelect
              id="add-punch-home"
              size="lg"
              className="w-full"
              value={form.homeId}
              onChange={(e) => update({ homeId: e.target.value, shiftId: NO_SHIFT }, "homeId")}
              disabled={busy || waiting}
              aria-invalid={errors.homeId !== undefined}
              aria-describedby={errors.homeId ? "add-punch-home-error" : undefined}
            >
              {form.homeId === "" && (
                <NativeSelectOption value="" disabled>
                  Choose a home
                </NativeSelectOption>
              )}
              {homes?.map((h) => (
                <NativeSelectOption key={h._id} value={h._id}>
                  {h.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {errors.homeId && (
              <p id="add-punch-home-error" className="text-xs text-destructive">
                {errors.homeId}
              </p>
            )}
          </div>
        )}
      </div>
      {chosenShift && (
        <Button
          type="button"
          variant="ghost"
          className="-mt-2 -ml-2 h-11 text-primary md:h-8"
          onClick={() => {
            setForm((prev) => withScheduledTimes(prev, chosenShift, tz));
            setErrors({});
          }}
          disabled={busy}
        >
          Use scheduled times
        </Button>
      )}

      <PunchTimeField
        id="add-punch-in"
        label="Clock-in"
        value={form.clockIn}
        onChange={(clockIn) => update({ clockIn }, "clockInAt")}
        timeZone={tz}
        error={errors.clockInAt ?? null}
        disabled={busy}
      />
      <PunchTimeField
        id="add-punch-out"
        label="Clock-out"
        value={form.clockOut}
        onChange={(clockOut) => update({ clockOut }, "clockOutAt")}
        timeZone={tz}
        error={errors.clockOutAt ?? null}
        disabled={busy}
      />

      <PunchNoteField
        id="add-punch-note"
        chips={ADD_NOTE_CHIPS}
        value={form.note}
        onChange={(note) => update({ note }, "note")}
        error={errors.note ?? null}
        disabled={busy}
      />

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={busy}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={busy || waiting}>
          {busy ? "Adding…" : "Add punch"}
        </Button>
      </DialogFooter>
    </form>
  );
};
