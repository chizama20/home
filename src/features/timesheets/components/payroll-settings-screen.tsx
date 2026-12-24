"use client";

import Link from "next/link";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { WEEK_START_DAYS } from "@/features/shifts/lib/shift-format";
import { getErrorMessage } from "@/lib/errors";
import { usePayrollSettings } from "../api/use-timesheet-queries";
import { useSetPayPeriod } from "../api/use-set-pay-period";
import { saveErrorText, workweekChangeText } from "../lib/pay-period-form";
import { PayPeriodForm } from "./pay-period-form";

// Settings → Payroll (admin, Step 9a §11a): the pay period, and where the
// workweek overtime counts on is set (Settings, with the schedule's week).
export const PayrollSettingsScreen = () => {
  const { slug, weekStartDay } = useCurrentOrg();
  const settings = usePayrollSettings();
  const setPayPeriod = useSetPayPeriod();
  const change = settings.data === undefined ? null : workweekChangeText(settings.data);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="rounded-lg border border-border bg-card p-4">
        <PayPeriodForm
          settings={settings.data}
          error={settings.error === null ? null : getErrorMessage(settings.error, "Could not load payroll settings. Try again.")}
          onSave={setPayPeriod}
          toMessage={saveErrorText}
        />
      </div>
      <section aria-labelledby="workweek-heading" className="space-y-1">
        <h2 id="workweek-heading" className="text-sm font-medium">
          Workweek
        </h2>
        <p className="text-sm">
          {change ?? `Starts on ${WEEK_START_DAYS[weekStartDay]}.`} Overtime counts over 40 hours in a workweek,
          across every home.
        </p>
        <p className="text-xs text-muted-foreground">
          It&apos;s the same week as the schedule. Change it in{" "}
          <Link
            href={orgPath(slug, "settings")}
            className="-my-3.5 inline-flex rounded-sm py-3.5 font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Settings
          </Link>
          .
        </p>
      </section>
    </div>
  );
};
