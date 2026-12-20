// Invite rules shared by convex/invites.ts (server) and the invite form
// (client). Keep this module free of server imports so it can be bundled
// into the Next.js app.

// Invites expire this long after they're sent (PLAN.md §11, Dec 20).
export const INVITE_TTL_DAYS = 7;
export const INVITE_TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;

export const INVITE_FIRST_NAME_MAX = 50;

// An invite link token: 32 bytes base64url-encoded, without padding
// (convex/lib/inviteToken.ts mints them). Anything else can't be a token.
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Error message for an invalid invitee first name, or null when valid.
// Expects the name already trimmed and non-empty. Control characters are
// refused because the name is printed into the plain-text email.
export function validateInviteFirstName(firstName: string): string | null {
  if (firstName.length > INVITE_FIRST_NAME_MAX) {
    return `First name must be ${INVITE_FIRST_NAME_MAX} characters or fewer`;
  }
  if (/[\u0000-\u001f\u007f]/.test(firstName)) {
    return "First name can't contain line breaks or control characters";
  }
  return null;
}
