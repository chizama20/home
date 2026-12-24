import { useEffect, useRef, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { AUTH_CODE_LENGTH, AUTH_CODE_TTL_MINUTES } from "../../../../convex/authCodes";
import { useAuthFlows } from "../api/use-auth-flows";
import { CODE_REJECTED_MESSAGE, getAuthError } from "../lib/auth-error";
import type { AuthStepProps } from "../types";
import { AuthCard } from "./auth-card";
import { AuthLinkButton } from "./auth-link-button";
import { CodeField } from "./code-field";
import { ResendCodeButton } from "./resend-code-button";

const DESCRIPTION_ID = "verify-email-description";

interface VerifyEmailCardProps extends AuthStepProps {
  from: "signIn" | "signUp";
}

// The code step after sign-up, or after signing in to an account that isn't
// verified yet. The code stays in component state, never in the URL (the
// proxy consumes ?code=).
export const VerifyEmailCard = ({
  email,
  from,
  onSignedIn,
  onViewChange,
}: VerifyEmailCardProps) => {
  const flows = useAuthFlows();
  const codeRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [pending, setPending] = useState(false);

  // Back on the field after a rejected code, once it's enabled again, with
  // the digits selected so the next code replaces them.
  useEffect(() => {
    if (codeError === null) return;
    codeRef.current?.focus();
    codeRef.current?.select();
  }, [codeError]);

  const submit = (value: string) => {
    setCodeError(null);
    setFormError(null);
    if (value.length !== AUTH_CODE_LENGTH) {
      setCodeError(`Enter the ${AUTH_CODE_LENGTH}-digit code from the email.`);
      return;
    }
    setPending(true);
    flows
      .verifyEmail(email, value)
      .then((signedIn) => {
        if (signedIn) {
          onSignedIn();
          return;
        }
        setCodeError(CODE_REJECTED_MESSAGE);
        setPending(false);
      })
      .catch((err: unknown) => {
        const error = getAuthError(err, "code");
        // Only a rejected request is about the code; rate limits and network
        // failures aren't, so they don't select the digits for retyping.
        if (error.kind === "rejected") setCodeError(error.message);
        else setFormError(error.message);
        setPending(false);
      });
  };

  const onCodeChange = (value: string) => {
    setCode(value);
    setCodeError(null);
    // A full code (typed, pasted or autofilled) submits itself.
    if (value.length === AUTH_CODE_LENGTH && value !== code && !pending) submit(value);
  };

  const onResend = () => {
    setFormError(null);
    setAnnouncement("");
    return flows
      .resendVerification(email)
      .then(() => {
        setCode("");
        setCodeError(null);
        setAnnouncement(`New code sent to ${email}.`);
        codeRef.current?.focus();
        return true;
      })
      .catch((err: unknown) => {
        setFormError(getAuthError(err, "code").message);
        return false;
      });
  };

  return (
    <AuthCard
      title="Check your email"
      descriptionId={DESCRIPTION_ID}
      description={
        <>
          {from === "signIn" && "Verify your email to finish signing in. "}
          We sent an {AUTH_CODE_LENGTH}-digit code to{" "}
          <span className="font-medium break-all text-foreground">{email}</span>. It
          expires in {AUTH_CODE_TTL_MINUTES} minutes.
        </>
      }
    >
      {formError && <FormAlert>{formError}</FormAlert>}
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
        noValidate
      >
        <CodeField
          ref={codeRef}
          id="verify-email-code"
          value={code}
          onChange={onCodeChange}
          error={codeError}
          disabled={pending}
          describedBy={DESCRIPTION_ID}
          autoFocus
        />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Verifying…" : "Verify email"}
        </Button>
      </form>
      <ResendCodeButton onResend={onResend} disabled={pending} />
      <p className="text-xs text-muted-foreground">
        Wrong email?{" "}
        <AuthLinkButton
          disabled={pending}
          onClick={() => onViewChange({ step: from }, email)}
        >
          Use a different email
        </AuthLinkButton>
      </p>
    </AuthCard>
  );
};
