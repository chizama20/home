"use client";

import { useRef, useState } from "react";
import { CheckIcon } from "lucide-react";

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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { WEEK_START_DAYS } from "@/features/shifts/lib/shift-format";
import { usePayrollSettings } from "@/features/timesheets/api/use-timesheet-queries";
import { addLocalDays, formatShortDate } from "../../../../convex/lib/localTime";
import { planWorkweekChange } from "../../../../convex/lib/payPeriods";
import { getErrorMessage } from "@/lib/errors";
import { useSetWeekStartDay } from "../api/use-set-week-start-day";
import { useCurrentOrg } from "./current-org-provider";

type Status = { tone: "saved" | "error"; text: string };

// A change once timesheets are approved: the schedule regroups now, while
// overtime keeps the old week until `effectiveFrom`.
type Confirm = { next: number; from: number; effectiveFrom: string };

// "Weeks start on [Sunday]" (admins). Saves as soon as it changes, like a
// toggle; the schedule regroups and no shift moves. The org's value comes
// back through resolveSlug, so the select always shows what's saved.
// Once any timesheet is approved, a confirm first says when overtime
// follows, the date worked out by the same plan the server runs.
export const WeekStartSetting = () => {
  const { weekStartDay } = useCurrentOrg();
  const { setWeekStartDay, isPending } = useSetWeekStartDay();
  // The choice being saved, shown until the saved value catches up.
  const [pending, setPending] = useState<number | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const settings = usePayrollSettings();
  const selectRef = useRef<HTMLSelectElement>(null);

  const onChange = (next: number) => {
    const s = settings.data;
    if (s !== undefined && s.hasApprovals) {
      const plan = planWorkweekChange(s.workweeks, s.today, next, true);
      if (plan.changed && plan.effectiveFrom !== null) {
        setPending(next);
        const inForce = s.workweeks.filter((w) => w.effectiveFrom <= s.today);
        const from = (inForce[inForce.length - 1] ?? s.workweeks[0]).startDay;
        setConfirm({ next, from, effectiveFrom: plan.effectiveFrom });
        return;
      }
    }
    save(next);
  };

  const save = (next: number) => {
    setPending(next);
    setStatus(null);
    setWeekStartDay(next)
      .then(({ overtimeFrom }) =>
        setStatus({
          tone: "saved",
          text:
            overtimeFrom === null
              ? `Weeks now start on ${WEEK_START_DAYS[next]}.`
              : `Weeks now start on ${WEEK_START_DAYS[next]}. Overtime uses the new week from ${formatShortDate(overtimeFrom)}.`,
        }),
      )
      .catch((err: unknown) =>
        setStatus({
          tone: "error",
          text: getErrorMessage(err, "Could not save the week start. Try again."),
        }),
      )
      .finally(() => setPending(null));
  };

  return (
    <div className="space-y-1.5 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <label htmlFor="week-start-day" className="block text-sm font-medium">
            Weeks start on
          </label>
          <p id="week-start-day-hint" className="text-xs text-muted-foreground">
            How the schedule groups days. Existing shifts don&apos;t move.
          </p>
        </div>
        <NativeSelect
          ref={selectRef}
          id="week-start-day"
          size="lg"
          className="w-40"
          value={pending ?? weekStartDay}
          onChange={(e) => onChange(Number(e.target.value))}
          disabled={isPending || confirm !== null}
          aria-invalid={status?.tone === "error"}
          aria-describedby={
            status?.tone === "error" ? "week-start-day-hint week-start-day-error" : "week-start-day-hint"
          }
        >
          {WEEK_START_DAYS.map((day, index) => (
            <NativeSelectOption key={day} value={index}>
              {day}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div role="status">
        {status?.tone === "saved" && (
          <p className="flex items-center gap-1.5 text-xs">
            <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-success" />
            {status.text}
          </p>
        )}
      </div>
      {status?.tone === "error" && (
        <p id="week-start-day-error" role="alert" className="text-xs text-destructive">
          {status.text}
        </p>
      )}

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (open) return;
          setConfirm(null);
          setPending(null);
        }}
      >
        <AlertDialogContent finalFocus={selectRef}>
          {confirm !== null && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Start weeks on {WEEK_START_DAYS[confirm.next]}?</AlertDialogTitle>
                <AlertDialogDescription>
                  The schedule changes now. Overtime keeps {WEEK_START_DAYS[confirm.from]} weeks through{" "}
                  {formatShortDate(addLocalDays(confirm.effectiveFrom, -1))} and uses {WEEK_START_DAYS[confirm.next]}{" "}
                  weeks from {formatShortDate(confirm.effectiveFrom)}, so approved timesheets don&apos;t change.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel size="lg" className="h-11">
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  size="lg"
                  className="h-11"
                  onClick={() => {
                    const next = confirm.next;
                    setConfirm(null);
                    save(next);
                  }}
                >
                  Change week start
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
