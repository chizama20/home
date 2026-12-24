"use client";

import Link from "next/link";
import { ClockIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { buttonVariants } from "@/components/ui/button";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { useMyRequests } from "../api/use-my-requests";
import { summaryRequests } from "../lib/my-requests-summary";
import { kindLabel, pendingLabel, shiftHeading } from "../lib/request-copy";
import { AnsweredRow } from "./my-requests";

const MINUTE_MS = 60_000;

// A compact "Your requests" for My shifts: drop requests still waiting and
// drops answered this week, so someone who tapped "Can't make it" sees the
// answer where they asked. Cancel stays on the shift's own row; the full
// list (claims too) is on Open shifts. Nothing at all while loading or when
// there's nothing to say: My shifts stays calm.
export const MyRequestsSummary = () => {
  const { slug } = useCurrentOrg();
  const { data, error } = useMyRequests();
  const now = useNow(MINUTE_MS);

  if (error !== null) {
    return <FormAlert>{getErrorMessage(error, "Could not load your requests. Try again.")}</FormAlert>;
  }
  if (data === undefined) return null;
  const { pending, answered } = summaryRequests(data, now);
  if (pending.length === 0 && answered.length === 0) return null;

  return (
    <section aria-labelledby="my-requests-summary-heading" className="space-y-1.5">
      <h2 id="my-requests-summary-heading" className="text-sm font-medium">
        Your requests
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {pending.map((request) => (
          <li key={request._id} className="space-y-0.5 px-4 py-3">
            <p className="text-sm font-medium break-words tabular-nums">{shiftHeading(request)}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ClockIcon aria-hidden="true" className="size-3 shrink-0" />
              {kindLabel(request.kind)} · {pendingLabel(request.kind)} · Waiting for an admin
            </p>
          </li>
        ))}
        {answered.map(({ request, outcome }) => (
          <AnsweredRow key={request._id} request={request} outcome={outcome} />
        ))}
      </ul>
      <Link
        href={orgPath(slug, "open-shifts")}
        className={buttonVariants({ variant: "ghost", className: "-ml-2 h-11 text-primary md:h-8" })}
      >
        All your requests
      </Link>
    </section>
  );
};
