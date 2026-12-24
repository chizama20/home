"use client";

import { useEffect, useRef, useState } from "react";
import { EllipsisIcon, PencilIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import type { Agency } from "../../../../convex/lib/agencyPresets";
import { useNow } from "@/lib/use-now";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useDocumentActions } from "../api/use-documents";
import { useDownloadDocument } from "../api/use-resident-file";
import { useAgencyOptions } from "../api/use-agency-options";
import { useResidentActions } from "../api/use-resident-actions";
import { useWeightActions } from "../api/use-weights";
import { useProfileGrant } from "../api/use-resident-grant";
import { ACCESS_PAGE_SIZE, useRecentAccess, useResidentProfile } from "../api/use-residents";
import {
  calendarDate,
  DISCHARGE_REASON_LABELS,
  INSURANCE_LABELS,
  MARITAL_STATUS_LABELS,
} from "../lib/resident-copy";
import { addedText, fileFetchError } from "../lib/documents";
import { fundingAgencyText } from "../lib/funding-agency";
import type { AdminContact, AdminDocument, FaceSheet, ResidentDetails, StaffDocument } from "../types";
import { ChecklistPanel } from "./checklist-panel";
import { DocumentViewer } from "./document-viewer";
import { DocumentsPanel, RemoveDocumentDialog } from "./documents-panel";
import { UploadDocumentDialog } from "./upload-document-dialog";
import { WeightsSection } from "./weights-section";
import { ContactDialog } from "./contact-dialog";
import { EditDetailsDialog } from "./edit-details-dialog";
import { EditFaceSheetDialog } from "./edit-face-sheet-dialog";
import { FaceSheetLoading, FaceSheetView } from "./face-sheet";
import { EnteredInErrorDialog, MoveBackInDialog, MoveHomeDialog, MoveOutDialog } from "./move-dialogs";
import { RecentAccess, RecentAccessLoading } from "./recent-access";
import { ResidentsError } from "./residents-error";

type DialogKind = "edit" | "details" | "contact" | "moveOut" | "moveHome" | "moveIn" | "enteredInError" | "upload";

const CLOCK_TICK_MS = 60_000;

interface ResidentProfileProps {
  residentId: Id<"residents">;
  // The resident's home's local date (the face sheet's age).
  today: string;
  onClose: () => void;
  // A short confirmation for the page's role=status region.
  announce: (text: string) => void;
  // Opened from "Move back in instead" on a duplicate: start there, with
  // the home and date chosen in the add form.
  moveBackIn?: { homeId: string; admittedOn: string } | null;
}

// One resident's profile. Opening it logs the view first (openProfile);
// the reads wait for that. Staff: the face sheet, read-only. Admins: Edit,
// the ⋯ moves, prompts for what's missing, and Details / Recent access.
export const ResidentProfile = ({ residentId, today, onClose, announce, moveBackIn = null }: ResidentProfileProps) => {
  const { role } = useCurrentOrg();
  const { homes, currentHome } = useCurrentHome();
  const isAdmin = role === "admin";
  const grant = useProfileGrant(residentId);
  const { sheet, details, contacts, loading } = useResidentProfile(residentId, grant.ready);
  const actions = useResidentActions();
  const documentActions = useDocumentActions();
  const weightActions = useWeightActions();
  const downloadDocument = useDownloadDocument();
  const [viewing, setViewing] = useState<StaffDocument | null>(null);
  const [replacing, setReplacing] = useState<AdminDocument | null>(null);
  const [removingDoc, setRemovingDoc] = useState<AdminDocument | null>(null);
  const now = useNow(CLOCK_TICK_MS);
  const [dialog, setDialog] = useState<DialogKind | null>(moveBackIn ? "moveIn" : null);
  const [contact, setContact] = useState<AdminContact | null>(null);
  const [emergencyDefault, setEmergencyDefault] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addContactRef = useRef<HTMLButtonElement>(null);
  const contactRemoved = useRef(false);
  const docsAddRef = useRef<HTMLButtonElement>(null);
  const docsHeadingRef = useRef<HTMLHeadingElement>(null);
  // Set when a document is removed or replaced: its row (and the menu that
  // opened the dialog) may be gone, so focus goes to the Documents header.
  const docGone = useRef(false);
  const ready = grant.ready && !loading && sheet !== undefined;

  // Land on the name once the sheet is here (also scrolls it into view).
  useEffect(() => {
    if (ready && dialog === null) headingRef.current?.focus();
    // Only when the sheet first arrives, not after each dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  if (grant.error) {
    return <ResidentsError error={grant.error} what="resident" onRetry={grant.retry} onClose={onClose} />;
  }
  if (!ready) return <FaceSheetLoading />;

  const openDialog = (kind: DialogKind) => () => setDialog(kind);
  const dialogProps = (kind: DialogKind) => ({
    open: dialog === kind,
    onOpenChange: (open: boolean) => setDialog(open ? kind : null),
  });
  const done = (text: string) => () => announce(text);
  const editable = sheet.status !== "entered_in_error";
  const firstName = sheet.preferredName || sheet.firstName;
  const stays = details?.stays ?? [];
  const openStay = stays.find((stay) => stay.dischargedOn === null);
  const lastMovedOut = stays.at(-1)?.dischargedOn ?? null;
  const activeHomes = (homes ?? []).map((home) => ({ id: home._id as string, name: home.name, timezone: home.timezone }));
  const otherHomes = activeHomes.filter((home) => home.id !== sheet.homeId);
  const homesHereFirst = [...activeHomes.filter((home) => home.id === sheet.homeId), ...otherHomes];
  const docFocus = () => (docGone.current ? (docsAddRef.current ?? docsHeadingRef.current) : true);
  const openContact = (picked: AdminContact | null, emergency = false) => {
    contactRemoved.current = false;
    setContact(picked);
    setEmergencyDefault(emergency);
    setDialog("contact");
  };

  const menu = isAdmin && editable && (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="icon" className="size-11 shrink-0 md:size-8" />}>
        <EllipsisIcon aria-hidden="true" />
        <span className="sr-only">More actions</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {sheet.status === "current" ? (
          <>
            <DropdownMenuItem onClick={openDialog("moveOut")}>Move out</DropdownMenuItem>
            <DropdownMenuItem onClick={openDialog("moveHome")}>Move to another home</DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem onClick={openDialog("moveIn")}>Move back in</DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={openDialog("enteredInError")}>
          Entered in error…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="lg" className="-ml-2 h-11 md:h-8" onClick={onClose}>
          <XIcon aria-hidden="true" />
          Close
        </Button>
        {menu}
      </div>

      {isAdmin && editable && (
        <MissingPrompts
          sheet={sheet}
          onEdit={openDialog("edit")}
          onAddEmergency={() => openContact(null, true)}
        />
      )}

      <FaceSheetView
        sheet={sheet}
        today={today}
        isAdmin={isAdmin}
        headingRef={headingRef}
        addContactRef={addContactRef}
        onViewDocument={setViewing}
        onEdit={editable ? openDialog("edit") : undefined}
        onAddContact={editable ? () => openContact(null) : undefined}
        onEditContact={
          editable ? (picked) => openContact(contacts.find((c) => c.contactId === picked.contactId) ?? null) : undefined
        }
      />

      {isAdmin && details && (
        <Tabs defaultValue="details" className="space-y-3">
          <TabsList aria-label="Admin record" className="grid h-auto w-full grid-cols-2 sm:flex sm:w-fit">
            <TabsTrigger value="details" className="h-11 md:h-8">
              Details
            </TabsTrigger>
            <TabsTrigger value="documents" className="h-11 md:h-8">
              Documents
            </TabsTrigger>
            <TabsTrigger value="checklist" className="h-11 md:h-8">
              Checklist
            </TabsTrigger>
            <TabsTrigger value="access" className="h-11 md:h-8">
              Recent access
            </TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="space-y-4">
            <DetailsPanel details={details} onEdit={editable ? openDialog("details") : undefined} />
            <WeightsSection
              weights={details.weights}
              compliance={details.compliance}
              firstAdmittedOn={details.stays[0]?.admittedOn ?? null}
              today={today}
              canAdd={sheet.status === "current"}
              onAdd={(measuredOn, pounds) => weightActions.add(residentId, measuredOn, pounds).then(done("Weight added."))}
              onRemove={(weight) => weightActions.voidWeight(weight.weightId).then(done("Weight removed."))}
            />
          </TabsContent>
          <TabsContent value="documents">
            <DocumentsPanel
              documents={details.documents}
              editable={editable}
              addRef={docsAddRef}
              headingRef={docsHeadingRef}
              onAdd={() => {
                docGone.current = false;
                setReplacing(null);
                setDialog("upload");
              }}
              onView={setViewing}
              onDownload={(doc) =>
                void downloadDocument(doc)
                  .catch(() => "network" as const)
                  .then((failure) => announce(failure === null ? "Download started." : fileFetchError(failure, true)))
              }
              onReplace={(doc) => {
                docGone.current = false;
                setReplacing(doc);
                setDialog("upload");
              }}
              onRemove={(doc) => {
                docGone.current = false;
                setRemovingDoc(doc);
              }}
              onToggleStaff={(doc, on) =>
                documentActions
                  .setStaffCanView(doc.documentId, on)
                  .then(done(on ? "Staff can view it now." : "Only admins can view it now."))
              }
            />
          </TabsContent>
          <TabsContent value="checklist">
            <ChecklistPanel
              today={today}
              record={{
                status: sheet.status,
                contactRoles: sheet.contacts.map((c) => c.role),
                insuranceTypes: details.insuranceTypes,
                dnrStatus: sheet.dnrStatus,
                documentTypes: details.documents.filter((d) => d.voidedAt === null).map((d) => d.type),
                compliance: details.compliance,
              }}
            />
          </TabsContent>
          <TabsContent value="access">
            <AccessPanel residentId={residentId} timeZone={currentHome?.timezone} />
          </TabsContent>
        </Tabs>
      )}

      <DocumentViewer doc={viewing} onClose={() => setViewing(null)} isAdmin={isAdmin} />

      {isAdmin && (
        <>
          <EditFaceSheetDialog
            {...dialogProps("edit")}
            sheet={sheet}
            onSave={(change) => actions.updateFaceSheet(residentId, change).then(done("Saved."))}
          />
          {details && (
            <EditDetailsDialog
              {...dialogProps("details")}
              details={details}
              onSave={(change) => actions.updateDetails(residentId, change).then(done("Details saved."))}
            />
          )}
          <ContactDialog
            key={`${contact?.contactId ?? "new"}:${emergencyDefault}`}
            {...dialogProps("contact")}
            contact={contact}
            defaultEmergency={emergencyDefault}
            finalFocus={() => (contactRemoved.current ? addContactRef.current : true)}
            onSave={(input) =>
              (contact ? actions.updateContact(contact.contactId, input) : actions.addContact(residentId, input)).then(
                done(contact ? "Contact saved." : "Contact added."),
              )
            }
            onRemove={
              contact
                ? () =>
                    actions.removeContact(contact.contactId).then(() => {
                      contactRemoved.current = true;
                      announce("Contact removed.");
                    })
                : undefined
            }
          />
          {openStay && (
            <>
              <MoveOutDialog
                {...dialogProps("moveOut")}
                firstName={firstName}
                admittedOn={openStay.admittedOn}
                today={today}
                onMoveOut={(move) => actions.moveOut(residentId, move).then(done("Moved out."))}
              />
              <MoveHomeDialog
                {...dialogProps("moveHome")}
                firstName={firstName}
                homes={otherHomes}
                admittedOn={openStay.admittedOn}
                now={now}
                onMove={(move) =>
                  actions
                    .moveToHome(residentId, move)
                    .then(done(`Moved to ${otherHomes.find((h) => h.id === move.homeId)?.name ?? "the new home"}.`))
                }
              />
            </>
          )}
          {sheet.status === "moved_out" && (
            <MoveBackInDialog
              {...dialogProps("moveIn")}
              firstName={firstName}
              homes={homesHereFirst}
              lastMovedOut={lastMovedOut}
              now={now}
              initial={moveBackIn ?? undefined}
              onMoveIn={(move) => actions.moveIn(residentId, move).then(done("Moved back in."))}
            />
          )}
          <UploadDocumentDialog
            key={replacing?.documentId ?? "new"}
            {...dialogProps("upload")}
            replacing={replacing}
            today={today}
            dob={sheet.dob}
            finalFocus={docFocus}
            onSave={(doc) =>
              documentActions.upload(residentId, doc).then(() => {
                docGone.current = replacing !== null;
                announce(replacing ? "Replaced." : addedText(doc.type, doc.completedOn));
              })
            }
          />
          <RemoveDocumentDialog
            doc={removingDoc}
            onOpenChange={(open) => !open && setRemovingDoc(null)}
            finalFocus={docFocus}
            onConfirm={(reason) =>
              removingDoc
                ? documentActions.voidDocument(removingDoc.documentId, reason).then(() => {
                    docGone.current = true;
                    announce("Document removed.");
                  })
                : Promise.resolve()
            }
          />
          <EnteredInErrorDialog
            {...dialogProps("enteredInError")}
            // The profile closes; the page puts focus back on the list.
            finalFocus={false}
            onConfirm={() =>
              actions.markEnteredInError(residentId).then(() => {
                announce("Marked as entered in error.");
                onClose();
              })
            }
          />
        </>
      )}
    </div>
  );
};

// After adding a resident (and until done): the three facts staff need
// first, each one tap away.
const MissingPrompts = ({
  sheet,
  onEdit,
  onAddEmergency,
}: {
  sheet: FaceSheet;
  onEdit: () => void;
  onAddEmergency: () => void;
}) => {
  const prompts = [
    sheet.dnrStatus === "not_recorded" && { label: "Add DNR status", run: onEdit },
    sheet.allergyStatus === "not_recorded" && { label: "Add allergies", run: onEdit },
    !sheet.contacts.some((c) => c.isEmergency) && { label: "Add an emergency contact", run: onAddEmergency },
  ].filter((p): p is { label: string; run: () => void } => Boolean(p));
  if (prompts.length === 0) return null;
  return (
    <section aria-label="Still to add" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-3">
      <p className="w-full text-sm text-muted-foreground sm:w-auto">Staff need these first:</p>
      {prompts.map((prompt) => (
        <Button key={prompt.label} variant="outline" className="h-11 md:h-8" onClick={prompt.run}>
          {prompt.label}
        </Button>
      ))}
    </section>
  );
};

const DetailsPanel = ({ details, onEdit }: { details: ResidentDetails; onEdit?: () => void }) => {
  const extras = details.details;
  const { data: agencyOptions } = useAgencyOptions();
  const agencies: Agency[] = agencyOptions?.agencies ?? [];
  const extraRows = [
    { label: "Marital status", value: extras.maritalStatus ? MARITAL_STATUS_LABELS[extras.maritalStatus] : null },
    { label: "Veteran", value: extras.veteran ? "Yes" : null },
    { label: "Gender identity", value: extras.genderIdentity ?? null },
    { label: "Religious preference", value: extras.religiousPreference ?? null },
    { label: "Former address", value: extras.formerAddress ?? null },
    { label: "Funeral arrangements", value: extras.funeralArrangements ?? null },
  ].filter((row) => row.value !== null);

  return (
    <section aria-labelledby="resident-details" className="space-y-3">
      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
          <h3 id="resident-details" className="text-sm font-semibold">
            Details
          </h3>
          {onEdit && (
            <Button variant="ghost" size="sm" className="h-11 md:h-8" onClick={onEdit}>
              <PencilIcon aria-hidden="true" />
              Edit
            </Button>
          )}
        </div>
        <dl className="divide-y divide-border text-sm">
          <DetailRow label="MHWIN ID" value={details.mhwinId} />
          <DetailRow label="Service type" value={details.serviceType} />
          <DetailRow
            label="Funding agency"
            value={
              agencyOptions === undefined
                ? "Loading…"
                : fundingAgencyText(agencies, agencyOptions.defaultAgencyKey, details.fundingAgencyKey)
            }
          />
          <DetailRow
            label="Insurance"
            value={details.insuranceTypes.length === 0 ? null : details.insuranceTypes.map((t) => INSURANCE_LABELS[t]).join(", ")}
          />
          {extraRows.map((row) => (
            <DetailRow key={row.label} label={row.label} value={row.value} />
          ))}
        </dl>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Stays</h3>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
          {[...details.stays].reverse().map((stay) => (
            <li key={stay.stayId} className="space-y-0.5 px-4 py-2.5">
              <p className="font-medium">{stay.homeName}</p>
              <p className="text-xs text-muted-foreground">
                {stay.admission === "transfer_in" ? "Moved from another home" : "Moved in"} {calendarDate(stay.admittedOn)}
                {stay.emergency && " · Emergency admission"}
              </p>
              <p className="text-xs text-muted-foreground">
                {stay.dischargedOn === null
                  ? "Living here"
                  : [
                      `${stay.discharge === "transfer_out" ? "Moved to another home" : "Moved out"} ${calendarDate(stay.dischargedOn)}`,
                      stay.dischargeTo && `→ ${stay.dischargeTo}`,
                      stay.dischargeReason && DISCHARGE_REASON_LABELS[stay.dischargeReason],
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

const DetailRow = ({ label, value }: { label: string; value: string | null }) => (
  <div className="grid grid-cols-1 gap-0.5 px-4 py-2.5 min-[400px]:grid-cols-[9rem_1fr] min-[400px]:gap-2">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className={value ? "break-words" : "text-muted-foreground"}>{value ?? "Not set"}</dd>
  </div>
);

const AccessPanel = ({ residentId, timeZone }: { residentId: Id<"residents">; timeZone: string | undefined }) => {
  const access = useRecentAccess(residentId, true);
  const now = useNow(CLOCK_TICK_MS);
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (access.status === "LoadingFirstPage") return <RecentAccessLoading />;
  return (
    <div className="space-y-3">
      <RecentAccess rows={access.results} now={now} timeZone={zone} />
      {(access.status === "CanLoadMore" || access.status === "LoadingMore") && (
        <Button
          variant="outline"
          className="h-11 w-full md:h-8"
          disabled={access.status === "LoadingMore"}
          onClick={() => access.loadMore(ACCESS_PAGE_SIZE)}
        >
          {access.status === "LoadingMore" ? "Loading…" : "Show earlier"}
        </Button>
      )}
    </div>
  );
};
