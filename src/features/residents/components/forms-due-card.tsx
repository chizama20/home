"use client";

import Link from "next/link";
import { ClipboardListIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import { useFormsDue } from "../api/use-forms-due";
import { formsDueText } from "../lib/compliance-view";

// Admin Dash: "3 forms due at Merritt → Review", only when something is
// due at the home in the switcher. Built from dates alone (no ids, no
// names), so it needs no access grant and isn't logged. Shows nothing
// while loading, on an error, or when everything is up to date.
export const FormsDueCard = ({ now }: { now: number }) => {
  const { slug } = useCurrentOrg();
  const { currentHome } = useCurrentHome();
  const due = useFormsDue(currentHome?._id ?? null);
  if (currentHome === null || due === undefined) return null;
  const text = formsDueText(due, localDateString(now, currentHome.timezone), currentHome.name);
  if (text === null) return null;

  return (
    <section
      aria-labelledby="forms-due-heading"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
    >
      <h2 id="forms-due-heading" className="flex items-center gap-1.5 text-sm font-medium">
        <ClipboardListIcon aria-hidden="true" className="size-4 text-warning" />
        {text}
      </h2>
      <Link
        href={orgPath(slug, "residents")}
        aria-describedby="forms-due-heading"
        className={cn(buttonVariants({ variant: "outline" }), "h-11 md:h-8")}>
        Review
      </Link>
    </section>
  );
};
