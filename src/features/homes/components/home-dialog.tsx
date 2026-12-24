"use client";

import { useRef, type ComponentProps } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Home } from "../api/use-homes";
import { useCreateHome } from "../api/use-create-home";
import { useUpdateHome } from "../api/use-update-home";
import type { HomeInput } from "../validation";
import { HomeForm } from "./home-form";

interface HomeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The home to edit; leave out to add a new one.
  home?: Home;
  // Called with the saved name just before the dialog closes on success, so
  // `finalFocus` can already tell a save from a cancel.
  onSaved?: (name: string) => void;
  // Where focus goes when the dialog closes (Base UI Dialog.Popup).
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Add or edit a home. Focus starts in the name field. The form only mounts
// while open, so it starts fresh each time; on failure it stays open with the
// person's input. It can't be dismissed while a save is in flight.
export const HomeDialog = ({
  open,
  onOpenChange,
  home,
  onSaved,
  finalFocus,
}: HomeDialogProps) => {
  const { createHome, isPending: isCreating } = useCreateHome();
  const { updateHome, isPending: isUpdating } = useUpdateHome();
  const isPending = isCreating || isUpdating;
  const nameRef = useRef<HTMLInputElement>(null);

  const onOpenChangeUnlessSaving = (next: boolean) => {
    if (isPending) return;
    onOpenChange(next);
  };

  const onSubmit = async (input: HomeInput) => {
    if (home) {
      await updateHome(home._id, input);
    } else {
      await createHome(input);
    }
    onSaved?.(input.name);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSaving}>
      <DialogContent
        className="sm:max-w-md"
        initialFocus={nameRef}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>{home ? "Edit home" : "Add home"}</DialogTitle>
          <DialogDescription>
            {home
              ? "Changes apply to everyone in your organization."
              : "Each home has its own schedule and time zone."}
          </DialogDescription>
        </DialogHeader>
        <HomeForm
          layout="dialog"
          nameRef={nameRef}
          initialValues={home}
          submitLabel={home ? "Save changes" : "Add home"}
          pendingLabel={home ? "Saving…" : "Adding…"}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  );
};
