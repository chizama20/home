import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../convex/_generated/api";

// The residents API's shapes, from the generated types (convex/residents.ts,
// residentContacts.ts, residentAccess.ts). Calendar dates are "YYYY-MM-DD"
// strings, never instants.

import type {
  AllergyStatus,
  ContactRole,
  DischargeReason,
  DnrStatus,
  InsuranceType,
  ServiceType,
} from "../../../convex/lib/residentRules";
import type { DocumentType } from "../../../convex/lib/residentDocumentRules";

export type {
  AllergyStatus,
  ContactRole,
  DischargeReason,
  DnrStatus,
  InsuranceType,
  ResidentStatus,
  ServiceType,
} from "../../../convex/lib/residentRules";

export type ResidentListRow = FunctionReturnType<typeof api.residents.list>["rows"][number];
export type FaceSheet = FunctionReturnType<typeof api.residents.faceSheet>;
export type FaceSheetContact = FaceSheet["contacts"][number];
export type ResidentDetails = FunctionReturnType<typeof api.residents.details>;
export type ResidentStay = ResidentDetails["stays"][number];
// A contact as admins see it: the face sheet's fields plus details' email
// and address, merged by contactId.
export type AdminContact = FaceSheetContact & { email: string | null; address: string | null };
export type RegisterRow = FunctionReturnType<typeof api.residents.register>["page"][number];
export type ResidentAccessRow = FunctionReturnType<typeof api.residentAccess.forResident>["page"][number];
export type OrgAccessRow = FunctionReturnType<typeof api.residentAccess.forOrg>["page"][number];
export type AccessKind = ResidentAccessRow["kind"];

// What the forms hand to the writes (blanks already null).

export type NewResident = {
  firstName: string;
  lastName: string;
  dob: string;
  admittedOn: string;
  homeId: string;
  preferredName: string | null;
  room: string | null;
  mhwinId: string | null;
  serviceType: ServiceType | null;
  emergency: boolean;
};

// residents.updateFaceSheet: null clears a field.
export type FaceSheetChange = {
  preferredName: string | null;
  room: string | null;
  dnrStatus: DnrStatus;
  allergyStatus: AllergyStatus;
  allergies: string | null;
  diet: string | null;
  mobility: string | null;
};

// residents.updateDetails: null clears a field.
export type DetailsChange = {
  mhwinId: string | null;
  serviceType: ServiceType | null;
  insuranceTypes: InsuranceType[] | null;
  // The identity extras ("More details"); null clears them all.
  details: ResidentDetails["details"] | null;
  // Sent only when changed: null = the org default, "none" = no CMHSP.
  fundingAgencyKey?: string | null;
};

export type ContactInput = {
  role: ContactRole;
  name: string;
  organization: string | null;
  phone: string | null;
  altPhone: string | null;
  email: string | null;
  address: string | null;
  isEmergency: boolean;
};

export type MoveOut = {
  dischargedOn: string;
  dischargeTo: string | null;
  dischargeReason: DischargeReason | null;
};
export type MoveToHome = { homeId: string; movedOn: string };
export type MoveBackIn = { homeId: string; admittedOn: string; emergency: boolean };

// Step 10b.
export type StaffDocument = FaceSheet["documents"][number];
export type AdminDocument = ResidentDetails["documents"][number];
export type ResidentWeight = ResidentDetails["weights"][number];
export type ComplianceInputs = ResidentDetails["compliance"];
export type { DocumentContentType, DocumentType, VoidReason } from "../../../convex/lib/residentDocumentRules";

// What the upload form hands over; the file is uploaded on submit.
export type NewDocument = {
  file: File;
  type: DocumentType;
  completedOn: string;
  title: string | null;
  // Only for a new document; a replacement inherits it.
  staffCanView: boolean | null;
  replaces: { documentId: string; how: "newer" | "wrongFile" } | null;
};
