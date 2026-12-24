"use client";

import { useRef, useState, type RefCallback } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, UserPlusIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MemberAvailabilityDialog } from "@/features/availability/components/member-availability-dialog";
import type { Home } from "@/features/homes/api/use-homes";
import { useInvites, type PendingInvite } from "@/features/invites/api/use-invites";
import { useResendInvite } from "@/features/invites/api/use-resend-invite";
import { InviteDialog } from "@/features/invites/components/invite-dialog";
import { PendingInvites } from "@/features/invites/components/pending-invites";
import { ROLE_PHRASES } from "@/features/invites/lib/invite-copy";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { orgPath } from "@/features/orgs/sections";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useMembers, type Member, type MemberStatus } from "../api/use-members";
import { useOpenPunch } from "../api/use-open-punch";
import { deactivatedNotice, memberName, pendingInviteFor } from "../lib/member-copy";
import { memberChangeFollowUp, type MemberChange } from "../lib/member-follow-up";
import { ChangeRoleDialog } from "./change-role-dialog";
import { CredentialsDialog } from "./credentials-dialog";
import { DeactivateMemberDialog } from "./deactivate-member-dialog";
import { MemberList, MemberListSkeleton, type MemberActionKind } from "./member-list";
import { PrimaryHomeDialog } from "./primary-home-dialog";
import { ReactivateMemberDialog } from "./reactivate-member-dialog";

type Notice = {
  tone: "success" | "error";
  text: string;
  // The member to offer "Set primary home" for, after a change left them
  // without one.
  promptHomeFor?: Member;
};

type MemberAction = { kind: MemberActionKind; member: Member };

const TAB_LABELS: Record<MemberStatus, string> = {
  active: "Active",
  deactivated: "Deactivated",
};

// "12", or "500+" when the server capped the list.
const countOf = (data: { members: readonly Member[]; truncated: boolean } | undefined) =>
  data === undefined ? null : `${data.members.length}${data.truncated ? "+" : ""}`;

// The confirmation after saving a primary home: what was sent, in words.
const primaryHomeNotice = (member: Member, home: Home | null) => {
  if (member.isSelf) {
    return home === null ? "You have no primary home." : `Your primary home is ${home.name}.`;
  }
  const name = memberName(member);
  return home === null ? `${name} has no primary home.` : `${name}'s primary home is ${home.name}.`;
};

// The Team page (admins): Active and Deactivated tabs with counts. Active
// lists pending invites first (they may need a resend), then members;
// Deactivated lists members who can be reactivated (PLAN.md §11, Dec 20).
// Admin page; the server checks the role on every members and invites
// function.
//
// The member dialogs live here, not in the rows: a deactivated or
// reactivated member leaves their tab before the mutation resolves, and a
// dialog inside that row would unmount with focus still in it. The target is
// kept after close so the dialog's text doesn't change while it animates out.
export const TeamScreen = () => {
  const router = useRouter();
  const { slug } = useCurrentOrg();
  const { data: active } = useMembers("active");
  const { data: deactivated } = useMembers("deactivated");
  const { data: invites } = useInvites();
  const { resendInvite } = useResendInvite();

  const [tab, setTab] = useState<MemberStatus>("active");
  const [inviting, setInviting] = useState(false);
  const [action, setAction] = useState<MemberAction | null>(null);
  const [actionOpen, setActionOpen] = useState(false);
  // The last change in words, above the tabs so it stays in view on both.
  const [notice, setNotice] = useState<Notice | null>(null);

  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  const promptButtonRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Record<MemberStatus, HTMLButtonElement | null>>({
    active: null,
    deactivated: null,
  });
  const triggerRefs = useRef(new Map<Id<"members">, HTMLButtonElement>());

  const registerTrigger =
    (memberId: Id<"members">): RefCallback<HTMLButtonElement> =>
    (el) => {
      if (el === null) return;
      triggerRefs.current.set(memberId, el);
      return () => {
        triggerRefs.current.delete(memberId);
      };
    };

  // Known only when the whole active list is here.
  const activeAdmins = active?.members.filter((member) => member.role === "admin");
  const soleAdminId =
    active && !active.truncated && activeAdmins?.length === 1 ? activeAdmins[0]._id : null;

  const openAction = (kind: MemberActionKind, member: Member) => {
    setNotice(null);
    setAction({ kind, member });
    setActionOpen(true);
  };

  // After a dialog closes: the "Set primary home" prompt it just raised,
  // else the row's trigger if the row is still on this tab, else the tab.
  const actionFinalFocus = () => {
    if (promptButtonRef.current) return promptButtonRef.current;
    const trigger = action && triggerRefs.current.get(action.member._id);
    if (trigger?.isConnected) return trigger;
    return tabRefs.current[tab] ?? true;
  };

  // `member` is the row as it was before the change. A change to the
  // caller's own access navigates away (see memberChangeFollowUp).
  const onMemberChanged = (member: Member, change: MemberChange, text: string) => {
    const followUp = memberChangeFollowUp(member, change);
    if (followUp === "leaveOrg") {
      router.replace("/");
      return;
    }
    if (followUp === "staffDash") {
      router.replace(orgPath(slug));
      return;
    }
    setNotice(
      followUp === "promptPrimaryHome"
        ? { tone: "success", text: `${text} They have no primary home.`, promptHomeFor: member }
        : { tone: "success", text },
    );
  };

  // The prompt's member as listed now (role or status may have changed).
  const onPromptHome = (member: Member) =>
    openAction(
      "home",
      active?.members.find((listed) => listed._id === member._id) ?? member,
    );

  // From the invite dialog ("already invited"): failures show in the form.
  const onDialogResend = async (invite: PendingInvite) => {
    await resendInvite(invite._id);
    setNotice({ tone: "success", text: `Invite resent to ${invite.email}.` });
  };

  const tabTrigger = (status: MemberStatus) => {
    const count = countOf(status === "active" ? active : deactivated);
    return (
      <TabsTrigger
        ref={(el: HTMLButtonElement | null) => {
          tabRefs.current[status] = el;
        }}
        value={status}
        className="px-3"
      >
        {TAB_LABELS[status]}
        {count !== null && (
          <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
        )}
      </TabsTrigger>
    );
  };

  const target = action?.member;
  const openPunch = useOpenPunch(target && action?.kind === "deactivate" ? target._id : null);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            Invite people by email. They join when they accept.
          </p>
          <div role="status">
            {notice?.tone === "success" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="flex items-center gap-1.5 text-sm break-words">
                  <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                  {notice.text}
                </p>
                {notice.promptHomeFor && (
                  <Button
                    ref={promptButtonRef}
                    variant="outline"
                    size="lg"
                    className="h-11 md:h-8"
                    onClick={() => notice.promptHomeFor && onPromptHome(notice.promptHomeFor)}
                  >
                    Set primary home
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <Button
          ref={inviteButtonRef}
          size="lg"
          className="h-11 shrink-0 md:h-8"
          onClick={() => {
            setNotice(null);
            setInviting(true);
          }}
        >
          <UserPlusIcon aria-hidden="true" />
          Invite
        </Button>
      </div>

      {notice?.tone === "error" && <FormAlert>{notice.text}</FormAlert>}

      <Tabs value={tab} onValueChange={(value: MemberStatus) => setTab(value)}>
        <TabsList>
          {tabTrigger("active")}
          {tabTrigger("deactivated")}
        </TabsList>

        <TabsContent value="active" className="space-y-6 pt-2">
          {active === undefined || invites === undefined ? (
            <MemberListSkeleton label="Loading team" />
          ) : (
            <>
              <PendingInvites
                data={invites}
                onNotice={setNotice}
                fallbackFocusRef={inviteButtonRef}
              />
              <MemberList
                status="active"
                heading="Members"
                members={active.members}
                truncated={active.truncated}
                soleAdminId={soleAdminId}
                triggerRef={registerTrigger}
                onAction={openAction}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="deactivated" className="pt-2">
          {/* Waits for invites too: Reactivate warns about a pending invite. */}
          {deactivated === undefined || invites === undefined ? (
            <MemberListSkeleton label="Loading deactivated members" />
          ) : (
            <MemberList
              status="deactivated"
              members={deactivated.members}
              truncated={deactivated.truncated}
              soleAdminId={null}
              triggerRef={registerTrigger}
              onAction={openAction}
            />
          )}
        </TabsContent>
      </Tabs>

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        pendingInvites={invites?.invites}
        onResend={onDialogResend}
        onSent={(email) => setNotice({ tone: "success", text: `Invite sent to ${email}.` })}
        finalFocus={inviteButtonRef}
      />

      {target && action.kind === "role" && (
        <ChangeRoleDialog
          member={target}
          open={actionOpen}
          onOpenChange={setActionOpen}
          onChanged={(role) =>
            onMemberChanged(
              target,
              { kind: "setRole", role },
              role === "admin"
                ? `${memberName(target)} is now an admin.`
                : `${memberName(target)} is now staff.`,
            )
          }
          finalFocus={actionFinalFocus}
        />
      )}
      {target && action.kind === "home" && (
        <PrimaryHomeDialog
          member={target}
          open={actionOpen}
          onOpenChange={setActionOpen}
          onSaved={(home) =>
            setNotice({
              tone: "success",
              text: primaryHomeNotice(target, home),
            })
          }
          finalFocus={actionFinalFocus}
        />
      )}
      {target && action.kind === "credentials" && (
        <CredentialsDialog
          member={target}
          open={actionOpen}
          onOpenChange={setActionOpen}
          onSaved={(title) =>
            setNotice({
              tone: "success",
              text: target.isSelf ? `You now sign as ${title}.` : `${memberName(target)} now signs as ${title}.`,
            })
          }
          finalFocus={actionFinalFocus}
        />
      )}
      {target && action.kind === "availability" && (
        <MemberAvailabilityDialog
          key={target._id}
          memberId={target._id}
          name={memberName(target)}
          isSelf={target.isSelf}
          open={actionOpen}
          onOpenChange={setActionOpen}
          onSaved={(text) => setNotice({ tone: "success", text })}
          finalFocus={actionFinalFocus}
        />
      )}
      {target && action.kind === "deactivate" && (
        <DeactivateMemberDialog
          member={target}
          open={actionOpen}
          onOpenChange={setActionOpen}
          openPunch={openPunch ?? null}
          onDeactivated={(opened) =>
            onMemberChanged(target, { kind: "deactivate" }, deactivatedNotice(target, opened))
          }
          finalFocus={actionFinalFocus}
        />
      )}
      {target && action.kind === "reactivate" && (
        <ReactivateMemberDialog
          member={target}
          pendingInvite={pendingInviteFor(target, invites?.invites)}
          invitesTruncated={invites?.truncated ?? false}
          open={actionOpen}
          onOpenChange={setActionOpen}
          onReactivated={() =>
            onMemberChanged(
              target,
              { kind: "reactivate" },
              `${memberName(target)} reactivated as ${ROLE_PHRASES[target.role]}.`,
            )
          }
          finalFocus={actionFinalFocus}
        />
      )}
    </div>
  );
};
