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
import { getDuplicateResident } from "@/lib/errors";
import type { DuplicateResident } from "../../../../convex/lib/errors";
import {
  addResidentErrors,
  MHWIN_ID_MAX,
  NAME_MAX,
  ROOM_MAX,
} from "../lib/resident-copy";
import type { NewResident, ServiceType } from "../types";
import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";


interface AddResidentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homes: readonly { id: string; name: string }[];
  // The home the page is on, prefilled.
  homeId: string;
  // The home's local date: the move-in default and the date limits.
  today: string;
  // Saves; rejects with the server's error (shown in the dialog). The
  // caller opens the new face sheet on success.
  onAdd: (resident: NewResident, allowDuplicate: boolean) => Promise<void>;
  // The same person is already in the record: open them instead. For
  // someone who moved out, `moveBackIn` carries the home and move-in date
  // chosen here into "Move back in".
  onOpenExisting: (existing: DuplicateResident, moveBackIn: { homeId: string; admittedOn: string } | null) => void;
}

const FIELDS = ["firstName", "lastName", "dob", "admittedOn", "homeId", "preferredName", "room", "mhwinId"] as const;
type FieldKey = (typeof FIELDS)[number];
const MORE_FIELDS: readonly FieldKey[] = ["preferredName", "room", "mhwinId"];

const mhwinOk = (value: string) => /^[A-Za-z0-9-]*$/.test(value.trim());
const blankToNull = (value: string) => (value.trim() === "" ? null : value.trim());

// Add a resident: five fields, the rest under More options. Never
// autofilled (autoComplete off), so a shared device can't suggest one
// resident's details on another's form.
export const AddResidentDialog = ({ open, onOpenChange, homes, homeId, today, onAdd, onOpenExisting }: AddResidentDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Add resident</DialogTitle>
        <DialogDescription>You can add DNR status, allergies and contacts next.</DialogDescription>
      </DialogHeader>
      <AddResidentForm
        homes={homes}
        homeId={homeId}
        today={today}
        onAdd={onAdd}
        onOpenExisting={(existing, moveBackIn) => {
          onOpenChange(false);
          onOpenExisting(existing, moveBackIn);
        }}
        onDone={() => onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
);

interface AddResidentFormProps extends Pick<AddResidentDialogProps, "homes" | "homeId" | "today" | "onAdd" | "onOpenExisting"> {
  onDone: () => void;
}

const AddResidentForm = ({ homes, homeId, today, onAdd, onOpenExisting, onDone }: AddResidentFormProps) => {
  const [values, setValues] = useState({
    firstName: "",
    lastName: "",
    dob: "",
    admittedOn: today,
    homeId,
    preferredName: "",
    room: "",
    mhwinId: "",
    serviceType: "" as ServiceType | "",
    emergency: false,
  });
  const [checked, setChecked] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const save = useSave(FIELDS, "Could not add the resident. Try again.");
  const [duplicate, setDuplicate] = useState<DuplicateResident | null>(null);

  const local: Partial<Record<FieldKey, string>> = {
    ...addResidentErrors(values, today),
    ...(values.preferredName.trim().length > NAME_MAX && { preferredName: `Keep it to ${NAME_MAX} characters or fewer` }),
    ...(values.room.trim().length > ROOM_MAX && { room: `Keep it to ${ROOM_MAX} characters or fewer` }),
    ...(values.mhwinId.trim().length > MHWIN_ID_MAX && { mhwinId: `Keep it to ${MHWIN_ID_MAX} characters or fewer` }),
    ...(!mhwinOk(values.mhwinId) && { mhwinId: "Use letters, numbers and hyphens" }),
  };
  const errorFor = (key: FieldKey) => (checked ? local[key] : undefined) ?? save.fieldError(key);

  const set = <K extends keyof typeof values>(key: K) => (value: (typeof values)[K]) => {
    save.clear();
    setDuplicate(null);
    setValues((was) => ({ ...was, [key]: value }));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const firstBad = FIELDS.find((key) => local[key]);
    if (firstBad) {
      if (MORE_FIELDS.includes(firstBad)) setMoreOpen(true);
      requestAnimationFrame(() => document.getElementById(`add-resident-${firstBad}`)?.focus());
      return;
    }
    submit(false);
  };

  const submit = (allowDuplicate: boolean) => {
    setDuplicate(null);
    save.run(
      () =>
        onAdd(
          {
            firstName: values.firstName.trim(),
            lastName: values.lastName.trim(),
            dob: values.dob,
            admittedOn: values.admittedOn,
            homeId: values.homeId,
            preferredName: blankToNull(values.preferredName),
            room: blankToNull(values.room),
            mhwinId: blankToNull(values.mhwinId),
            serviceType: values.serviceType || null,
            emergency: values.emergency,
          },
          allowDuplicate,
        ),
      onDone,
      (err) => {
        const match = getDuplicateResident(err);
        if (match === null) return false;
        setDuplicate(match);
        return true;
      },
    );
  };

  const text = (key: "firstName" | "lastName", label: string) => (
    <Field id={`add-resident-${key}`} label={label} error={errorFor(key)}>
      <Input
        id={`add-resident-${key}`}
        className="h-11"
        value={values[key]}
        onChange={(e) => set(key)(e.target.value)}
        disabled={save.pending}
        autoComplete="off"
        required
        {...fieldAria(`add-resident-${key}`, errorFor(key))}
      />
    </Field>
  );

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      {duplicate && (
        <div role="alert" className="space-y-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <p>
            {duplicate.status === "current"
              ? `Someone with this name and date of birth already lives at ${duplicate.homeName}.`
              : `Someone with this name and date of birth moved out of ${duplicate.homeName}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {duplicate.status === "moved_out" && (
              <Button type="button" className="h-11 md:h-8" onClick={() => onOpenExisting(duplicate, { homeId: values.homeId, admittedOn: values.admittedOn })}>
                Move back in instead
              </Button>
            )}
            <Button type="button" variant="outline" className="h-11 md:h-8" onClick={() => onOpenExisting(duplicate, null)}>
              Open their record
            </Button>
            <Button type="button" variant="ghost" className="h-11 md:h-8" disabled={save.pending} onClick={() => submit(true)}>
              Add anyway
            </Button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        {text("firstName", "First name")}
        {text("lastName", "Last name")}
        <Field id="add-resident-dob" label="Date of birth" error={errorFor("dob")}>
          <Input
            id="add-resident-dob"
            type="date"
            className="h-11"
            value={values.dob}
            max={today}
            onChange={(e) => set("dob")(e.target.value)}
            disabled={save.pending}
            autoComplete="off"
            required
            {...fieldAria("add-resident-dob", errorFor("dob"))}
          />
        </Field>
        <Field id="add-resident-admittedOn" label="Move-in date" error={errorFor("admittedOn")}>
          <Input
            id="add-resident-admittedOn"
            type="date"
            className="h-11"
            value={values.admittedOn}
            max={today}
            onChange={(e) => set("admittedOn")(e.target.value)}
            disabled={save.pending}
            autoComplete="off"
            required
            {...fieldAria("add-resident-admittedOn", errorFor("admittedOn"))}
          />
        </Field>
      </div>
      <Field id="add-resident-homeId" label="Home" error={errorFor("homeId")}>
        <NativeSelect
          id="add-resident-homeId"
          className="h-11 w-full"
          value={values.homeId}
          onChange={(e) => set("homeId")(e.target.value)}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("add-resident-homeId", errorFor("homeId"))}
        >
          {homes.map((home) => (
            <NativeSelectOption key={home.id} value={home.id}>
              {home.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen}>
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <Field id="add-resident-preferredName" label="Goes by" optional error={errorFor("preferredName")}>
            <Input
              id="add-resident-preferredName"
              className="h-11"
              value={values.preferredName}
              onChange={(e) => set("preferredName")(e.target.value)}
              disabled={save.pending}
              autoComplete="off"
              {...fieldAria("add-resident-preferredName", errorFor("preferredName"))}
            />
          </Field>
          <Field id="add-resident-room" label="Room" optional error={errorFor("room")}>
            <Input
              id="add-resident-room"
              className="h-11"
              value={values.room}
              onChange={(e) => set("room")(e.target.value)}
              disabled={save.pending}
              autoComplete="off"
              {...fieldAria("add-resident-room", errorFor("room"))}
            />
          </Field>
          <Field id="add-resident-mhwinId" label="MHWIN ID" optional error={errorFor("mhwinId")}>
            <Input
              id="add-resident-mhwinId"
              className="h-11"
              value={values.mhwinId}
              onChange={(e) => set("mhwinId")(e.target.value)}
              disabled={save.pending}
              autoComplete="off"
              {...fieldAria("add-resident-mhwinId", errorFor("mhwinId"))}
            />
          </Field>
          <Field id="add-resident-serviceType" label="Service type" optional>
            <NativeSelect
              id="add-resident-serviceType"
              className="h-11 w-full"
              value={values.serviceType}
              onChange={(e) => set("serviceType")(e.target.value as ServiceType | "")}
              disabled={save.pending}
              autoComplete="off"
            >
              <NativeSelectOption value="">Not set</NativeSelectOption>
              <NativeSelectOption value="IDD">IDD</NativeSelectOption>
              <NativeSelectOption value="AMI">AMI</NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
        <CheckboxField
          id="add-resident-emergency"
          label="Emergency admission"
          hint="Gives more time for the first assessment plan and care agreement."
          checked={values.emergency}
          onChange={set("emergency")}
          disabled={save.pending}
        />
      </MoreOptions>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Adding…" : "Add resident"}
        </Button>
      </DialogFooter>
    </form>
  );
};
