"use client";

import { useEffect, useRef, useState, type ReactNode, type RefCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, ChevronLeftIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserButton } from "@/features/auth/components/user-button";
import { cn } from "@/lib/utils";
import { PLATFORM_ORGS_CAP } from "../../../../convex/lib/platformRules";
import { usePlatformOrgs, type OrgStatus, type PlatformOrg } from "../api/use-platform-orgs";
import { usePlatformViewer } from "../api/use-platform-viewer";
import {
  STATUS_TABS,
  isNoteAction,
  type ConfirmAction,
  type NoteAction,
  type ReviewAction,
} from "../review";
import { OrgReviewList, OrgReviewListSkeleton } from "./org-review-list";
import { ReviewConfirmDialog } from "./review-confirm-dialog";
import { ReviewNoteDialog } from "./review-note-dialog";

// /admin/orgs: platform admins review orgs. Lives outside /[orgSlug], so it
// has its own plain header instead of the org shell. Anyone who isn't a
// platform admin is sent to "/"; that's UI routing only, every platform
// function checks on the server.
export const AdminOrgsScreen = () => {
  const router = useRouter();
  const { data: viewer } = usePlatformViewer();
  const denied = viewer !== undefined && !viewer.isPlatformAdmin;

  useEffect(() => {
    if (denied) router.replace("/");
  }, [denied, router]);

  return (
    <PlatformFrame>
      {viewer?.isPlatformAdmin ? <OrgReview /> : <OrgReviewSkeleton />}
    </PlatformFrame>
  );
};

const PlatformFrame = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-full flex-col">
    <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-card px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-1">
        <Link
          href="/"
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "-ml-2 size-11 md:size-8")}
        >
          <ChevronLeftIcon aria-hidden="true" className="size-5" />
          <span className="sr-only">Back to the app</span>
        </Link>
        <h1 className="truncate text-xl font-semibold">Organizations</h1>
      </div>
      <UserButton />
    </header>
    <main className="flex-1 px-4 py-6 md:px-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">{children}</div>
    </main>
  </div>
);

type Target<A> = { org: PlatformOrg; action: A };

const OrgReview = () => {
  const [status, setStatus] = useState<OrgStatus>("pending");
  const { data: pending } = usePlatformOrgs("pending");
  const [confirmTarget, setConfirmTarget] = useState<Target<ConfirmAction> | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [noteTarget, setNoteTarget] = useState<Target<NoteAction> | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  // Confirms the last change in words, above the list it changed.
  const [message, setMessage] = useState<string | null>(null);

  // The button that opened the current dialog, and whether the dialog's
  // action went through (then the row has moved to another tab).
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const doneRef = useRef(false);
  const tabRefs = useRef(new Map<OrgStatus, HTMLElement>());

  const registerTab =
    (tab: OrgStatus): RefCallback<HTMLElement> =>
    (el) => {
      if (el === null) return;
      tabRefs.current.set(tab, el);
      return () => {
        tabRefs.current.delete(tab);
      };
    };

  // Done: the row left this tab, so land on the tab itself. Cancelled: back
  // to the button that opened the dialog, if its row is still there.
  const finalFocus = () => {
    const trigger = triggerRef.current;
    if (!doneRef.current && trigger?.isConnected) return trigger;
    return tabRefs.current.get(status) ?? true;
  };

  const onDone = (text: string) => {
    doneRef.current = true;
    setMessage(text);
  };

  const onAction = (org: PlatformOrg, action: ReviewAction, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    doneRef.current = false;
    if (isNoteAction(action)) {
      setNoteTarget({ org, action });
      setNoteOpen(true);
    } else {
      setConfirmTarget({ org, action });
      setConfirmOpen(true);
    }
  };

  const pendingCount = pending?.length ?? 0;
  // listOrgs stops at the cap, so a full page means "at least this many".
  const pendingLabel =
    pendingCount >= PLATFORM_ORGS_CAP ? `${PLATFORM_ORGS_CAP}+` : String(pendingCount);

  return (
    <>
      <div role="status" className="min-h-5">
        {message && (
          <p className="flex items-center gap-1.5 text-sm">
            <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
            {message}
          </p>
        )}
      </div>

      <Tabs
        value={status}
        onValueChange={(value: OrgStatus) => {
          setStatus(value);
          setMessage(null);
        }}
        className="gap-4"
      >
        {/* Four labels plus a count don't fit one row under 375px (they'd
            push the page sideways), so phones get a 2 x 2 grid; one row
            from sm up. */}
        <TabsList
          aria-label="Status"
          className="grid w-full grid-cols-2 gap-1 group-data-horizontal/tabs:h-auto sm:flex sm:w-fit sm:gap-0 sm:group-data-horizontal/tabs:h-11 md:group-data-horizontal/tabs:h-8"
        >
          {STATUS_TABS.map((tab) => (
            <TabsTrigger
              key={tab.status}
              value={tab.status}
              ref={registerTab(tab.status)}
              // 44px rows in the phone grid; from sm the list sets the height
              // and each tab sizes to its text.
              className="min-h-10 sm:min-h-0 sm:flex-auto sm:px-3"
            >
              {tab.label}
              {tab.status === "pending" && pendingCount > 0 && (
                <Badge variant="warning" className="px-1.5 tabular-nums">
                  {pendingLabel}
                  <span className="sr-only"> waiting</span>
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {STATUS_TABS.map((tab) => (
          <TabsContent key={tab.status} value={tab.status}>
            <OrgReviewList status={tab.status} onAction={onAction} />
          </TabsContent>
        ))}
      </Tabs>

      {confirmTarget && (
        <ReviewConfirmDialog
          org={confirmTarget.org}
          action={confirmTarget.action}
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          onDone={onDone}
          finalFocus={finalFocus}
        />
      )}
      {noteTarget && (
        <ReviewNoteDialog
          org={noteTarget.org}
          action={noteTarget.action}
          open={noteOpen}
          onOpenChange={setNoteOpen}
          onDone={onDone}
          finalFocus={finalFocus}
        />
      )}
    </>
  );
};

// Same boxes as OrgReview, so nothing moves once access is confirmed.
const OrgReviewSkeleton = () => (
  <>
    <div className="min-h-5" />
    <div className="space-y-4">
      <Skeleton className="h-22 w-full rounded-lg sm:h-11 sm:w-96 md:h-8" />
      <OrgReviewListSkeleton />
    </div>
  </>
);
