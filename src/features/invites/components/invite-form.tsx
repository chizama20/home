"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Home } from "@/features/homes/api/use-homes";
import { getErrorCode, getErrorField, getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { isValidEmail, normalizeEmail } from "../../../../convex/lib/emailAddress";
import {
  INVITE_FIRST_NAME_MAX,
  validateInviteFirstName,
} from "../../../../convex/lib/inviteRules";
import type { InviteInput } from "../api/use-create-invite";
import type { PendingInvite } from "../api/use-invites";
import { ROLE_LABELS } from "../lib/invite-copy";
import { inviteActionError } from "./invite-action-error";

type Role = InviteInput["role"];
type Field = "email" | "primaryHomeId" | "firstName";
type ServerError = {
  field: Field | "form";
  message: string;
  // Set on an email CONFLICT ("already invited" or "already a member"). The
  // invite to offer a resend for is looked up in the live list at render,
  // so one another admin just sent shows up and one accepted or revoked
  // meanwhile drops out.
  alreadyInvited?: true;
};

const ROLE_OPTIONS: readonly { role: Role; description: string }[] = [
  { role: "staff", description: "Their shifts, time clock and residents" },
  { role: "admin", description: "Everything, including Team and org settings" },
];

const HOME_GONE = "That home no longer exists. Choose another.";

// The server tags VALIDATION, CONFLICT and NOT_FOUND errors with the field
// they're about. Untagged errors belong to the whole form. Both CONFLICTs on
// email ("already a member", "already invited") point at the field; only the
// second has a pending invite in the list to offer a resend for.
function toServerError(err: unknown): ServerError {
  const field = getErrorField(err);
  const code = getErrorCode(err);
  if (field === "primaryHomeId" && code === "NOT_FOUND") {
    return { field, message: HOME_GONE };
  }
  const message = getErrorMessage(err, "Could not send the invite. Try again.");
  if (field === "email" && code === "CONFLICT") {
    return { field, message, alreadyInvited: true };
  }
  if (field === "email" || field === "primaryHomeId" || field === "firstName") {
    return { field, message };
  }
  return { field: "form", message };
}

interface InviteFormProps {
  // Active homes; undefined while loading.
  homes: readonly Home[] | undefined;
  // Preselected primary home (the one picked in the home switcher).
  defaultHomeId: Home["_id"] | null;
  // Live; to find the existing invite when the server says "already invited".
  pendingInvites: readonly PendingInvite[] | undefined;
  // Each rejects with the server error, which the form shows in place.
  onSubmit: (input: InviteInput) => Promise<unknown>;
  onResend: (invite: PendingInvite) => Promise<unknown>;
  // Lets the dialog point its initial focus at the email field.
  emailRef: RefObject<HTMLInputElement | null>;
}

// Email, role, primary home (required for staff) and an optional first name
// for the email greeting. Checks match the server's (convex/lib/inviteRules.ts
// and convex/lib/emailAddress.ts). On failure the input stays and the error
// sits next to its field.
export const InviteForm = ({
  homes,
  defaultHomeId,
  pendingInvites,
  onSubmit,
  onResend,
  emailRef,
}: InviteFormProps) => {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const [homeId, setHomeId] = useState<string>(defaultHomeId ?? "");
  const [firstName, setFirstName] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [serverError, setServerError] = useState<ServerError | null>(null);

  const homeRef = useRef<HTMLSelectElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);

  // A home archived while the dialog is open drops out of the list, and the
  // selection with it.
  const selectedHome = homes?.find((home) => home._id === homeId) ?? null;
  const normalizedEmail = normalizeEmail(email);
  const trimmedFirstName = firstName.trim();

  const emailError =
    normalizedEmail === ""
      ? "Enter an email address"
      : isValidEmail(normalizedEmail)
        ? null
        : "Enter a valid email address";
  const homeError =
    role === "staff" && selectedHome === null
      ? "Choose a primary home for this staff member"
      : null;
  const firstNameError =
    trimmedFirstName === "" ? null : validateInviteFirstName(trimmedFirstName);

  const messageFor = (field: Field, clientError: string | null, show: boolean) =>
    (show ? clientError : null) ??
    (serverError?.field === field ? serverError.message : null);

  const emailMessage = messageFor("email", emailError, emailTouched || submitted);
  const homeMessage = messageFor("primaryHomeId", homeError, submitted);
  const firstNameMessage = messageFor("firstName", firstNameError, true);
  const formMessage = serverError?.field === "form" ? serverError.message : null;
  const existingInvite =
    serverError?.field === "email" && serverError.alreadyInvited
      ? pendingInvites?.find((invite) => invite.email === normalizedEmail)
      : undefined;

  // Focus after the inputs re-enable, not inside the rejected promise.
  useEffect(() => {
    if (serverError?.field === "email") emailRef.current?.focus();
    if (serverError?.field === "primaryHomeId") homeRef.current?.focus();
    if (serverError?.field === "firstName") firstNameRef.current?.focus();
  }, [serverError, emailRef]);

  const clearFieldError = (field: Field) => {
    if (serverError?.field === field) setServerError(null);
  };

  const run = (action: Promise<unknown>, toError: (err: unknown) => ServerError) => {
    setIsPending(true);
    action.then(
      // The dialog closes on success; nothing to reset.
      () => setIsPending(false),
      // Same tick as re-enabling, so the focus effect sees enabled inputs.
      (err: unknown) => {
        setIsPending(false);
        setServerError(toError(err));
      },
    );
  };

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    if (emailError !== null) {
      emailRef.current?.focus();
      return;
    }
    if (homeError !== null) {
      homeRef.current?.focus();
      return;
    }
    if (firstNameError !== null) {
      firstNameRef.current?.focus();
      return;
    }

    run(
      onSubmit({
        email: normalizedEmail,
        role,
        ...(selectedHome ? { primaryHomeId: selectedHome._id } : {}),
        ...(trimmedFirstName ? { firstName: trimmedFirstName } : {}),
      }),
      toServerError,
    );
  };

  // Accepted or revoked between the render and the click: say so in words,
  // not the server's "Only a pending invite can be resent".
  const onResendExisting = (invite: PendingInvite) => {
    setServerError(null);
    run(onResend(invite), (err) => ({
      field: "form",
      message: inviteActionError(err, "Could not resend the invite. Try again."),
    }));
  };

  return (
    <form className="space-y-5" onSubmit={onFormSubmit} noValidate>
      {formMessage && <FormAlert>{formMessage}</FormAlert>}

      <div className="space-y-1.5">
        <label htmlFor="invite-email" className="text-sm font-medium">
          Email
        </label>
        <Input
          ref={emailRef}
          id="invite-email"
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearFieldError("email");
          }}
          onBlur={() => setEmailTouched(true)}
          disabled={isPending}
          placeholder="name@example.com"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={emailMessage !== null}
          aria-describedby={emailMessage ? "invite-email-error" : undefined}
          className="h-11"
        />
        {emailMessage && (
          <p id="invite-email-error" className="text-xs text-destructive">
            {emailMessage}
          </p>
        )}
        {existingInvite && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11 md:h-8"
            disabled={isPending}
            onClick={() => onResendExisting(existingInvite)}
          >
            Resend invite
          </Button>
        )}
      </div>

      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-sm font-medium">Role</legend>
        <div className="grid grid-cols-2 gap-2">
          {ROLE_OPTIONS.map((option) => (
            <label
              key={option.role}
              className={cn(
                "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3",
                "has-checked:border-primary has-checked:bg-accent",
                "has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                "has-disabled:cursor-not-allowed has-disabled:opacity-50",
              )}
            >
              <input
                type="radio"
                name="invite-role"
                value={option.role}
                checked={role === option.role}
                onChange={() => {
                  setRole(option.role);
                  clearFieldError("primaryHomeId");
                }}
                disabled={isPending}
                className="mt-0.5 size-4 shrink-0 accent-primary outline-none"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{ROLE_LABELS[option.role]}</span>
                <span className="block text-xs text-muted-foreground">{option.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor="invite-home" className="text-sm font-medium">
          Primary home
          {role === "admin" && (
            <span className="font-normal text-muted-foreground"> (optional)</span>
          )}
        </label>
        <NativeSelect
          ref={homeRef}
          id="invite-home"
          size="lg"
          className="w-full"
          value={selectedHome?._id ?? ""}
          onChange={(e) => {
            setHomeId(e.target.value);
            clearFieldError("primaryHomeId");
          }}
          disabled={isPending || homes === undefined}
          aria-invalid={homeMessage !== null}
          aria-describedby={
            homeMessage ? "invite-home-error invite-home-hint" : "invite-home-hint"
          }
        >
          <NativeSelectOption value="">
            {homes === undefined
              ? "Loading homes…"
              : role === "staff"
                ? "Choose a home"
                : "No primary home"}
          </NativeSelectOption>
          {homes?.map((home) => (
            <NativeSelectOption key={home._id} value={home._id}>
              {home.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {homeMessage && (
          <p id="invite-home-error" className="text-xs text-destructive">
            {homeMessage}
          </p>
        )}
        <p id="invite-home-hint" className="text-xs text-muted-foreground">
          Their default home in the schedule and home switcher.
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="invite-first-name" className="text-sm font-medium">
          First name <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input
          ref={firstNameRef}
          id="invite-first-name"
          value={firstName}
          onChange={(e) => {
            setFirstName(e.target.value);
            clearFieldError("firstName");
          }}
          disabled={isPending}
          autoComplete="off"
          maxLength={INVITE_FIRST_NAME_MAX}
          aria-invalid={firstNameMessage !== null}
          aria-describedby={
            firstNameMessage
              ? "invite-first-name-error invite-first-name-hint"
              : "invite-first-name-hint"
          }
          className="h-11"
        />
        {firstNameMessage && (
          <p id="invite-first-name-error" className="text-xs text-destructive">
            {firstNameMessage}
          </p>
        )}
        <p id="invite-first-name-hint" className="text-xs text-muted-foreground">
          Used to greet them in the email.
        </p>
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={isPending}>
          {isPending ? "Sending…" : "Send invite"}
        </Button>
      </DialogFooter>
    </form>
  );
};
