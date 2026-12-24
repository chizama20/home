"use client";

import { FileTextIcon, PencilIcon, PhoneIcon, PlusIcon } from "lucide-react";
import type { Ref } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ageOn,
  allergyLine,
  CONTACT_ROLE_LABELS,
  displayName,
  dnrLine,
  sortContacts,
  telHref,
  type Tone,
} from "../lib/resident-copy";
import { dnrOrder, documentDates, documentName, newestPerType } from "../lib/documents";
import type { FaceSheet, FaceSheetContact, StaffDocument } from "../types";

interface FaceSheetViewProps {
  sheet: FaceSheet;
  // The home's local date, for the age.
  today: string;
  isAdmin: boolean;
  // Admins only: edit the Need to know facts, and the contacts.
  onEdit?: () => void;
  onAddContact?: () => void;
  onEditContact?: (contact: FaceSheetContact) => void;
  // The name heading (tabIndex -1): focused when the sheet opens.
  headingRef?: Ref<HTMLHeadingElement>;
  // "Add contact": where focus returns after a contact is removed.
  addContactRef?: Ref<HTMLButtonElement>;
  // Opens a staff-visible document ("DNR · See order", Documents you can view).
  onViewDocument?: (doc: StaffDocument) => void;
}

const toneText: Record<Tone, string> = {
  destructive: "text-destructive",
  warning: "text-warning",
  neutral: "text-foreground",
};

// One resident's face sheet: the Need to know facts first (DNR biggest),
// then who to call, emergency contacts first, each with a large Call
// button. Read-only for staff; admins get Edit buttons.
export const FaceSheetView = ({
  sheet,
  today,
  isAdmin,
  onEdit,
  onAddContact,
  onEditContact,
  headingRef,
  addContactRef,
  onViewDocument,
}: FaceSheetViewProps) => {
  const order = dnrOrder(sheet.documents);
  const dnr = dnrLine(sheet.dnrStatus, isAdmin);
  const allergies = allergyLine(sheet.allergyStatus, sheet.allergies);
  const contacts = sortContacts(sheet.contacts);
  const detail = [`${ageOn(sheet.dob, today)} years`, sheet.room && `Room ${sheet.room}`, sheet.homeName]
    .filter(Boolean)
    .join(" · ");

  return (
    <article aria-labelledby="face-sheet-name" className="space-y-4">
      <header className="space-y-2">
        <h2 ref={headingRef} id="face-sheet-name" tabIndex={-1} className="text-xl font-semibold break-words outline-none">
          {displayName(sheet)}
        </h2>
        <p className="text-sm text-muted-foreground">{detail}</p>
        {sheet.status === "moved_out" && <p className="text-sm text-muted-foreground">Moved out</p>}
        {sheet.status === "entered_in_error" && (
          <p className="text-sm text-muted-foreground">Entered in error. Hidden from lists and registers; kept in the record.</p>
        )}
      </header>

      <section aria-labelledby="need-to-know" className="rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
          <h3 id="need-to-know" className="text-sm font-semibold">Need to know</h3>
          {isAdmin && onEdit && (
            <Button variant="ghost" size="sm" className="h-11 md:h-8" onClick={onEdit}>
              <PencilIcon aria-hidden="true" />
              Edit
            </Button>
          )}
        </div>
        <dl className="divide-y divide-border text-sm">
          <div className="px-4 py-3">
            <dt className="sr-only">DNR status</dt>
            <dd className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span
                className={cn(
                  "text-2xl font-semibold",
                  toneText[dnr.tone],
                  dnr.tone === "neutral" && sheet.dnrStatus === "not_recorded" && "text-base text-muted-foreground",
                )}
              >
                {dnr.label}
              </span>
              {sheet.dnrStatus === "dnr" && order && onViewDocument && (
                <Button variant="outline" className="h-11 md:h-8" onClick={() => onViewDocument(order)}>
                  <FileTextIcon aria-hidden="true" />
                  See <span className="sr-only">DNR </span>order
                </Button>
              )}
            </dd>
          </div>
          <FactRow label="Allergies" value={allergies.text} tone={allergies.tone} />
          <FactRow label="Diet" value={sheet.diet} />
          <FactRow label="Mobility" value={sheet.mobility} />
        </dl>
      </section>

      <section aria-labelledby="who-to-call" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="who-to-call" className="text-sm font-semibold">Who to call</h3>
          {isAdmin && onAddContact && (
            <Button ref={addContactRef} variant="ghost" size="sm" className="h-11 md:h-8" onClick={onAddContact}>
              <PlusIcon aria-hidden="true" />
              Add contact
            </Button>
          )}
        </div>
        {contacts.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
            {isAdmin ? "No contacts yet. Add a guardian, family member or doctor." : "No contacts yet. Ask an admin to add them."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {contacts.map((contact) => (
              <ContactRow
                key={contact.contactId}
                contact={contact}
                onEdit={isAdmin && onEditContact ? () => onEditContact(contact) : undefined}
              />
            ))}
          </ul>
        )}
      </section>

      {!isAdmin && onViewDocument && sheet.documents.length > 0 && (
        <section aria-labelledby="documents-you-can-view" className="space-y-2">
          <h3 id="documents-you-can-view" className="text-sm font-semibold">
            Documents you can view
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {newestPerType(sheet.documents).map((doc) => (
              <li key={doc.documentId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">{documentName(doc)}</span>
                  <span className="block text-xs text-muted-foreground">{documentDates(doc)}</span>
                </span>
                <Button variant="outline" className="h-11 md:h-8" onClick={() => onViewDocument(doc)}>
                  View<span className="sr-only"> {documentName(doc)}</span>
                </Button>
              </li>
            ))}
          </ul>
          {sheet.documentsTruncated && (
            <p className="text-xs text-muted-foreground">Showing the newest documents only. Ask an admin for older ones.</p>
          )}
        </section>
      )}
    </article>
  );
};

const FactRow = ({ label, value, tone = "neutral" }: { label: string; value: string | null; tone?: Tone }) => (
  <div className="grid grid-cols-[6rem_1fr] gap-2 px-4 py-2.5">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className={cn("break-words whitespace-pre-line", value ? toneText[tone] : "text-muted-foreground")}>
      {value || "Not recorded"}
    </dd>
  </div>
);

const ContactRow = ({ contact, onEdit }: { contact: FaceSheetContact; onEdit?: () => void }) => {
  const phones = [...new Set([contact.phone, contact.altPhone].filter((p): p is string => !!p))];
  const role = CONTACT_ROLE_LABELS[contact.role];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words">{contact.name}</p>
        <p className="text-xs text-muted-foreground">
          {[contact.isEmergency ? `Emergency · ${role}` : role, contact.organization].filter(Boolean).join(" · ")}
        </p>
        {phones.map((phone) => (
          <p key={phone} className="text-xs text-muted-foreground">{phone}</p>
        ))}
      </div>
      <div className="flex gap-2">
        {phones.map((phone, i) => {
          const href = telHref(phone);
          if (href === null) return null;
          return (
            <a
              key={phone}
              href={href}
              className={cn(buttonVariants({ variant: i === 0 ? "default" : "outline", size: "lg" }), "h-11")}
              aria-label={`Call ${contact.name}${i === 0 ? "" : " (other number)"}`}
            >
              <PhoneIcon aria-hidden="true" />
              {i === 0 ? "Call" : "Other"}
            </a>
          );
        })}
        {onEdit && (
          <Button variant="ghost" size="lg" className="h-11" onClick={onEdit} aria-label={`Edit ${contact.name}`}>
            <PencilIcon aria-hidden="true" />
          </Button>
        )}
      </div>
    </li>
  );
};

export const FaceSheetLoading = () => (
  <div className="space-y-4">
    <span role="status" className="sr-only">
      Loading resident
    </span>
    <div className="space-y-2">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-32" />
    </div>
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-2/3" />
    </div>
    <Skeleton className="h-16 w-full rounded-lg" />
  </div>
);
