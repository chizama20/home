"use client";

import { useState } from "react";
import Link from "next/link";
import { BellIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useMarkAllRead, useMarkRead } from "../api/use-mark-read";
import { useNotifications, useUnreadCount, type Notification } from "../api/use-notifications";
import { badgeText, bellLabel, noticeHref, relativeTime } from "../lib/notification-copy";

// Re-read the clock each minute so "5 min ago" moves while the panel is open.
const CLOCK_TICK_MS = 60_000;

// The unread total as one comparable number (past the cap counts as 100).
const unreadTotal = (unread: { count: number; more: boolean }) =>
  unread.more ? unread.count + 1 : unread.count;

// The bell in the header, for every member, on every screen. A navy count
// badge shows unread notices ("99+" past the cap). It opens a panel under
// the bell: a popover on wide screens, nearly full width on phones, so one
// component covers both. Each notice opens where the server says (My
// shifts on its week, the member's time off, or for admins the Requests
// inbox) and is marked read on the way. A new notice is announced politely to screen
// readers (only when the count goes up, never on load, on switching org or
// when reading; reading clears the last announcement so the next rise is
// news again, even to the same count).
export const NotificationBell = () => {
  const { orgId } = useCurrentOrg();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const badge = unread === undefined ? null : badgeText(unread);

  const [seen, setSeen] = useState<{ orgId: string; total: number | null }>({
    orgId,
    total: null,
  });
  const [announcement, setAnnouncement] = useState("");
  const total = unread === undefined ? null : unreadTotal(unread);
  if (seen.orgId !== orgId) {
    setSeen({ orgId, total: null });
    setAnnouncement("");
  } else if (total !== null && total !== seen.total) {
    if (seen.total !== null) setAnnouncement(total > seen.total ? bellLabel(unread) : "");
    setSeen({ orgId, total });
  }

  return (
    <>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" size="icon" className="relative size-11 md:size-8" />}
          aria-label={bellLabel(unread)}
        >
          <BellIcon aria-hidden="true" className="size-5 md:size-4" />
          {badge !== null && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-card md:-top-1 md:-right-1"
            >
              {badge}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[calc(100vw-1rem)] gap-0 p-0 sm:w-96">
          <NotificationPanel
            hasUnread={badge !== null}
            onNavigate={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
    </>
  );
};

interface NotificationPanelProps {
  hasUnread: boolean;
  onNavigate: () => void;
}

// Mounted only while the popover is open, so the list is subscribed (and
// the clock ticks) only then.
const NotificationPanel = ({ hasUnread, onNavigate }: NotificationPanelProps) => {
  const { slug } = useCurrentOrg();
  const { data: notifications, error } = useNotifications();
  const markRead = useMarkRead();
  const { markAllRead, isPending } = useMarkAllRead();
  const [markAllError, setMarkAllError] = useState<string | null>(null);
  const now = useNow(CLOCK_TICK_MS);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const onMarkAll = () => {
    setMarkAllError(null);
    markAllRead().catch((err: unknown) =>
      setMarkAllError(getErrorMessage(err, "Could not mark them as read. Try again.")),
    );
  };

  // Navigation is the point of the click; marking read rides along. If it
  // fails, the dot simply stays and the next click tries again.
  const onOpenNotice = (notice: Notification) => {
    if (!notice.read) markRead(notice._id).catch(() => undefined);
    onNavigate();
  };

  return (
    <>
      <div className="flex min-h-12 items-center justify-between gap-2 border-b border-border py-1 pr-1 pl-3">
        <PopoverTitle className="text-sm font-semibold">Notifications</PopoverTitle>
        {hasUnread && (
          <Button
            variant="ghost"
            className="h-11 text-primary md:h-8"
            onClick={onMarkAll}
            disabled={isPending}
          >
            {isPending ? "Marking…" : "Mark all as read"}
          </Button>
        )}
      </div>
      {markAllError && (
        <div className="p-2">
          <FormAlert>{markAllError}</FormAlert>
        </div>
      )}
      <div className="max-h-[min(28rem,calc(var(--available-height)-4rem))] overflow-y-auto">
        {error !== null ? (
          <div className="p-2">
            <FormAlert>{getErrorMessage(error, "Could not load notifications. Try again.")}</FormAlert>
          </div>
        ) : notifications === undefined ? (
          <NotificationsSkeleton />
        ) : notifications.length === 0 ? (
          <Empty className="p-6">
            <EmptyHeader>
              <EmptyTitle>You&apos;re all caught up.</EmptyTitle>
              <EmptyDescription>New shifts, schedule changes and answers to your requests and time off show up here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {notifications.map((notice) => (
              <li key={notice._id}>
                <Link
                  href={noticeHref(slug, notice)}
                  onClick={() => onOpenNotice(notice)}
                  className="flex gap-3 px-3 py-3 outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      notice.read ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("min-w-0 text-sm break-words", notice.read ? "font-medium" : "font-semibold")}>
                        {!notice.read && <span className="sr-only">Unread: </span>}
                        {notice.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {relativeTime(notice.createdAt, now, deviceZone)}
                      </span>
                    </span>
                    <span className="block text-sm break-words text-muted-foreground">
                      {notice.body}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
};

const NotificationsSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border">
    <span role="status" className="sr-only">
      Loading notifications
    </span>
    {Array.from({ length: 3 }, (_, i) => (
      <div key={i} className="flex gap-3 px-3 py-3">
        <Skeleton className="mt-1.5 size-2 rounded-full" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    ))}
  </div>
);
