import { TriangleAlertIcon } from "lucide-react";

import { mismatchesMaskedEmail } from "../lib/invite-email-hint";

interface InviteEmailHintProps {
  // The address the invite was sent to, masked (inviteLinks.preview).
  maskedEmail: string;
  email: string;
  // Warn only once the person has left the field, not mid-typing.
  checkMatch: boolean;
}

// Under the sign-up email when the person came from an invite link: the
// masked address the invite was sent to, and a soft warning when the typed
// email can't be it. Never blocks sign-up; a wrong address lands on the
// invite page's "Switch account" screen, which is recoverable.
export const InviteEmailHint = ({ maskedEmail, email, checkMatch }: InviteEmailHintProps) => {
  const mismatch = checkMatch && mismatchesMaskedEmail(email, maskedEmail);

  return (
    <div className="space-y-1 text-xs">
      <p className="text-muted-foreground">
        Use the address this invite was sent to: {maskedEmail}
      </p>
      <div aria-live="polite">
        {mismatch && (
          <p className="flex items-start gap-1.5 text-warning">
            <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            This doesn&apos;t look like that address. You can still create the account,
            but the invite only works with {maskedEmail}.
          </p>
        )}
      </div>
    </div>
  );
};
