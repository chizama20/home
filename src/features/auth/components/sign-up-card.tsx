import { useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useInvitePreview } from "@/features/invites/api/use-invite-preview";
import { meetsPasswordRequirements } from "../../../../convex/passwordRequirements";
import { useAuthFlows } from "../api/use-auth-flows";
import { getAuthError } from "../lib/auth-error";
import type { AuthStepProps } from "../types";
import { AuthCard } from "./auth-card";
import { AuthField } from "./auth-field";
import { AuthLinkButton } from "./auth-link-button";
import { GoogleButton } from "./google-button";
import { InviteEmailHint } from "./invite-email-hint";
import { PasswordChecklist } from "./password-checklist";

type FormError = { message: string; maybeExistingAccount: boolean };

interface SignUpCardProps extends AuthStepProps {
  // Set when sign-up will continue to an invite (?redirectTo=/invite/...).
  inviteToken: string | null;
}

export const SignUpCard = ({
  email: initialEmail,
  autoFocus,
  destination,
  onSignedIn,
  onViewChange,
  inviteToken,
}: SignUpCardProps) => {
  const flows = useAuthFlows();
  // Live invites only; an unknown or dead link gets no hint (and the email
  // field isn't described by an empty one).
  const { data: invitePreview } = useInvitePreview(inviteToken);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [formError, setFormError] = useState<FormError | null>(null);
  const [pending, setPending] = useState(false);

  const passwordsMatch = password === confirmPassword;
  const showMismatch = !!confirmPassword && !passwordsMatch;

  const clearErrors = () => {
    setEmailError(null);
    setFormError(null);
  };

  const showFormError = (message: string) =>
    setFormError({ message, maybeExistingAccount: false });

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearErrors();

    if (!firstName.trim() || !lastName.trim()) {
      showFormError("Enter your first and last name.");
      return;
    }
    if (!meetsPasswordRequirements(password)) {
      showFormError("Your password doesn't meet the requirements below.");
      return;
    }
    if (!passwordsMatch) {
      showFormError("Passwords don't match.");
      return;
    }

    setPending(true);
    const trimmed = email.trim();
    flows
      .signUp({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: trimmed,
        password,
      })
      .then((signedIn) => {
        if (signedIn) onSignedIn();
        else onViewChange({ step: "verify", email: trimmed, from: "signUp" }, trimmed);
      })
      .catch((err: unknown) => {
        const error = getAuthError(err, "signUp");
        if (error.field === "email") setEmailError(error.message);
        else setFormError(error);
        setPending(false);
      });
  };

  const onGoogle = () => {
    clearErrors();
    setPending(true);
    flows.google(destination()).catch((err: unknown) => {
      showFormError(getAuthError(err, "google").message);
      setPending(false);
    });
  };

  return (
    <AuthCard
      title="Create your account"
      description="We'll email you a code to confirm it's you."
    >
      {formError && (
        <FormAlert
          action={
            formError.maybeExistingAccount ? (
              <AuthLinkButton
                className="text-sm"
                onClick={() => onViewChange({ step: "reset" }, email.trim())}
              >
                Forgot password?
              </AuthLinkButton>
            ) : undefined
          }
        >
          {formError.message}
        </FormAlert>
      )}
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid grid-cols-2 gap-3">
          <AuthField
            id="sign-up-first-name"
            label="First name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            disabled={pending}
            autoComplete="given-name"
            maxLength={50}
            autoFocus={autoFocus}
            required
          />
          <AuthField
            id="sign-up-last-name"
            label="Last name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            disabled={pending}
            autoComplete="family-name"
            maxLength={50}
            required
          />
        </div>
        <AuthField
          id="sign-up-email"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError(null);
          }}
          onBlur={() => setEmailBlurred(true)}
          error={emailError}
          hint={
            invitePreview && (
              <InviteEmailHint
                maskedEmail={invitePreview.maskedEmail}
                email={email}
                checkMatch={emailBlurred}
              />
            )
          }
          disabled={pending}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <AuthField
          id="sign-up-password"
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
          autoComplete="new-password"
          hint={<PasswordChecklist password={password} />}
          required
        />
        <AuthField
          id="sign-up-confirm-password"
          label="Confirm password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={showMismatch ? "Passwords don't match." : null}
          disabled={pending}
          autoComplete="new-password"
          required
        />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <Separator />
      <GoogleButton onClick={onGoogle} disabled={pending} />
      <p className="text-xs text-muted-foreground">
        Already have an account?{" "}
        <AuthLinkButton
          disabled={pending}
          onClick={() => onViewChange({ step: "signIn" }, email.trim())}
        >
          Sign in
        </AuthLinkButton>
      </p>
    </AuthCard>
  );
};
