import { usePaginatedQuery, useQuery } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { AdminContact, FaceSheet, ResidentDetails } from "../types";

// The Residents reads. Each takes `granted` from the view grant and stays
// skipped until then. Errors throw to the Residents error boundary, which
// offers "Open the resident again" for a lost grant (FORBIDDEN).

const REGISTER_PAGE = 25;
const ACCESS_PAGE = 20;
const ORG_ACCESS_PAGE = 50;

// The home's current residents, by last name (staff and admins).
export function useResidentList(homeId: Id<"homes">, granted: boolean) {
  const { orgId } = useCurrentOrg();
  return useQuery(api.residents.list, granted ? { orgId, homeId } : "skip");
}

// The home's register, newest admission first (admins).
export function useRegister(homeId: Id<"homes">, granted: boolean) {
  const { orgId } = useCurrentOrg();
  return usePaginatedQuery(api.residents.register, granted ? { orgId, homeId } : "skip", {
    initialNumItems: REGISTER_PAGE,
  });
}

export const REGISTER_PAGE_SIZE = REGISTER_PAGE;

// One resident's face sheet, and for admins the admin-only details. The
// contacts are merged by contactId so admins edit email and address too.
export function useResidentProfile(residentId: Id<"residents"> | null, granted: boolean) {
  const { orgId, role } = useCurrentOrg();
  const on = granted && residentId !== null;
  const sheet = useQuery(api.residents.faceSheet, on ? { orgId, residentId } : "skip");
  const details = useQuery(api.residents.details, on && role === "admin" ? { orgId, residentId } : "skip");
  const loading = sheet === undefined || (role === "admin" && details === undefined);
  return { sheet, details, contacts: sheet === undefined ? [] : mergeContacts(sheet, details), loading };
}

export function mergeContacts(sheet: FaceSheet, details: ResidentDetails | undefined): AdminContact[] {
  const extra = new Map(details?.contacts.map((c) => [c.contactId, c]));
  return sheet.contacts.map((contact) => ({
    ...contact,
    email: extra.get(contact.contactId)?.email ?? null,
    address: extra.get(contact.contactId)?.address ?? null,
  }));
}

// "Recent access" on a profile (admins).
export function useRecentAccess(residentId: Id<"residents"> | null, granted: boolean) {
  const { orgId } = useCurrentOrg();
  return usePaginatedQuery(
    api.residentAccess.forResident,
    granted && residentId !== null ? { orgId, residentId } : "skip",
    { initialNumItems: ACCESS_PAGE },
  );
}

// The org access log (admins; no grant: it shows names, never face-sheet data).
export function useOrgAccessLog() {
  const { orgId } = useCurrentOrg();
  return usePaginatedQuery(api.residentAccess.forOrg, { orgId }, { initialNumItems: ORG_ACCESS_PAGE });
}

export const ORG_ACCESS_PAGE_SIZE = ORG_ACCESS_PAGE;
export const ACCESS_PAGE_SIZE = ACCESS_PAGE;
