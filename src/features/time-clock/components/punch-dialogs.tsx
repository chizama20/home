"use client";

import { useMemo, type ComponentProps } from "react";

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
import { useHomes } from "@/features/homes/api/use-homes";
import { useWeek } from "@/features/shifts/api/use-week";
import { useMembers } from "@/features/team/api/use-members";
import { getErrorMessage } from "@/lib/errors";
import { useNow } from "@/lib/use-now";
import { formatShortDate, localDateString } from "../../../../convex/lib/localTime";
import type { Id } from "../../../../convex/_generated/dataModel";
import { usePunch, usePunchEdits, type PunchDetail } from "../api/use-punch-edit";
import { orderAddPeople, type EditablePunch, type ShiftChoice } from "../lib/punch-edit";
import { AddPunchDialog, type AddPunchPerson } from "./add-punch-dialog";
import { dayAwareRange } from "../lib/hours-layout";
import { PunchEditDialog, type PunchHome } from "./punch-edit-dialog";
import { PunchHistory } from "./punch-history";

type FinalFocus = ComponentProps<typeof DialogContent>["finalFocus"];

// Shifts that end while the dialog is open join the list each minute.
const CLOCK_TICK_MS = 60_000;

// punches.get as the edit form reads it (a removed punch can't be edited).
const editableOf = (p: PunchDetail): (EditablePunch & { memberId: string }) | null =>
  p.status === "voided"
    ? null
    : {
        punchId: p.punchId,
        memberId: p.memberId,
        status: p.status,
        clockInAt: p.clockInAt,
        ...(p.clockOutAt === null ? {} : { clockOutAt: p.clockOutAt }),
        homeId: p.homeId,
        ...(p.shiftId === null ? {} : { shiftId: p.shiftId }),
        timezone: p.timezone,
        editCount: p.editCount,
        editsLength: p.editsLength,
        locked: p.locked,
      };

export type PunchSaved = { kind: "saved" | "voided"; name: string; hadFix: boolean };

interface EditPunchControllerProps {
  punchId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // After a save or void: who, and whether a staff fix on it was closed.
  onSaved?: (saved: PunchSaved) => void;
  finalFocus?: FinalFocus;
}

// Edit punch from a row (admin Time page, a fix in Requests; timesheets
// later): loads the punch (punches.get) into the edit dialog with its
// homes, shift choices and history. One dialog throughout: a placeholder
// while loading, the error in words if it can't open.
export const EditPunchController = ({ punchId, open, onOpenChange, onSaved, finalFocus }: EditPunchControllerProps) => {
  const { data, error } = usePunch(open ? punchId : null);
  const { data: activeHomes } = useHomes();
  const { edit, voidPunch } = usePunchEdits();

  const homes = useMemo<PunchHome[]>(() => {
    const list: PunchHome[] = (activeHomes ?? []).map((h) => ({ _id: h._id, name: h.name }));
    // An archived home stays offered for the punch already there.
    if (data !== undefined && data.homeArchived && !list.some((h) => h._id === data.homeId)) {
      list.push({ _id: data.homeId, name: data.homeName, archived: true });
    }
    return list;
  }, [activeHomes, data]);

  const editable = data === undefined || activeHomes === undefined ? null : editableOf(data);
  const loadError =
    error !== null
      ? getErrorMessage(error, "Could not open this punch. Try again.")
      : data !== undefined && editable === null
        ? "This punch can't be edited."
        : null;
  const name = data?.name ?? "Unnamed member";
  const hadFix = data?.pendingFix != null;

  return (
    <PunchEditDialog
      punch={editable}
      loadError={loadError}
      personName={data === undefined ? "Loading…" : name}
      homes={homes}
      shifts={data?.shiftChoices ?? []}
      history={data?.history ?? []}
      open={open}
      onOpenChange={onOpenChange}
      onSave={async (args) => {
        await edit(args);
        onSaved?.({ kind: "saved", name, hadFix });
      }}
      onVoid={async (id, expected, note) => {
        await voidPunch(id, expected, note);
        onSaved?.({ kind: "voided", name, hadFix });
      }}
      finalFocus={finalFocus}
    />
  );
};

interface PunchHistoryControllerProps {
  punchId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: FinalFocus;
}

// A removed punch's history, read-only (Show removed → History).
export const PunchHistoryController = ({ punchId, open, onOpenChange, finalFocus }: PunchHistoryControllerProps) => {
  const { data, error } = usePunch(open ? punchId : null);
  const { data: activeHomes } = useHomes();
  const homeName = (homeId: string) =>
    homeId === data?.homeId ? data.homeName : (activeHomes?.find((h) => h._id === homeId)?.name ?? "Another home");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Removed punch</DialogTitle>
          <DialogDescription className="break-words tabular-nums">
            {data === undefined
              ? "Loading…"
              : `${data.name ?? "Unnamed member"} · ${dayAwareRange(data.clockInAt, data.clockOutAt, data.timezone)}`}
          </DialogDescription>
        </DialogHeader>
        {error !== null ? (
          <FormAlert>{getErrorMessage(error, "Could not load this punch. Try again.")}</FormAlert>
        ) : data === undefined ? (
          <div aria-busy="true" className="space-y-2">
            <span role="status" className="sr-only">
              Loading the history
            </span>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : (
          <PunchHistory
            entries={data.history}
            current={{
              homeId: data.homeId,
              ...(data.shiftId === null ? {} : { shiftId: data.shiftId }),
              clockInAt: data.clockInAt,
              ...(data.clockOutAt === null ? {} : { clockOutAt: data.clockOutAt }),
            }}
            timeZone={data.timezone}
            homeName={homeName}
          />
        )}
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />}>
            Close
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

interface AddPunchControllerProps {
  // The home and week showing (and the home's zone): the form starts there
  // and offers that week's ended, published shifts at that home.
  homeId: string;
  timezone: string;
  weekStart: string;
  // Chosen before opening, or null for a person picker.
  person: AddPunchPerson | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // "Added a punch for Jane Doe, Tue, Dec 1".
  onAdded?: (text: string) => void;
  finalFocus?: FinalFocus;
}

// "Add a punch" (admin Time page): someone forgot to clock in at all.
// Loads the people (only while open; active and deactivated, those with a
// shift nobody clocked in to first) and the week's shifts that have ended
// for "Use scheduled times".
export const AddPunchController = ({
  homeId,
  timezone,
  weekStart,
  person,
  open,
  onOpenChange,
  onAdded,
  finalFocus,
}: AddPunchControllerProps) => {
  const now = useNow(CLOCK_TICK_MS);
  const { data: homes } = useHomes();
  const picking = open && person === null;
  const { data: active } = useMembers("active", picking);
  const { data: deactivated } = useMembers("deactivated", picking);
  const { data: week } = useWeek(open ? (homeId as Id<"homes">) : null, weekStart);
  const { add } = usePunchEdits();

  const shifts = useMemo<ShiftChoice[]>(
    () =>
      (week?.shifts ?? []).flatMap((s) =>
        s.status === "published" && s.memberId !== null && s.endsAt <= now
          ? [
              {
                shiftId: s._id,
                memberId: s.memberId,
                homeId,
                startsAt: s.startsAt,
                endsAt: s.endsAt,
                punched: s.hasPunches === true,
              },
            ]
          : [],
      ),
    [week, homeId, now],
  );
  const people = useMemo<AddPunchPerson[] | undefined>(() => {
    if (active === undefined || deactivated === undefined) return undefined;
    const list = [...active.members, ...deactivated.members].map((m) => ({
      memberId: m._id,
      name: m.name ?? m.email ?? "Unnamed member",
      active: m.status === "active",
    }));
    return orderAddPeople(list, shifts);
  }, [active, deactivated, shifts]);
  const homeList = useMemo(
    () => homes?.map((h) => ({ _id: h._id, name: h.name, timezone: h.timezone })),
    [homes],
  );

  return (
    <AddPunchDialog
      person={person}
      people={people}
      homes={homeList}
      defaultHomeId={homeId}
      defaultTimezone={timezone}
      shifts={shifts}
      open={open}
      onOpenChange={onOpenChange}
      onAdd={async (args) => {
        await add(args);
        const name = person?.name ?? people?.find((p) => p.memberId === args.memberId)?.name ?? "them";
        const zone = homeList?.find((h) => h._id === args.homeId)?.timezone ?? timezone;
        onAdded?.(`Added a punch for ${name}, ${formatShortDate(localDateString(args.clockInAt, zone))}.`);
      }}
      finalFocus={finalFocus}
    />
  );
};
