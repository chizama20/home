"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeftIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { subPagePath } from "@/features/orgs/sections";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { usePrintSummary } from "../api/use-timesheet-queries";
import { placeFromParams, placeHref } from "../lib/period-nav";
import { PrintSummary } from "./print-summary";

// Time → Timesheets → Print summary (?period=, admin, §5.8). On paper the
// app shell is hidden (print:hidden on the rail, header and tab bar), so
// only the summary prints.
export const PrintScreen = () => {
  const { slug } = useCurrentOrg();
  const { period } = placeFromParams(useSearchParams());
  const summary = usePrintSummary(period);
  const back = placeHref(subPagePath(slug, "timesheets"), { period, person: null });

  return (
    <div className="max-w-5xl space-y-4">
      <Link
        href={back}
        className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "-ml-2 h-11 md:h-8 print:hidden")}
      >
        <ChevronLeftIcon aria-hidden="true" />
        Back to timesheets
      </Link>
      <PrintSummary
        data={summary.data}
        error={
          period === null
            ? "Open the summary from a pay period on the Timesheets page."
            : summary.error === null
              ? null
              : getErrorMessage(summary.error, "Could not load the summary. Try again.")
        }
      />
    </div>
  );
};
