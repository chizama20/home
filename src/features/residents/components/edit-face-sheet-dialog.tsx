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
import { Textarea } from "@/components/ui/textarea";
import { FACE_SHEET_HINT, faceSheetErrors, SHORT_TEXT_MAX, type FaceSheetValues } from "../lib/resident-copy";
import type { AllergyStatus, DnrStatus, FaceSheet, FaceSheetChange } from "../types";
import { Field, fieldAria } from "@/components/form/field";
import { useSave } from "@/components/form/use-save";

interface EditFaceSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sheet: FaceSheet;
  onSave: (change: FaceSheetChange) => Promise<void>;
}

const FIELDS = ["preferredName", "room", "dnrStatus", "allergyStatus", "allergies", "diet", "mobility"] as const;
type FieldKey = (typeof FIELDS)[number];
const blankToNull = (value: string) => (value.trim() === "" ? null : value.trim());

// Admins edit the Need to know facts. The title is generic on purpose:
// no resident name in anything a browser might keep (titles, history).
export const EditFaceSheetDialog = ({ open, onOpenChange, sheet, onSave }: EditFaceSheetDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Edit need to know</DialogTitle>
        <DialogDescription>Every staff member at the home sees this.</DialogDescription>
      </DialogHeader>
      <EditFaceSheetForm sheet={sheet} onSave={onSave} onDone={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>
);

const EditFaceSheetForm = ({ sheet, onSave, onDone }: Pick<EditFaceSheetDialogProps, "sheet" | "onSave"> & { onDone: () => void }) => {
  const [values, setValues] = useState<FaceSheetValues>({
    preferredName: sheet.preferredName ?? "",
    room: sheet.room ?? "",
    dnrStatus: sheet.dnrStatus,
    allergyStatus: sheet.allergyStatus,
    allergies: sheet.allergies ?? "",
    diet: sheet.diet ?? "",
    mobility: sheet.mobility ?? "",
  });
  const [checked, setChecked] = useState(false);
  const save = useSave(FIELDS, "Could not save. Try again.");
  const local = faceSheetErrors(values);
  const errorFor = (key: FieldKey) => (checked ? local[key] : undefined) ?? save.fieldError(key);

  const set = <K extends keyof FaceSheetValues>(key: K) => (value: FaceSheetValues[K]) => {
    save.clear();
    setValues((was) => ({ ...was, [key]: value }));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const firstBad = FIELDS.find((key) => local[key]);
    if (firstBad) {
      document.getElementById(`face-sheet-${firstBad}`)?.focus();
      return;
    }
    save.run(
      () =>
        onSave({
          preferredName: blankToNull(values.preferredName),
          room: blankToNull(values.room),
          dnrStatus: values.dnrStatus,
          allergyStatus: values.allergyStatus,
          allergies: values.allergyStatus === "has_allergies" ? blankToNull(values.allergies) : null,
          diet: blankToNull(values.diet),
          mobility: blankToNull(values.mobility),
        }),
      onDone,
    );
  };

  const note = (key: "allergies" | "diet" | "mobility", label: string) => (
    <Field id={`face-sheet-${key}`} label={label} optional={key !== "allergies"} hint={FACE_SHEET_HINT} error={errorFor(key)}>
      <Textarea
        id={`face-sheet-${key}`}
        value={values[key]}
        maxLength={SHORT_TEXT_MAX}
        onChange={(e) => set(key)(e.target.value)}
        disabled={save.pending}
        autoComplete="off"
        {...fieldAria(`face-sheet-${key}`, errorFor(key), true)}
      />
    </Field>
  );

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <Field id="face-sheet-dnrStatus" label="DNR" error={errorFor("dnrStatus")}>
        <NativeSelect
          id="face-sheet-dnrStatus"
          className="h-11 w-full"
          value={values.dnrStatus}
          onChange={(e) => set("dnrStatus")(e.target.value as DnrStatus)}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("face-sheet-dnrStatus", errorFor("dnrStatus"))}
        >
          <NativeSelectOption value="not_recorded">Not recorded yet</NativeSelectOption>
          <NativeSelectOption value="dnr">DNR: has a signed order</NativeSelectOption>
          <NativeSelectOption value="no_dnr">No DNR</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field id="face-sheet-allergyStatus" label="Allergies" error={errorFor("allergyStatus")}>
        <NativeSelect
          id="face-sheet-allergyStatus"
          className="h-11 w-full"
          value={values.allergyStatus}
          onChange={(e) => set("allergyStatus")(e.target.value as AllergyStatus)}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("face-sheet-allergyStatus", errorFor("allergyStatus"))}
        >
          <NativeSelectOption value="not_recorded">Not recorded yet</NativeSelectOption>
          <NativeSelectOption value="none_known">No known allergies</NativeSelectOption>
          <NativeSelectOption value="has_allergies">Has allergies</NativeSelectOption>
        </NativeSelect>
      </Field>
      {values.allergyStatus === "has_allergies" && note("allergies", "Which allergies")}
      {note("diet", "Diet")}
      {note("mobility", "Mobility")}
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <Field id="face-sheet-preferredName" label="Goes by" optional error={errorFor("preferredName")}>
          <Input
            id="face-sheet-preferredName"
            className="h-11"
            value={values.preferredName}
            onChange={(e) => set("preferredName")(e.target.value)}
            disabled={save.pending}
            autoComplete="off"
            {...fieldAria("face-sheet-preferredName", errorFor("preferredName"))}
          />
        </Field>
        <Field id="face-sheet-room" label="Room" optional error={errorFor("room")}>
          <Input
            id="face-sheet-room"
            className="h-11"
            value={values.room}
            onChange={(e) => set("room")(e.target.value)}
            disabled={save.pending}
            autoComplete="off"
            {...fieldAria("face-sheet-room", errorFor("room"))}
          />
        </Field>
      </div>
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
