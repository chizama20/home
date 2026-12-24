"use client";

import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";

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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Home } from "@/features/homes/api/use-homes";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import type { Member } from "../api/use-members";
import { useSetPrimaryHome } from "../api/use-set-primary-home";
import { memberName } from "../lib/member-copy";

interface PrimaryHomeDialogProps {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with the chosen home (null: none) just before the dialog closes
  // on success.
  onSaved: (home: Home | null) => void;
  // Where focus goes when the dialog closes (Base UI Dialog.Popup).
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Set or clear an active member's primary home. Focus starts on the picker.
// The form only mounts while open, so it starts from the member's current
// home each time; on failure it stays open with the choice. It can't be
// dismissed while saving.
export const PrimaryHomeDialog = ({
  member,
  open,
  onOpenChange,
  onSaved,
  finalFocus,
}: PrimaryHomeDialogProps) => {
  const { setPrimaryHome, isPending } = useSetPrimaryHome();
  const selectRef = useRef<HTMLSelectElement>(null);

  const onOpenChangeUnlessSaving = (next: boolean) => {
    if (isPending) return;
    onOpenChange(next);
  };

  // Always sent, even when it looks unchanged: the row may be stale, and an
  // archived home reads as none here but is still set on the server.
  const onSubmit = async (home: Home | null) => {
    await setPrimaryHome(member._id, home?._id ?? null);
    onSaved(home);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSaving}>
      <DialogContent className="sm:max-w-md" initialFocus={selectRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="break-words">
            {member.isSelf ? "Your primary home" : `Primary home for ${memberName(member)}`}
          </DialogTitle>
          <DialogDescription>
            The default home in the schedule and home switcher.
          </DialogDescription>
        </DialogHeader>
        <PrimaryHomeForm
          member={member}
          isPending={isPending}
          onSubmit={onSubmit}
          selectRef={selectRef}
        />
      </DialogContent>
    </Dialog>
  );
};

interface PrimaryHomeFormProps {
  member: Member;
  isPending: boolean;
  // Rejects with the server error, which the form shows in place.
  onSubmit: (home: Home | null) => Promise<unknown>;
  selectRef: RefObject<HTMLSelectElement | null>;
}

type ServerError = { field: "primaryHomeId" | "form"; message: string };

const HOME_UNAVAILABLE = "That home is no longer available. Choose another.";

// The server tags an archived home with the primaryHomeId field; a home
// removed from the org comes back NOT_FOUND. Everything else (e.g. the
// member was deactivated meanwhile) belongs to the whole form.
function toServerError(err: unknown): ServerError {
  if (getErrorField(err) === "primaryHomeId") {
    return { field: "primaryHomeId", message: getErrorMessage(err, HOME_UNAVAILABLE) };
  }
  return { field: "form", message: getErrorMessage(err, "Could not save the home. Try again.") };
}

const PrimaryHomeForm = ({ member, isPending, onSubmit, selectRef }: PrimaryHomeFormProps) => {
  const { homes } = useCurrentHome();
  const current = member.primaryHome;
  const [homeId, setHomeId] = useState<string>(
    current !== null && !current.archived ? current._id : "",
  );
  const [serverError, setServerError] = useState<ServerError | null>(null);

  // A home archived while the dialog is open drops out of the list, and the
  // selection with it.
  const selectedHome = homes?.find((home) => home._id === homeId) ?? null;
  const fieldMessage = serverError?.field === "primaryHomeId" ? serverError.message : null;
  const showHint = member.role === "staff" && selectedHome === null && homes !== undefined;
  const describedBy =
    [fieldMessage && "member-home-error", showHint && "member-home-hint"]
      .filter(Boolean)
      .join(" ") || undefined;

  // Focus after the picker re-enables, not inside the rejected promise.
  useEffect(() => {
    if (serverError?.field === "primaryHomeId") selectRef.current?.focus();
  }, [serverError, selectRef]);

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError(null);
    onSubmit(selectedHome).catch((err: unknown) => setServerError(toServerError(err)));
  };

  return (
    <form className="space-y-5" onSubmit={onFormSubmit} noValidate>
      {serverError?.field === "form" && <FormAlert>{serverError.message}</FormAlert>}

      <div className="space-y-1.5">
        <label htmlFor="member-home" className="text-sm font-medium">
          Primary home
        </label>
        <NativeSelect
          ref={selectRef}
          id="member-home"
          size="lg"
          className="w-full"
          value={selectedHome?._id ?? ""}
          onChange={(e) => {
            setHomeId(e.target.value);
            setServerError(null);
          }}
          disabled={isPending || homes === undefined}
          aria-invalid={fieldMessage !== null}
          aria-describedby={describedBy}
        >
          <NativeSelectOption value="">
            {homes === undefined ? "Loading homes…" : "No primary home"}
          </NativeSelectOption>
          {homes?.map((home) => (
            <NativeSelectOption key={home._id} value={home._id}>
              {home.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {fieldMessage && (
          <p id="member-home-error" className="text-xs text-destructive">
            {fieldMessage}
          </p>
        )}
        {showHint && (
          <p id="member-home-hint" className="text-xs text-muted-foreground">
            Without one, the schedule and home switcher open on the first home.
          </p>
        )}
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={isPending || homes === undefined}>
          {isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
};
