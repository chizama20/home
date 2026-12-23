// Convex validators for the resident tables and functions (Step 10a). The
// literal lists mirror the const arrays in lib/residentRules.ts; the type
// checks at the bottom fail the build if the two drift apart.
import { v, type Infer } from "convex/values";
import type {
  AdmissionKind,
  AllergyStatus,
  ContactRole,
  DischargeKind,
  DischargeReason,
  DnrStatus,
  InsuranceType,
  MaritalStatus,
  ResidentStatus,
  ServiceType,
} from "./residentRules";
import type { DocumentContentType, DocumentType, VoidReason } from "./residentDocumentRules";

export const residentStatusValidator = v.union(
  v.literal("current"),
  v.literal("moved_out"),
  v.literal("entered_in_error"),
);

export const dnrStatusValidator = v.union(v.literal("not_recorded"), v.literal("dnr"), v.literal("no_dnr"));

export const allergyStatusValidator = v.union(
  v.literal("not_recorded"),
  v.literal("none_known"),
  v.literal("has_allergies"),
);

export const serviceTypeValidator = v.union(v.literal("IDD"), v.literal("AMI"));

export const insuranceTypeValidator = v.union(
  v.literal("medicaid"),
  v.literal("medicare"),
  v.literal("private"),
  v.literal("va"),
  v.literal("other"),
);

export const maritalStatusValidator = v.union(
  v.literal("single"),
  v.literal("married"),
  v.literal("divorced"),
  v.literal("widowed"),
  v.literal("other"),
);

// The R 400.691(1)(a) extras behind "More details" (admin only).
export const residentDetailsValidator = v.object({
  maritalStatus: v.optional(maritalStatusValidator),
  veteran: v.optional(v.boolean()),
  genderIdentity: v.optional(v.string()),
  formerAddress: v.optional(v.string()),
  religiousPreference: v.optional(v.string()),
  funeralArrangements: v.optional(v.string()),
});

export const admissionKindValidator = v.union(v.literal("move_in"), v.literal("transfer_in"));

export const dischargeKindValidator = v.union(v.literal("moved_out"), v.literal("transfer_out"));

export const dischargeReasonValidator = v.union(
  v.literal("moved_elsewhere"),
  v.literal("hospital_or_nursing"),
  v.literal("deceased"),
  v.literal("other"),
);

export const contactRoleValidator = v.union(
  v.literal("guardian"),
  v.literal("representative"),
  v.literal("family"),
  v.literal("case_manager"),
  v.literal("placing_agency"),
  v.literal("physician"),
  v.literal("hospital"),
  v.literal("pharmacy"),
  v.literal("other"),
);

// export arrives with 10c.
export const accessKindValidator = v.union(
  v.literal("list"),
  v.literal("profile"),
  v.literal("document_view"),
  v.literal("document_download"),
);

// Documents (Step 10b, lib/residentDocumentRules.ts).
export const documentTypeValidator = v.union(
  v.literal("assessmentPlan"),
  v.literal("careAgreement"),
  v.literal("healthAppraisal"),
  v.literal("dischargeNotice"),
  v.literal("dnrOrder"),
  v.literal("advanceDirective"),
  v.literal("other"),
);

export const documentContentTypeValidator = v.union(
  v.literal("application/pdf"),
  v.literal("image/jpeg"),
  v.literal("image/png"),
);

export const voidReasonValidator = v.union(
  v.literal("wrong_file"),
  v.literal("wrong_resident"),
  v.literal("duplicate"),
  v.literal("other"),
);

// Compile-time: each validator accepts exactly its residentRules type.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const drift: [
  Same<Infer<typeof residentStatusValidator>, ResidentStatus>,
  Same<Infer<typeof dnrStatusValidator>, DnrStatus>,
  Same<Infer<typeof allergyStatusValidator>, AllergyStatus>,
  Same<Infer<typeof serviceTypeValidator>, ServiceType>,
  Same<Infer<typeof insuranceTypeValidator>, InsuranceType>,
  Same<Infer<typeof maritalStatusValidator>, MaritalStatus>,
  Same<Infer<typeof admissionKindValidator>, AdmissionKind>,
  Same<Infer<typeof dischargeKindValidator>, DischargeKind>,
  Same<Infer<typeof dischargeReasonValidator>, DischargeReason>,
  Same<Infer<typeof contactRoleValidator>, ContactRole>,
  Same<Infer<typeof documentTypeValidator>, DocumentType>,
  Same<Infer<typeof documentContentTypeValidator>, DocumentContentType>,
  Same<Infer<typeof voidReasonValidator>, VoidReason>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true];
void drift;
