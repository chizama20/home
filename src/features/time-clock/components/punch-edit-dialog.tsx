"use client";

import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react";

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
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { formatPunchClock } from "../../../../convex/lib/punchRules";
import { formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import {
  buildEditArgs,
  CHANGED_WHILE_EDITING,
  EDIT_CAP_TEXT,
  editCapReached,
  LOCKED_TEXT,
  editFormOf,
  expectedOf,
  NO_SHIFT,
  shiftChoicesFor,
  timeValueOf,
  toPunchFormError,
  type EditArgs,
  type EditablePunch,
  type PunchEditEntry,
  type PunchEditField,
  type PunchEditForm,
  type PunchExpected,
  type PunchFormErrors,
  type ShiftChoice,
} from "../lib/punch-edit";
import { dayAwareRange } from "../lib/hours-layout";
import { PunchHistory } from "./punch-history";
import { PunchNoteField } from "./punch-note-field";
import { PunchTimeField, punchTimeFocusId } from "./punch-time-field";
import { VoidPunchDialog } from "./void-punch-dialog";

// Re-read the clock each minute (times can't be in the future).
const CLOCK_TICK_MS = 60_000;

const SERVER_FIELDS: readonly PunchEditField[] = ["clockInAt", "clockOutAt", "homeId", "shiftId", "note"];

export type PunchHome = { _id: string; name: string; archived?: boolean };

interface PunchEditDialogProps {
  // The live punch (punches.get); null while it loads or when it can't.
  punch: (EditablePunch & { memberId: string }) | null;
  // Why it can't be opened, in words; null while loading or once loaded.
  loadError: string | null;
  // "Jane Doe".
  personName: string;
  // The org's homes (an archived home is offered for a closed punch only;
  // the server checks).
  homes: readonly PunchHome[];
  // The person's published shifts near the punch, to tie it to.
  shifts: readonly ShiftChoice[];
  // punches.get's history, newest first.
  history: readonly PunchEditEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Each rejects with the server error, which the dialog shows in place.
  // `expected` is the punch as it was when the form opened.
  onSave: (args: EditArgs) => Promise<void>;
  onVoid: (punchId: string, expected: PunchExpected, note: string) => Promise<void>;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// "6:58 AM – 3:04 PM", "11:00 PM – Wed 7:00 AM", "6:58 AM – still clocked in".
const rangeOf = (punch: EditablePunch) =>
  punch.clockOutAt === undefined
    ? `${formatPunchClock(punch.clockInAt, punch.timezone)} – still clocked in`
    : dayAwareRange(punch.clockInAt, punch.clockOutAt, punch.timezone);

// Edit punch (admins, Step 8b §11a): clock-in, clock-out (an open punch
// may stay open), home, the shift it's tied to or "Not tied to a shift",
// and a required note (chips over an empty field). The history sits
// below. More options: Void this punch. Past the edit cap only Void is
// left. One dialog from the first frame: a placeholder while the punch
// loads, its error in words if it can't, then the form. The form mounts
// while open and keeps the punch as it was then: that's what Save and
// Void send as `expected`, and a live change meanwhile shows above Save.
// On failure it stays open with the input; it can't be dismissed while
// saving.
export const PunchEditDialog = ({
  punch,
  loadError,
  personName,
  homes,
  shifts,
  history,
  open,
  onOpenChange,
  onSave,
  onVoid,
  finalFocus,
}: PunchEditDialogProps) => {
  const [busy, setBusy] = useState(false);
  const [voidExpected, setVoidExpected] = useState<PunchExpected | null>(null);
  const voidRef = useRef<HTMLButtonElement>(null);

  const homeName = (homeId: string) => homes.find((h) => h._id === homeId)?.name ?? "Another home";
  const summary =
    punch === null
      ? personName
      : `${personName} · ${formatShortDate(localDateString(punch.clockInAt, punch.timezone))} · ${rangeOf(punch)}`;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && voidExpected === null && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Edit punch</DialogTitle>
          <DialogDescription className="break-words tabular-nums">{summary}</DialogDescription>
        </DialogHeader>
        {punch === null ? (
          <>
            {loadError === null ? (
              <div aria-busy="true" className="space-y-3">
                <span role="status" className="sr-only">
                  Loading the punch
                </span>
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <FormAlert>{loadError}</FormAlert>
            )}
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />}>
                Close
              </DialogClose>
            </DialogFooter>
          </>
        ) : (
          <EditForm
            punch={punch}
            homes={homes}
            shifts={shifts}
            busy={busy}
            onBusyChange={setBusy}
            onSave={async (args) => {
              await onSave(args);
              onOpenChange(false);
            }}
            onAskVoid={setVoidExpected}
            voidRef={voidRef}
            history={
              <PunchHistory
                entries={history}
                current={{
                  homeId: punch.homeId,
                  shiftId: punch.shiftId,
                  clockInAt: punch.clockInAt,
                  clockOutAt: punch.clockOutAt,
                }}
                timeZone={punch.timezone}
                homeName={homeName}
              />
            }
          />
        )}
        {punch !== null && (
          <VoidPunchDialog
            summary={summary}
            open={voidExpected !== null}
            onOpenChange={(next) => !next && setVoidExpected(null)}
            onVoid={async (note) => {
              if (voidExpected === null) return;
              await onVoid(punch.punchId, voidExpected, note);
              setVoidExpected(null);
              onOpenChange(false);
            }}
            finalFocus={voidRef}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};

interface EditFormProps {
  punch: EditablePunch & { memberId: string };
  homes: readonly PunchHome[];
  shifts: readonly ShiftChoice[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onSave: (args: EditArgs) => Promise<void>;
  // With the punch as it was when the form opened.
  onAskVoid: (expected: PunchExpected) => void;
  voidRef: React.RefObject<HTMLButtonElement | null>;
  // Shown above the buttons.
  history: ReactNode;
}

const EditForm = ({ punch: live, homes, shifts, busy, onBusyChange, onSave, onAskVoid, voidRef, history }: EditFormProps) => {
  const now = useNow(CLOCK_TICK_MS);
  // The punch as it was when the form opened: the form starts from it and
  // Save / Void send it as `expected`, never the live query.
  const [punch] = useState(live);
  const changed = live.editsLength !== punch.editsLength;
  // Read live: a timesheet can be approved while the form is open.
  const locked = live.locked;
  const [form, setForm] = useState<PunchEditForm>(() => editFormOf(punch));
  const [errors, setErrors] = useState<PunchFormErrors>({});
  const capped = editCapReached(punch);
  // Past the cap, Void is the only way forward, so it starts shown.
  const [moreOpen, setMoreOpen] = useState(capped);
  // A new object each time, so the same field can be focused again.
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const tz = punch.timezone;

  useEffect(() => {
    if (focusRequest !== null) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  const update = (next: Partial<PunchEditForm>, clears: PunchEditField) => {
    setForm((prev) => ({ ...prev, ...next }));
    setErrors((prev) => {
      const rest = { ...prev };
      delete rest[clears];
      delete rest.form;
      return rest;
    });
  };

  const choices = shiftChoicesFor(shifts, punch.memberId, form.homeId);
  const visibleHomes = homes.filter((h) => !h.archived || h._id === form.homeId || punch.status === "closed");

  const focusFirst = (next: PunchFormErrors) => {
    const order: [PunchEditField, string][] = [
      ["clockInAt", "punch-edit-in-date"],
      ["clockOutAt", "punch-edit-out-date"],
      ["homeId", "punch-edit-home"],
      ["shiftId", "punch-edit-shift"],
      ["note", "punch-edit-note"],
    ];
    const first = order.find(([field]) => next[field] !== undefined);
    if (first === undefined) return;
    // A time field's error focuses its date, or its EDT/EST choice.
    const isTime = first[0] === "clockInAt" || first[0] === "clockOutAt";
    setFocusRequest({ id: isTime ? punchTimeFocusId(first[1].replace(/-date$/, ""), next[first[0]]) : first[1] });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const built = buildEditArgs(punch, form, now);
    if (!built.ok) {
      setErrors(built.errors);
      focusFirst(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    onSave(built.args)
      .catch((err: unknown) => {
        const error = toPunchFormError(err, SERVER_FIELDS, "Could not save the punch. Try again.");
        const next = { [error.field]: error.message };
        setErrors(next);
        focusFirst(next);
      })
      .finally(() => onBusyChange(false));
  };

  return (
    <form className="@container space-y-4" onSubmit={onSubmit} noValidate>
      {locked && (
        <p role="status" className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
          {LOCKED_TEXT}
        </p>
      )}

      {capped && !locked && (
        <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm text-foreground">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {EDIT_CAP_TEXT}
        </p>
      )}
      {errors.form && !capped && !locked && <FormAlert>{errors.form}</FormAlert>}

      <fieldset disabled={capped || locked} className="space-y-4">
        <PunchTimeField
          id="punch-edit-in"
          label="Clock-in"
          value={form.clockIn}
          onChange={(clockIn) => update({ clockIn }, "clockInAt")}
          timeZone={tz}
          error={errors.clockInAt ?? null}
          disabled={busy}
        />

        {punch.status === "open" && (
          <label htmlFor="punch-edit-still-in" className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
            <input
              id="punch-edit-still-in"
              type="checkbox"
              className="size-4 shrink-0 cursor-pointer accent-primary"
              checked={form.clockOut === null}
              onChange={(e) =>
                update({ clockOut: e.target.checked ? null : timeValueOf(now, tz) }, "clockOutAt")
              }
              disabled={busy}
            />
            Still clocked in
          </label>
        )}
        {form.clockOut !== null && (
          <PunchTimeField
            id="punch-edit-out"
            label="Clock-out"
            value={form.clockOut}
            onChange={(clockOut) => update({ clockOut }, "clockOutAt")}
            timeZone={tz}
            error={errors.clockOutAt ?? null}
            disabled={busy}
          />
        )}

        <div className="grid grid-cols-1 gap-3 @xs:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label htmlFor="punch-edit-home" className="text-sm font-medium">
              Home
            </label>
            <NativeSelect
              id="punch-edit-home"
              size="lg"
              className="w-full"
              value={form.homeId}
              onChange={(e) => {
                const homeId = e.target.value;
                const keepShift = shiftChoicesFor(shifts, punch.memberId, homeId).some(
                  (s) => s.shiftId === form.shiftId,
                );
                update({ homeId, shiftId: keepShift ? form.shiftId : NO_SHIFT }, "homeId");
              }}
              disabled={busy}
              aria-invalid={errors.homeId !== undefined}
              aria-describedby={errors.homeId ? "punch-edit-home-error" : undefined}
            >
              {visibleHomes.map((home) => (
                <NativeSelectOption key={home._id} value={home._id}>
                  {home.name}
                  {home.archived ? " (archived)" : ""}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {errors.homeId && (
              <p id="punch-edit-home-error" className="text-xs text-destructive">
                {errors.homeId}
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-1.5">
            <label htmlFor="punch-edit-shift" className="text-sm font-medium">
              Shift
            </label>
            <NativeSelect
              id="punch-edit-shift"
              size="lg"
              className="w-full"
              value={form.shiftId}
              onChange={(e) => update({ shiftId: e.target.value }, "shiftId")}
              disabled={busy}
              aria-invalid={errors.shiftId !== undefined}
              aria-describedby={errors.shiftId ? "punch-edit-shift-error" : undefined}
            >
              <NativeSelectOption value={NO_SHIFT}>Not tied to a shift</NativeSelectOption>
              {choices.map((s) => (
                <NativeSelectOption key={s.shiftId} value={s.shiftId}>
                  {formatShortDate(localDateString(s.startsAt, tz))}, {formatPunchClock(s.startsAt, tz)} –{" "}
                  {formatPunchClock(s.endsAt, tz)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {errors.shiftId && (
              <p id="punch-edit-shift-error" className="text-xs text-destructive">
                {errors.shiftId}
              </p>
            )}
          </div>
        </div>

        <PunchNoteField
          id="punch-edit-note"
          value={form.note}
          onChange={(note) => update({ note }, "note")}
          error={errors.note ?? null}
          disabled={busy}
        />
      </fieldset>

      <div>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? "punch-edit-more" : undefined}
          onClick={() => setMoreOpen((prev) => !prev)}
        >
          More options
          <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", moreOpen && "rotate-180")} />
        </Button>
        {moreOpen && (
          <div id="punch-edit-more" className="mt-2">
            <Button
              ref={voidRef}
              type="button"
              variant="destructive"
              size="lg"
              className="h-11 md:h-8"
              onClick={() => onAskVoid(expectedOf(punch))}
              disabled={busy || locked}
            >
              Void this punch
            </Button>
          </div>
        )}
      </div>

      {history}

      {changed && !locked && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm text-foreground">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {CHANGED_WHILE_EDITING}
        </p>
      )}

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={busy}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={busy || capped || changed || locked}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
};
