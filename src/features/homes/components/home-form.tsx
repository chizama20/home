"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { TriangleAlertIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { DEFAULT_TIMEZONE, timezoneOptionsFor } from "../timezones";
import {
  HOME_ADDRESS_MAX,
  HOME_NAME_MAX,
  validateHomeAddress,
  validateHomeName,
  type HomeInput,
} from "../validation";

type Field = "name" | "timezone" | "address";
type ServerError = { field: Field | "form"; message: string };

// The server tags VALIDATION and CONFLICT errors with the field they're about.
// Anything untagged, or tagged with a field this form doesn't have, belongs
// to the whole form.
function toServerError(err: unknown): ServerError {
  const message = getErrorMessage(err, "Could not save the home. Try again.");
  const field = getErrorField(err);
  if (field === "name" || field === "timezone" || field === "address") {
    return { field, message };
  }
  return { field: "form", message };
}

interface HomeFormProps {
  initialValues?: { name: string; timezone: string; address?: string };
  submitLabel: string;
  pendingLabel: string;
  // Rejects with the server error, which the form shows next to its field.
  onSubmit: (input: HomeInput) => Promise<unknown>;
  // "dialog" renders Cancel + submit in a dialog footer; "page" a full-width
  // submit and stays disabled after success while the page navigates away.
  layout: "dialog" | "page";
  // Lets a dialog point its initial focus at the name field.
  nameRef?: RefObject<HTMLInputElement | null>;
}

export const HomeForm = ({
  initialValues,
  submitLabel,
  pendingLabel,
  onSubmit,
  layout,
  nameRef: externalNameRef,
}: HomeFormProps) => {
  const [name, setName] = useState(initialValues?.name ?? "");
  const [timezone, setTimezone] = useState(initialValues?.timezone ?? DEFAULT_TIMEZONE);
  const [address, setAddress] = useState(initialValues?.address ?? "");
  const [nameTouched, setNameTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [serverError, setServerError] = useState<ServerError | null>(null);

  const internalNameRef = useRef<HTMLInputElement>(null);
  const nameRef = externalNameRef ?? internalNameRef;
  const timezoneRef = useRef<HTMLSelectElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);

  const disabled = isPending || succeeded;
  const nameError = validateHomeName(name.trim());
  const addressError = validateHomeAddress(address.trim());

  const messageFor = (field: Field, clientError: string | null, show: boolean) =>
    (show ? clientError : null) ??
    (serverError?.field === field ? serverError.message : null);

  const nameMessage = messageFor("name", nameError, nameTouched || submitted);
  const timezoneMessage = messageFor("timezone", null, false);
  const addressMessage = messageFor("address", addressError, true);
  const formMessage = serverError?.field === "form" ? serverError.message : null;
  // Editing a home's zone keeps its shifts at the same instants, so their
  // wall times change (PLAN.md §11, Dec 21). Say so before saving.
  const timezoneChanged = initialValues !== undefined && timezone !== initialValues.timezone;
  const timezoneDescribedBy =
    [timezoneMessage && "home-timezone-error", timezoneChanged && "home-timezone-warning", "home-timezone-hint"]
      .filter(Boolean)
      .join(" ");

  // Focus after the inputs re-enable, not inside the rejected promise.
  // nameRef is a ref object from this form or its dialog, so it never changes
  // identity; it's listed because it may come from a prop.
  useEffect(() => {
    if (serverError?.field === "name") nameRef.current?.focus();
    if (serverError?.field === "timezone") timezoneRef.current?.focus();
    if (serverError?.field === "address") addressRef.current?.focus();
  }, [serverError, nameRef]);

  const clearFieldError = (field: Field) => {
    if (serverError?.field === field) setServerError(null);
  };

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    if (nameError !== null) {
      nameRef.current?.focus();
      return;
    }
    if (addressError !== null) {
      addressRef.current?.focus();
      return;
    }

    const trimmedAddress = address.trim();
    setIsPending(true);
    onSubmit({
      name: name.trim(),
      timezone,
      ...(trimmedAddress ? { address: trimmedAddress } : {}),
    }).then(
      () => {
        setIsPending(false);
        if (layout === "page") setSucceeded(true);
      },
      // Same tick as re-enabling, so the focus effect sees enabled inputs.
      (err: unknown) => {
        setIsPending(false);
        setServerError(toServerError(err));
      },
    );
  };

  const submitButton = (
    <Button
      type="submit"
      size="lg"
      className={layout === "page" ? "h-11 w-full" : "h-11"}
      disabled={disabled}
    >
      {disabled ? pendingLabel : submitLabel}
    </Button>
  );

  return (
    <form className="space-y-5" onSubmit={onFormSubmit} noValidate>
      {formMessage && <FormAlert>{formMessage}</FormAlert>}

      <div className="space-y-1.5">
        <label htmlFor="home-name" className="text-sm font-medium">
          Home name
        </label>
        <Input
          ref={nameRef}
          id="home-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearFieldError("name");
          }}
          onBlur={() => setNameTouched(true)}
          disabled={disabled}
          placeholder="Maple House"
          autoComplete="off"
          maxLength={HOME_NAME_MAX}
          aria-invalid={nameMessage !== null}
          aria-describedby={nameMessage ? "home-name-error" : undefined}
          className="h-11"
          autoFocus
        />
        {nameMessage && (
          <p id="home-name-error" className="text-xs text-destructive">
            {nameMessage}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="home-timezone" className="text-sm font-medium">
          Time zone
        </label>
        <NativeSelect
          ref={timezoneRef}
          id="home-timezone"
          size="lg"
          className="w-full"
          value={timezone}
          onChange={(e) => {
            setTimezone(e.target.value);
            clearFieldError("timezone");
          }}
          disabled={disabled}
          aria-invalid={timezoneMessage !== null}
          aria-describedby={timezoneDescribedBy}
        >
          {timezoneOptionsFor(timezone).map((option) => (
            <NativeSelectOption key={option.value} value={option.value}>
              {option.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {timezoneMessage && (
          <p id="home-timezone-error" className="text-xs text-destructive">
            {timezoneMessage}
          </p>
        )}
        {timezoneChanged && (
          <p id="home-timezone-warning" className="flex items-start gap-1.5 text-xs text-warning">
            <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            Existing shifts stay at the same moment, so their times will show differently in the
            new zone.
          </p>
        )}
        <p id="home-timezone-hint" className="text-xs text-muted-foreground">
          Shifts and clock-ins at this home use its local time.
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="home-address" className="text-sm font-medium">
          Address <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input
          ref={addressRef}
          id="home-address"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            clearFieldError("address");
          }}
          disabled={disabled}
          placeholder="123 Main St, Detroit, MI"
          autoComplete="street-address"
          maxLength={HOME_ADDRESS_MAX}
          aria-invalid={addressMessage !== null}
          aria-describedby={addressMessage ? "home-address-error" : undefined}
          className="h-11"
        />
        {addressMessage && (
          <p id="home-address-error" className="text-xs text-destructive">
            {addressMessage}
          </p>
        )}
      </div>

      {layout === "dialog" ? (
        <DialogFooter>
          <DialogClose
            render={<Button type="button" variant="outline" size="lg" className="h-11" />}
            disabled={isPending}
          >
            Cancel
          </DialogClose>
          {submitButton}
        </DialogFooter>
      ) : (
        submitButton
      )}
    </form>
  );
};
