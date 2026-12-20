"use client";

import { Building2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { PLATFORM_ORGS_CAP } from "../../../../convex/lib/platformRules";
import { usePlatformOrgs, type OrgStatus, type PlatformOrg } from "../api/use-platform-orgs";
import { ACTIONS_BY_STATUS, REVIEW_ACTIONS, type ReviewAction } from "../review";

const SKELETON_ROWS = 3;

const EMPTY_COPY: Record<OrgStatus, { title: string; description: string }> = {
  pending: {
    title: "No organizations waiting",
    description: "New sign-ups and resubmissions show here for review.",
  },
  rejected: {
    title: "No rejected organizations",
    description: "Organizations you reject stay here until their admin resubmits.",
  },
  approved: {
    title: "No approved organizations",
    description: "Organizations you approve show here.",
  },
  suspended: {
    title: "No suspended organizations",
    description: "Organizations you suspend stay here until you reinstate them.",
  },
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const formatDate = (ms: number) => dateFormat.format(ms);

// What the stored note means depends on where the org is now: a pending org
// with a note was rejected before and resubmitted.
const NOTE_LABELS: Record<OrgStatus, string> = {
  pending: "Resubmitted. Earlier rejection note",
  rejected: "Rejection note",
  suspended: "Suspension note",
  approved: "Note",
};

interface OrgReviewListProps {
  status: OrgStatus;
  onAction: (org: PlatformOrg, action: ReviewAction, trigger: HTMLButtonElement) => void;
}

// One status's orgs with the actions the status machine allows. Rows carry no
// status badge: the selected tab already says it. Live: a row leaves the
// moment its status changes, whoever changed it.
export const OrgReviewList = ({ status, onAction }: OrgReviewListProps) => {
  const { data: orgs } = usePlatformOrgs(status);

  if (orgs === undefined) return <OrgReviewListSkeleton />;

  if (orgs.length === 0) {
    const { title, description } = EMPTY_COPY[status];
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Building2Icon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {orgs.map((org) => (
          <OrgRow key={org._id} org={org} onAction={onAction} />
        ))}
      </ul>
      {orgs.length >= PLATFORM_ORGS_CAP && (
        <p className="text-xs text-muted-foreground">
          Showing the newest {PLATFORM_ORGS_CAP}.
        </p>
      )}
    </div>
  );
};

interface OrgRowProps {
  org: PlatformOrg;
  onAction: OrgReviewListProps["onAction"];
}

const OrgRow = ({ org, onAction }: OrgRowProps) => {
  const { name, email } = org.createdBy;
  const creator = name ?? email ?? "Unknown user";

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium break-words">{org.name}</p>
        <p className="text-xs break-all text-muted-foreground">/{org.slug}</p>
        <p className="text-xs break-words text-muted-foreground">
          Created {formatDate(org.createdAt)} by{" "}
          <span className="text-foreground">{creator}</span>
          {name && email && <span className="break-all"> · {email}</span>}
        </p>
        {org.reviewNote && (
          <div className="mt-2 rounded-md bg-muted px-3 py-2 text-xs">
            <p className="font-medium">
              {NOTE_LABELS[org.status]}
              {org.reviewedAt !== undefined && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · {formatDate(org.reviewedAt)}
                </span>
              )}
            </p>
            <p className="mt-0.5 whitespace-pre-line break-words text-muted-foreground">
              {org.reviewNote}
            </p>
          </div>
        )}
      </div>
      <div className="flex gap-2 sm:shrink-0">
        {ACTIONS_BY_STATUS[org.status].map((action) => {
          const copy = REVIEW_ACTIONS[action];
          return (
            <Button
              key={action}
              variant={copy.tone === "positive" ? "default" : "outline"}
              size="lg"
              className="h-11 flex-1 sm:flex-none md:h-8"
              onClick={(e) => onAction(org, action, e.currentTarget)}
            >
              {copy.label}
              <span className="sr-only"> {org.name}</span>
            </Button>
          );
        })}
      </div>
    </li>
  );
};

export const OrgReviewListSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      Loading organizations
    </span>
    {Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-48 max-w-full" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <Skeleton className="h-11 w-full sm:w-24 md:h-8" />
      </div>
    ))}
  </div>
);
