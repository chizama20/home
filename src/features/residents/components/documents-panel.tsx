"use client";

import { useState, type ComponentProps } from "react";
import { EllipsisIcon, FileTextIcon, PlusIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getErrorMessage } from "@/lib/errors";
import {
  DOCUMENT_TYPE_LABELS,
  documentDates,
  documentName,
  groupDocuments,
  VOID_REASON_LABELS,
} from "../lib/documents";
import type { AdminDocument, VoidReason } from "../types";
import { Field, MoreOptions } from "./form-parts";

interface DocumentsPanelProps {
  documents: readonly AdminDocument[];
  // Moved-out residents keep their documents; only entered-in-error locks.
  editable: boolean;
  onAdd: () => void;
  onView: (doc: AdminDocument) => void;
  onDownload: (doc: AdminDocument) => void;
  onReplace: (doc: AdminDocument) => void;
  onRemove: (doc: AdminDocument) => void;
  onToggleStaff: (doc: AdminDocument, staffCanView: boolean) => void;
}

// Admins: the resident's documents by type, newest first; earlier versions
// and removed ones behind More options. Each row says when it was signed
// and, for annual forms, when the next is due.
export const DocumentsPanel = ({
  documents,
  editable,
  onAdd,
  onView,
  onDownload,
  onReplace,
  onRemove,
  onToggleStaff,
}: DocumentsPanelProps) => {
  const [showAll, setShowAll] = useState(false);
  const { groups, removed } = groupDocuments(documents);
  const earlierCount = groups.reduce((n, g) => n + g.earlier.length, 0);

  const row = (doc: AdminDocument, faded = false) => (
    <li key={doc.documentId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className={faded ? "text-sm break-words text-muted-foreground" : "text-sm font-medium break-words"}>
          {documentName(doc)}
          {doc.title && doc.type !== "other" && (
            <span className="font-normal text-muted-foreground"> · {DOCUMENT_TYPE_LABELS[doc.type]}</span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {doc.voidedAt !== null
            ? `Removed: ${doc.voidReason ? VOID_REASON_LABELS[doc.voidReason].toLowerCase() : "no reason"}`
            : documentDates(doc)}
          {doc.uploaderName && ` · Added by ${doc.uploaderName}`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {doc.voidedAt === null && doc.staffCanView && <Badge variant="outline">Staff can view</Badge>}
        {doc.voidedAt === null && (
          <Button variant="outline" className="h-11 md:h-8" onClick={() => onView(doc)}>
            View
          </Button>
        )}
        {doc.voidedAt === null && editable && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-11 shrink-0 md:size-8" />}>
              <EllipsisIcon aria-hidden="true" />
              <span className="sr-only">More for {documentName(doc)}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => onDownload(doc)}>Download</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onReplace(doc)}>Replace</DropdownMenuItem>
              <DropdownMenuCheckboxItem checked={doc.staffCanView} onCheckedChange={(on) => onToggleStaff(doc, on)}>
                Staff can view
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => onRemove(doc)}>
                Remove…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  );

  return (
    <section aria-labelledby="resident-documents" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="resident-documents" className="text-sm font-semibold">
          Documents
        </h3>
        {editable && (
          <Button size="lg" className="h-11 md:h-8" onClick={onAdd}>
            <PlusIcon aria-hidden="true" />
            Add document
          </Button>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          <FileTextIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>No documents yet. Add the assessment plan, care agreement and health care appraisal to track their due dates.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {groups.flatMap((group) => group.current.map((doc) => row(doc)))}
        </ul>
      )}

      {(earlierCount > 0 || removed.length > 0) && (
        <MoreOptions open={showAll} onOpenChange={setShowAll} label="Show earlier and removed">
          {earlierCount > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-muted-foreground">Earlier versions</h4>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {groups.flatMap((group) => group.earlier.map((doc) => row(doc, true)))}
              </ul>
            </div>
          )}
          {removed.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-muted-foreground">Removed</h4>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {removed.map((doc) => row(doc, true))}
              </ul>
            </div>
          )}
        </MoreOptions>
      )}
    </section>
  );
};

interface RemoveDocumentDialogProps {
  doc: AdminDocument | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: VoidReason) => Promise<void>;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// "Remove" hides a document from lists and staff; the file is kept and
// admins can still see it under "Show earlier and removed".
export const RemoveDocumentDialog = ({ doc, onOpenChange, onConfirm, finalFocus }: RemoveDocumentDialogProps) => {
  const [reason, setReason] = useState<VoidReason>("wrong_file");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (open: boolean) => {
    if (pending) return;
    if (!open) {
      setError(null);
      setReason("wrong_file");
    }
    onOpenChange(open);
  };

  const confirm = () => {
    setPending(true);
    setError(null);
    onConfirm(reason)
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(getErrorMessage(err, "Could not remove it. Try again.")))
      .finally(() => setPending(false));
  };

  return (
    <AlertDialog open={doc !== null} onOpenChange={change}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {doc ? documentName(doc).toLowerCase() : "document"}?</AlertDialogTitle>
          <AlertDialogDescription>
            It disappears from the list and from staff. The file is kept in the record.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field id="remove-document-reason" label="Why">
          <NativeSelect
            id="remove-document-reason"
            className="h-11 w-full"
            value={reason}
            onChange={(e) => setReason(e.target.value as VoidReason)}
            disabled={pending}
            autoComplete="off"
          >
            {(Object.keys(VOID_REASON_LABELS) as VoidReason[]).map((r) => (
              <NativeSelectOption key={r} value={r}>
                {VOID_REASON_LABELS[r]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {reason === "wrong_resident" && (
          <p className="text-sm text-muted-foreground">Upload it to the right resident too.</p>
        )}
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" size="lg" className="h-11" onClick={confirm} disabled={pending}>
            {pending ? "Removing…" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
