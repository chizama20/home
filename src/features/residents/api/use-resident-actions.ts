import { useMemo } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ContactInput, DetailsChange, FaceSheetChange, MoveBackIn, MoveOut, MoveToHome, NewResident } from "../types";

// Every resident write (admins; the server checks). Each rejects with the
// server's error for the dialog to show; blanks are already null.
export function useResidentActions() {
  const { orgId } = useCurrentOrg();
  const create = useMutation(api.residents.create);
  const updateFaceSheet = useMutation(api.residents.updateFaceSheet);
  const updateDetails = useMutation(api.residents.updateDetails);
  const moveOut = useMutation(api.residents.moveOut);
  const moveIn = useMutation(api.residents.moveIn);
  const moveToHome = useMutation(api.residents.moveToHome);
  const markEnteredInError = useMutation(api.residents.markEnteredInError);
  const addContact = useMutation(api.residentContacts.add);
  const updateContact = useMutation(api.residentContacts.update);
  const removeContact = useMutation(api.residentContacts.remove);

  return useMemo(() => {
    const opt = <T,>(value: T | null) => (value === null ? undefined : value);
    return {
      create: (r: NewResident, allowDuplicate: boolean) =>
        create({
          orgId,
          homeId: r.homeId as Id<"homes">,
          firstName: r.firstName,
          lastName: r.lastName,
          dob: r.dob,
          admittedOn: r.admittedOn,
          preferredName: opt(r.preferredName),
          room: opt(r.room),
          mhwinId: opt(r.mhwinId),
          serviceType: opt(r.serviceType),
          emergency: r.emergency || undefined,
          allowDuplicate: allowDuplicate || undefined,
        }),
      updateFaceSheet: (residentId: Id<"residents">, change: FaceSheetChange) =>
        updateFaceSheet({ orgId, residentId, ...change }),
      updateDetails: (residentId: Id<"residents">, change: DetailsChange) =>
        updateDetails({ orgId, residentId, ...change }),
      moveOut: (residentId: Id<"residents">, move: MoveOut) =>
        moveOut({
          orgId,
          residentId,
          dischargedOn: move.dischargedOn,
          dischargeTo: opt(move.dischargeTo),
          dischargeReason: opt(move.dischargeReason),
        }),
      moveIn: (residentId: Id<"residents">, move: MoveBackIn) =>
        moveIn({
          orgId,
          residentId,
          homeId: move.homeId as Id<"homes">,
          admittedOn: move.admittedOn,
          emergency: move.emergency || undefined,
        }),
      moveToHome: (residentId: Id<"residents">, move: MoveToHome) =>
        moveToHome({ orgId, residentId, homeId: move.homeId as Id<"homes">, movedOn: move.movedOn }),
      markEnteredInError: (residentId: Id<"residents">) => markEnteredInError({ orgId, residentId }),
      addContact: (residentId: Id<"residents">, input: ContactInput) => addContact({ orgId, residentId, ...input }),
      updateContact: (contactId: Id<"residentContacts">, input: ContactInput) =>
        updateContact({ orgId, contactId, ...input }),
      removeContact: (contactId: Id<"residentContacts">) => removeContact({ orgId, contactId }),
    };
  }, [orgId, create, updateFaceSheet, updateDetails, moveOut, moveIn, moveToHome, markEnteredInError, addContact, updateContact, removeContact]);
}
