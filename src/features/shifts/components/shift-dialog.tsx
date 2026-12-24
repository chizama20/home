"use client";

import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { ChevronDownIcon, ClockIcon, TriangleAlertIcon } from "lucide-react";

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
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { Home } from "@/features/homes/api/use-homes";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useMembers } from "@/features/team/api/use-members";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import { SHIFT_NOTE_MAX } from "../../../../convex/lib/shiftRules";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useSaveShift } from "../api/use-save-shift";
import { useAssignmentCheck, usePickerTags } from "../api/use-schedule-warnings";
import type { Week } from "../api/use-week";
import { changeNotice, NO_NOTICE, notifiedText } from "../lib/notify-window";
import { personName, shortDate } from "../lib/shift-format";
import {
  checkPerson,
  checkShiftForm,
  emptyShiftForm,
  isPunched,
  OPEN_SHIFT,
  PUNCHED_SHIFT_TEXT,
  shiftFormFrom,
  toFieldError,
  toShiftArgs,
  type FieldError,
  type ShiftFormField,
  type ShiftFormValues,
} from "../lib/shift-form";
import {
  isBlockingWarning,
  isNewAssignment,
  pickerTagText,
  saveButtonLabel,
  sortByAvailability,
} from "../lib/schedule-warnings";
import type { WeekShift } from "../lib/week-layout";
import { DeleteShiftDialog } from "./delete-shift-dialog";
import { NotifyOption } from "./notify-option";

// Re-read the clock each minute for the 7-day email window.
const CLOCK_TICK_MS = 60_000;

// What the dialog opens on.
// - add from a cell: person and day are known; only the times are asked.
// - add from a button: person and day are asked too; the person starts on
//   "Choose a person", and the day stays within the week on screen.
// - edit: a shift, prefilled in the home's zone.
export type ShiftDialogTarget =
  | { mode: "add"; memberId: Id<"members"> | null; date: string; fromCell: boolean }
  | { mode: "edit"; shift: WeekShift };

interface ShiftDialogProps {
  target: ShiftDialogTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  home: Home;
  week: Week;
  // Called with a confirmation just before the dialog closes on success.
  onDone: (text: string) => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Add or edit one shift (admins). Simple first: start and end time, with a
// live "Ends Tue 7:00 AM" when it runs overnight (or what's wrong with the
// times, before the admin submits). "More options" holds the
// rare cases (another person or leave it open, another day, a multi-day end
// date, a note) and opens by itself when the shift already uses them or an
// error points inside it. The form only mounts while open and is keyed by
// its target, so it starts fresh each time; on failure it stays open with
// the person's input. It can't be dismissed while saving. A double booking
// shows the server's message, which names the clashing shift and home.
// Editing a published shift that reaches someone names them above Save:
// "Email Jo Park about this change" (on by default) when it starts within
// 7 days, else that they'll see it in the app.
export const ShiftDialog = ({
  target,
  open,
  onOpenChange,
  home,
  week,
  onDone,
  finalFocus,
}: ShiftDialogProps) => {
  const { saveShift, isPending } = useSaveShift();
  const [deleting, setDeleting] = useState(false);
  const startRef = useRef<HTMLInputElement>(null);
  const memberRef = useRef<HTMLSelectElement>(null);
  const pinned = target.mode === "edit" || target.fromCell;

  const onOpenChangeUnlessBusy = (next: boolean) => {
    if (isPending || deleting) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessBusy}>
      <DialogContent
        className="sm:max-w-md"
        initialFocus={pinned ? startRef : memberRef}
        finalFocus={finalFocus}
      >
        <ShiftForm
          key={targetKey(target)}
          target={target}
          pinned={pinned}
          home={home}
          week={week}
          isPending={isPending}
          startRef={startRef}
          memberRef={memberRef}
          onSubmit={async (args, shiftId, notify) => {
            await saveShift(home._id, args, shiftId, notify);
          }}
          onDone={(text) => {
            onDone(text);
            onOpenChange(false);
          }}
          onDeletingChange={setDeleting}
        />
      </DialogContent>
    </Dialog>
  );
};

interface ShiftFormProps {
  target: ShiftDialogTarget;
  // Person and day already chosen (from a cell or a chip): they move into
  // More options. Otherwise they're asked up top.
  pinned: boolean;
  home: Home;
  week: Week;
  isPending: boolean;
  startRef: RefObject<HTMLInputElement | null>;
  memberRef: RefObject<HTMLSelectElement | null>;
  onSubmit: (
    args: ReturnType<typeof toShiftArgs>,
    shiftId: Id<"shifts"> | undefined,
    notify: boolean,
  ) => Promise<void>;
  onDone: (text: string) => void;
  onDeletingChange: (deleting: boolean) => void;
}

const targetKey = (target: ShiftDialogTarget) =>
  target.mode === "edit"
    ? `edit:${target.shift._id}`
    : `add:${target.memberId ?? OPEN_SHIFT}:${target.date}:${target.fromCell ? "cell" : "button"}`;

const MORE_FIELDS: ReadonlySet<ShiftFormField> = new Set(["endDate", "note"]);
const PINNED_FIELDS: ReadonlySet<ShiftFormField> = new Set(["memberId", "date"]);

const initialValues = (target: ShiftDialogTarget, timeZone: string): ShiftFormValues =>
  target.mode === "edit"
    ? shiftFormFrom(target.shift, timeZone)
    : emptyShiftForm(target.fromCell ? target.memberId : undefined, target.date);

const ShiftForm = ({
  target,
  pinned,
  home,
  week,
  isPending,
  startRef,
  memberRef,
  onSubmit,
  onDone,
  onDeletingChange,
}: ShiftFormProps) => {
  const tz = week.timezone;
  const editing = target.mode === "edit" ? target.shift : null;
  // Clocked in to: person and Delete are locked; times stay editable within
  // the server's overlap rule (its CONFLICT lands under Start).
  const punched = isPunched(editing);
  // Everyone active in the org, for the person picker. Loads while the
  // dialog is open (the form only mounts then); capped by the server.
  const { data: activeMembers } = useMembers("active");
  const { memberId: selfMemberId } = useCurrentOrg();
  const now = useNow(CLOCK_TICK_MS);

  const [values, setValues] = useState<ShiftFormValues>(() => initialValues(target, tz));
  const [moreOpen, setMoreOpen] = useState(
    () => values.endDate !== "" || values.note !== "",
  );
  const [error, setError] = useState<FieldError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notify, setNotify] = useState(true);

  const dateRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  const endDateRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);

  // Focus the field an error is about, once the inputs are enabled again.
  useEffect(() => {
    const refs: Record<ShiftFormField, RefObject<HTMLElement | null>> = {
      memberId: memberRef,
      date: dateRef,
      startTime: startRef,
      endTime: endRef,
      endDate: endDateRef,
      note: noteRef,
    };
    if (error !== null && error.field !== "form") refs[error.field].current?.focus();
  }, [error, startRef, memberRef]);

  const check = checkShiftForm(values, tz);

  // Availability warnings (Step 7a): live while the dialog is open and the
  // times are valid. They never block; Save just reads "Assign anyway".
  const window = check.ok ? { startsAt: check.startsAt, endsAt: check.endsAt } : null;
  const chosenMember =
    values.memberId === "" || values.memberId === OPEN_SHIFT ? null : (values.memberId as Id<"members">);
  const warnings = useAssignmentCheck(chosenMember, window);
  // Tags only while the picker shows (up top, or inside More options).
  const tags = usePickerTags(!pinned || moreOpen ? window : null);
  const tagText = (memberId: string) => pickerTagText(tags.get(memberId));
  // "Assign anyway" only when this assigns someone anew; an unchanged edit
  // keeps its note but plain Save.
  const newAssignment = isNewAssignment(
    editing,
    window === null ? null : { memberId: chosenMember, ...window },
  );
  const blocking = warnings.filter(isBlockingWarning);
  const info = warnings.filter((w) => !isBlockingWarning(w));

  // Who: this home's roster first (active, plus the shift's current person
  // if they've since been deactivated), then every other active member.
  const here = week.members.filter((m) => m.active !== false || m._id === values.memberId);
  const hereIds = new Set<string>(week.members.map((m) => m._id));
  const elsewhere = (activeMembers?.members ?? [])
    .filter((m) => !hereIds.has(m._id))
    .map((m) => ({ _id: m._id, name: m.name ?? m.email }));
  const nameOf = (memberId: string | null | undefined): string =>
    memberId == null || memberId === OPEN_SHIFT
      ? "Open shift"
      : personName(
          (here.find((m) => m._id === memberId) ?? elsewhere.find((m) => m._id === memberId))
            ?.name ?? null,
        );
  const who = values.memberId === "" ? "Choose a person" : nameOf(values.memberId);
  // The delete confirm names the shift as saved, not as edited.
  const savedWho = nameOf(editing?.memberId);
  const savedDate = editing ? localDateString(editing.startsAt, tz) : null;

  // Who hears about this edit (published shifts only), as the form stands.
  // Not the acting admin, and not a deactivated member. Every shift in the
  // week is at this home, and the form keeps it there.
  const canNotify = (memberId: string) =>
    memberId !== selfMemberId && week.members.find((m) => m._id === memberId)?.active !== false;
  const notice =
    editing?.status === "published"
      ? changeNotice(
          { ...editing, homeId: home._id },
          {
            homeId: home._id,
            memberId:
              values.memberId === "" || values.memberId === OPEN_SHIFT ? null : values.memberId,
            startsAt: check.ok ? check.startsAt : editing.startsAt,
            endsAt: check.ok ? check.endsAt : editing.endsAt,
          },
          now,
          canNotify,
        )
      : NO_NOTICE;

  const set = (field: ShiftFormField) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (error?.field === field) setError(null);
  };

  const showError = (next: FieldError) => {
    if (next.field !== "form" && (MORE_FIELDS.has(next.field) || (pinned && PINNED_FIELDS.has(next.field)))) {
      setMoreOpen(true);
    }
    setError(next);
  };

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const personError = checkPerson(values);
    if (personError !== null) {
      showError(personError);
      return;
    }
    if (!check.ok) {
      showError(check.error);
      return;
    }
    const told = notifiedText(notice, nameOf);
    onSubmit(toShiftArgs(values), editing?._id, notice.kind === "email" ? notify : false).then(
      () => {
        const day = shortDate(values.date);
        onDone(
          editing
            ? savedDate !== values.date
              ? `Shift moved to ${day}.${told}`
              : `Shift saved.${told}`
            : values.memberId === OPEN_SHIFT
              ? `Open shift added on ${day}.`
              : `Shift added for ${who} on ${day}.`,
        );
      },
      (err: unknown) => showError(toFieldError(err, "Could not save the shift. Try again.")),
    );
  };

  const messageFor = (field: ShiftFormField) => (error?.field === field ? error.message : null);
  const describedBy = (field: ShiftFormField, ...extra: string[]) =>
    [messageFor(field) && `shift-${field}-error`, ...extra].filter(Boolean).join(" ") || undefined;

  // Before submit, the hint line says what's wrong with the times (muted);
  // after a submit the same message moves under its field instead.
  const hint = check.ok
    ? check.hint
    : error?.message === check.error.message
      ? "\u00a0"
      : check.error.message;

  const personField = (
    <Field id="shift-memberId" label="Person" error={messageFor("memberId")}>
      <NativeSelect
        ref={memberRef}
        id="shift-memberId"
        size="lg"
        className="w-full"
        value={values.memberId}
        onChange={(e) => set("memberId")(e.target.value)}
        disabled={isPending || punched}
        required
        aria-invalid={messageFor("memberId") !== null}
        aria-describedby={describedBy("memberId", ...(punched ? ["shift-punched"] : []))}
      >
        {values.memberId === "" && (
          <NativeSelectOption value="" disabled>
            Choose a person
          </NativeSelectOption>
        )}
        <NativeSelectOption value={OPEN_SHIFT}>Leave it open (no one assigned)</NativeSelectOption>
        <NativeSelectOptGroup label="At this home">
          {sortByAvailability(here, tags).map((m) => (
            <NativeSelectOption key={m._id} value={m._id}>
              {personName(m.name)}
              {m.active === false ? " (deactivated)" : ""}
              {tagText(m._id)}
            </NativeSelectOption>
          ))}
        </NativeSelectOptGroup>
        {(activeMembers === undefined || elsewhere.length > 0) && (
          <NativeSelectOptGroup label="Other homes">
            {activeMembers === undefined ? (
              <NativeSelectOption value="loading" disabled>
                Loading…
              </NativeSelectOption>
            ) : (
              sortByAvailability(elsewhere, tags).map((m) => (
                <NativeSelectOption key={m._id} value={m._id}>
                  {personName(m.name)}
                  {tagText(m._id)}
                </NativeSelectOption>
              ))
            )}
          </NativeSelectOptGroup>
        )}
      </NativeSelect>
    </Field>
  );

  const dateField = (
    <Field id="shift-date" label={pinned ? "Starts on" : "Day"} error={messageFor("date")}>
      <Input
        ref={dateRef}
        id="shift-date"
        type="date"
        className="h-11"
        value={values.date}
        min={pinned ? undefined : week.days[0]}
        max={pinned ? undefined : week.days[week.days.length - 1]}
        onChange={(e) => set("date")(e.target.value)}
        disabled={isPending}
        required
        aria-invalid={messageFor("date") !== null}
        aria-describedby={describedBy("date")}
      />
    </Field>
  );

  return (
    <>
    <form className="space-y-4" onSubmit={onFormSubmit} noValidate>
      <DialogHeader>
        <DialogTitle>{editing ? "Edit shift" : "Add shift"}</DialogTitle>
        <DialogDescription className="break-words">
          {pinned ? `${who} · ${values.date ? shortDate(values.date) : "No day"}` : home.name}
        </DialogDescription>
      </DialogHeader>

      {error?.field === "form" && <FormAlert>{error.message}</FormAlert>}

      {punched && (
        <p id="shift-punched" className="flex items-start gap-2 rounded-md bg-muted p-3 text-sm text-foreground">
          <ClockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          {PUNCHED_SHIFT_TEXT}
        </p>
      )}

      {editing?.needsNewTime && (
        <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm text-foreground">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          This copied shift&apos;s time doesn&apos;t exist on this day (the clocks changed). Check
          the times. It was left open: pick the person again.
        </p>
      )}

      {!pinned && (
        <>
          {personField}
          {dateField}
        </>
      )}

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <Field id="shift-startTime" label="Start" error={messageFor("startTime")}>
          <Input
            ref={startRef}
            id="shift-startTime"
            type="time"
            className="h-11"
            value={values.startTime}
            onChange={(e) => set("startTime")(e.target.value)}
            disabled={isPending}
            required
            aria-invalid={messageFor("startTime") !== null}
            aria-describedby={describedBy("startTime", "shift-hint")}
          />
        </Field>
        <Field id="shift-endTime" label="End" error={messageFor("endTime")}>
          <Input
            ref={endRef}
            id="shift-endTime"
            type="time"
            className="h-11"
            value={values.endTime}
            onChange={(e) => set("endTime")(e.target.value)}
            disabled={isPending}
            required
            aria-invalid={messageFor("endTime") !== null}
            aria-describedby={describedBy("endTime", "shift-hint")}
          />
        </Field>
      </div>
      <p id="shift-hint" aria-live="polite" className="-mt-2 text-xs text-muted-foreground tabular-nums">
        {hint}
      </p>

      {/* Always mounted so new warnings are announced; out of the layout
          (sr-only) while empty so it adds no gap. */}
      <div role="status" className={warnings.length > 0 ? "space-y-1.5" : "sr-only"}>
        {blocking.length > 0 && (
          <div className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 space-y-1 break-words">
              {blocking.map((w, i) => (
                <p key={`${w.kind}:${i}`}>{w.text}</p>
              ))}
            </div>
          </div>
        )}
        {info.map((w, i) => (
          <p key={`${w.kind}:${i}`} className="text-sm break-words text-muted-foreground">
            {w.text}
          </p>
        ))}
      </div>

      <div>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          aria-expanded={moreOpen}
          aria-controls="shift-more"
          onClick={() => setMoreOpen((prev) => !prev)}
        >
          More options
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("transition-transform", moreOpen && "rotate-180")}
          />
        </Button>
        {moreOpen && (
          <div id="shift-more" className="mt-2 space-y-4">
            {pinned && personField}
            <div className={cn("grid grid-cols-1 gap-3", pinned && "min-[400px]:grid-cols-2")}>
              {pinned && dateField}
              <Field
                id="shift-endDate"
                label="Ends on"
                optional
                error={messageFor("endDate")}
              >
                <Input
                  ref={endDateRef}
                  id="shift-endDate"
                  type="date"
                  className="h-11"
                  value={values.endDate}
                  min={values.date || undefined}
                  onChange={(e) => set("endDate")(e.target.value)}
                  disabled={isPending}
                  aria-invalid={messageFor("endDate") !== null}
                  aria-describedby={describedBy("endDate", "shift-endDate-hint")}
                />
              </Field>
            </div>
            <p id="shift-endDate-hint" className="-mt-2 text-xs text-muted-foreground">
              Only for shifts longer than 24 hours (up to 4 days).
            </p>
            <Field id="shift-note" label="Note" optional error={messageFor("note")}>
              <Textarea
                ref={noteRef}
                id="shift-note"
                value={values.note}
                maxLength={SHIFT_NOTE_MAX}
                onChange={(e) => set("note")(e.target.value)}
                disabled={isPending}
                aria-invalid={messageFor("note") !== null}
                aria-describedby={describedBy("note", "shift-note-hint")}
              />
            </Field>
            <p id="shift-note-hint" className="-mt-2 text-xs text-muted-foreground">
              Don&apos;t include resident information.
            </p>
          </div>
        )}
      </div>

      <NotifyOption
        id="shift-notify"
        notice={notice}
        nameOf={nameOf}
        checked={notify}
        onCheckedChange={setNotify}
        disabled={isPending}
      />

      <DialogFooter>
        {editing && (
          <Button
            ref={deleteRef}
            type="button"
            variant="destructive"
            size="lg"
            className="h-11 sm:mr-auto"
            disabled={isPending || punched}
            aria-describedby={punched ? "shift-punched" : undefined}
            onClick={() => setConfirmDelete(true)}
          >
            Delete
          </Button>
        )}
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={isPending}>
          {saveButtonLabel({ editing: editing !== null, isPending, newAssignment, warnings })}
        </Button>
      </DialogFooter>
    </form>

      {editing && (
        <DeleteShiftDialog
          shift={editing}
          who={savedWho}
          homeId={home._id}
          timeZone={tz}
          nameOf={nameOf}
          canNotify={canNotify}
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          onBusyChange={onDeletingChange}
          onDeleted={(notified) => onDone(`Shift deleted.${notified}`)}
          finalFocus={deleteRef}
        />
      )}
    </>
  );
};

interface FieldProps {
  id: string;
  label: string;
  optional?: boolean;
  error: string | null;
  children: React.ReactNode;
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
