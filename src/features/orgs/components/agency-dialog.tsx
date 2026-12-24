"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";

import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";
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
import { cn } from "@/lib/utils";
import {
  AGENCY_EMAIL_MAX,
  AGENCY_HOURS_MAX,
  AGENCY_NAME_MAX,
  AGENCY_PHONE_MAX,
  AGENCY_SHORT_NAME_MAX,
  CASE_NUMBER_LABEL_MAX,
} from "../../../../convex/lib/agencyPresets";
import {
  AGENCY_FIELD_ALIASES,
  agencyFormOf,
  agencyFormProblem,
  agencyFromForm,
  isStaleSettings,
  type Agency,
  type AgencyForm,
  type AgencyFormField,
} from "../lib/agency-settings";

const FIELDS: readonly AgencyFormField[] = ["name", "shortName", "caseNumberLabel", "phone", "fax", "email", "hours"];
// Fields under More options: an error there opens it.
const MORE_FIELDS: readonly AgencyFormField[] = ["hours"];
// Changing one of these means the numbers need checking again.
const NUMBER_FIELDS = ["phone", "fax", "email"] as const;

interface AgencyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The agency as read when the dialog opened; null adds one.
  agency: Agency | null;
  // Bumped by "Load latest": the form starts again from `agency`.
  version: number;
  // Rejects with the server error, shown in the form.
  onSave: (agency: Agency) => Promise<unknown>;
  // Another admin saved first: re-read the agency and the settings' rev.
  onLoadLatest: () => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Add or edit a funding agency. Simple first: the name and the rights
// office numbers; office hours and "has a rights office" under More
// options. The form mounts only while open, so it starts fresh; on failure
// it stays open with the input. Focus starts in the name field.
export const AgencyDialog = ({ open, onOpenChange, agency, version, onSave, onLoadLatest, finalFocus }: AgencyDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
      <DialogHeader>
        <DialogTitle className="break-words">{agency === null ? "Add agency" : `Edit ${agency.shortName}`}</DialogTitle>
        <DialogDescription>
          Staff see the rights office numbers when they report an incident. Admins use them to send the report.
        </DialogDescription>
      </DialogHeader>
      <AgencyFormBody
        key={version}
        agency={agency}
        onSave={onSave}
        onLoadLatest={onLoadLatest}
        onDone={() => onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
);

interface AgencyFormBodyProps {
  agency: Agency | null;
  onSave: AgencyDialogProps["onSave"];
  onLoadLatest: () => void;
  onDone: () => void;
}

const AgencyFormBody = ({ agency, onSave, onLoadLatest, onDone }: AgencyFormBodyProps) => {
  const [initial] = useState<AgencyForm>(() => agencyFormOf(agency));
  const [form, setForm] = useState<AgencyForm>(initial);
  const [moreOpen, setMoreOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [stale, setStale] = useState(false);
  const save = useSave(FIELDS, "Could not save the agency. Try again.", AGENCY_FIELD_ALIASES);

  const problem = checked ? agencyFormProblem(agencyFromForm(form, agency)) : null;
  const errorFor = (field: AgencyFormField) =>
    (problem?.field === field ? problem.message : undefined) ?? save.fieldError(field);
  const showMore = moreOpen || MORE_FIELDS.some((field) => errorFor(field) !== undefined);

  // A field the server named gets focus once the inputs re-enable.
  useEffect(() => {
    if (!save.pending && save.errorField !== null) document.getElementById(`agency-${save.errorField}`)?.focus();
  }, [save.pending, save.errorField]);

  const set = <K extends keyof AgencyForm>(key: K, value: AgencyForm[K]) => {
    save.clear();
    setForm((was) => {
      const next = { ...was, [key]: value };
      // New numbers haven't been checked yet.
      if (NUMBER_FIELDS.some((f) => f === key) && NUMBER_FIELDS.some((f) => next[f].trim() !== initial[f].trim())) {
        next.verified = false;
      }
      return next;
    });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    setStale(false);
    const next = agencyFromForm(form, agency);
    const local = agencyFormProblem(next);
    if (local !== null) {
      if (local.field !== null) {
        if (MORE_FIELDS.includes(local.field)) setMoreOpen(true);
        requestAnimationFrame(() => document.getElementById(`agency-${local.field}`)?.focus());
      }
      return;
    }
    save.run(
      () => onSave(next),
      onDone,
      (err) => {
        if (!isStaleSettings(err)) return false;
        setStale(true);
        return true;
      },
    );
  };

  const text = (
    field: AgencyFormField,
    label: string,
    max: number,
    props: ComponentProps<typeof Input> = {},
    hint?: string,
  ) => (
    <Field id={`agency-${field}`} label={label} optional={field !== "name" && field !== "shortName"} hint={hint} error={errorFor(field)}>
      <Input
        id={`agency-${field}`}
        className="h-11"
        value={form[field]}
        maxLength={max}
        onChange={(e) => set(field, e.target.value)}
        disabled={save.pending}
        autoComplete="off"
        {...props}
        {...fieldAria(`agency-${field}`, errorFor(field), hint !== undefined)}
      />
    </Field>
  );

  return (
    <form className="@container space-y-4" onSubmit={onSubmit} noValidate>
      {stale && (
        <FormAlert
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 md:h-8"
              onClick={() => {
                setStale(false);
                onLoadLatest();
              }}
            >
              Load latest
            </Button>
          }
        >
          Settings changed. Review again. Your entries are kept; Load latest replaces them with what was saved.
        </FormAlert>
      )}
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      {problem !== null && problem.field === null && <FormAlert>{problem.message}</FormAlert>}

      {text("name", "Name", AGENCY_NAME_MAX, { autoFocus: true })}
      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
        {text("shortName", "Short name", AGENCY_SHORT_NAME_MAX, {}, "Shown in lists, e.g. DWIHN")}
        {text("caseNumberLabel", "Case number label", CASE_NUMBER_LABEL_MAX, {}, "e.g. MH-WIN member #")}
      </div>

      <fieldset
        className={cn("space-y-3", !form.hasOrr && "opacity-60")}
        disabled={!form.hasOrr || save.pending}
        aria-describedby={form.hasOrr ? undefined : "agency-orr-off"}
      >
        <legend className="text-sm font-medium">Office of Recipient Rights</legend>
        {!form.hasOrr && (
          <p id="agency-orr-off" className="text-xs text-muted-foreground">
            Off: this agency has no rights office to notify. Change it under More options.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          {text("phone", "Phone", AGENCY_PHONE_MAX, { type: "tel", inputMode: "tel" })}
          {text("fax", "Fax", AGENCY_PHONE_MAX, { type: "tel", inputMode: "tel" })}
        </div>
        {text("email", "Email", AGENCY_EMAIL_MAX, { type: "email", inputMode: "email" })}
        <CheckboxField
          id="agency-verified"
          label="Numbers checked"
          hint="Check them with the agency first. Until then the agency shows Not verified. Changing a number clears this."
          checked={form.verified}
          onChange={(on) => set("verified", on)}
          disabled={!form.hasOrr || save.pending}
        />
      </fieldset>

      <MoreOptions open={showMore} onOpenChange={setMoreOpen}>
        {text("hours", "Office hours", AGENCY_HOURS_MAX, {}, "e.g. Mon–Fri 8:00–4:30")}
        <CheckboxField
          id="agency-hasOrr"
          label="Has a rights office to notify"
          hint="Turn off if incidents for this agency's residents don't go to a rights office."
          checked={form.hasOrr}
          onChange={(on) => set("hasOrr", on)}
          disabled={save.pending}
        />
      </MoreOptions>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Saving…" : agency === null ? "Add agency" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
};
