import type { InvitePreview } from "../api/use-invite-preview";

// The signed-in user, as far as the invite page cares.
export type InviteViewer = { email: string | null; emailVerified: boolean };

// What accepting led to, when it didn't navigate away. "notFound" is the
// server refusing a link the preview still shows: by the server's clock it
// has expired (any other reason also turns the preview null).
export type AcceptOutcome =
  | { kind: "alreadyMember"; orgName: string }
  | { kind: "unverified" }
  | { kind: "notFound" }
  | { kind: "error"; message: string };

export type InviteView =
  | { kind: "joining"; orgName: string }
  | { kind: "alreadyMember"; orgName: string }
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "expired"; preview: InvitePreview }
  | { kind: "signedOut"; preview: InvitePreview }
  | { kind: "otherAccount"; preview: InvitePreview; viewer: InviteViewer }
  | { kind: "unverified"; preview: InvitePreview; email: string }
  | { kind: "accept"; preview: InvitePreview; email: string; error: string | null };

export interface InviteViewInput {
  // undefined while loading; null when the link isn't live.
  preview: InvitePreview | null | undefined;
  // undefined while loading; null when signed out.
  viewer: InviteViewer | null | undefined;
  authLoading: boolean;
  // The org being joined, from the click until navigation (null otherwise).
  accepting: string | null;
  joined: boolean;
  outcome: AcceptOutcome | null;
  now: number;
}

// Which screen /invite/<token> shows. Order matters: joining beats the
// preview turning null (accepting makes the invite non-pending before the
// mutation resolves); expiry beats signing in (no point creating an account
// for a dead link); the wrong account beats verifying (verifying it won't
// help).
export function pickInviteView({
  preview,
  viewer,
  authLoading,
  accepting,
  joined,
  outcome,
  now,
}: InviteViewInput): InviteView {
  if (accepting !== null && (joined || preview === null)) {
    return { kind: "joining", orgName: accepting };
  }
  if (outcome?.kind === "alreadyMember") {
    return { kind: "alreadyMember", orgName: outcome.orgName };
  }
  if (preview === undefined || authLoading || viewer === undefined) {
    return { kind: "loading" };
  }
  if (preview === null) return { kind: "invalid" };
  if (preview.expiresAt <= now || outcome?.kind === "notFound") {
    return { kind: "expired", preview };
  }
  if (viewer === null) return { kind: "signedOut", preview };
  if (preview.email === null) return { kind: "otherAccount", preview, viewer };
  if (!viewer.emailVerified || outcome?.kind === "unverified") {
    return { kind: "unverified", preview, email: preview.email };
  }
  return {
    kind: "accept",
    preview,
    email: preview.email,
    error: outcome?.kind === "error" ? outcome.message : null,
  };
}
