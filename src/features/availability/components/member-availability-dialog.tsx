"use client";

import { useState, type ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useMemberAvailability } from "../api/use-member-availability";
import type { AvailabilityData } from "../api/use-my-availability";
import { AvailabilityEditor, AvailabilitySkeleton } from "./availability-editor";

interface MemberAvailabilityDialogProps {
  memberId: Id<"members">;
  // "Jo Park", as the Team row names them.
  name: string;
  // The admin's own row: the form speaks to them ("Your hours").
  isSelf: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with the confirmation just before the dialog closes on success.
  onSaved: (text: string) => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// Team → a person → "Availability" (admins): the same form as My
// availability, for someone else. Loads only while open. On failure it
// stays open with the admin's input; it can't be dismissed while saving.
export const MemberAvailabilityDialog = ({
  memberId,
  name,
  isSelf,
  open,
  onOpenChange,
  onSaved,
  finalFocus,
}: MemberAvailabilityDialogProps) => {
  const { data } = useMemberAvailability(memberId, open);
  // The last load, so the form stays put while the dialog animates out
  // (the query is skipped once closed). Keyed per member by the caller.
  const [last, setLast] = useState<AvailabilityData | null>(null);
  if (data !== undefined && data !== last) setLast(data);
  const shown = data ?? (open ? undefined : (last ?? undefined));
  const [busy, setBusy] = useState(false);

  const onOpenChangeUnlessSaving = (next: boolean) => {
    if (busy) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChangeUnlessSaving}>
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="break-words">
            {isSelf ? "Your availability" : `${name}'s availability`}
          </DialogTitle>
          <DialogDescription>
            {isSelf ? "When you're" : "When they're"} usually free to work. Shown when building the
            schedule.
          </DialogDescription>
        </DialogHeader>
        {shown === undefined ? (
          <AvailabilitySkeleton label="Loading hours" />
        ) : (
          <AvailabilityEditor
            data={shown}
            memberId={memberId}
            who={isSelf ? null : name}
            onSaved={(text) => {
              onSaved(text);
              onOpenChange(false);
            }}
            cancel={
              <DialogClose
                render={<Button type="button" variant="outline" size="lg" className="h-11 md:h-9" />}
                disabled={busy}
              >
                Cancel
              </DialogClose>
            }
            onBusyChange={setBusy}
            idPrefix="member-availability"
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
