"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, TriangleAlertIcon } from "lucide-react";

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
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { usePunchReview } from "../api/use-punch-review";
import {
  checkRowText,
  leftAtDefault,
  punchTimeAt,
  reviewDoneText,
  scheduledVsActual,
} from "../lib/clock-copy";
import { toMinute } from "../lib/clock-query";
import { noteProblem, timeValueOf, type PunchTimeValue } from "../lib/punch-edit";
import type { ClockOutToCheck } from "../types";
import { PunchNoteField } from "./punch-note-field";
import { PunchTimeField } from "./punch-time-field";

interface ClockOutsToCheckProps {
  // undefined while loading.
  items: readonly ClockOutToCheck[] | undefined;
  truncated: boolean;
  // Already mapped to words.
  error: string | null;
  // The client clock (whether an open punch is past due yet).
  now: number;
  // Where focus goes after the last row is done (the list has gone): a
  // heading with tabIndex -1.
  fallbackFocus: () => HTMLElement | null;
  // On the wrapper, e.g. spacing that applies only when something shows.
  className?: string;
}

const nameOf = (item: ClockOutToCheck) => item.name ?? "Unnamed member";

// "Clock-outs to check" (admin Dash and the Requests page; spec §11a):
// punches still open past their end, or closed by the person's own word or
// late, waiting for an admin. Shown only when there are any (or on an
// error). Set clock-out on an open punch; Check on a closed one. Both need
// a short note, which starts empty with quick picks above it. After each,
// a line says what was done (it stays when the list has gone) and focus
// moves to the next row's action.
export const ClockOutsToCheck = ({
  items,
  truncated,
  error,
  now,
  fallbackFocus,
  className,
}: ClockOutsToCheckProps) => {
  const review = usePunchReview();
  const [active, setActive] = useState<{ item: ClockOutToCheck; index: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Extended rows whose "More options" is open.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // The row whose Set clock-out just appeared: it takes the focus.
  const focusNext = useRef<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const listRef = useRef<HTMLUListElement>(null);

  const showList = error !== null || (items !== undefined && items.length > 0);

  // After the dialog: the row's own button (cancelled), else the action in
  // the row that took its place, else the one before, else the fallback.
  const focusAfter = (punchId: string, index: number): HTMLElement | true => {
    const own = triggers.current.get(punchId);
    if (own?.isConnected) return own;
    const actions = listRef.current?.querySelectorAll<HTMLElement>("[data-row-action]");
    const next = actions?.[Math.min(index, actions.length - 1)];
    return next ?? fallbackFocus() ?? true;
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div role="status">
        {notice && (
          <p className="flex items-start gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
      {showList && (
        <section aria-labelledby="clock-outs-heading" className="space-y-2">
          <h2 id="clock-outs-heading" className="flex items-center gap-1.5 text-sm font-medium">
            <TriangleAlertIcon aria-hidden="true" className="size-4 text-warning" />
            Clock-outs to check
            {items !== undefined && items.length > 0 && ` (${items.length}${truncated ? "+" : ""})`}
          </h2>
          {error !== null ? (
            <FormAlert>{error}</FormAlert>
          ) : (
            <ul ref={listRef} className="divide-y divide-border rounded-lg border border-border bg-card">
              {items?.map((item, index) => {
                const row = checkRowText(item, now);
                return (
                  <li
                    key={item.punchId}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <p className="min-w-0 text-sm break-words">
                      <span className="font-medium">{nameOf(item)}</span>
                      <span className="text-muted-foreground">
                        {" · "}
                        {item.homeName} · {row.detail}
                        {!item.active && " · No access"}
                      </span>
                    </p>
                    {row.extended && !expanded.has(item.punchId) ? (
                      <Button
                        data-row-action
                        variant="ghost"
                        className="-ml-2 h-11 shrink-0 self-start text-primary sm:ml-0 sm:self-auto md:h-8"
                        aria-expanded={false}
                        aria-label={`More options: ${nameOf(item)}, ${item.homeName}`}
                        onClick={() => {
                          focusNext.current = item.punchId;
                          setExpanded((prev) => new Set(prev).add(item.punchId));
                        }}
                      >
                        More options
                        <ChevronDownIcon aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button
                        data-row-action
                        ref={(el) => {
                          if (el === null) {
                            triggers.current.delete(item.punchId);
                            return;
                          }
                          triggers.current.set(item.punchId, el);
                          if (focusNext.current === item.punchId) {
                            focusNext.current = null;
                            el.focus();
                          }
                        }}
                        variant={row.action === "setClockOut" && !row.extended ? "default" : "outline"}
                        size="lg"
                        className="h-11 shrink-0 md:h-8"
                        aria-label={`${row.actionLabel}: ${nameOf(item)}, ${item.homeName}, ${row.detail}`}
                        onClick={() => {
                          setNotice(null);
                          setActive({ item, index });
                          setOpen(true);
                        }}
                      >
                        {row.actionLabel}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {active !== null && (
        // Outside the section: it stays mounted when the last row goes.
        <ReviewDialog
          key={active.item.punchId}
          item={active.item}
          now={now}
          open={open}
          onOpenChange={setOpen}
          onSetClockOut={review.setClockOut}
          onConfirm={review.confirm}
          onChangeClockOut={review.changeClockOut}
          onSaved={(kind) => setNotice(reviewDoneText(kind, active.item.name))}
          finalFocus={() => focusAfter(active.item.punchId, active.index)}
        />
      )}
    </div>
  );
};

interface ReviewDialogProps {
  item: ClockOutToCheck;
  now: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Each rejects with the server error, which the dialog shows.
  // clockOutAt: UTC ms.
  onSetClockOut: (item: ClockOutToCheck, clockOutAt: number, note: string) => Promise<void>;
  onConfirm: (item: ClockOutToCheck, note: string) => Promise<void>;
  // Check's "Change clock-out" on a closed punch.
  onChangeClockOut: (item: ClockOutToCheck, clockOutAt: number, note: string) => Promise<void>;
  // After a save, just before the dialog closes: what was done.
  onSaved?: (kind: "set" | "confirm" | "change") => void;
  finalFocus: () => HTMLElement | true;
}

type ReviewError = { field: "clockOutAt" | "note" | "form"; message: string };

const errorFieldOf = (err: unknown): ReviewError["field"] => {
  const field = getErrorField(err);
  return field === "note" || field === "clockOutAt" ? field : "form";
};

// Set clock-out (an open punch: when they left, the shift's end to start
// with) or Check (a closed one: scheduled vs actual, then Confirm; or
// "Change clock-out", starting from the one on record). Also opened from
// the Time page's punch list.
export const ReviewDialog = ({
  item,
  now,
  open,
  onOpenChange,
  onSetClockOut,
  onConfirm,
  onChangeClockOut,
  onSaved,
  finalFocus,
}: ReviewDialogProps) => {
  const setting = item.clockOutAt === null;
  const [changing, setChanging] = useState(false);
  const askTime = setting || changing;
  const [clockOut, setClockOut] = useState<PunchTimeValue>(() =>
    item.clockOutAt === null ? leftAtDefault(item, now) : timeValueOf(item.clockOutAt, item.timezone),
  );
  const timeRef = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReviewError | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const times = scheduledVsActual(item);

  // Focus the note once it's enabled again after it was refused.
  useEffect(() => {
    if (error?.field === "note") noteRef.current?.focus();
  }, [error]);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    let clockOutAt = 0;
    if (askTime) {
      const at = punchTimeAt(clockOut, item.timezone);
      if ("problem" in at) {
        setError({ field: "clockOutAt", message: at.problem });
        return;
      }
      clockOutAt = at.ms;
      // The field is to the minute; the same minute would only drop the
      // seconds on record.
      if (changing && item.clockOutAt !== null && toMinute(clockOutAt) === toMinute(item.clockOutAt)) {
        setError({ field: "clockOutAt", message: "Nothing changed." });
        return;
      }
    }
    const problem = noteProblem(note);
    if (problem !== null) {
      setError({ field: "note", message: problem });
      noteRef.current?.focus();
      return;
    }
    const trimmed = note.trim();
    setBusy(true);
    const kind = setting ? "set" : changing ? "change" : "confirm";
    const save =
      kind === "set"
        ? onSetClockOut(item, clockOutAt, trimmed)
        : kind === "change"
          ? onChangeClockOut(item, clockOutAt, trimmed)
          : onConfirm(item, trimmed);
    save
      .then(() => {
        onSaved?.(kind);
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError({ field: errorFieldOf(err), message: getErrorMessage(err, "Could not save that. Try again.") }),
      )
      .finally(() => setBusy(false));
  };

  const messageFor = (field: ReviewError["field"]) => (error?.field === field ? error.message : null);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{setting ? "Set clock-out" : "Check this clock-out"}</DialogTitle>
          <DialogDescription className="break-words">
            {nameOf(item)} · {item.homeName}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          {error?.field === "form" && <FormAlert>{error.message}</FormAlert>}

          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Scheduled</dt>
            <dd className="tabular-nums">{times.scheduled ?? "Not on the schedule"}</dd>
            <dt className="text-muted-foreground">Actual</dt>
            <dd className="tabular-nums">{times.actual}</dd>
          </dl>

          {askTime ? (
            <div ref={timeRef}>
              <PunchTimeField
                id="review-clock-out"
                label="Clocked out at"
                value={clockOut}
                onChange={(next) => {
                  setClockOut(next);
                  if (error?.field === "clockOutAt") setError(null);
                }}
                timeZone={item.timezone}
                error={messageFor("clockOutAt")}
                disabled={busy}
              />
            </div>
          ) : (
            <Button
              type="button"
              variant="link"
              className="h-11 px-0 md:h-auto"
              disabled={busy}
              onClick={() => {
                setChanging(true);
                requestAnimationFrame(() => timeRef.current?.querySelector("input")?.focus());
              }}
            >
              Change clock-out
            </Button>
          )}

          <PunchNoteField
            id="review-note"
            value={note}
            onChange={(next) => {
              setNote(next);
              if (error?.field === "note") setError(null);
            }}
            error={messageFor("note")}
            disabled={busy}
            textareaRef={noteRef}
          />

          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" size="lg" className="h-11" />}
              disabled={busy}
            >
              Cancel
            </DialogClose>
            <Button type="submit" size="lg" className="h-11" disabled={busy}>
              {busy ? "Saving…" : setting ? "Set clock-out" : changing ? "Change clock-out" : "Confirm"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
