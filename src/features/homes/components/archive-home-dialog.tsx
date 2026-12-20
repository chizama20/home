"use client";

import { useState, type ComponentProps } from "react";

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
import { FormAlert } from "@/components/form-alert";
import { getErrorMessage } from "@/lib/errors";
import type { Home } from "../api/use-homes";
import { useArchiveHome } from "../api/use-archive-home";

interface ArchiveHomeDialogProps {
  home: Home;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called just before the dialog closes on success, so `finalFocus` can
  // already tell an archive from a cancel.
  onArchived: (name: string) => void;
  // Where focus goes when the dialog closes (Base UI AlertDialog.Popup).
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// Confirm step before archiving. The server refuses the last active home;
// that and any other failure show here, and the dialog stays open.
export const ArchiveHomeDialog = ({
  home,
  open,
  onOpenChange,
  onArchived,
  finalFocus,
}: ArchiveHomeDialogProps) => {
  const { archiveHome, isPending } = useArchiveHome();
  const [error, setError] = useState<string | null>(null);

  const onOpenChangeAndReset = (next: boolean) => {
    if (isPending) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const onConfirm = () => {
    setError(null);
    archiveHome(home._id)
      .then(() => {
        onArchived(home.name);
        onOpenChange(false);
      })
      .catch((err: unknown) =>
        setError(getErrorMessage(err, "Could not archive the home. Try again.")),
      );
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChangeAndReset}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive {home.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It will no longer appear in the home switcher or in Settings. Its
            history is kept.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Archiving…" : "Archive home"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
