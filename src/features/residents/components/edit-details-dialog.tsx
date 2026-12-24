"use client";

import { useState, type FormEvent } from "react";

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
import type { Agency } from "../../../../convex/lib/agencyPresets";
import { getErrorField } from "@/lib/errors";
import { Textarea } from "@/components/ui/textarea";
import {
  FACE_SHEET_HINT,
  GENDER_IDENTITY_MAX,
  INSURANCE_LABELS,
  INSURANCE_TYPES,
  MARITAL_STATUS_LABELS,
  MARITAL_STATUSES,
  MHWIN_ID_MAX,
  RELIGIOUS_PREFERENCE_MAX,
  SHORT_TEXT_MAX,
} from "../lib/resident-copy";
import { useAgencyOptions } from "../api/use-agency-options";
import { agencyChoices, defaultChoiceLabel, NO_AGENCY } from "../lib/funding-agency";
import type { DetailsChange, InsuranceType, ResidentDetails, ServiceType } from "../types";
import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";

type Extras = ResidentDetails["details"];
type MaritalStatus = NonNullable<Extras["maritalStatus"]>;
const EXTRA_TEXTS = [
  { key: "genderIdentity", label: "Gender identity", max: GENDER_IDENTITY_MAX },
  { key: "religiousPreference", label: "Religious preference", max: RELIGIOUS_PREFERENCE_MAX },
  { key: "formerAddress", label: "Former address", max: SHORT_TEXT_MAX },
  { key: "funeralArrangements", label: "Funeral arrangements", max: SHORT_TEXT_MAX },
] as const;
type ExtraText = (typeof EXTRA_TEXTS)[number]["key"];

interface EditDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  details: ResidentDetails;
  onSave: (change: DetailsChange) => Promise<void>;
}

const FIELDS = ["mhwinId", "fundingAgencyKey", "insuranceTypes", "genderIdentity", "religiousPreference", "formerAddress", "funeralArrangements"] as const;

// Admins only: the identifiers staff never see. Insurance is the type
// only, never a member ID.
export const EditDetailsDialog = ({ open, onOpenChange, details, onSave }: EditDetailsDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Edit details</DialogTitle>
        <DialogDescription>Only admins see these.</DialogDescription>
      </DialogHeader>
      <EditDetailsForm details={details} onSave={onSave} onDone={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>
);

const EditDetailsForm = ({ details, onSave, onDone }: Pick<EditDetailsDialogProps, "details" | "onSave"> & { onDone: () => void }) => {
  const [mhwinId, setMhwinId] = useState(details.mhwinId ?? "");
  const [serviceType, setServiceType] = useState<ServiceType | "">(details.serviceType ?? "");
  const [insurance, setInsurance] = useState<InsuranceType[]>(details.insuranceTypes);
  // "" = the org default.
  const [agencyKey, setAgencyKey] = useState(details.fundingAgencyKey ?? "");
  const { data: agencyOptions } = useAgencyOptions();
  const agencies: Agency[] = agencyOptions?.agencies ?? [];
  const extras = details.details;
  const [marital, setMarital] = useState<MaritalStatus | "">(extras.maritalStatus ?? "");
  const [veteran, setVeteran] = useState(extras.veteran ?? false);
  const [texts, setTexts] = useState<Record<ExtraText, string>>({
    genderIdentity: extras.genderIdentity ?? "",
    religiousPreference: extras.religiousPreference ?? "",
    formerAddress: extras.formerAddress ?? "",
    funeralArrangements: extras.funeralArrangements ?? "",
  });
  const [moreOpen, setMoreOpen] = useState(Object.keys(extras).length > 0);
  const [checked, setChecked] = useState(false);
  const save = useSave(FIELDS, "Could not save the details. Try again.");
  const localMhwin = /^[A-Za-z0-9-]*$/.test(mhwinId.trim()) ? undefined : "Use letters, numbers and hyphens";
  const mhwinError = (checked ? localMhwin : undefined) ?? save.fieldError("mhwinId");
  const insuranceError = save.fieldError("insuranceTypes");
  const agencyError = save.fieldError("fundingAgencyKey");
  const agencyChanged = agencyKey !== (details.fundingAgencyKey ?? "");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (localMhwin) {
      document.getElementById("details-mhwinId")?.focus();
      return;
    }
    const next: Extras = {
      ...(marital === "" ? {} : { maritalStatus: marital }),
      ...(veteran ? { veteran: true } : {}),
    };
    for (const { key } of EXTRA_TEXTS) {
      const value = texts[key].trim();
      if (value !== "") next[key] = value;
    }
    save.run(
      () =>
        onSave({
          mhwinId: mhwinId.trim() === "" ? null : mhwinId.trim(),
          serviceType: serviceType || null,
          insuranceTypes: insurance.length === 0 ? null : insurance,
          details: Object.keys(next).length === 0 ? null : next,
          ...(agencyChanged ? { fundingAgencyKey: agencyKey === "" ? null : agencyKey } : {}),
        }),
      onDone,
      (err) => {
        if (getErrorField(err) && EXTRA_TEXTS.some((t) => t.key === getErrorField(err))) setMoreOpen(true);
        return false;
      },
    );
  };

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <Field id="details-mhwinId" label="MHWIN ID" optional error={mhwinError}>
          <Input
            id="details-mhwinId"
            className="h-11"
            value={mhwinId}
            maxLength={MHWIN_ID_MAX}
            onChange={(e) => {
              save.clear();
              setMhwinId(e.target.value);
            }}
            disabled={save.pending}
            autoComplete="off"
            {...fieldAria("details-mhwinId", mhwinError)}
          />
        </Field>
        <Field id="details-serviceType" label="Service type" optional>
          <NativeSelect
            id="details-serviceType"
            className="h-11 w-full"
            value={serviceType}
            onChange={(e) => setServiceType(e.target.value as ServiceType | "")}
            disabled={save.pending}
            autoComplete="off"
          >
            <NativeSelectOption value="">Not set</NativeSelectOption>
            <NativeSelectOption value="IDD">IDD</NativeSelectOption>
            <NativeSelectOption value="AMI">AMI</NativeSelectOption>
          </NativeSelect>
        </Field>
      </div>
      <Field id="details-fundingAgency" label="Funding agency" hint="Decides the rights office and forms used for this resident." error={agencyError}>
        <NativeSelect
          id="details-fundingAgency"
          className="h-11 w-full"
          value={agencyOptions === undefined ? "" : agencyKey}
          onChange={(e) => {
            save.clear();
            setAgencyKey(e.target.value);
          }}
          disabled={save.pending || agencyOptions === undefined}
          autoComplete="off"
          {...fieldAria("details-fundingAgency", agencyError, true)}
        >
          <NativeSelectOption value="">
            {agencyOptions === undefined ? "Loading agencies…" : defaultChoiceLabel(agencies, agencyOptions.defaultAgencyKey)}
          </NativeSelectOption>
          {agencyChoices(agencies, details.fundingAgencyKey).map((agency) => (
            <NativeSelectOption key={agency.key} value={agency.key}>
              {agency.hidden ? `${agency.shortName} (hidden)` : agency.shortName}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={NO_AGENCY}>None (no community mental health funding)</NativeSelectOption>
        </NativeSelect>
      </Field>
      <fieldset className="space-y-1" aria-describedby={insuranceError ? "details-insurance-error" : undefined}>
        <legend className="text-sm font-medium">
          Insurance <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>
        {INSURANCE_TYPES.map((type) => (
          <CheckboxField
            key={type}
            id={`details-insurance-${type}`}
            label={INSURANCE_LABELS[type]}
            checked={insurance.includes(type)}
            onChange={(on) => {
              save.clear();
              setInsurance((was) => (on ? INSURANCE_TYPES.filter((t) => t === type || was.includes(t)) : was.filter((t) => t !== type)));
            }}
            disabled={save.pending}
          />
        ))}
        {insuranceError && (
          <p id="details-insurance-error" className="text-xs text-destructive">
            {insuranceError}
          </p>
        )}
      </fieldset>
      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen} label="More details">
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <Field id="details-marital" label="Marital status" optional>
            <NativeSelect
              id="details-marital"
              className="h-11 w-full"
              value={marital}
              onChange={(e) => setMarital(e.target.value as MaritalStatus | "")}
              disabled={save.pending}
              autoComplete="off"
            >
              <NativeSelectOption value="">Not set</NativeSelectOption>
              {MARITAL_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {MARITAL_STATUS_LABELS[status]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex items-end">
            <CheckboxField id="details-veteran" label="Veteran" checked={veteran} onChange={setVeteran} disabled={save.pending} />
          </div>
        </div>
        {EXTRA_TEXTS.map(({ key, label, max }) => (
          <Field key={key} id={`details-${key}`} label={label} optional hint={FACE_SHEET_HINT} error={save.fieldError(key)}>
            <Textarea
              id={`details-${key}`}
              value={texts[key]}
              maxLength={max}
              onChange={(e) => {
                save.clear();
                setTexts((was) => ({ ...was, [key]: e.target.value }));
              }}
              disabled={save.pending}
              autoComplete="off"
              {...fieldAria(`details-${key}`, save.fieldError(key), true)}
            />
          </Field>
        ))}
      </MoreOptions>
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
