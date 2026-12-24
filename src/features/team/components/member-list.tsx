"use client";

import { useRef, type ReactNode, type RefCallback } from "react";
import {
  BadgeCheckIcon,
  CalendarClockIcon,
  EllipsisIcon,
  HouseIcon,
  UserCogIcon,
  UsersIcon,
  UserXIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABELS } from "@/features/invites/lib/invite-copy";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { Member, MemberStatus } from "../api/use-members";
import { memberName } from "../lib/member-copy";

const SKELETON_ROWS = 3;

export type MemberActionKind = "role" | "home" | "credentials" | "availability" | "deactivate" | "reactivate";

const LAST_ADMIN_HINT = "An organization needs at least one admin";

interface MemberListProps {
  status: MemberStatus;
  members: readonly Member[];
  // More members than the server lists (500).
  truncated: boolean;
  // The only active admin, when known: their demote and deactivate are
  // disabled here (the server refuses them anyway).
  soleAdminId: Id<"members"> | null;
  // Each row's action trigger, so a dialog can hand focus back to it.
  triggerRef: (memberId: Id<"members">) => RefCallback<HTMLButtonElement>;
  onAction: (kind: MemberActionKind, member: Member) => void;
  // Visible heading above the list (the Active tab, which also lists
  // pending invites); the tab labels the list otherwise.
  heading?: string;
}

// One tab's members: name (or email), email, role and primary home, with
// "You" on the caller's row. Active rows have an actions menu; deactivated
// rows have a Reactivate button.
export const MemberList = ({
  status,
  members,
  truncated,
  soleAdminId,
  triggerRef,
  onAction,
  heading,
}: MemberListProps) => {
  if (members.length === 0) {
    return (
      <Empty className="min-h-56 border border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>
            {status === "active" ? "No active members" : "No deactivated members"}
          </EmptyTitle>
          <EmptyDescription>
            {status === "active"
              ? "Invite people by email. They show here once they accept."
              : "People you deactivate show here. You can reactivate them anytime."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <section aria-labelledby={heading ? "members-heading" : undefined} className="space-y-2">
      {heading && (
        <h2 id="members-heading" className="text-sm font-medium">
          {heading}
        </h2>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {members.map((member) => (
          <MemberRow
            key={member._id}
            member={member}
            isSoleAdmin={member._id === soleAdminId}
            triggerRef={triggerRef(member._id)}
            onAction={onAction}
          />
        ))}
      </ul>
      {truncated && (
        <p className="text-xs text-muted-foreground">
          Showing the first {members.length}. The most recently added members aren&apos;t
          listed.
        </p>
      )}
    </section>
  );
};

interface MemberRowProps {
  member: Member;
  isSoleAdmin: boolean;
  triggerRef: RefCallback<HTMLButtonElement>;
  onAction: (kind: MemberActionKind, member: Member) => void;
}

const MemberRow = ({ member, isSoleAdmin, triggerRef, onAction }: MemberRowProps) => {
  const name = memberName(member);
  const home = member.primaryHome;
  const homeText =
    home === null ? "No primary home" : home.archived ? `${home.name} (archived)` : home.name;

  return (
    <li className="flex items-center gap-3 py-3 pr-2 pl-4">
      <div className="min-w-0 flex-1 sm:grid sm:grid-cols-4 sm:items-center sm:gap-4">
        <div className="min-w-0 sm:col-span-2">
          <p className="flex min-w-0 items-center gap-2 text-sm">
            <span title={name} className="truncate font-medium">
              {name}
            </span>
            {member.isSelf && <Badge variant="secondary">You</Badge>}
          </p>
          {member.name !== null && member.email !== null && (
            <p title={member.email} className="truncate text-xs text-muted-foreground">
              {member.email}
            </p>
          )}
        </div>
        {/* One line on phones; the role and home columns from sm up. */}
        <p className="mt-0.5 flex min-w-0 gap-1.5 text-xs sm:contents sm:text-sm">
          <span className="shrink-0">
            {ROLE_LABELS[member.role]}
            {member.credentials !== null && <span className="text-muted-foreground"> · {member.credentials}</span>}
          </span>
          <span aria-hidden="true" className="text-muted-foreground sm:hidden">
            ·
          </span>
          <span
            title={homeText}
            className={home === null || home.archived ? "truncate text-muted-foreground" : "truncate"}
          >
            {homeText}
          </span>
        </p>
      </div>
      {member.status === "active" ? (
        <MemberActions
          member={member}
          name={name}
          isSoleAdmin={isSoleAdmin}
          triggerRef={triggerRef}
          onAction={onAction}
        />
      ) : (
        <Button
          ref={triggerRef}
          variant="outline"
          size="lg"
          className="h-11 shrink-0 md:h-8"
          onClick={() => onAction("reactivate", member)}
        >
          Reactivate
          <span className="sr-only"> {name}</span>
        </Button>
      )}
    </li>
  );
};

const MemberActions = ({
  member,
  name,
  isSoleAdmin,
  triggerRef,
  onAction,
}: MemberRowProps & { name: string }) => {
  // When an item opens a dialog, the menu must not pull focus back to its
  // trigger; the dialog puts focus inside itself. Escape still returns it.
  const openedDialog = useRef(false);
  const openDialog = (kind: MemberActionKind) => () => {
    openedDialog.current = true;
    onAction(kind, member);
  };
  const menuFinalFocus = () => {
    const returnToTrigger = !openedDialog.current;
    openedDialog.current = false;
    return returnToTrigger;
  };

  const demoting = member.role === "admin";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={triggerRef}
        render={<Button variant="ghost" size="icon" className="size-11 shrink-0 md:size-8" />}
      >
        <EllipsisIcon aria-hidden="true" />
        <span className="sr-only">Actions for {name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" finalFocus={menuFinalFocus}>
        <DropdownMenuItem disabled={demoting && isSoleAdmin} onClick={openDialog("role")}>
          <UserCogIcon aria-hidden="true" />
          <ItemLabel hint={demoting && isSoleAdmin ? LAST_ADMIN_HINT : null}>
            {demoting ? "Make staff" : "Make admin"}
          </ItemLabel>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openDialog("home")}>
          <HouseIcon aria-hidden="true" />
          Set primary home
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openDialog("credentials")}>
          <BadgeCheckIcon aria-hidden="true" />
          Set credentials
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openDialog("availability")}>
          <CalendarClockIcon aria-hidden="true" />
          Availability
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={isSoleAdmin}
          onClick={openDialog("deactivate")}
        >
          <UserXIcon aria-hidden="true" />
          <ItemLabel hint={isSoleAdmin ? LAST_ADMIN_HINT : null}>Deactivate</ItemLabel>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// A menu item's label, with the reason underneath when it's disabled (the
// Settings → Homes pattern for "Your only home can't be archived").
const ItemLabel = ({ hint, children }: { hint: string | null; children: ReactNode }) =>
  hint === null ? (
    children
  ) : (
    <span className="flex flex-col">
      {children}
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  );

// Loading rows shaped like the real ones.
export const MemberListSkeleton = ({ label }: { label: string }) => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      {label}
    </span>
    {Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <div key={i} className="flex items-center gap-3 py-3 pr-2 pl-4">
        <div className="flex-1 space-y-1.5 sm:grid sm:grid-cols-4 sm:items-center sm:gap-4 sm:space-y-0">
          <div className="space-y-1.5 sm:col-span-2">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="h-3 w-32 sm:h-4 sm:w-14" />
          <Skeleton className="hidden h-4 w-24 sm:block" />
        </div>
        <Skeleton className="size-11 shrink-0 md:size-8" />
      </div>
    ))}
  </div>
);
