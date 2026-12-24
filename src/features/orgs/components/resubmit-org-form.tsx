"use client";

import { useEffect, useRef, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ORG_NAME_MAX, validateOrgName } from "../../../../convex/lib/slug";
import { useResubmitOrg } from "../api/use-resubmit-org";

type ServerError = { field: "name" | "form"; message: string };

// orgs.resubmit tags name errors with field "name"; anything else (e.g. the
// org is no longer rejected) belongs to the whole form.
function toServerError(err: unknown): ServerError {
  const message = getErrorMessage(err, "Could not resubmit. Try again.");
  return getErrorField(err) === "name" ? { field: "name", message } : { field: "form", message };
}

interface ResubmitOrgFormProps {
  orgId: Id<"orgs">;
  currentName: string;
  onResubmitted: () => void;
}

// Sends a rejected org back for review, renamed if the admin changed the
// name. On success the org turns pending and the screen around this form
// updates by itself; on failure the input is kept.
export const ResubmitOrgForm = ({ orgId, currentName, onResubmitted }: ResubmitOrgFormProps) => {
  const { resubmitOrg, isPending } = useResubmitOrg();
  const [name, setName] = useState(currentName);
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<ServerError | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const trimmed = name.trim();
  const nameError = validateOrgName(trimmed);
  const nameMessage =
    (touched || submitted ? nameError : null) ??
    (serverError?.field === "name" ? serverError.message : null);
  const formMessage = serverError?.field === "form" ? serverError.message : null;

  // Focus after the input re-enables, not inside the rejected promise.
  useEffect(() => {
    if (serverError?.field === "name") nameRef.current?.focus();
  }, [serverError]);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (nameError !== null) {
      nameRef.current?.focus();
      return;
    }
    // Only send a name when it changed, so the audit row shows a rename only
    // when there was one.
    resubmitOrg({ orgId, ...(trimmed === currentName ? {} : { name: trimmed }) })
      .then(onResubmitted)
      .catch((err: unknown) => setServerError(toServerError(err)));
  };

  return (
    <form className="space-y-5" onSubmit={onSubmit} noValidate>
      {formMessage && <FormAlert>{formMessage}</FormAlert>}

      <div className="space-y-1.5">
        <label htmlFor="resubmit-name" className="text-sm font-medium">
          Organization name
        </label>
        <Input
          ref={nameRef}
          id="resubmit-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (serverError?.field === "name") setServerError(null);
          }}
          onBlur={() => setTouched(true)}
          disabled={isPending}
          autoComplete="organization"
          maxLength={ORG_NAME_MAX}
          aria-invalid={nameMessage !== null}
          aria-describedby={nameMessage ? "resubmit-name-error resubmit-name-hint" : "resubmit-name-hint"}
          className="h-11"
        />
        {nameMessage && (
          <p id="resubmit-name-error" className="text-xs text-destructive">
            {nameMessage}
          </p>
        )}
        <p id="resubmit-name-hint" className="text-xs text-muted-foreground">
          Change it only if the reviewer asked you to.
        </p>
      </div>

      <Button type="submit" size="lg" className="h-11 w-full" disabled={isPending}>
        {isPending ? "Resubmitting…" : "Resubmit for review"}
      </Button>
    </form>
  );
};
