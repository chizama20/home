"use client";

import { useState, type ComponentProps, type FormEvent } from "react";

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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getErrorMessage } from "@/lib/errors";
import { localDateString } from "../../../../convex/lib/localTime";
import { calendarDate, DISCHARGE_REASON_LABELS, moveDateError, SHORT_TEXT_MAX } from "../lib/resident-copy";
import type { DischargeReason, MoveBackIn, MoveOut, MoveToHome } from "../types";
import { CheckboxField } from "@/components/form/checkbox-field";
import { Field, fieldAria } from "@/components/form/field";
import { MoreOptions } from "@/components/form/more-options";
import { useSave } from "@/components/form/use-save";

// The three ways a resident leaves a home's list: Move out, Move to
// another home, and (for a record added by mistake) Entered in error.
// Dates are limited by "today" where the move happens: the resident's home
// for a move out, the new home for a move or a move back in (the server
// checks the same).

export type TargetHome = { id: string; name: string; timezone: string };

const todayAt = (homes: readonly TargetHome[], homeId: string, now: number) => {
  const home = homes.find((h) => h.id === homeId);
  return localDateString(now, home?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
};

const REASONS = Object.entries(DISCHARGE_REASON_LABELS).map(([value, label]) => ({ value: value as DischargeReason, label }));

interface MoveOutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // "Tess" (the name they go by): the dialog is on screen only.
  firstName: string;
  admittedOn: string;
  today: string;
  onMoveOut: (move: MoveOut) => Promise<void>;
}

export const MoveOutDialog = ({ open, onOpenChange, firstName, admittedOn, today, onMoveOut }: MoveOutDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Move {firstName} out</DialogTitle>
        <DialogDescription>
          Their record stays in the register. Keep the 30-day discharge notice in the record (Documents).
        </DialogDescription>
      </DialogHeader>
      <MoveOutForm admittedOn={admittedOn} today={today} onMoveOut={onMoveOut} onDone={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>
);

const MOVE_OUT_FIELDS = ["dischargedOn", "dischargeTo"] as const;

const MoveOutForm = ({
  admittedOn,
  today,
  onMoveOut,
  onDone,
}: Pick<MoveOutDialogProps, "admittedOn" | "today" | "onMoveOut"> & { onDone: () => void }) => {
  const [dischargedOn, setDischargedOn] = useState(today);
  const [dischargeTo, setDischargeTo] = useState("");
  const [reason, setReason] = useState<DischargeReason | "">("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const save = useSave(MOVE_OUT_FIELDS, "Could not move them out. Try again.");
  const dateError = (checked ? moveDateError(dischargedOn, admittedOn, today) : null) ?? save.fieldError("dischargedOn");
  const toError = save.fieldError("dischargeTo");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (moveDateError(dischargedOn, admittedOn, today)) {
      document.getElementById("move-out-date")?.focus();
      return;
    }
    save.run(
      () =>
        onMoveOut({
          dischargedOn,
          dischargeTo: dischargeTo.trim() || null,
          dischargeReason: reason || null,
        }),
      onDone,
    );
  };

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <Field id="move-out-date" label="Move-out date" error={dateError ?? undefined}>
        <Input
          id="move-out-date"
          type="date"
          className="h-11"
          value={dischargedOn}
          min={admittedOn}
          max={today}
          onChange={(e) => {
            save.clear();
            setDischargedOn(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          required
          {...fieldAria("move-out-date", dateError ?? undefined)}
        />
      </Field>
      <Field id="move-out-to" label="Where they went" optional error={toError}>
        <Input
          id="move-out-to"
          className="h-11"
          value={dischargeTo}
          maxLength={SHORT_TEXT_MAX}
          onChange={(e) => {
            save.clear();
            setDischargeTo(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("move-out-to", toError)}
        />
      </Field>
      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen}>
        <Field id="move-out-reason" label="Reason" optional>
          <NativeSelect
            id="move-out-reason"
            className="h-11 w-full"
            value={reason}
            onChange={(e) => setReason(e.target.value as DischargeReason | "")}
            disabled={save.pending}
            autoComplete="off"
          >
            <NativeSelectOption value="">Not set</NativeSelectOption>
            {REASONS.map((r) => (
              <NativeSelectOption key={r.value} value={r.value}>
                {r.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </MoreOptions>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Moving out…" : "Move out"}
        </Button>
      </DialogFooter>
    </form>
  );
};

interface MoveHomeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  firstName: string;
  // The other active homes (never the current one).
  homes: readonly TargetHome[];
  admittedOn: string;
  now: number;
  onMove: (move: MoveToHome) => Promise<void>;
}

export const MoveHomeDialog = ({ open, onOpenChange, firstName, homes, admittedOn, now, onMove }: MoveHomeDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Move {firstName} to another home</DialogTitle>
        <DialogDescription>
          One record moves with them. Both homes&apos; registers show the stay. The assessment plan and care agreement
          start again at the new home.
        </DialogDescription>
      </DialogHeader>
      {homes.length === 0 ? (
        <>
          <p className="text-sm text-muted-foreground">There&apos;s no other home to move to. Add one in Settings first.</p>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />}>Close</DialogClose>
          </DialogFooter>
        </>
      ) : (
        <MoveHomeForm homes={homes} admittedOn={admittedOn} now={now} onMove={onMove} onDone={() => onOpenChange(false)} />
      )}
    </DialogContent>
  </Dialog>
);

const MOVE_HOME_FIELDS = ["homeId", "movedOn"] as const;

const MoveHomeForm = ({
  homes,
  admittedOn,
  now,
  onMove,
  onDone,
}: Pick<MoveHomeDialogProps, "homes" | "admittedOn" | "now" | "onMove"> & { onDone: () => void }) => {
  const [homeId, setHomeId] = useState(homes[0].id);
  const today = todayAt(homes, homeId, now);
  const [movedOn, setMovedOn] = useState(today);
  const [checked, setChecked] = useState(false);
  // The server checks the stay dates as the open stay's move-out.
  const save = useSave(MOVE_HOME_FIELDS, "Could not move them. Try again.", {
    dischargedOn: "movedOn",
    admittedOn: "movedOn",
  });
  const dateError = (checked ? moveDateError(movedOn, admittedOn, today) : null) ?? save.fieldError("movedOn");
  const homeError = save.fieldError("homeId");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (moveDateError(movedOn, admittedOn, today)) {
      document.getElementById("move-home-date")?.focus();
      return;
    }
    save.run(() => onMove({ homeId, movedOn }), onDone);
  };

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <Field id="move-home-home" label="New home" error={homeError}>
        <NativeSelect
          id="move-home-home"
          className="h-11 w-full"
          value={homeId}
          onChange={(e) => {
            save.clear();
            setHomeId(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("move-home-home", homeError)}
        >
          {homes.map((home) => (
            <NativeSelectOption key={home.id} value={home.id}>
              {home.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id="move-home-date" label="Moving date" error={dateError ?? undefined}>
        <Input
          id="move-home-date"
          type="date"
          className="h-11"
          value={movedOn}
          min={admittedOn}
          max={today}
          onChange={(e) => {
            save.clear();
            setMovedOn(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          required
          {...fieldAria("move-home-date", dateError ?? undefined)}
        />
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Moving…" : "Move"}
        </Button>
      </DialogFooter>
    </form>
  );
};

interface MoveBackInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  firstName: string;
  // Active homes, the one they left first.
  homes: readonly TargetHome[];
  // Their last move-out: the new move-in can't be earlier.
  lastMovedOut: string | null;
  now: number;
  // Prefilled from the add form when "Move back in instead" was chosen.
  initial?: { homeId: string; admittedOn: string };
  onMoveIn: (move: MoveBackIn) => Promise<void>;
}

// A moved-out resident moves back in (the same record, a new stay).
export const MoveBackInDialog = ({
  open,
  onOpenChange,
  firstName,
  homes,
  lastMovedOut,
  now,
  initial,
  onMoveIn,
}: MoveBackInDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Move {firstName} back in</DialogTitle>
        <DialogDescription>Their record, contacts and history carry over.</DialogDescription>
      </DialogHeader>
      <MoveBackInForm
        homes={homes}
        lastMovedOut={lastMovedOut}
        now={now}
        initial={initial}
        onMoveIn={onMoveIn}
        onDone={() => onOpenChange(false)}
      />
    </DialogContent>
  </Dialog>
);

const MOVE_IN_FIELDS = ["homeId", "admittedOn"] as const;

const MoveBackInForm = ({
  homes,
  lastMovedOut,
  now,
  initial,
  onMoveIn,
  onDone,
}: Pick<MoveBackInDialogProps, "homes" | "lastMovedOut" | "now" | "initial" | "onMoveIn"> & { onDone: () => void }) => {
  const [homeId, setHomeId] = useState(
    initial && homes.some((h) => h.id === initial.homeId) ? initial.homeId : (homes[0]?.id ?? ""),
  );
  const today = todayAt(homes, homeId, now);
  const [admittedOn, setAdmittedOn] = useState(initial?.admittedOn ?? today);
  const [emergency, setEmergency] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const save = useSave(MOVE_IN_FIELDS, "Could not move them back in. Try again.");
  const localError = (() => {
    if (lastMovedOut === null) return moveDateError(admittedOn, "0000-01-01", today);
    if (admittedOn !== "" && admittedOn < lastMovedOut) return `Pick ${calendarDate(lastMovedOut)} or later (their last move-out)`;
    return moveDateError(admittedOn, lastMovedOut, today);
  })();
  const dateError = (checked ? localError : null) ?? save.fieldError("admittedOn");
  const homeError = save.fieldError("homeId");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (localError) {
      document.getElementById("move-in-date")?.focus();
      return;
    }
    save.run(() => onMoveIn({ homeId, admittedOn, emergency }), onDone);
  };

  return (
    <form className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
      {save.formError && <FormAlert>{save.formError}</FormAlert>}
      <Field id="move-in-home" label="Home" error={homeError}>
        <NativeSelect
          id="move-in-home"
          className="h-11 w-full"
          value={homeId}
          onChange={(e) => {
            save.clear();
            setHomeId(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          {...fieldAria("move-in-home", homeError)}
        >
          {homes.map((home) => (
            <NativeSelectOption key={home.id} value={home.id}>
              {home.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id="move-in-date" label="Move-in date" error={dateError ?? undefined}>
        <Input
          id="move-in-date"
          type="date"
          className="h-11"
          value={admittedOn}
          min={lastMovedOut ?? undefined}
          max={today}
          onChange={(e) => {
            save.clear();
            setAdmittedOn(e.target.value);
          }}
          disabled={save.pending}
          autoComplete="off"
          required
          {...fieldAria("move-in-date", dateError ?? undefined)}
        />
      </Field>
      <MoreOptions open={moreOpen} onOpenChange={setMoreOpen}>
        <CheckboxField
          id="move-in-emergency"
          label="Emergency admission"
          hint="Gives more time for the first assessment plan and care agreement."
          checked={emergency}
          onChange={setEmergency}
          disabled={save.pending}
        />
      </MoreOptions>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={save.pending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={save.pending}>
          {save.pending ? "Moving in…" : "Move back in"}
        </Button>
      </DialogFooter>
    </form>
  );
};

interface EnteredInErrorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
  // Where focus goes when the dialog closes.
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// For a record added by mistake (wrong person, a duplicate). Hidden from
// lists and registers, never deleted. The server refuses once the
// resident has records ("This resident has records. Move them out
// instead."); that shows here and the dialog stays open.
export const EnteredInErrorDialog = ({ open, onOpenChange, onConfirm, finalFocus }: EnteredInErrorDialogProps) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (pending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const confirm = () => {
    setPending(true);
    setError(null);
    onConfirm()
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(getErrorMessage(err, "Could not mark it. Try again.")))
      .finally(() => setPending(false));
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Mark as entered in error?</AlertDialogTitle>
          <AlertDialogDescription>
            Only for a record added by mistake, such as the wrong person or a duplicate. It disappears from the list and
            the register. It isn&apos;t deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" size="lg" className="h-11" onClick={confirm} disabled={pending}>
            {pending ? "Marking…" : "Mark as entered in error"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
