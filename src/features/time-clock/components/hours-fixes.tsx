"use client";

import { useRef, useState, type ComponentProps } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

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
import { getErrorCode, getErrorField, getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { formatShiftRange } from "../../../../convex/lib/shiftFormat";
import { formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import { useFixDecisions } from "../api/use-punch-fixes";
import { dayAwareRange } from "../lib/hours-layout";
import {
  APPROVE_NOTE_CHIPS,
  approveFixFormOf,
  buildApproveFixArgs,
  LOCKED_TEXT,
  type ApproveFixForm,
} from "../lib/punch-edit";
import { EditPunchController, type PunchSaved } from "./punch-dialogs";
import { PunchNoteField } from "./punch-note-field";
import { PunchTimeField } from "./punch-time-field";

// Re-read the clock each minute (changed times can't be in the future).
const CLOCK_TICK_MS = 60_000;

type Times = { clockInAt: number; clockOutAt: number };

// requests.inbox → hoursFixes.items[number].
export type HoursFixItem = {
  _id: string;
  punchId: string;
  requesterName: string | null;
  active: boolean;
  homeName: string;
  timezone: string;
  punch: Times;
  requested: Times;
  scheduled: { startsAt: number; endsAt: number } | null;
  reason: string | null;
  // Inside an approved timesheet: it can only be denied (Step 9).
  locked: boolean;
};

const nameOf = (item: HoursFixItem) => item.requesterName ?? "Unnamed member";
// Times on another day than the punch's clock-in say which (an
// overnight end, a fix moving the clock-in to the day before).
const range = (t: Times, item: HoursFixItem) =>
  dayAwareRange(t.clockInAt, t.clockOutAt, item.timezone, localDateString(item.punch.clockInAt, item.timezone));
const dayOf = (item: HoursFixItem) => formatShortDate(localDateString(item.punch.clockInAt, item.timezone));

interface HoursFixesProps {
  items: readonly HoursFixItem[];
  truncated: boolean;
  // Where focus goes once the last fix is answered (the list has gone).
  fallbackFocus: () => HTMLElement | null;
}

type Active = { item: HoursFixItem; index: number };

// "Hours fixes" in the Requests inbox (Step 8b §5.6): staff asking to
// change a closed punch's times. Each shows the day and home, clocked
// against asked-for times, and Approve (a note; More options to change the
// times) or Deny. When the punch can't take the fix as asked (it changed,
// or the times no longer match its shift), the refusal offers Edit punch.
// Shown only when there are any.
export const HoursFixes = ({ items, truncated, fallbackFocus }: HoursFixesProps) => {
  const { approve, deny } = useFixDecisions();
  const [approving, setApproving] = useState<Active | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [editing, setEditing] = useState<Active | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const listRef = useRef<HTMLUListElement>(null);
  const track = (fixId: string) => (el: HTMLButtonElement | null) => {
    if (el === null) triggers.current.delete(fixId);
    else triggers.current.set(fixId, el);
  };
  const [denying, setDenying] = useState<string | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // After a decision: the fix's own Approve (cancelled, or still there),
  // else the one that took its place, else the one before, else the
  // fallback. As Clock-outs to check does.
  const focusAfter = (fixId: string, index: number): HTMLElement | true => {
    const own = triggers.current.get(fixId);
    if (own?.isConnected) return own;
    const actions = listRef.current?.querySelectorAll<HTMLElement>("[data-row-action]");
    const next = actions?.[Math.min(index, actions.length - 1)];
    return next ?? fallbackFocus() ?? true;
  };
  const focusSoon = (fixId: string, index: number) =>
    requestAnimationFrame(() => {
      const target = focusAfter(fixId, index);
      if (target !== true) target.focus();
    });

  if (items.length === 0 && notice === null) return null;

  const onDeny = (item: HoursFixItem, index: number) => {
    setNotice(null);
    setErrors({});
    setDenying(item._id);
    deny(item._id)
      .then(() => {
        setNotice(`Denied ${nameOf(item)}'s fix. Their hours stay as they were.`);
        focusSoon(item._id, index);
      })
      .catch((err: unknown) =>
        setErrors({ [item._id]: getErrorMessage(err, "Could not deny the fix. Try again.") }),
      )
      .finally(() => setDenying(null));
  };

  const openEdit = (active: Active) => {
    setApproveOpen(false);
    setEditing(active);
    setEditOpen(true);
  };

  const onEdited = (saved: PunchSaved) =>
    setNotice(
      saved.kind === "voided"
        ? `Voided ${saved.name}'s punch. Their fix request closed.`
        : `Saved. ${saved.name}'s fix request closed.`,
    );

  return (
    <section aria-labelledby="hours-fixes-heading" className="space-y-2">
      <h2 id="hours-fixes-heading" className="text-sm font-medium">
        Hours fixes{items.length > 0 && ` (${items.length}${truncated ? "+" : ""})`}
      </h2>
      <div role="status">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm break-words">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
      {items.length > 0 && (
        <ul ref={listRef} className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((item, index) => {
            const tz = item.timezone;
            const busy = denying === item._id;
            const who = `${nameOf(item)}, ${dayOf(item)}`;
            return (
              <li key={item._id} className="space-y-2 px-4 py-3">
                <p className="text-sm break-words">
                  <span className="font-medium">{nameOf(item)}</span>
                  <span className="text-muted-foreground">
                    {" · "}
                    {item.homeName} · {dayOf(item)}
                    {!item.active && " · No access"}
                  </span>
                </p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                  {item.scheduled !== null && (
                    <>
                      <dt className="text-muted-foreground">Scheduled</dt>
                      <dd className="tabular-nums">{formatShiftRange(item.scheduled.startsAt, item.scheduled.endsAt, tz)}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">Clocked</dt>
                  <dd className="tabular-nums">{range(item.punch, item)}</dd>
                  <dt className="text-muted-foreground">Asked for</dt>
                  <dd className="font-medium tabular-nums">{range(item.requested, item)}</dd>
                </dl>
                {item.reason !== null && <p className="text-xs break-words text-muted-foreground">“{item.reason}”</p>}
                {item.locked && <p className="text-xs text-muted-foreground">{LOCKED_TEXT}</p>}
                <div className="flex flex-wrap gap-2">
                  {!item.locked && (
                    <Button
                      ref={track(item._id)}
                      data-row-action
                      size="lg"
                      className="h-11 md:h-8"
                      disabled={busy}
                      aria-label={`Approve fix: ${who}`}
                      onClick={() => {
                        setNotice(null);
                        setErrors({});
                        setApproving({ item, index });
                        setApproveOpen(true);
                      }}
                    >
                      Approve
                    </Button>
                  )}
                  <Button
                    // Approved hours can only be denied: Deny is the row's
                    // action then.
                    ref={item.locked ? track(item._id) : undefined}
                    data-row-action={item.locked ? true : undefined}
                    variant="outline"
                    size="lg"
                    className="h-11 md:h-8"
                    disabled={busy}
                    aria-label={`Deny fix: ${who}`}
                    onClick={() => onDeny(item, index)}
                  >
                    {busy ? "Denying…" : "Deny"}
                  </Button>
                </div>
                {errors[item._id] !== undefined && <FormAlert>{errors[item._id]}</FormAlert>}
              </li>
            );
          })}
        </ul>
      )}
      {approving !== null && (
        <ApproveFixDialog
          key={approving.item._id}
          item={approving.item}
          stillOpen={items.some((i) => i._id === approving.item._id)}
          open={approveOpen}
          onOpenChange={setApproveOpen}
          onApprove={async (note, times) => {
            await approve(approving.item._id, note, times);
            setNotice(
              times === undefined
                ? `Approved ${nameOf(approving.item)}'s fix.`
                : `Approved ${nameOf(approving.item)}'s fix with your times.`,
            );
          }}
          onEditPunch={() => openEdit(approving)}
          finalFocus={() => focusAfter(approving.item._id, approving.index)}
        />
      )}
      {editing !== null && (
        <EditPunchController
          key={editing.item._id}
          punchId={editing.item.punchId}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={onEdited}
          finalFocus={() => focusAfter(editing.item._id, editing.index)}
        />
      )}
    </section>
  );
};

interface ApproveFixDialogProps {
  item: HoursFixItem;
  // Still waiting in the inbox (another admin may have answered it).
  stillOpen: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Rejects with the server error, shown here.
  onApprove: (note: string, times?: Times) => Promise<void>;
  onEditPunch: () => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

type ApproveErrors = Partial<Record<"clockInAt" | "clockOutAt" | "note" | "form", string>> & { conflict?: boolean };

// Approve a fix: what they asked for, a required note, and More options →
// Change times (starting from the asked-for times). It can't be dismissed
// while saving; on failure it stays open with the input.
const ApproveFixDialog = ({
  item,
  stillOpen,
  open,
  onOpenChange,
  onApprove,
  onEditPunch,
  finalFocus,
}: ApproveFixDialogProps) => {
  const now = useNow(CLOCK_TICK_MS);
  const [form, setForm] = useState<ApproveFixForm>(() => approveFixFormOf(item));
  const [errors, setErrors] = useState<ApproveErrors>({});
  const [busy, setBusy] = useState(false);
  const tz = item.timezone;

  const update = (next: Partial<ApproveFixForm>, clears: "clockInAt" | "clockOutAt" | "note") => {
    setForm((prev) => ({ ...prev, ...next }));
    setErrors((prev) => {
      const rest = { ...prev };
      delete rest[clears];
      delete rest.form;
      return rest;
    });
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const built = buildApproveFixArgs(item, form, now);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    onApprove(built.args.note, built.args.times)
      // Stays busy while it closes: the fix has left the inbox, and
      // "Another admin already answered" must not flash on the way out.
      .then(() => onOpenChange(false))
      .catch((err: unknown) => {
        setBusy(false);
        const field = getErrorField(err);
        const message = getErrorMessage(err, "Could not approve the fix. Try again.");
        if (field === "note" || field === "clockInAt" || field === "clockOutAt") {
          setErrors({ [field]: message });
        } else {
          setErrors({ form: message, conflict: getErrorCode(err) === "CONFLICT" });
        }
      });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Approve this fix?</DialogTitle>
          <DialogDescription className="break-words">
            {nameOf(item)} · {item.homeName} · {dayOf(item)}
          </DialogDescription>
        </DialogHeader>
        <form className="@container space-y-4" onSubmit={submit} noValidate>
          {!stillOpen && !busy ? (
            <FormAlert>Another admin already answered this request.</FormAlert>
          ) : errors.form !== undefined && (
            <FormAlert
              action={
                errors.conflict ? (
                  <Button
                    type="button"
                    variant="link"
                    className="h-11 px-0 text-destructive md:h-auto"
                    onClick={onEditPunch}
                  >
                    Edit punch
                  </Button>
                ) : undefined
              }
            >
              {errors.form}
            </FormAlert>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Clocked</dt>
            <dd className="tabular-nums">{range(item.punch, item)}</dd>
            <dt className="text-muted-foreground">Asked for</dt>
            <dd className="font-medium tabular-nums">{range(item.requested, item)}</dd>
          </dl>

          <div className="space-y-3">
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="-ml-2 h-11 md:h-8"
              aria-expanded={form.changing}
              aria-controls={form.changing ? "approve-fix-times" : undefined}
              disabled={busy}
              onClick={() => setForm((prev) => ({ ...prev, changing: !prev.changing }))}
            >
              More options
              <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", form.changing && "rotate-180")} />
            </Button>
            {form.changing && (
              <div id="approve-fix-times" className="space-y-3">
                <p className="text-xs text-muted-foreground">Change times: approve with these instead.</p>
                <PunchTimeField
                  id="approve-fix-in"
                  label="Clock-in"
                  value={form.clockIn}
                  onChange={(clockIn) => update({ clockIn }, "clockInAt")}
                  timeZone={tz}
                  error={errors.clockInAt ?? null}
                  disabled={busy}
                />
                <PunchTimeField
                  id="approve-fix-out"
                  label="Clock-out"
                  value={form.clockOut}
                  onChange={(clockOut) => update({ clockOut }, "clockOutAt")}
                  timeZone={tz}
                  error={errors.clockOutAt ?? null}
                  disabled={busy}
                />
              </div>
            )}
          </div>

          <PunchNoteField
            id="approve-fix-note"
            chips={APPROVE_NOTE_CHIPS}
            value={form.note}
            onChange={(note) => update({ note }, "note")}
            error={errors.note ?? null}
            disabled={busy}
          />

          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" size="lg" className="h-11" />}
              disabled={busy}
            >
              Cancel
            </DialogClose>
            <Button type="submit" size="lg" className="h-11" disabled={busy || !stillOpen}>
              {busy ? "Approving…" : "Approve fix"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
