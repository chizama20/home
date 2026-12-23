"use client";

import { ScrollTextIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useCurrentUser } from "@/features/auth/api/use-current-user";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { IdleGate } from "@/features/session/components/idle-gate";
import { useNow } from "@/lib/use-now";
import { ORG_ACCESS_PAGE_SIZE, useOrgAccessLog } from "../api/use-residents";
import { accessWhat, accessWhen, accessWho } from "../lib/resident-copy";
import { ResidentsBoundary } from "./residents-error";

// Admins: who opened which resident's record, org-wide, newest first.
// Names only, never face-sheet data. Behind the idle gate like the rest
// of Residents. The page wraps it in AdminOnly (the server refuses staff
// anyway).
export const AccessLogScreen = () => {
  const { data: user } = useCurrentUser();
  const { signOut } = useAuthFlows();

  return (
    <IdleGate userId={user?.userId ?? null} name={user?.name ?? null} onSignOut={() => signOut()}>
      <ResidentsBoundary what="accessLog">
        <AccessLog />
      </ResidentsBoundary>
    </IdleGate>
  );
};

const AccessLog = () => {
  const log = useOrgAccessLog();
  const { currentHome } = useCurrentHome();
  const now = useNow(60_000);
  const zone = currentHome?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  if (log.status === "LoadingFirstPage") return <AccessLogLoading />;
  if (log.results.length === 0) {
    return (
      <Empty className="min-h-64 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ScrollTextIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No access yet</EmptyTitle>
          <EmptyDescription>Each time someone opens a residents list or a record, it shows here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="max-w-4xl space-y-3">
      <p className="text-sm text-muted-foreground">Who opened resident records, newest first. Kept for 6 years.</p>
      <ul aria-label="Access log" className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
        {log.results.map((row) => (
          <li key={row.accessId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
            <span className="min-w-0 break-words">
              <span className="font-medium">{accessWho(row.memberName)}</span> · {accessWhat(row)}
              {row.kind === "profile" && row.homeName && (
                <span className="text-muted-foreground"> · {row.homeName}</span>
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{accessWhen(row.at, now, zone)}</span>
          </li>
        ))}
      </ul>
      {(log.status === "CanLoadMore" || log.status === "LoadingMore") && (
        <Button
          variant="outline"
          className="h-11 w-full md:h-8"
          disabled={log.status === "LoadingMore"}
          onClick={() => log.loadMore(ORG_ACCESS_PAGE_SIZE)}
        >
          {log.status === "LoadingMore" ? "Loading…" : "Show earlier"}
        </Button>
      )}
    </div>
  );
};

export const AccessLogLoading = () => (
  <div aria-busy="true" className="max-w-4xl space-y-2 rounded-lg border border-border bg-card p-4">
    <span className="sr-only">Loading the access log</span>
    {[0, 1, 2, 3, 4].map((i) => (
      <Skeleton key={i} className="h-5 w-full" />
    ))}
  </div>
);
