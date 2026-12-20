"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "lucide-react";

import { UserButton } from "@/features/auth/components/user-button";
import type { InactiveOrg } from "./current-org-provider";
import { ResubmitOrgForm } from "./resubmit-org-form";

type Status = InactiveOrg["status"];
type Role = InactiveOrg["role"];

const LABELS: Record<Status, string> = {
  pending: "Pending review",
  rejected: "Not approved",
  suspended: "Suspended",
};

const SUSPENDED =
  "Access to this organization is suspended. Its records are kept. Contact the Home team to restore access.";

// Staff only join approved orgs today, so their pending and rejected copy is
// defense in depth: short, and no action.
const DESCRIPTIONS: Record<Status, Record<Role, string>> = {
  pending: {
    admin:
      "We're reviewing your organization. This page updates on its own once it's approved, and then you'll add your first home.",
    staff: "We're reviewing this organization. This page updates on its own once it's approved.",
  },
  rejected: {
    admin: "Check the reviewer's note, fix the name if needed, and send it back for review.",
    staff: "This organization wasn't approved. Its admin can see why and resubmit it.",
  },
  suspended: { admin: SUSPENDED, staff: SUSPENDED },
};

// Shown instead of the app shell while the org behind the URL isn't approved.
// resolveSlug is live, so this screen follows every status change: approval
// swaps it for the shell (FirstHomeGate then sends admins on to their first
// home), and a resubmit turns it back into the pending state.
export const OrgInactiveState = ({ org }: { org: InactiveOrg }) => {
  // Counts resubmits, so every one (after a fresh rejection) moves focus.
  const [resubmits, setResubmits] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The form that had focus is gone once the org is pending again.
  useEffect(() => {
    if (resubmits > 0) headingRef.current?.focus();
  }, [resubmits]);

  const isAdmin = org.role === "admin";

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex h-14 items-center justify-end border-b border-border bg-card px-4">
        <UserButton />
      </header>
      <main className="flex flex-1 justify-center px-4 py-8 sm:py-16">
        <div className="w-full max-w-md">
          <p className="text-sm font-medium text-muted-foreground">{LABELS[org.status]}</p>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 text-xl font-semibold break-words outline-none"
          >
            {org.name}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {DESCRIPTIONS[org.status][org.role]}
          </p>

          <div role="status">
            {org.status === "pending" && resubmits > 0 && (
              <p className="mt-4 flex items-center gap-1.5 text-sm">
                <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                Sent back for review.
              </p>
            )}
          </div>

          {org.status === "rejected" && isAdmin && (
            <>
              {/* The server sends the note only to the org's admins. */}
              {org.reviewNote && (
                <section
                  aria-labelledby="review-note-heading"
                  className="mt-6 rounded-lg border border-border bg-card p-4"
                >
                  <h2 id="review-note-heading" className="text-sm font-medium">
                    Reviewer note
                  </h2>
                  <p className="mt-1 text-sm whitespace-pre-line break-words text-muted-foreground">
                    {org.reviewNote}
                  </p>
                </section>
              )}
              <div className="mt-4 rounded-lg border border-border bg-card p-4 sm:p-6">
                <ResubmitOrgForm
                  orgId={org.orgId}
                  currentName={org.name}
                  onResubmitted={() => setResubmits((n) => n + 1)}
                />
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
