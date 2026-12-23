"use client";

import { useEffect, useState } from "react";
import { DownloadIcon, ExternalLinkIcon } from "lucide-react";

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
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useDownloadDocument, useResidentFile } from "../api/use-resident-file";
import { documentDates, documentName, fileFetchError, type FileFailure } from "../lib/documents";
import type { StaffDocument } from "../types";

interface DocumentViewerProps {
  // The document to show; null keeps the dialog closed.
  doc: StaffDocument | null;
  onClose: () => void;
  isAdmin: boolean;
}

type Loaded = { documentId: string; url: string } | { documentId: string; failure: FileFailure };

// Opens one resident document: fetched on open (logged by the server as a
// view), held as a Blob URL of its allow-listed type, and revoked on close
// or when the page locks (the dialog unmounts). PDFs show in a frame on
// wide screens and open in the browser's viewer on phones; images only
// ever go in an <img>. No caching, no storage URL.
export const DocumentViewer = ({ doc, onClose, isAdmin }: DocumentViewerProps) => (
  <Dialog open={doc !== null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
      {doc && <ViewerBody key={doc.documentId} doc={doc} isAdmin={isAdmin} />}
    </DialogContent>
  </Dialog>
);

const ViewerBody = ({ doc, isAdmin }: { doc: StaffDocument; isAdmin: boolean }) => {
  const fetchFile = useResidentFile();
  const downloadDocument = useDownloadDocument();
  const { signOut } = useAuthFlows();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailure, setDownloadFailure] = useState<FileFailure | null>(null);

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    void fetchFile(doc, "inline").then((result) => {
      if (!live) return;
      if (result.ok) {
        url = URL.createObjectURL(result.blob);
        setLoaded({ documentId: doc.documentId, url });
      } else {
        setLoaded({ documentId: doc.documentId, failure: result.failure });
      }
    });
    return () => {
      live = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [doc, fetchFile]);

  const download = () => {
    setDownloading(true);
    setDownloadFailure(null);
    void downloadDocument(doc)
      .then(setDownloadFailure)
      .finally(() => setDownloading(false));
  };

  const failure = loaded && "failure" in loaded ? loaded.failure : null;
  const url = loaded && "url" in loaded ? loaded.url : null;
  const isPdf = doc.contentType === "application/pdf";

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">{documentName(doc)}</DialogTitle>
        <DialogDescription>{documentDates(doc)}</DialogDescription>
      </DialogHeader>

      {failure !== null ? (
        <FormAlert
          action={
            failure === 401 ? (
              <Button variant="outline" className="h-11 md:h-8" onClick={() => signOut()}>
                Sign in again
              </Button>
            ) : undefined
          }
        >
          {fileFetchError(failure, isAdmin)}
        </FormAlert>
      ) : url === null ? (
        <div className="space-y-2">
          <span role="status" className="sr-only">
            Opening document
          </span>
          <Skeleton className="h-[50vh] w-full rounded-md" />
        </div>
      ) : isPdf ? (
        <>
          <iframe
            src={url}
            title={documentName(doc)}
            className="hidden h-[70vh] w-full rounded-md border border-border lg:block"
          />
          <div className="space-y-2 lg:hidden">
            <p className="text-sm text-muted-foreground">PDFs open in your phone&apos;s viewer.</p>
            <Button size="lg" className="h-11 w-full sm:w-auto" onClick={() => window.open(url, "_blank", "noopener")}>
              <ExternalLinkIcon aria-hidden="true" />
              Open PDF
            </Button>
          </div>
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a Blob URL; next/image can't load it
        <img src={url} alt={documentName(doc)} className="max-h-[70vh] w-full rounded-md border border-border object-contain" />
      )}

      {downloadFailure !== null && <FormAlert>{fileFetchError(downloadFailure, isAdmin)}</FormAlert>}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />}>Close</DialogClose>
        <Button type="button" size="lg" className="h-11" onClick={download} disabled={downloading}>
          <DownloadIcon aria-hidden="true" />
          {downloading ? "Downloading…" : "Download"}
        </Button>
      </DialogFooter>
    </>
  );
};
