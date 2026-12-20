import { getErrorCode, getErrorMessage } from "@/lib/errors";

// Resend and revoke on an invite someone else just accepted or revoked come
// back as CONFLICT (no longer a pending invite) or NOT_FOUND. The list is
// live, so the row is already gone; say why.
const GONE_MESSAGE = "This invite was already accepted or revoked.";

export function inviteActionError(err: unknown, fallback: string): string {
  const code = getErrorCode(err);
  if (code === "CONFLICT" || code === "NOT_FOUND") return GONE_MESSAGE;
  return getErrorMessage(err, fallback);
}
