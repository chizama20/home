"use client";

import { useState, type ComponentProps } from "react";
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react";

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
import { Skeleton } from "@/components/ui/skeleton";
import { keepPreviousList, type KeptList } from "@/features/shifts/lib/open-shifts-query";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { TimeOffRow } from "../api/use-inbox";
import {
  useApprovePreview,
  useApproveTimeOff,
  type ApprovePreview,
  type ApproveResult,
} from "../api/use-time-off-decisions";
import {
  affectedShiftsLead,
  approveTimeOffNote,
  approveTimeOffTitle,
  clockedInShiftsLead,
  gapText,
  keepShiftsHint,
} from "../lib/inbox";
import type { Who } from "../lib/request-copy";

// Affected shifts listed before "and N more".
const SHIFTS_SHOWN = 8;

// What the server says when the schedule moved under the dialog.
const TOO_MANY = "Too many shifts in this range. Approve a shorter request.";

interface ApproveTimeOffDialogProps {
  request: TimeOffRow;
  // When the dialog opened (the preview's clock), or null while closed.
  openedAt: number | null;
  // A new number each opening, so its choices start fresh.
  session: number;
  // A message to open with (e.g. a one-tap approve the server refused).
  notice: string | null;
  onClose: () => void;
  // Re-reads the preview at a fresh clock (after the schedule changed).
  onRefresh: () => void;
  onApproved: (result: ApproveResult) => void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
}

// "Approve Jo Park's time off Dec 24–26?": what approving does before it
// does it. Their shifts then become open shifts (or, behind More options,
// stay assigned), and any home left with nobody on duty shows as an amber
// warning. Confirming sends back the shifts shown here; if the schedule
// changed meanwhile, the server refuses, the preview is read again and
// the message says to review it.
export const ApproveTimeOffDialog = ({
  request,
  openedAt,
  session,
  notice,
  onClose,
  onRefresh,
  onApproved,
  finalFocus,
}: ApproveTimeOffDialogProps) => {
  const open = openedAt !== null;
  const { approveTimeOff, isPending } = useApproveTimeOff();
  const live = useApprovePreview(open ? request._id : null, openedAt ?? 0);
  // Keep this opening's last preview up while the dialog animates closed
  // or re-reads it; a new opening starts from its skeleton.
  const [kept, setKept] = useState<KeptList<ApprovePreview>>(null);
  const shown = keepPreviousList(live.error ?? live.data, kept, `${request._id}:${session}`);
  const note = approveTimeOffNote(request);
  if (shown.kept !== kept) setKept(shown.kept);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="break-words">{approveTimeOffTitle(request)}</DialogTitle>
          {note !== null && <DialogDescription>{note}</DialogDescription>}
        </DialogHeader>
        <ApproveBody
          key={session}
          preview={shown.data}
          ready={live.data !== undefined}
          error={shown.error}
          isPending={isPending}
          who={request}
          notice={notice}
          onConfirm={async (keepShifts) => {
            const preview = live.data;
            if (preview === undefined) return;
            const result = await approveTimeOff(
              request._id,
              preview.shifts.map((s) => s._id),
              keepShifts,
            );
            onApproved(result);
            onClose();
          }}
          onRefresh={onRefresh}
        />
      </DialogContent>
    </Dialog>
  );
};

interface ApproveBodyProps {
  preview: ApprovePreview | undefined;
  // The preview is this opening's own (not the last one kept up while
  // loading), so Approve sends the shifts as they are now.
  ready: boolean;
  error: Error | null;
  isPending: boolean;
  who: Who;
  notice: string | null;
  // Rejects with the server's refusal.
  onConfirm: (keepShifts: boolean) => Promise<void>;
  onRefresh: () => void;
}

const ApproveBody = ({
  preview,
  ready,
  error,
  isPending,
  who,
  notice,
  onConfirm,
  onRefresh,
}: ApproveBodyProps) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [keep, setKeep] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(notice);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setRefusal(null);
    onConfirm(keep).catch((err: unknown) => {
      setRefusal(getErrorMessage(err, "Could not approve this. Try again."));
      // The schedule may have moved: read it again at a fresh clock.
      onRefresh();
    });
  };

  const canApprove = ready && preview !== undefined && preview.decidable && !preview.tooManyShifts;
  const shifts = preview?.shifts ?? [];
  const clockedIn = preview?.clockedInShifts ?? [];
  const gaps = keep ? [] : (preview?.coverageGaps ?? []);

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      {refusal !== null && <FormAlert>{refusal}</FormAlert>}

      {error !== null ? (
        <FormAlert>{getErrorMessage(error, "Could not load what this would change. Try again.")}</FormAlert>
      ) : preview === undefined ? (
        <div aria-busy="true" className="space-y-2">
          <span role="status" className="sr-only">
            Loading their shifts
          </span>
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      ) : !preview.decidable ? (
        <p className="text-sm text-muted-foreground">This request is no longer waiting for an answer.</p>
      ) : preview.tooManyShifts ? (
        <FormAlert>{TOO_MANY}</FormAlert>
      ) : (
        <>
          {(shifts.length > 0 || clockedIn.length === 0) && (
            <div className="space-y-2">
              <p className="text-sm">{affectedShiftsLead(shifts.length, keep, who)}</p>
              <ShiftList shifts={shifts} />
            </div>
          )}

          {clockedIn.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm">{clockedInShiftsLead(clockedIn.length)}</p>
              <ShiftList shifts={clockedIn} />
            </div>
          )}

          {(gaps.length > 0 || (!keep && preview.truncated)) && (
            <div className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm">
              <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="min-w-0 space-y-1 break-words">
                {gaps.map((gap) => (
                  <p key={`${gap.homeId}:${gap.startsAt}`}>{gapText(gap)}</p>
                ))}
                {preview.truncated && (
                  <p className="text-muted-foreground">
                    Some homes have too many shifts then to check everything. Look at the schedule
                    too.
                  </p>
                )}
              </div>
            </div>
          )}

          {shifts.length > 0 && (
            <div>
              <Button
                type="button"
                variant="ghost"
                className="-ml-2 h-11 text-primary md:h-8"
                aria-expanded={moreOpen}
                aria-controls={moreOpen ? "time-off-more" : undefined}
                onClick={() => setMoreOpen((prev) => !prev)}
                disabled={isPending}
              >
                More options
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn("transition-transform", moreOpen && "rotate-180")}
                />
              </Button>
              {moreOpen && (
                <div id="time-off-more" className="mt-1 space-y-1">
                  <label
                    htmlFor="time-off-keep"
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"
                  >
                    <input
                      id="time-off-keep"
                      type="checkbox"
                      className="size-4 shrink-0 cursor-pointer accent-primary"
                      checked={keep}
                      onChange={(e) => setKeep(e.target.checked)}
                      disabled={isPending}
                      aria-describedby="time-off-keep-hint"
                    />
                    Keep them assigned
                  </label>
                  <p id="time-off-keep-hint" className="text-xs text-muted-foreground">
                    {keepShiftsHint(who)}
                  </p>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="lg" className="h-11" />}
          disabled={isPending}
        >
          {preview !== undefined && !preview.decidable ? "Close" : "Cancel"}
        </DialogClose>
        {(preview === undefined || preview.decidable) && (
          <Button type="submit" size="lg" className="h-11" disabled={isPending || !canApprove}>
            {isPending ? "Approving…" : "Approve time off"}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
};

type PreviewShift = ApprovePreview["shifts"][number];

// Shifts in the preview, the first SHIFTS_SHOWN then "and N more".
const ShiftList = ({ shifts }: { shifts: readonly PreviewShift[] }) =>
  shifts.length === 0 ? null : (
    <ul className="divide-y divide-border rounded-md border border-border">
      {shifts.slice(0, SHIFTS_SHOWN).map((shift) => (
        <li key={shift._id} className="px-3 py-2 text-sm break-words tabular-nums">
          {shift.when}
          <span className="text-muted-foreground">
            {" · "}
            {shift.homeName}
            {shift.status === "draft" && " · Draft"}
          </span>
        </li>
      ))}
      {shifts.length > SHIFTS_SHOWN && (
        <li className="px-3 py-2 text-sm text-muted-foreground">and {shifts.length - SHIFTS_SHOWN} more</li>
      )}
    </ul>
  );
