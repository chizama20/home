"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, ChevronDownIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";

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
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import {
  clockCardState,
  clockedInDoneText,
  clockedInText,
  clockedOutDoneText,
  clockInLabel,
  clockOutConfirmText,
  formatElapsed,
  leftAtDefault,
  missedText,
  nextShiftText,
  opensAtText,
  punchTimeAt,
  REPORTED_TEXT,
  shortName,
  startedText,
} from "../lib/clock-copy";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { PunchTimeValue } from "../lib/punch-edit";
import type { MyClock, OpenPunch } from "../types";
import { PunchTimeField } from "./punch-time-field";

type ClockedIn = { clockInAt: number; timezone: string };

interface ClockCardProps {
  clock: MyClock;
  // The client clock (ticking each minute), for the timer and the window.
  now: number;
  // An admin with nothing to clock in to sees only "Clock in anyway".
  isAdmin: boolean;
  // "See my shifts" when nothing is coming up.
  myShiftsHref: string;
  // For "Not on the schedule? Clock in anyway".
  homes: readonly { _id: Id<"homes">; name: string }[];
  defaultHomeId: Id<"homes"> | null;
  // Each resolves with what happened (for the confirmation line) or
  // rejects with the server error, which the card shows.
  onClockIn: () => Promise<ClockedIn>;
  onClockOut: () => Promise<{ clockOutAt: number }>;
  // leftAt: the instant they say they left (UTC ms).
  onReportLeftAt: (leftAt: number) => Promise<void>;
  onClockInAnyway: (homeId: Id<"homes">) => Promise<ClockedIn>;
  onSignOut: () => void;
}

type CardError = { message: string; field: "leftAt" | null };

// The staff clock card at the top of Dash (spec §11a): one big button for
// what to do now. Clock in is one tap with no confirm; Clock out confirms;
// a missed clock-out replaces everything with "When did you leave?". Who
// is clocking in is always named (shared tablets). After each action a
// line says what happened and focus returns to the card. Plain props: the
// container maps punches.myClock and the mutations onto them.
export const ClockCard = ({
  clock,
  now,
  isAdmin,
  myShiftsHref,
  homes,
  defaultHomeId,
  onClockIn,
  onClockOut,
  onReportLeftAt,
  onClockInAnyway,
  onSignOut,
}: ClockCardProps) => {
  const state = clockCardState(clock, now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CardError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // When the confirm opened: the time it asks about stays put.
  const [confirmAt, setConfirmAt] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [anywayOpen, setAnywayOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const anywayRef = useRef<HTMLButtonElement>(null);

  const done = (text: string) => {
    setNotice(text);
    setMoreOpen(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const run = (action: () => Promise<string>, fallback: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    action()
      .then(done)
      .catch((err: unknown) =>
        setError({
          message: getErrorMessage(err, fallback),
          field: getErrorField(err) === "leftAt" ? "leftAt" : null,
        }),
      )
      .finally(() => setBusy(false));
  };

  const clockIn = () =>
    run(async () => {
      const result = await onClockIn();
      return clockedInDoneText(result.clockInAt, result.timezone);
    }, "Could not clock you in. Try again.");

  const clockOut = (timeZone: string) =>
    run(async () => {
      const result = await onClockOut();
      return clockedOutDoneText(result.clockOutAt, timeZone);
    }, "Could not clock you out. Try again.");

  const reportLeftAt = (leftAt: number) =>
    run(async () => {
      await onReportLeftAt(leftAt);
      return REPORTED_TEXT;
    }, "Could not send that. Try again.");

  const leftAtError = error?.field === "leftAt" ? error.message : null;
  // Grows and wraps rather than clipping (narrow phones, 200% zoom).
  const bigButton = "h-auto min-h-12 w-full py-2 text-base whitespace-normal";
  const canClockInAnyway = state.kind === "ready" || state.kind === "upcoming" || state.kind === "none";
  // An admin with nothing scheduled: just the small link, no card.
  const linkOnly = isAdmin && state.kind === "none";

  const anyway = canClockInAnyway && (
    <>
      <Button
        ref={anywayRef}
        variant="link"
        className="h-11 px-0 text-sm md:h-auto"
        onClick={() => {
          setError(null);
          setAnywayOpen(true);
        }}
      >
        Not on the schedule? Clock in anyway
      </Button>
      {anywayOpen && (
        <ClockInAnywayDialog
          onClose={() => {
            setAnywayOpen(false);
            requestAnimationFrame(() => anywayRef.current?.focus());
          }}
          homes={homes}
          defaultHomeId={defaultHomeId}
          onClockIn={async (homeId) => {
            const result = await onClockInAnyway(homeId);
            setAnywayOpen(false);
            done(clockedInDoneText(result.clockInAt, result.timezone));
          }}
        />
      )}
    </>
  );

  const status = (
    <div role="status">
      {notice && (
        <p className="flex items-start gap-1.5 text-sm break-words">
          <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          {notice}
        </p>
      )}
    </div>
  );

  const heading = (
    <h2 id="clock-card-heading" ref={headingRef} tabIndex={-1} className="sr-only">
      Time clock
    </h2>
  );

  if (linkOnly) {
    return (
      <section aria-labelledby="clock-card-heading" className="space-y-1 outline-none">
        {heading}
        {status}
        {anyway}
      </section>
    );
  }

  return (
    <section aria-labelledby="clock-card-heading" className="space-y-3 rounded-lg border border-border bg-card p-4">
      {heading}
      {status}

      {state.kind === "missed" ? (
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{missedText(state.punch)}</span>
          </p>
          <LeftAtForm
            id="missed-left-at"
            punch={state.punch}
            now={now}
            submitLabel="Send to admin"
            busy={busy}
            serverError={leftAtError}
            onSubmit={reportLeftAt}
          />
          <Button
            variant="outline"
            className="h-11 w-full"
            disabled={busy}
            onClick={() => clockOut(state.punch.timezone)}
          >
            I&apos;m still here · Clock out now
          </Button>
        </div>
      ) : state.kind === "clockedIn" ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0" />
            {clockedInText(state.punch)}
          </p>
          <p className="text-3xl font-semibold tabular-nums">
            <span className="sr-only">Time on the clock: </span>
            {formatElapsed(state.elapsedMs)}
          </p>
          <Button size="lg" className={bigButton} disabled={busy} onClick={() => setConfirmAt(Date.now())}>
            Clock out
          </Button>
          <AlertDialog open={confirmAt !== null} onOpenChange={(next) => !next && setConfirmAt(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {clockOutConfirmText(confirmAt ?? now, state.punch.timezone)}
                </AlertDialogTitle>
                <AlertDialogDescription>{state.punch.homeName}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel size="lg" className="h-11" disabled={busy}>
                  Not yet
                </AlertDialogCancel>
                <AlertDialogAction
                  size="lg"
                  className="h-11"
                  disabled={busy}
                  onClick={() => {
                    // Close first: one send, and any error shows on the card.
                    setConfirmAt(null);
                    clockOut(state.punch.timezone);
                  }}
                >
                  Clock out
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div>
            <Button
              variant="ghost"
              className="-ml-2 h-11 text-primary md:h-8"
              aria-expanded={moreOpen}
              aria-controls="clock-more"
              onClick={() => setMoreOpen((prev) => !prev)}
            >
              More options
              <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", moreOpen && "rotate-180")} />
            </Button>
            {moreOpen && (
              <div id="clock-more" className="mt-2 space-y-2">
                <p className="text-sm font-medium">Forgot to clock out? Set when you left</p>
                <LeftAtForm
                  id="forgot-left-at"
                  punch={state.punch}
                  now={now}
                  submitLabel="Send to admin"
                  busy={busy}
                  serverError={leftAtError}
                  onSubmit={reportLeftAt}
                />
              </div>
            )}
          </div>
        </div>
      ) : state.kind === "ready" ? (
        <div className="space-y-1.5">
          <Button
            size="lg"
            className={bigButton}
            disabled={busy}
            onClick={clockIn}
          >
            {busy ? "Clocking in…" : clockInLabel(state.target)}
          </Button>
          {state.startedMs !== null && (
            <p className="text-sm text-muted-foreground">{startedText(state.startedMs)}</p>
          )}
        </div>
      ) : state.kind === "upcoming" ? (
        <div className="space-y-1.5">
          <p className="text-sm">{nextShiftText(state.next)}</p>
          <Button size="lg" className={bigButton} disabled>
            {opensAtText(state.opensAt, state.next.timezone)}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No shifts in the next 24 hours ·{" "}
          <Link href={myShiftsHref} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline md:min-h-0">
            See my shifts
          </Link>
        </p>
      )}

      {error !== null && error.field === null && <FormAlert>{error.message}</FormAlert>}

      <p className="text-sm text-muted-foreground">
        Clocking in as <span className="font-medium text-foreground">{shortName(clock.me.name)}</span> · Not you?{" "}
        <Button variant="link" className="h-11 px-0 md:h-auto" onClick={onSignOut}>
          Sign out
        </Button>
      </p>

      {anyway}
    </section>
  );
};

interface LeftAtFormProps {
  id: string;
  punch: OpenPunch;
  now: number;
  submitLabel: string;
  busy: boolean;
  // The server's refusal of the time (field leftAt), shown under it.
  serverError: string | null;
  onSubmit: (leftAt: number) => void;
}

// "When did you leave?": a date and a time in the punch's home zone, the
// shift's end to start with (asking EDT or EST in the fall-back hour).
const LeftAtForm = ({ id, punch, now, submitLabel, busy, serverError, onSubmit }: LeftAtFormProps) => {
  const [value, setValue] = useState<PunchTimeValue>(() => leftAtDefault(punch, now));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const at = punchTimeAt(value, punch.timezone);
        if ("problem" in at) {
          setProblem(at.problem);
          return;
        }
        setProblem(null);
        onSubmit(at.ms);
      }}
    >
      <PunchTimeField
        id={id}
        label="When did you leave?"
        value={value}
        onChange={(next) => {
          setValue(next);
          setProblem(null);
        }}
        timeZone={punch.timezone}
        error={problem ?? serverError}
        disabled={busy}
      />
      <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
        {busy ? "Sending…" : submitLabel}
      </Button>
    </form>
  );
};

interface ClockInAnywayDialogProps {
  // Mounted only while open; this closes it (Cancel, Escape).
  onClose: () => void;
  homes: readonly { _id: Id<"homes">; name: string }[];
  defaultHomeId: Id<"homes"> | null;
  // Rejects with the server error, shown in the dialog.
  onClockIn: (homeId: Id<"homes">) => Promise<void>;
}

// "Not on the schedule? Clock in anyway": pick the home (the switcher's to
// start with), then Clock in. The punch is tagged Unscheduled.
const ClockInAnywayDialog = ({ onClose, homes, defaultHomeId, onClockIn }: ClockInAnywayDialogProps) => {
  const [homeId, setHomeId] = useState<Id<"homes"> | "">(defaultHomeId ?? homes[0]?._id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (homeId === "") return;
    setError(null);
    setBusy(true);
    onClockIn(homeId)
      .catch((err: unknown) => setError(getErrorMessage(err, "Could not clock you in. Try again.")))
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Clock in without a shift</DialogTitle>
          <DialogDescription>Your admin will see this as unscheduled time.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          {error && <FormAlert>{error}</FormAlert>}
          <div className="space-y-1.5">
            <label htmlFor="clock-anyway-home" className="text-sm font-medium">
              Home
            </label>
            <NativeSelect
              id="clock-anyway-home"
              size="lg"
              className="w-full"
              value={homeId}
              onChange={(e) => setHomeId(e.target.value as Id<"homes">)}
              disabled={busy}
            >
              {homes.map((home) => (
                <NativeSelectOption key={home._id} value={home._id}>
                  {home.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" size="lg" className="h-11" />}
              disabled={busy}
            >
              Cancel
            </DialogClose>
            <Button type="submit" size="lg" className="h-11" disabled={busy || homeId === ""}>
              {busy ? "Clocking in…" : "Clock in"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// The card while myClock loads: the big button's place and the name line.
export const ClockCardSkeleton = () => (
  <div aria-busy="true" className="space-y-3 rounded-lg border border-border bg-card p-4">
    <span role="status" className="sr-only">
      Loading your time clock
    </span>
    <Skeleton className="h-12 w-full" />
    <Skeleton className="h-4 w-48" />
  </div>
);
