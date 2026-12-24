"use client";

import { useState, type ComponentProps, type FormEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  CONTACT_NAME_MAX,
  ORGANIZATION_MAX,
  CONTACT_ROLE_LABELS,
  contactErrors,
  PHONE_MAX,
  SHORT_TEXT_MAX,
  type ContactValues,
} from "../lib/resident-copy";
import type { AdminContact, ContactInput, ContactRole } from "../types";
import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";

interface ContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The contact being edited; null adds one.
  contact: AdminContact | null;
  onSave: (input: ContactInput) => Promise<void>;
  // Editing only: removes the contact (kept in the record, hidden).
  onRemove?: () => Promise<void>;
  // Adding from the "Add an emergency contact" prompt: start checked.
  defaultEmergency?: boolean;
  // Where focus goes on close (after a remove the row's button is gone).
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

const FIELDS = ["role", "name", "organization", "phone", "altPhone", "email", "address"] as const;
type FieldKey = (typeof FIELDS)[number];
const MORE_FIELDS: readonly FieldKey[] = ["altPhone", "email", "address"];
const ROLES = Object.keys(CONTACT_ROLE_LABELS) as ContactRole[];
const blankToNull = (value: string) => (value.trim() === "" ? null : value.trim());

// Add or edit one contact. Email and address are admin-only fields and
// sit under More options with the second phone.
export const ContactDialog = ({
  open,
  onOpenChange,
  contact,
  onSave,
  onRemove,
  defaultEmergency = false,
  finalFocus,
}: ContactDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" finalFocus={finalFocus}>
      <DialogHeader>
        <DialogTitle>{contact ? "Edit contact" : "Add contact"}</DialogTitle>
        <DialogDescription>Staff see the name, role and phone numbers.</DialogDescription>
      </DialogHeader>
      <ContactForm
        contact={contact}
        onSave={onSave}
        onRemove={onRemove}
        defaultEmergency={defaultEmergency}
        onDone={() => onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
);

type ContactFormProps = Pick<ContactDialogProps, "contact" | "onSave" | "onRemove"> & {
  defaultEmergency: boolean;
  onDone: () => void;
};

const ContactForm = ({ contact, onSave, onRemove, defaultEmergency, onDone }: ContactFormProps) => {
  const [values, setValues] = useState<ContactValues>({
    role: contact?.role ?? "family",
    name: contact?.name ?? "",
    organization: contact?.organization ?? "",
    phone: contact?.phone ?? "",
    altPhone: contact?.altPhone ?? "",
    email: contact?.email ?? "",
    address: contact?.address ?? "",
    isEmergency: contact?.isEmergency ?? defaultEmergency,
  });
  const [checked, setChecked] = useState(false);
  const [moreOpen, setMoreOpen] = useState(Boolean(contact?.altPhone || contact?.email || contact?.address));
  const [confirmRemove, setConfirmRemove] = useState(false);
  const save = useSave(FIELDS, "Could not save the contact. Try again.", { contactName: "name" });
  const local = contactErrors(values);
  const errorFor = (key: FieldKey) => (checked ? local[key] : undefined) ?? save.fieldError(key);

  const set = <K extends keyof ContactValues>(key: K) => (value: ContactValues[K]) => {
    save.clear();
    setValues((was) => ({ ...was, [key]: value }));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const firstBad = FIELDS.find((key) => local[key]);
    if (firstBad) {
      if (MORE_FIELDS.includes(firstBad)) setMoreOpen(true);
      requestAnimationFrame(() => document.getElementById(`contact-${firstBad}`)?.focus());
      return;
    }
    save.run(
      () =>
        onSave({
          role: values.role,
          name: values.name.trim(),
          organization: blankToNull(values.organization),
          phone: blankToNull(values.phone),
          altPhone: blankToNull(values.altPhone),
          email: blankToNull(values.email),
          address: blankToNull(values.address),
          isEmergency: values.isEmergency,
        }),
      onDone,
    );
  };

  const text = (key: Exclude<FieldKey, "role">, label: string, max: number, type = "text", optional = true) => (
    <Field id={`contact-${key}`} label={label} optional={optional} error={errorFor(key)}>
      <Input
        id={`contact-${key}`}
        type={type}
        inputMode={type === "tel" ? "tel" : undefined}
        className="h-11"
        value={values[key]}
        maxLength={max}
        onChange={(e) => set(key)(e.target.value)}
        disabled={save.pending}
        autoComplete="off"
        {...fieldAria(`contact-${key}`, errorFor(key))}
      />
    </Field>
  );

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <Field id="contact-role" label="Role" error={errorFor("role")}>
        <NativeSelect
          id="contact-role"
          className="h-11 w-full"
          value={values.role}
          onChange={(e) => set("role")(e.target.value as ContactRole)}
          disabled={save.pending}
          autoComplete="off"
        >
          {ROLES.map((role) => (
            <NativeSelectOption key={role} value={role}>
              {CONTACT_ROLE_LABELS[role]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {text("name", "Name", CONTACT_NAME_MAX, "text", false)}
      {text("organization", "Organization", ORGANIZATION_MAX)}
      {text("phone", "Phone", PHONE_MAX, "tel")}
      <CheckboxField
        id="contact-isEmergency"
        label="Emergency contact"
        hint="Listed first, with a Call button."
        checked={values.isEmergency}
        onChange={set("isEmergency")}
        disabled={save.pending}
      />
      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen}>
        {text("altPhone", "Other phone", PHONE_MAX, "tel")}
        {text("email", "Email", 254, "email")}
        {text("address", "Address", SHORT_TEXT_MAX)}
      </MoreOptions>

      {contact && onRemove && (
        <div className="space-y-2 border-t border-border pt-3">
          {confirmRemove ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">Remove this contact? Staff won&apos;t see it anymore.</p>
              <Button
                type="button"
                variant="destructive"
                className="h-11 md:h-8"
                disabled={save.pending}
                onClick={() => save.run(onRemove, onDone)}
              >
                Remove
              </Button>
              <Button type="button" variant="ghost" className="h-11 md:h-8" disabled={save.pending} onClick={() => setConfirmRemove(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <Button type="button" variant="ghost" className="-ml-2 h-11 text-destructive md:h-8" onClick={() => setConfirmRemove(true)}>
              Remove contact
            </Button>
          )}
        </div>
      )}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Saving…" : contact ? "Save" : "Add contact"}
        </Button>
      </DialogFooter>
    </form>
  );
};
