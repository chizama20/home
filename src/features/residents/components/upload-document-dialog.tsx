"use client";

import { useRef, useState, type ChangeEvent, type ComponentProps, type FormEvent } from "react";
import { CameraIcon, FileUpIcon } from "lucide-react";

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
import { defaultStaffCanView } from "../../../../convex/lib/residentDocumentRules";
import {
  DOCUMENT_TITLE_MAX,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPES,
  documentInSentence,
  fileProblem,
  fileSize,
} from "../lib/documents";
import type { AdminDocument, DocumentType, NewDocument } from "../types";
import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";

const ACCEPT = "application/pdf,image/jpeg,image/png";

interface UploadDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Replacing this document; null adds a new one.
  replacing: AdminDocument | null;
  // The home's local date and the resident's birth date: the date limits.
  today: string;
  dob: string;
  // Uploads and records it; rejects with the server's error.
  onSave: (doc: NewDocument) => Promise<void>;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

const FIELDS = ["how", "documentType", "completedOn", "file", "title"] as const;

// Add a document (or replace one). Type, date, file; the title and "Staff
// can view" wait under More options. Nothing is uploaded until Save.
export const UploadDocumentDialog = ({
  open,
  onOpenChange,
  replacing,
  today,
  dob,
  onSave,
  finalFocus,
}: UploadDocumentDialogProps) => {
  // While uploading, Escape and outside clicks don't close the dialog.
  const [saving, setSaving] = useState(false);
  const save = (doc: NewDocument) => {
    setSaving(true);
    return onSave(doc).finally(() => setSaving(false));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next || !saving) && onOpenChange(next)}>
      <DialogContent finalFocus={finalFocus} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{replacing ? `Replace ${documentInSentence(replacing)}` : "Add document"}</DialogTitle>
          <DialogDescription>A PDF, JPG or PNG under 15 MB.</DialogDescription>
        </DialogHeader>
        <UploadForm replacing={replacing} today={today} dob={dob} onSave={save} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
};

type UploadFormProps = Pick<UploadDocumentDialogProps, "replacing" | "today" | "dob" | "onSave"> & {
  onDone: () => void;
};

const UploadForm = ({ replacing, today, dob, onSave, onDone }: UploadFormProps) => {
  const [how, setHow] = useState<"newer" | "wrongFile" | null>(null);
  const [type, setType] = useState<DocumentType | "">(replacing?.type ?? "");
  const [completedOn, setCompletedOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState(replacing?.title ?? "");
  const [staffCanView, setStaffCanView] = useState<boolean | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);
  const save = useSave(FIELDS, "Could not add the document. Try again.");

  const staffDefault = type === "" ? false : defaultStaffCanView(type);
  const local: Partial<Record<(typeof FIELDS)[number], string>> = {
    ...(replacing && how === null && { how: "Choose one" }),
    ...(type === "" && { documentType: "Pick a type" }),
    ...(completedOn === "" || completedOn > today
      ? { completedOn: "Enter today or an earlier date" }
      : completedOn < dob
        ? { completedOn: "The date is before the date of birth" }
        : {}),
    ...(file === null
      ? { file: "Take a photo or choose a file" }
      : fileProblem(file)
        ? { file: fileProblem(file)! }
        : {}),
    ...(type === "other" && title.trim() === "" && { title: "Give it a short name" }),
    ...(title.trim().length > DOCUMENT_TITLE_MAX && {
      title: `Keep it to ${DOCUMENT_TITLE_MAX} characters or fewer`,
    }),
  };
  // A file that can't be used says so as soon as it's picked.
  const shown = (key: (typeof FIELDS)[number]) => checked || (key === "file" && file !== null);
  const errorFor = (key: (typeof FIELDS)[number]) => (shown(key) ? local[key] : undefined) ?? save.fieldError(key);
  const unusable = file !== null && fileProblem(file) !== null;

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    save.clear();
    setFile(e.target.files?.[0] ?? null);
    // Picking the same file again (after fixing it) still fires a change.
    e.target.value = "";
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const firstBad = FIELDS.find((key) => local[key]);
    if (firstBad) {
      if (firstBad === "title" && type !== "other") setMoreOpen(true);
      const target = firstBad === "how" ? "upload-how-newer" : `upload-${firstBad}`;
      requestAnimationFrame(() => document.getElementById(target)?.focus());
      return;
    }
    save.run(
      () =>
        onSave({
          file: file!,
          type: type as DocumentType,
          completedOn,
          title: title.trim() === "" ? null : title.trim(),
          staffCanView: replacing ? null : (staffCanView ?? staffDefault),
          replaces: replacing && how ? { documentId: replacing.documentId, how } : null,
        }),
      onDone,
    );
  };

  const titleField = (
    <Field
      id="upload-title"
      label="Title"
      optional={type !== "other"}
      hint="A short name. Don't type medical details."
      error={errorFor("title")}
    >
      <Input
        id="upload-title"
        className="h-11"
        value={title}
        maxLength={DOCUMENT_TITLE_MAX}
        onChange={(e) => {
          save.clear();
          setTitle(e.target.value);
        }}
        disabled={save.pending}
        autoComplete="off"
        {...fieldAria("upload-title", errorFor("title"), true)}
      />
    </Field>
  );

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}

      {replacing && (
        <fieldset className="space-y-1" aria-describedby={errorFor("how") ? "upload-how-error" : undefined}>
          <legend className="text-sm font-medium">Is this a newer version, or was the old one the wrong file?</legend>
          {(
            [
              ["newer", "Newer version", "The old one stays, listed as earlier."],
              ["wrongFile", "Wrong file", "The old one is removed."],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              htmlFor={`upload-how-${value}`}
              className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm"
            >
              <input
                id={`upload-how-${value}`}
                type="radio"
                name="upload-how"
                className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
                checked={how === value}
                onChange={() => setHow(value)}
                disabled={save.pending}
                autoComplete="off"
              />
              <span className="space-y-0.5">
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </label>
          ))}
          {errorFor("how") && (
            <p id="upload-how-error" className="text-xs text-destructive">
              {errorFor("how")}
            </p>
          )}
        </fieldset>
      )}

      {!replacing && (
        <Field id="upload-documentType" label="Type" error={errorFor("documentType")}>
          <NativeSelect
            id="upload-documentType"
            className="h-11 w-full"
            value={type}
            onChange={(e) => {
              save.clear();
              setType(e.target.value as DocumentType | "");
              setStaffCanView(null);
            }}
            disabled={save.pending}
            autoComplete="off"
            {...fieldAria("upload-documentType", errorFor("documentType"))}
          >
            <NativeSelectOption value="">Pick a type</NativeSelectOption>
            {DOCUMENT_TYPES.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {DOCUMENT_TYPE_LABELS[t]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}

      <Field id="upload-completedOn" label="Date signed or completed" error={errorFor("completedOn")}>
        <Input
          id="upload-completedOn"
          type="date"
          className="h-11"
          value={completedOn}
          min={dob}
          max={today}
          onChange={(e) => {
            save.clear();
            setCompletedOn(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          required
          {...fieldAria("upload-completedOn", errorFor("completedOn"))}
        />
      </Field>

      <div className="space-y-1.5">
        <p id="upload-file-label" className="text-sm font-medium">
          File
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            id="upload-file"
            type="button"
            variant="outline"
            size="lg"
            className="h-11"
            onClick={() => photoRef.current?.click()}
            disabled={save.pending}
            aria-describedby={`upload-file-hint upload-file-status${errorFor("file") ? " upload-file-error" : ""}`}
          >
            <CameraIcon aria-hidden="true" />
            Take photo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11"
            onClick={() => chooseRef.current?.click()}
            disabled={save.pending}
            aria-describedby={`upload-file-hint upload-file-status${errorFor("file") ? " upload-file-error" : ""}`}
          >
            <FileUpIcon aria-hidden="true" />
            Choose file
          </Button>
        </div>
        <input
          ref={photoRef}
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={pick}
        />
        <input
          ref={chooseRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={pick}
        />
        <p id="upload-file-status" className="text-sm break-words" aria-live="polite">
          {file === null
            ? ""
            : unusable
              ? "Can't use this file."
              : `Ready: ${file.type === "application/pdf" ? "PDF" : "photo"}, ${fileSize(file.size)}`}
        </p>
        <p id="upload-file-hint" className="text-xs text-muted-foreground">
          Several pages? Use your phone&apos;s scanner to make one PDF.
        </p>
        {errorFor("file") && (
          <p id="upload-file-error" className="text-xs text-destructive">
            {errorFor("file")}
          </p>
        )}
      </div>

      {type === "other" && titleField}

      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen}>
        {type !== "other" && titleField}
        {!replacing && (
          <CheckboxField
            id="upload-staffCanView"
            label="Staff can view"
            hint={
              type === "dnrOrder"
                ? "On for DNR orders: staff must be able to see it in a crisis."
                : "Staff at the home can open it from the face sheet."
            }
            checked={staffCanView ?? staffDefault}
            onChange={setStaffCanView}
            disabled={save.pending}
          />
        )}
        {replacing && <p className="text-sm text-muted-foreground">Who can view it stays the same as before.</p>}
      </MoreOptions>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={save.pending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Uploading…" : replacing ? "Replace" : "Add document"}
        </Button>
      </DialogFooter>
    </form>
  );
};
