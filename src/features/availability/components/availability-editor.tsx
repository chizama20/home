"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, InfoIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  describeDay,
  MAX_STARTS_ON_DAYS,
  weekdayName,
  type AvailabilityVersion,
} from "../../../../convex/lib/availabilityRules";
import { addLocalDays, formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import type { AvailabilityData } from "../api/use-my-availability";
import { useSaveAvailability } from "../api/use-save-availability";
import {
  copyDay,
  dayError,
  formChanged,
  formFromVersion,
  invalidDays,
  neverSetText,
  rangesFromForm,
  savedText,
  splitVersions,
  toSaveError,
  weekdayShort,
  weekOrder,
  zoneChangeNote,
  type SaveError,
  type WeekForm,
} from "../lib/availability-form";
import { DayRow } from "./day-row";
import { RemoveUpcomingDialog } from "./remove-upcoming-dialog";

// Re-read the clock each minute so "today" (current vs upcoming, the
// earliest "Starts on") rolls over at midnight.
const CLOCK_TICK_MS = 60_000;

interface AvailabilityEditorProps {
  data: AvailabilityData;
  // Whose hours: omitted and `who` null for the person themselves; an
  // admin editing someone passes their member id and name.
  memberId?: Id<"members">;
  who: string | null;
  // Called with the confirmation instead of showing it here (the Team
  // dialog closes and shows it on the page).
  onSaved?: (text: string) => void;
  // Rendered before Save (the dialog's Cancel).
  cancel?: ReactNode;
  // Told when a save starts and ends, so a dialog can't close mid-save.
  onBusyChange?: (busy: boolean) => void;
  idPrefix: string;
}

// The weekly availability form (docs/step-7-phase0-domain-model.md §9a):
// seven rows in week-start order, each a sentence that opens into All day /
// Set hours / Not free; one Save for the week. More options holds "Starts
// on" for a change from a later date; an upcoming change shows below the
// week with Edit and Remove. The form restarts from the saved hours after a
// save or when the saved hours change elsewhere.
export const AvailabilityEditor = ({
  data,
  memberId,
  who,
  onSaved,
  cancel,
  onBusyChange,
  idPrefix,
}: AvailabilityEditorProps) => {
  const { weekStartDay } = useCurrentOrg();
  const { saveAvailability, isPending } = useSaveAvailability();
  const { availability, saveTimezone } = data;
  const now = useNow(CLOCK_TICK_MS);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Versions are labelled in their own zone; "Starts on" is a date in the
  // zone a save uses.
  const today = localDateString(now, availability?.timezone ?? saveTimezone ?? deviceZone);
  const saveToday = localDateString(now, saveTimezone ?? availability?.timezone ?? deviceZone);
  const { current, upcoming } =
    availability === null
      ? { current: null, upcoming: null }
      : splitVersions(availability.versions, today);
  const order = weekOrder(weekStartDay);

  const [resetCount, setResetCount] = useState(0);
  const savedKey = `${resetCount}|${current?.effectiveFrom ?? ""}|${JSON.stringify(availability)}`;
  const [formKey, setFormKey] = useState(savedKey);
  const [form, setForm] = useState<WeekForm>(() => formFromVersion(current));
  const [startsOn, setStartsOn] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<SaveError | null>(null);
  // True after "Edit" on the upcoming change: the form holds that change,
  // and saving needs its date (never silently today's hours).
  const [editingUpcoming, setEditingUpcoming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [removing, setRemoving] = useState(false);
  // A new object each time, so asking for the same field again refocuses it.
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const focus = (id: string) => setFocusRequest({ id });

  const saveRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);

  // Start again from the saved hours when they change (this save, a save
  // elsewhere, an upcoming change taking over) or after a save.
  if (savedKey !== formKey) {
    setFormKey(savedKey);
    setForm(formFromVersion(current));
    setStartsOn("");
    setMoreOpen(false);
    setExpanded(new Set());
    setSubmitted(false);
    setServerError(null);
    setEditingUpcoming(false);
  }

  useEffect(() => {
    onBusyChange?.(isPending);
  }, [isPending, onBusyChange]);

  // Focus the field an error points at once it's rendered and enabled.
  useEffect(() => {
    if (focusRequest !== null) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  const laterStart = startsOn !== "" && startsOn > saveToday ? startsOn : null;
  const changed = formChanged(form, current) || laterStart !== null;
  const zoneNote = zoneChangeNote(availability?.timezone ?? null, saveTimezone, who);
  const disabled = isPending;

  const errorFor = (weekday: number) => {
    if (serverError?.kind === "day" && serverError.weekday === weekday) return serverError.message;
    return submitted ? dayError(weekday, form[weekday]) : null;
  };

  const edited = () => {
    setServerError(null);
    setNotice(null);
  };

  const setDay = (weekday: number) => (day: WeekForm[number]) => {
    edited();
    setForm((prev) => prev.map((d, w) => (w === weekday ? day : d)));
  };

  const setDayExpanded = (weekday: number) => (open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(weekday);
      else next.delete(weekday);
      return next;
    });

  const onCopy = (from: number) => (to: readonly number[], spoken: string) => {
    edited();
    setForm((prev) => copyDay(prev, from, to));
    setAnnouncement(`Copied ${weekdayName(from)} to ${spoken}.`);
  };

  // Loads the upcoming change into the form, dated, to change it.
  const onEditUpcoming = (version: AvailabilityVersion) => {
    edited();
    setForm(formFromVersion(version));
    setStartsOn(version.effectiveFrom);
    setMoreOpen(true);
    setExpanded(new Set());
    setSubmitted(false);
    setEditingUpcoming(true);
    focus(`${idPrefix}-startsOn`);
  };

  // Drops the loaded upcoming change and starts again from the current hours.
  const onBackToCurrent = () => {
    edited();
    setResetCount((n) => n + 1);
    focus(`${idPrefix}-heading`);
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setNotice(null);
    setServerError(null);
    if (editingUpcoming && startsOn === "") {
      setMoreOpen(true);
      setServerError({
        kind: "startsOn",
        message: "Pick the date this change starts, or go back to the current hours",
      });
      focus(`${idPrefix}-startsOn`);
      return;
    }
    const invalid = invalidDays(form);
    if (invalid.length > 0) {
      setSubmitted(true);
      setExpanded((prev) => new Set([...prev, ...invalid]));
      const first = order.find((w) => invalid.includes(w)) ?? invalid[0];
      focus(`${idPrefix}-${first}-0-start`);
      return;
    }
    saveAvailability({
      ...(memberId === undefined ? {} : { memberId }),
      ranges: rangesFromForm(form),
      ...(startsOn === "" ? {} : { startsOn }),
    })
      .then((result) => {
        const text = savedText(
          result.effectiveFrom,
          localDateString(Date.now(), result.timezone),
          who,
        );
        if (onSaved) {
          onSaved(text);
          return;
        }
        setNotice(text);
        setResetCount((n) => n + 1);
      })
      .catch((err: unknown) => {
        const error = toSaveError(err);
        setServerError(error);
        if (error.kind === "day") {
          setExpanded((prev) => new Set([...prev, error.weekday]));
          // The first time of the day, or its toggle (which the error
          // describes) when the day isn't set to hours.
          const field = form[error.weekday].mode === "hours" ? "0-start" : "toggle";
          focus(`${idPrefix}-${error.weekday}-${field}`);
        } else if (error.kind === "startsOn") {
          setMoreOpen(true);
          focus(`${idPrefix}-startsOn`);
        }
      });
  };

  const listHeadingId = `${idPrefix}-heading`;
  const listHeading = laterStart
    ? `Starting ${formatShortDate(laterStart)}`
    : editingUpcoming
      ? "Upcoming change"
      : upcoming
        ? "Current hours"
        : null;
  const startsOnError = serverError?.kind === "startsOn" ? serverError.message : null;

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <span role="status" className="sr-only">
        {announcement}
      </span>

      {(availability === null || zoneNote !== null) && (
        <div className="space-y-1.5">
          {availability === null && <Note>{neverSetText(who)}</Note>}
          {zoneNote !== null && <Note>{zoneNote}</Note>}
        </div>
      )}

      <section aria-labelledby={listHeadingId} className="space-y-2">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 md:min-h-8">
          <h2
            id={listHeadingId}
            tabIndex={-1}
            className={cn("text-sm font-medium outline-none", listHeading === null && "sr-only")}
          >
            {listHeading ?? "Hours by day"}
          </h2>
          {editingUpcoming && (
            <Button
              type="button"
              variant="ghost"
              className="-mr-2 h-11 text-primary md:h-8"
              onClick={onBackToCurrent}
              disabled={isPending}
            >
              Back to current hours
            </Button>
          )}
        </div>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {order.map((weekday) => (
            <DayRow
              key={weekday}
              idPrefix={idPrefix}
              weekday={weekday}
              day={form[weekday]}
              expanded={expanded.has(weekday)}
              onExpandedChange={setDayExpanded(weekday)}
              onChange={setDay(weekday)}
              onCopy={onCopy(weekday)}
              error={errorFor(weekday)}
              disabled={disabled}
            />
          ))}
        </ul>
      </section>

      {upcoming && !editingUpcoming && (
        <section
          aria-labelledby={`${idPrefix}-upcoming`}
          className="space-y-3 rounded-lg border border-border bg-card p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 space-y-0.5">
              <h2 id={`${idPrefix}-upcoming`} className="text-sm font-medium">
                From {formatShortDate(upcoming.effectiveFrom)}
              </h2>
              <p className="text-xs text-muted-foreground">These hours take over on their own.</p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 md:h-8"
                onClick={() => onEditUpcoming(upcoming)}
                disabled={isPending}
              >
                Edit
                <span className="sr-only"> the change from {formatShortDate(upcoming.effectiveFrom)}</span>
              </Button>
              <Button
                ref={removeRef}
                type="button"
                variant="outline"
                size="lg"
                className="h-11 md:h-8"
                onClick={() => setRemoving(true)}
                disabled={isPending}
              >
                Remove this change
              </Button>
            </div>
          </div>
          <DaySentences order={order} version={upcoming} />
        </section>
      )}

      <div>
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 text-primary md:h-8"
          aria-expanded={moreOpen}
          aria-controls={`${idPrefix}-more`}
          onClick={() => setMoreOpen((open) => !open)}
        >
          More options
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("transition-transform", moreOpen && "rotate-180")}
          />
        </Button>
        {moreOpen && (
          <div id={`${idPrefix}-more`} className="mt-2 space-y-1.5">
            <label htmlFor={`${idPrefix}-startsOn`} className="text-sm font-medium">
              Starts on
              {!editingUpcoming && (
                <span className="font-normal text-muted-foreground"> (optional)</span>
              )}
            </label>
            <Input
              id={`${idPrefix}-startsOn`}
              type="date"
              className="h-11 sm:w-48"
              value={startsOn}
              min={saveToday}
              max={addLocalDays(saveToday, MAX_STARTS_ON_DAYS)}
              onChange={(e) => {
                edited();
                setStartsOn(e.target.value);
              }}
              disabled={isPending}
              aria-invalid={startsOnError !== null}
              aria-describedby={
                [startsOnError && `${idPrefix}-startsOn-error`, `${idPrefix}-startsOn-hint`]
                  .filter(Boolean)
                  .join(" ")
              }
            />
            {startsOnError && (
              <p id={`${idPrefix}-startsOn-error`} className="text-xs text-destructive">
                {startsOnError}
              </p>
            )}
            <p id={`${idPrefix}-startsOn-hint`} className="text-xs text-muted-foreground">
              {editingUpcoming
                ? "The date this change starts. The current hours stay until then."
                : "Leave empty to apply from today. A later date keeps the current hours until then."}
              {upcoming &&
                !editingUpcoming &&
                ` It replaces the change from ${formatShortDate(upcoming.effectiveFrom)}.`}
            </p>
          </div>
        )}
      </div>

      {serverError?.kind === "form" && <FormAlert>{serverError.message}</FormAlert>}
      {saveTimezone === null && (
        <FormAlert>Hours can&apos;t be saved until the organization has a home.</FormAlert>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        <div role="status" className="min-w-0 text-sm sm:mr-auto">
          {notice !== null ? (
            <p className="flex items-center gap-1.5 break-words">
              <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
              {notice}
            </p>
          ) : (
            changed && <p className="text-muted-foreground">Unsaved changes</p>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          {cancel}
          <Button
            ref={saveRef}
            type="submit"
            size="lg"
            className="h-11 md:h-9"
            disabled={isPending || saveTimezone === null}
          >
            {isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      {upcoming && (
        <RemoveUpcomingDialog
          effectiveFrom={upcoming.effectiveFrom}
          memberId={memberId}
          freeAnyTime={current === null}
          open={removing}
          onOpenChange={setRemoving}
          onRemoved={() => setNotice("Upcoming change removed.")}
          finalFocus={() =>
            removeRef.current?.isConnected ? removeRef.current : (saveRef.current ?? true)
          }
        />
      )}
    </form>
  );
};

// A muted line of context above the week.
const Note = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
    <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
    <span className="min-w-0">{children}</span>
  </p>
);

// A version's week as short sentences: "Mon  7:00 AM – 3:00 PM".
const DaySentences = ({
  order,
  version,
}: {
  order: readonly number[];
  version: AvailabilityVersion | null;
}) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
    {order.map((weekday) => {
      const text = describeDay(version, weekday);
      return (
        <div key={weekday} className="contents">
          <dt className="text-muted-foreground">
            <span aria-hidden="true">{weekdayShort(weekday)}</span>
            <span className="sr-only">{weekdayName(weekday)}</span>
          </dt>
          <dd className={cn("min-w-0 break-words tabular-nums", text === "Not free" && "text-muted-foreground")}>
            {text}
          </dd>
        </div>
      );
    })}
  </dl>
);

// Loading rows shaped like the week.
export const AvailabilitySkeleton = ({ label }: { label: string }) => (
  <div aria-busy="true" className="space-y-4">
    <span role="status" className="sr-only">
      {label}
    </span>
    <div className="divide-y divide-border rounded-lg border border-border bg-card">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="flex min-h-11 items-center gap-3 px-4 py-3">
          <Skeleton className="h-4 w-20 sm:w-24" />
          <Skeleton className="h-4 w-36 max-w-full" />
        </div>
      ))}
    </div>
    <div className="flex justify-end">
      <Skeleton className="h-11 w-full sm:w-20 md:h-9" />
    </div>
  </div>
);
