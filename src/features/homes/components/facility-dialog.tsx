"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";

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
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { Field, fieldAria } from "@/components/form/field";
import { useSave } from "@/components/form/use-save";
import {
  FACILITY_PHONE_MAX,
  LICENSED_CAPACITY_MAX,
  LICENSED_CAPACITY_MIN,
  LICENSE_NUMBER_MAX,
  LICENSEE_NAME_MAX,
  validateLicensedCapacity,
} from "../../../../convex/lib/homeRules";
import { PHONE_PATTERN } from "../../../../convex/lib/residentRules";
import type { Home } from "../api/use-homes";
import { useHomeFacility, type HomeFacility } from "../api/use-home-facility";
import { useUpdateFacility } from "../api/use-update-facility";

type TextField = "licenseNumber" | "phone" | "licenseeName" | "localPolicePhone";
type FormField = TextField | "licensedCapacity";
const FIELDS: readonly FormField[] = ["licenseNumber", "phone", "licensedCapacity", "licenseeName", "localPolicePhone"];

type FacilityForm = Record<TextField | "licensedCapacity", string> & { specialized: boolean };

const formOf = (facility: HomeFacility): FacilityForm => ({
  licenseNumber: facility.licenseNumber ?? "",
  phone: facility.phone ?? "",
  licensedCapacity: facility.licensedCapacity === null ? "" : String(facility.licensedCapacity),
  licenseeName: facility.licenseeName ?? "",
  localPolicePhone: facility.localPolicePhone ?? "",
  // Unset means yes (research Q6 default).
  specialized: facility.specializedResidential ?? true,
});

// The first problem the server would also refuse, or null.
function formProblem(form: FacilityForm): { field: FormField; message: string } | null {
  const capacity = form.licensedCapacity.trim();
  if (capacity !== "") {
    const problem = validateLicensedCapacity(Number(capacity));
    if (problem !== null) return { field: "licensedCapacity", message: problem };
  }
  for (const field of ["phone", "localPolicePhone"] as const) {
    const value = form[field].trim();
    if (value !== "" && !PHONE_PATTERN.test(value)) return { field, message: "Enter a phone number" };
  }
  return null;
}

// Only what changed: blank text clears (null); "yes" on an unset flag
// stays unset.
function changeOf(form: FacilityForm, was: HomeFacility): Partial<HomeFacility> {
  const change: Partial<HomeFacility> = {};
  for (const field of ["licenseNumber", "phone", "licenseeName", "localPolicePhone"] as const) {
    const value = form[field].trim() === "" ? null : form[field].trim();
    if (value !== was[field]) change[field] = value;
  }
  const capacity = form.licensedCapacity.trim() === "" ? null : Number(form.licensedCapacity.trim());
  if (capacity !== was.licensedCapacity) change.licensedCapacity = capacity;
  if (form.specialized !== (was.specializedResidential ?? true)) change.specializedResidential = form.specialized;
  return change;
}

interface FacilityDialogProps {
  home: Home;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on a save that changed something.
  onSaved: (name: string) => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// A home's facility details (admins, sub-step F): the facts incident
// reports print and the call-now card uses. Loaded when it opens; the form
// keeps the input on failure.
export const FacilityDialog = ({ home, open, onOpenChange, onSaved, finalFocus }: FacilityDialogProps) => {
  const { data: facility } = useHomeFacility(open ? home._id : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="break-words">Facility details for {home.name}</DialogTitle>
          <DialogDescription>Only admins see these. They print on incident reports.</DialogDescription>
        </DialogHeader>
        {facility === undefined ? (
          <FacilitySkeleton />
        ) : (
          <FacilityFormBody
            home={home}
            facility={facility}
            onDone={(changed) => {
              if (changed) onSaved(home.name);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};

interface FacilityFormBodyProps {
  home: Home;
  facility: HomeFacility;
  onDone: (changed: boolean) => void;
}

const FacilityFormBody = ({ home, facility, onDone }: FacilityFormBodyProps) => {
  const { name: orgName } = useCurrentOrg();
  const { updateFacility } = useUpdateFacility();
  // What the form opened with: changes are measured against it, so a live
  // update meanwhile doesn't change what Save sends.
  const [opened] = useState(facility);
  const [form, setForm] = useState<FacilityForm>(() => formOf(opened));
  const [checked, setChecked] = useState(false);
  const save = useSave(FIELDS, "Could not save the facility details. Try again.");

  const problem = checked ? formProblem(form) : null;
  const errorFor = (field: FormField) => (problem?.field === field ? problem.message : undefined) ?? save.fieldError(field);

  // A field the server named gets focus once the inputs re-enable.
  useEffect(() => {
    if (!save.pending && save.errorField !== null) document.getElementById(`facility-${save.errorField}`)?.focus();
  }, [save.pending, save.errorField]);

  const set = <K extends keyof FacilityForm>(key: K, value: FacilityForm[K]) => {
    save.clear();
    setForm((was) => ({ ...was, [key]: value }));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const local = formProblem(form);
    if (local !== null) {
      document.getElementById(`facility-${local.field}`)?.focus();
      return;
    }
    const change = changeOf(form, opened);
    if (Object.keys(change).length === 0) {
      onDone(false);
      return;
    }
    save.run(() => updateFacility(home._id, change), () => onDone(true));
  };

  const text = (field: FormField, label: string, max: number | undefined, props: ComponentProps<typeof Input> = {}, hint?: string) => (
    <Field id={`facility-${field}`} label={label} optional hint={hint} error={errorFor(field)}>
      <Input
        id={`facility-${field}`}
        className="h-11"
        value={form[field]}
        maxLength={max}
        onChange={(e) => set(field, e.target.value)}
        disabled={save.pending}
        autoComplete="off"
        {...props}
        {...fieldAria(`facility-${field}`, errorFor(field), hint !== undefined)}
      />
    </Field>
  );

  return (
    <form className="@container space-y-4" onSubmit={onSubmit} noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}

      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
        {text("licenseNumber", "License number", LICENSE_NUMBER_MAX, { autoFocus: true })}
        {text("licensedCapacity", "Licensed capacity", undefined, {
          type: "number",
          inputMode: "numeric",
          min: LICENSED_CAPACITY_MIN,
          max: LICENSED_CAPACITY_MAX,
          step: 1,
        }, `${LICENSED_CAPACITY_MIN}–${LICENSED_CAPACITY_MAX} residents`)}
        {text("phone", "Facility phone", FACILITY_PHONE_MAX, { type: "tel", inputMode: "tel" })}
        {text(
          "localPolicePhone",
          "Local police (non-emergency)",
          FACILITY_PHONE_MAX,
          { type: "tel", inputMode: "tel" },
          "Shown to staff when they report an incident here",
        )}
      </div>
      {text("licenseeName", "Licensee name", LICENSEE_NAME_MAX, {}, `Leave blank to use ${orgName}`)}

      <fieldset className="space-y-1" aria-describedby="facility-specialized-hint">
        <legend className="text-sm font-medium">Specialized residential program</legend>
        <p id="facility-specialized-hint" className="text-xs text-muted-foreground">
          Certified by MDHHS as a specialized residential home. This decides which incidents are reported to the state.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { value: true, label: "Yes" },
            { value: false, label: "No" },
          ].map((choice) => (
            <label
              key={choice.label}
              className="flex min-h-11 min-w-24 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm has-checked:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            >
              <input
                type="radio"
                name="facility-specialized"
                checked={form.specialized === choice.value}
                onChange={() => set("specialized", choice.value)}
                disabled={save.pending}
                className="size-4 accent-primary"
              />
              {choice.label}
            </label>
          ))}
        </div>
      </fieldset>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
};

const FacilitySkeleton = () => (
  <div aria-busy="true" className="@container space-y-4">
    <span role="status" className="sr-only">
      Loading facility details
    </span>
    <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-11 w-full" />
        </div>
      ))}
    </div>
    <Skeleton className="h-11 w-full" />
  </div>
);
