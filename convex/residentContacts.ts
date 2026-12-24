// A resident's contacts (Step 10a, docs/step-10-phase0-domain-model.md
// §3.3, §5.2). Admins only. Soft remove: audit rows never hold contact
// values (§10), so removedAt keeps the record.
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { adminMutation, getOwned } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { valueOf } from "./lib/residentAccess";
import {
  changedFields,
  cleanContactEmail,
  cleanPhone,
  cleanText,
  CONTACT_NAME_MAX,
  MAX_CONTACTS,
  ORGANIZATION_MAX,
  SHORT_TEXT_MAX,
} from "./lib/residentRules";
import { contactRoleValidator } from "./lib/residentValidators";

const nullableString = v.union(v.string(), v.null());

type ContactFields = Partial<
  Pick<Doc<"residentContacts">, "role" | "name" | "organization" | "phone" | "altPhone" | "email" | "address" | "isEmergency">
>;

// Cleans the given fields; null clears an optional one.
function cleanContact(args: {
  role?: Doc<"residentContacts">["role"];
  name?: string;
  organization?: string | null;
  phone?: string | null;
  altPhone?: string | null;
  email?: string | null;
  address?: string | null;
  isEmergency?: boolean;
}): ContactFields {
  const out: ContactFields = {};
  if (args.role !== undefined) out.role = args.role;
  if (args.isEmergency !== undefined) out.isEmergency = args.isEmergency;
  if (args.name !== undefined) {
    out.name = valueOf(cleanText(args.name, "contactName", { max: CONTACT_NAME_MAX, required: true }));
  }
  if (args.organization !== undefined) {
    out.organization =
      args.organization === null
        ? undefined
        : valueOf(cleanText(args.organization, "organization", { max: ORGANIZATION_MAX, required: false }));
  }
  if (args.phone !== undefined) out.phone = args.phone === null ? undefined : valueOf(cleanPhone(args.phone, "phone"));
  if (args.altPhone !== undefined) {
    out.altPhone = args.altPhone === null ? undefined : valueOf(cleanPhone(args.altPhone, "altPhone"));
  }
  if (args.email !== undefined) out.email = args.email === null ? undefined : valueOf(cleanContactEmail(args.email));
  if (args.address !== undefined) {
    out.address =
      args.address === null
        ? undefined
        : valueOf(cleanText(args.address, "address", { max: SHORT_TEXT_MAX, required: false }));
  }
  return out;
}

async function getEditableResident(
  ctx: Parameters<typeof getOwned>[0],
  residentId: Doc<"residents">["_id"],
): Promise<Doc<"residents">> {
  const resident = await getOwned(ctx, "residents", residentId);
  if (resident.status === "entered_in_error") throw appError("CONFLICT", "This record was entered in error.");
  return resident;
}

const contactFieldArgs = {
  organization: v.optional(nullableString),
  phone: v.optional(nullableString),
  altPhone: v.optional(nullableString),
  email: v.optional(nullableString),
  address: v.optional(nullableString),
  isEmergency: v.optional(v.boolean()),
};

export const add = adminMutation({
  args: { residentId: v.id("residents"), role: contactRoleValidator, name: v.string(), ...contactFieldArgs },
  returns: v.object({ contactId: v.id("residentContacts") }),
  handler: async (ctx, args) => {
    const resident = await getEditableResident(ctx, args.residentId);
    const current = await ctx.db
      .query("residentContacts")
      .withIndex("by_residentId_and_removedAt", (q) => q.eq("residentId", resident._id).eq("removedAt", undefined))
      .take(MAX_CONTACTS);
    if (current.length >= MAX_CONTACTS) throw appError("CONFLICT", `A resident can have at most ${MAX_CONTACTS} contacts`);
    const cleaned = cleanContact(args);
    const contactId = await ctx.db.insert("residentContacts", {
      orgId: ctx.orgId,
      residentId: resident._id,
      role: args.role,
      name: cleaned.name!,
      isEmergency: args.isEmergency ?? false,
      sortOrder: current.reduce((max, c) => Math.max(max, c.sortOrder + 1), 0),
      ...(cleaned.organization === undefined ? {} : { organization: cleaned.organization }),
      ...(cleaned.phone === undefined ? {} : { phone: cleaned.phone }),
      ...(cleaned.altPhone === undefined ? {} : { altPhone: cleaned.altPhone }),
      ...(cleaned.email === undefined ? {} : { email: cleaned.email }),
      ...(cleaned.address === undefined ? {} : { address: cleaned.address }),
    });
    await writeAudit(ctx, {
      action: "residentContacts.add",
      table: "residentContacts",
      docId: contactId,
      after: { residentId: resident._id, contactId, role: args.role },
    });
    return { contactId };
  },
});

const CONTACT_KEYS = ["role", "name", "organization", "phone", "altPhone", "email", "address", "isEmergency"] as const;

// Omitted fields stay; null clears. No change → no write.
export const update = adminMutation({
  args: {
    contactId: v.id("residentContacts"),
    role: v.optional(contactRoleValidator),
    name: v.optional(v.string()),
    ...contactFieldArgs,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const contact = await getOwned(ctx, "residentContacts", args.contactId);
    if (contact.removedAt !== undefined) throw appError("NOT_FOUND", "Not found");
    await getEditableResident(ctx, contact.residentId);
    const next = cleanContact(args);
    const changed = changedFields(contact, next, CONTACT_KEYS);
    if (changed.length === 0) return null;
    const patch: ContactFields = {};
    for (const key of changed) Object.assign(patch, { [key]: next[key] });
    await ctx.db.patch("residentContacts", contact._id, patch);
    await writeAudit(ctx, {
      action: "residentContacts.update",
      table: "residentContacts",
      docId: contact._id,
      after: { residentId: contact.residentId, contactId: contact._id, role: next.role ?? contact.role, changed },
    });
    return null;
  },
});

export const remove = adminMutation({
  args: { contactId: v.id("residentContacts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const contact = await getOwned(ctx, "residentContacts", args.contactId);
    if (contact.removedAt !== undefined) throw appError("NOT_FOUND", "Not found");
    await getEditableResident(ctx, contact.residentId);
    await ctx.db.patch("residentContacts", contact._id, { removedAt: Date.now(), removedBy: ctx.member._id });
    await writeAudit(ctx, {
      action: "residentContacts.remove",
      table: "residentContacts",
      docId: contact._id,
      after: { residentId: contact.residentId, contactId: contact._id, role: contact.role },
    });
    return null;
  },
});
