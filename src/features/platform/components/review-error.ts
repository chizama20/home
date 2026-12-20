import { getErrorCode, getErrorMessage } from "@/lib/errors";

// A review action that lost a race (another platform admin acted first, or
// the org admin resubmitted) comes back as CONFLICT. The list is live, so it
// already shows where the org is now.
const CONFLICT_MESSAGE =
  "This organization's status changed while you were looking. The list now shows its current status.";

export function reviewErrorMessage(err: unknown): string {
  if (getErrorCode(err) === "CONFLICT") return CONFLICT_MESSAGE;
  return getErrorMessage(err, "Could not save the review. Try again.");
}
