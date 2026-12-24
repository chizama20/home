import { useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useAuthFlows } from "../api/use-auth-flows";
import { getAuthError } from "../lib/auth-error";
import type { AuthStepProps } from "../types";
import { AuthCard } from "./auth-card";
import { AuthField } from "./auth-field";
import { AuthLinkButton } from "./auth-link-button";
import { GoogleButton } from "./google-button";

export const SignInCard = ({
  email: initialEmail,
  autoFocus,
  destination,
  onSignedIn,
  onViewChange,
}: AuthStepProps) => {
  const flows = useAuthFlows();

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const clearErrors = () => {
    setEmailError(null);
    setFormError(null);
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearErrors();
    setPending(true);
    const trimmed = email.trim();

    flows
      .signIn(trimmed, password)
      .then((signedIn) => {
        // Stay disabled while navigating away.
        if (signedIn) onSignedIn();
        else onViewChange({ step: "verify", email: trimmed, from: "signIn" }, trimmed);
      })
      .catch((err: unknown) => {
        const error = getAuthError(err, "signIn");
        if (error.field === "email") setEmailError(error.message);
        else setFormError(error.message);
        setPending(false);
      });
  };

  const onGoogle = () => {
    clearErrors();
    setPending(true);
    flows.google(destination()).catch((err: unknown) => {
      setFormError(getAuthError(err, "google").message);
      setPending(false);
    });
  };

  return (
    <AuthCard title="Sign in" description="Use your email and password, or your Google account.">
      {formError && <FormAlert>{formError}</FormAlert>}
      <form className="space-y-4" onSubmit={onSubmit}>
        <AuthField
          id="sign-in-email"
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
          autoFocus={autoFocus}
          required
        />
        <AuthField
          id="sign-in-password"
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
          autoComplete="current-password"
          required
          labelAction={
            <AuthLinkButton
              className="text-xs"
              disabled={pending}
              onClick={() => onViewChange({ step: "reset" }, email.trim())}
            >
              Forgot password?
            </AuthLinkButton>
          }
        />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <Separator />
      <GoogleButton onClick={onGoogle} disabled={pending} />
      <p className="text-xs text-muted-foreground">
        Don&apos;t have an account?{" "}
        <AuthLinkButton
          disabled={pending}
          onClick={() => onViewChange({ step: "signUp" }, email.trim())}
        >
          Sign up
        </AuthLinkButton>
      </p>
    </AuthCard>
  );
};
