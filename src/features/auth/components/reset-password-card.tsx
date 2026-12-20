import { useEffect, useRef, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { meetsPasswordRequirements } from "../../../../convex/passwordRequirements";
import { AUTH_CODE_LENGTH, AUTH_CODE_TTL_MINUTES } from "../../../../convex/authCodes";
import { useAuthFlows } from "../api/use-auth-flows";
import { CODE_REJECTED_MESSAGE, getAuthError } from "../lib/auth-error";
import type { AuthStepProps } from "../types";
import { AuthCard } from "./auth-card";
import { AuthField } from "./auth-field";
import { AuthLinkButton } from "./auth-link-button";
import { CodeField } from "./code-field";
import { PasswordChecklist } from "./password-checklist";
import { ResendCodeButton } from "./resend-code-button";

// Forgot password, in two steps on one card: ask for the email, then take
// the code and the new password. A successful reset signs the person in.
export const ResetPasswordCard = (props: AuthStepProps) => {
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Kept so "Use a different email" comes back with it filled in.
  const [draftEmail, setDraftEmail] = useState(props.email);

  if (sentTo === null) {
    return (
      <RequestCodeStep
        {...props}
        email={draftEmail}
        onSent={(email) => {
          setDraftEmail(email);
          setSentTo(email);
        }}
      />
    );
  }
  return (
    <SetPasswordStep
      {...props}
      email={sentTo}
      onChangeEmail={() => setSentTo(null)}
    />
  );
};

interface RequestCodeStepProps extends AuthStepProps {
  onSent: (email: string) => void;
}

const RequestCodeStep = ({
  email: initialEmail,
  onViewChange,
  onSent,
}: RequestCodeStepProps) => {
  const flows = useAuthFlows();

  const [email, setEmail] = useState(initialEmail);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setEmailError(null);
    setFormError(null);
    setPending(true);
    const trimmed = email.trim();

    flows
      .requestPasswordReset(trimmed)
      .then(() => onSent(trimmed))
      .catch((err: unknown) => {
        const error = getAuthError(err, "resetRequest");
        if (error.field === "email") setEmailError(error.message);
        else setFormError(error.message);
        setPending(false);
      });
  };

  return (
    <AuthCard
      title="Reset your password"
      description="Enter the email you sign in with. We'll send you a code to set a new password."
    >
      {formError && <FormAlert>{formError}</FormAlert>}
      <form className="space-y-4" onSubmit={onSubmit}>
        <AuthField
          id="reset-email"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError(null);
          }}
          error={emailError}
          disabled={pending}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
        />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Sending code…" : "Send code"}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">
        Remembered it?{" "}
        <AuthLinkButton
          disabled={pending}
          onClick={() => onViewChange({ step: "signIn" }, email.trim())}
        >
          Back to sign in
        </AuthLinkButton>
      </p>
    </AuthCard>
  );
};

const DESCRIPTION_ID = "reset-description";

interface SetPasswordStepProps extends AuthStepProps {
  onChangeEmail: () => void;
}

const SetPasswordStep = ({ email, onSignedIn, onChangeEmail }: SetPasswordStepProps) => {
  const flows = useAuthFlows();
  const codeRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [pending, setPending] = useState(false);

  const passwordsMatch = password === confirmPassword;
  const showMismatch = !!confirmPassword && !passwordsMatch;

  // Back on the code after it's rejected, once the field is enabled again.
  useEffect(() => {
    if (codeError === null) return;
    codeRef.current?.focus();
    codeRef.current?.select();
  }, [codeError]);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCodeError(null);
    setFormError(null);

    if (code.length !== AUTH_CODE_LENGTH) {
      setCodeError(`Enter the ${AUTH_CODE_LENGTH}-digit code from the email.`);
      return;
    }
    if (!meetsPasswordRequirements(password)) {
      setFormError("Your new password doesn't meet the requirements below.");
      return;
    }
    if (!passwordsMatch) {
      setFormError("Passwords don't match.");
      return;
    }

    setPending(true);
    flows
      .resetPassword(email, code, password)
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
        // A rejected request is the code; app errors (rate limits, password
        // rules) and network failures are about the whole form.
        if (error.kind === "rejected") setCodeError(error.message);
        else setFormError(error.message);
        setPending(false);
      });
  };

  const onResend = () => {
    setFormError(null);
    setAnnouncement("");
    return flows
      .requestPasswordReset(email)
      .then(() => {
        setCode("");
        setCodeError(null);
        setAnnouncement(`If an account exists for ${email}, we sent a new code.`);
        codeRef.current?.focus();
        return true;
      })
      .catch((err: unknown) => {
        setFormError(getAuthError(err, "resetRequest").message);
        return false;
      });
  };

  return (
    <AuthCard
      title="Set a new password"
      descriptionId={DESCRIPTION_ID}
      description={
        <>
          If an account exists for{" "}
          <span className="font-medium break-all text-foreground">{email}</span>, we sent
          an {AUTH_CODE_LENGTH}-digit code. It expires in {AUTH_CODE_TTL_MINUTES} minutes.
        </>
      }
    >
      {formError && <FormAlert>{formError}</FormAlert>}
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <CodeField
          ref={codeRef}
          id="reset-code"
          value={code}
          onChange={(value) => {
            setCode(value);
            setCodeError(null);
          }}
          error={codeError}
          disabled={pending}
          describedBy={DESCRIPTION_ID}
          autoFocus
        />
        <AuthField
          id="reset-new-password"
          label="New password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
          autoComplete="new-password"
          hint={<PasswordChecklist password={password} />}
          required
        />
        <AuthField
          id="reset-confirm-password"
          label="Confirm new password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={showMismatch ? "Passwords don't match." : null}
          disabled={pending}
          autoComplete="new-password"
          required
        />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Saving…" : "Set password and sign in"}
        </Button>
      </form>
      <ResendCodeButton onResend={onResend} disabled={pending} />
      <p className="text-xs text-muted-foreground">
        Wrong email?{" "}
        <AuthLinkButton disabled={pending} onClick={onChangeEmail}>
          Use a different email
        </AuthLinkButton>
      </p>
    </AuthCard>
  );
};
