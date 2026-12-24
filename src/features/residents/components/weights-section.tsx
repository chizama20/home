"use client";

import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { getErrorMessage } from "@/lib/errors";
import { weightFlag } from "../lib/compliance-view";
import { calendarDate } from "../lib/resident-copy";
import { poundsText, weightErrors, weightLine } from "../lib/weights";
import type { ComplianceInputs, ResidentWeight } from "../types";
import { Field, fieldAria } from "@/components/form/field";
import { useSave } from "@/components/form/use-save";
import { ToneBadge } from "./resident-badges";

interface WeightsSectionProps {
  weights: readonly ResidentWeight[];
  compliance: ComplianceInputs;
  // First move-in (the earliest weight date) and the home's today.
  firstAdmittedOn: string | null;
  today: string;
  // Only current residents are weighed.
  canAdd: boolean;
  onAdd: (measuredOn: string, pounds: number) => Promise<void>;
  onRemove: (weight: ResidentWeight) => Promise<void>;
}

// Monthly weights (R 400.691(1)(g)): the latest first, this month's flag
// beside the heading, and Add weight. A mistyped one is removed.
export const WeightsSection = ({ weights, compliance, firstAdmittedOn, today, canAdd, onAdd, onRemove }: WeightsSectionProps) => {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ResidentWeight | null>(null);
  // While a weight saves, Escape and outside clicks don't close the dialog.
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const removed = useRef(false);
  const flag = weightFlag(compliance, today);
  const canAddHere = canAdd && firstAdmittedOn !== null;

  const add = (measuredOn: string, pounds: number) => {
    setSaving(true);
    return onAdd(measuredOn, pounds).finally(() => setSaving(false));
  };

  return (
    <section aria-labelledby="resident-weights" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="resident-weights" ref={headingRef} tabIndex={-1} className="text-sm font-semibold outline-none">
            Weights
          </h3>
          {flag && <ToneBadge tone={flag.chip.tone}>{flag.chip.label}</ToneBadge>}
        </div>
        {canAddHere && (
          <Button ref={addRef} variant="outline" className="h-11 md:h-8" onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" />
            Add weight
          </Button>
        )}
      </div>
      {weights.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          {canAddHere ? "No weights yet. Weigh once a month." : "No weights recorded."}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
          {weights.map((weight) => (
            <li key={weight.weightId} className="flex items-center justify-between gap-2 px-4 py-1.5">
              <span className="tabular-nums">{weightLine(weight)}</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 md:size-8"
                onClick={() => {
                  removed.current = false;
                  setRemoving(weight);
                }}
                aria-label={`Remove ${poundsText(weight.pounds)} on ${calendarDate(weight.measuredOn)}`}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {firstAdmittedOn && (
        <Dialog open={adding} onOpenChange={(open) => (open || !saving) && setAdding(open)}>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Add weight</DialogTitle>
              <DialogDescription>In pounds, as read on the scale.</DialogDescription>
            </DialogHeader>
            <AddWeightForm firstAdmittedOn={firstAdmittedOn} today={today} onAdd={add} onDone={() => setAdding(false)} />
          </DialogContent>
        </Dialog>
      )}

      <RemoveWeightDialog
        weight={removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        onRemove={(weight) =>
          onRemove(weight).then(() => {
            removed.current = true;
          })
        }
        // The row's button is gone after a removal: land on Add weight, or
        // the heading when there's no Add.
        finalFocus={() => (removed.current ? (addRef.current ?? headingRef.current) : true)}
      />
    </section>
  );
};

const FIELDS = ["pounds", "measuredOn"] as const;

const AddWeightForm = ({
  firstAdmittedOn,
  today,
  onAdd,
  onDone,
}: {
  firstAdmittedOn: string;
  today: string;
  onAdd: (measuredOn: string, pounds: number) => Promise<void>;
  onDone: () => void;
}) => {
  const [pounds, setPounds] = useState("");
  const [measuredOn, setMeasuredOn] = useState(today);
  const [checked, setChecked] = useState(false);
  const save = useSave(FIELDS, "Could not add the weight. Try again.");
  const local = weightErrors({ pounds, measuredOn }, firstAdmittedOn, today);
  const errorFor = (key: (typeof FIELDS)[number]) => (checked ? local.errors[key] : undefined) ?? save.fieldError(key);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const firstBad = FIELDS.find((key) => local.errors[key]);
    if (firstBad || local.pounds === null) {
      document.getElementById(`weight-${firstBad ?? "pounds"}`)?.focus();
      return;
    }
    const value = local.pounds;
    save.run(() => onAdd(measuredOn, value), onDone);
  };

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <Field id="weight-pounds" label="Pounds" error={errorFor("pounds")}>
          <Input
            id="weight-pounds"
            inputMode="decimal"
            className="h-11"
            value={pounds}
            onChange={(e) => {
              save.clear();
              setPounds(e.target.value);
            }}
            disabled={save.pending}
            autoComplete="off"
            required
            {...fieldAria("weight-pounds", errorFor("pounds"))}
          />
        </Field>
        <Field id="weight-measuredOn" label="Date" error={errorFor("measuredOn")}>
          <Input
            id="weight-measuredOn"
            type="date"
            className="h-11"
            value={measuredOn}
            min={firstAdmittedOn}
            max={today}
            onChange={(e) => {
              save.clear();
              setMeasuredOn(e.target.value);
            }}
            disabled={save.pending}
            autoComplete="off"
            required
            {...fieldAria("weight-measuredOn", errorFor("measuredOn"))}
          />
        </Field>
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Adding…" : "Add weight"}
        </Button>
      </DialogFooter>
    </form>
  );
};

const RemoveWeightDialog = ({
  weight,
  onOpenChange,
  onRemove,
  finalFocus,
}: {
  weight: ResidentWeight | null;
  onOpenChange: (open: boolean) => void;
  onRemove: (weight: ResidentWeight) => Promise<void>;
  finalFocus: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (weight === null) return;
    setPending(true);
    setError(null);
    onRemove(weight)
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(getErrorMessage(err, "Could not remove it. Try again.")))
      .finally(() => setPending(false));
  };

  return (
    <AlertDialog
      open={weight !== null}
      onOpenChange={(open) => {
        if (pending) return;
        if (!open) setError(null);
        onOpenChange(open);
      }}
    >
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this weight?</AlertDialogTitle>
          <AlertDialogDescription>
            {weight ? `${weightLine(weight)}. ` : ""}For a weight typed wrong. Add the right one after.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" size="lg" className="h-11" onClick={confirm} disabled={pending}>
            {pending ? "Removing…" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
