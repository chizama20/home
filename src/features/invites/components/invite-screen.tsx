"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";

import { FormAlert } from "@/components/form-alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useCurrentUser } from "@/features/auth/api/use-current-user";
import { AuthCard } from "@/features/auth/components/auth-card";
import { AuthFrame } from "@/features/auth/components/auth-frame";
import { AuthLinkButton } from "@/features/auth/components/auth-link-button";
import { orgPath } from "@/features/orgs/sections";
import { getErrorCode, getErrorMessage } from "@/lib/errors";
import { signInUrl } from "@/lib/safe-redirect";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { INVITE_TTL_DAYS } from "../../../../convex/lib/inviteRules";
import { useAcceptInvite } from "../api/use-accept-invite";
import { useInvitePreview, type InvitePreview } from "../api/use-invite-preview";
import { ROLE_PHRASES } from "../lib/invite-copy";
import { invitePath } from "../lib/invite-path";
import { pickInviteView, type AcceptOutcome, type InviteView } from "../lib/pick-invite-view";

// How often expiry is re-checked while the page stays open.
const CLOCK_TICK_MS = 30_000;

type View = {
  // Changes whenever the screen shows something else; focus follows it.
  key: string;
  title: string;
  description: ReactNode;
  body?: ReactNode;
};

const fullButton = cn(buttonVariants({ size: "lg" }), "h-11 w-full");
const fullOutlineButton = cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 w-full");

const inviterOf = (preview: InvitePreview) => preview.inviterFirstName ?? "An admin";

function acceptErrorMessage(err: unknown, orgName: string): string {
  switch (getErrorCode(err)) {
    case "FORBIDDEN":
      return "This invite is for a different email address. Switch to the account it was sent to.";
    case "ORG_INACTIVE":
      return `${orgName} isn't active right now, so you can't join yet. Try again later.`;
    default:
      return getErrorMessage(err, "Could not accept the invite. Try again.");
  }
}

// /invite/<token>: who invited you to which org, and the one next step for
// whoever is looking: sign up or sign in, switch account, verify, or join.
// The server decides; this only picks the screen. Loads nothing from other
// sites (no avatars), and the page sends no Referer (page.tsx).
export const InviteScreen = ({ token }: { token: string }) => {
  const router = useRouter();
  const flows = useAuthFlows();
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const { data: user } = useCurrentUser();
  const { data: preview } = useInvitePreview(token);
  const { acceptInvite } = useAcceptInvite();
  const now = useNow(CLOCK_TICK_MS);

  // The org being joined, from the click until navigation finishes (cleared
  // on failure). Accepting turns the preview null (the invite is no longer
  // pending) before the mutation even resolves; this wins over that.
  const [acceptingOrg, setAcceptingOrg] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [outcome, setOutcome] = useState<AcceptOutcome | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const shownKeyRef = useRef<string | null>(null);

  const path = invitePath(token);
  const busy = acceptingOrg !== null || signingOut;

  const switchAccount = () => {
    setSigningOut(true);
    flows.signOut(path);
  };

  const onAccept = (orgName: string) => {
    setOutcome(null);
    setAcceptingOrg(orgName);
    acceptInvite(token).then(
      (slug) => {
        setJoined(true);
        router.replace(orgPath(slug));
      },
      (err: unknown) => {
        setAcceptingOrg(null);
        const code = getErrorCode(err);
        if (code === "CONFLICT") setOutcome({ kind: "alreadyMember", orgName });
        else if (code === "EMAIL_UNVERIFIED") setOutcome({ kind: "unverified" });
        // The preview still showed it, so the server's clock says expired;
        // if it was revoked instead, the preview turns null (invalid).
        else if (code === "NOT_FOUND") setOutcome({ kind: "notFound" });
        else setOutcome({ kind: "error", message: acceptErrorMessage(err, orgName) });
      },
    );
  };

  const signedIn = isAuthenticated && user != null;

  // Signed-in viewers go to Dash ("/" routes to their org); signed-out ones
  // can only sign in. Not "Home": that word means one house.
  const leaveLink = (primary: boolean) => (
    <Link
      href={signedIn ? "/" : signInUrl("/")}
      className={primary ? fullButton : fullOutlineButton}
    >
      {signedIn ? "Go to Dash" : "Sign in"}
    </Link>
  );

  function renderView(picked: InviteView): View | null {
    switch (picked.kind) {
      case "loading":
        return null;
      case "joining":
        return {
          key: "joining",
          title: `Joining ${picked.orgName}…`,
          description: "Taking you to your dashboard.",
        };
      case "alreadyMember":
        return {
          key: "alreadyMember",
          title: `You're already in ${picked.orgName}`,
          description: "Your account is already a member, so this invite isn't needed.",
          body: leaveLink(true),
        };
      case "invalid":
        return {
          key: "invalid",
          title: "This invite is no longer valid",
          description: signedIn
            ? "It may have been revoked, already accepted, or replaced by a newer invite. If you already joined, go to Dash. Otherwise, ask the person who invited you to send a new one."
            : "It may have been revoked, already accepted, or replaced by a newer invite. Ask the person who invited you to send a new one.",
          body: leaveLink(false),
        };
      case "expired": {
        const { preview } = picked;
        return {
          key: "expired",
          title: "This invite has expired",
          description: `Invites work for ${INVITE_TTL_DAYS} days. Ask ${
            preview.inviterFirstName ?? `an admin at ${preview.orgName}`
          } to resend it.`,
          body: leaveLink(false),
        };
      }
      case "signedOut": {
        const { preview } = picked;
        return {
          key: "signedOut",
          title: `Join ${preview.orgName}`,
          description: `${inviterOf(preview)} invited you to join as ${ROLE_PHRASES[preview.role]}.`,
          body: (
            <>
              <p className="rounded-md bg-muted px-3 py-2 text-sm break-words">
                Use the address this invite was sent to:{" "}
                <span className="font-medium">{preview.maskedEmail}</span>
              </p>
              <div className="space-y-3">
                <Link href={signInUrl(path, { signUp: true })} className={fullButton}>
                  Create account
                </Link>
                <Link href={signInUrl(path)} className={fullOutlineButton}>
                  Sign in
                </Link>
              </div>
            </>
          ),
        };
      }
      case "otherAccount":
        return {
          key: "otherAccount",
          title: "This invite is for a different email",
          description: (
            <>
              You&apos;re signed in as{" "}
              <span className="font-medium break-all text-foreground">
                {picked.viewer.email ?? "another account"}
              </span>
              . This invite was sent to{" "}
              <span className="font-medium text-foreground">{picked.preview.maskedEmail}</span>.
            </>
          ),
          body: (
            <div className="space-y-3">
              <Button size="lg" className="h-11 w-full" disabled={busy} onClick={switchAccount}>
                {signingOut ? "Signing out…" : "Switch account"}
              </Button>
              {leaveLink(false)}
            </div>
          ),
        };
      case "unverified":
        return {
          key: "unverified",
          title: "Verify your email to join",
          description: (
            <>
              Confirm that{" "}
              <span className="font-medium break-all text-foreground">{picked.email}</span> is
              yours before joining {picked.preview.orgName}. Sign out, then sign in again and
              we&apos;ll email you a code.
            </>
          ),
          body: (
            <Button size="lg" className="h-11 w-full" disabled={busy} onClick={switchAccount}>
              {signingOut ? "Signing out…" : "Sign out and verify"}
            </Button>
          ),
        };
      case "accept": {
        const { orgName } = picked.preview;
        return {
          key: "accept",
          title: `Join ${orgName}`,
          description: `${inviterOf(picked.preview)} invited you to join as ${
            ROLE_PHRASES[picked.preview.role]
          }.`,
          body: (
            <>
              {picked.error !== null && <FormAlert>{picked.error}</FormAlert>}
              <Button
                size="lg"
                className="h-11 w-full"
                disabled={busy}
                onClick={() => onAccept(orgName)}
              >
                {acceptingOrg !== null ? "Joining…" : "Accept invite"}
              </Button>
              <p className="text-xs break-words text-muted-foreground">
                Signed in as <span className="break-all text-foreground">{picked.email}</span>.{" "}
                <AuthLinkButton disabled={busy} onClick={switchAccount}>
                  Not you? Switch account
                </AuthLinkButton>
              </p>
            </>
          ),
        };
      }
    }
  }

  const picked = pickInviteView({
    preview,
    viewer: isAuthenticated ? user : null,
    authLoading,
    accepting: acceptingOrg,
    joined,
    outcome,
    now,
  });
  const view = renderView(picked);

  // A new screen after the first one (accepting, an expiry, a revoke while
  // open): move focus to its title so keyboard and screen reader users
  // aren't left on a button that's gone. Not on first load.
  const viewKey = view?.key ?? null;
  useEffect(() => {
    if (viewKey === null) return;
    const previous = shownKeyRef.current;
    shownKeyRef.current = viewKey;
    if (previous !== null && previous !== viewKey) titleRef.current?.focus();
  }, [viewKey]);

  return (
    <AuthFrame>
      {view === null ? (
        <InviteSkeleton />
      ) : (
        <AuthCard titleRef={titleRef} title={view.title} description={view.description}>
          {view.body}
        </AuthCard>
      )}
    </AuthFrame>
  );
};

// Shaped like the signed-out screen: title, two lines, the hint, two buttons.
const InviteSkeleton = () => (
  <Card aria-busy="true" className="w-full gap-5 p-6 shadow-sm sm:p-8">
    <span role="status" className="sr-only">
      Loading invite
    </span>
    <div className="space-y-2">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
    </div>
    <Skeleton className="h-9 w-full" />
    <div className="space-y-3">
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  </Card>
);
