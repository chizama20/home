import Link from "next/link";
import { CheckIcon, ChevronRightIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABELS } from "@/features/invites/lib/invite-copy";
import type { Membership } from "../api/use-my-memberships";
import { ORG_STATUS_LABELS, type InactiveOrgStatus } from "../lib/org-status-copy";
import { orgPath } from "../sections";
import { AccountFrame } from "./account-frame";

const TITLE = "Choose an organization";
const DESCRIPTION = "You can switch anytime from your account menu.";

// Approved orgs carry no badge. Waiting on review is neutral; a rejected org
// needs its admin's attention; a suspended one can't be used.
const STATUS_VARIANTS = {
  pending: "secondary",
  rejected: "warning",
  suspended: "destructive",
} as const satisfies Record<InactiveOrgStatus, "secondary" | "warning" | "destructive">;

const byName = (a: Membership, b: Membership) => a.name.localeCompare(b.name);

// "/" for someone in several orgs with no last org on this device, and the
// account menu's "Switch organization". Each row opens the org's Dash; an
// org that isn't approved shows its own screen there. Landing in the org
// remembers it (CurrentOrgProvider). The last org used on this device, when
// it is listed, is marked current.
export const OrgPicker = ({
  memberships,
  currentOrgId,
}: {
  memberships: readonly Membership[];
  currentOrgId: string | null;
}) => (
  <AccountFrame>
    <h1 className="text-xl font-semibold">{TITLE}</h1>
    <p className="mt-1 text-sm text-muted-foreground">{DESCRIPTION}</p>
    <nav aria-label="Organizations" className="mt-6">
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {[...memberships].sort(byName).map((membership) => {
          const status = membership.status === "approved" ? null : membership.status;
          const isCurrent = membership.orgId === currentOrgId;
          return (
            <li key={membership.orgId}>
              <Link
                href={orgPath(membership.slug)}
                aria-current={isCurrent ? "true" : undefined}
                className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="flex size-4 shrink-0 items-center">
                  {isCurrent && <CheckIcon aria-hidden="true" className="size-4 text-primary" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span title={membership.name} className="block truncate text-sm font-medium">
                    {membership.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {ROLE_LABELS[membership.role]}
                  </span>
                </span>
                {status && <Badge variant={STATUS_VARIANTS[status]}>{ORG_STATUS_LABELS[status]}</Badge>}
                <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  </AccountFrame>
);

// The picker while memberships load: same title, two rows.
export const OrgPickerSkeleton = () => (
  <AccountFrame>
    <h1 className="text-xl font-semibold">{TITLE}</h1>
    <p className="mt-1 text-sm text-muted-foreground">{DESCRIPTION}</p>
    <span role="status" className="sr-only">
      Loading organizations
    </span>
    <div
      aria-busy="true"
      className="mt-6 divide-y divide-border rounded-lg border border-border bg-card"
    >
      {[0, 1].map((row) => (
        <div key={row} className="flex min-h-14 items-center gap-3 px-4 py-3">
          <span className="size-4 shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-12" />
          </div>
          <Skeleton className="size-4" />
        </div>
      ))}
    </div>
  </AccountFrame>
);
