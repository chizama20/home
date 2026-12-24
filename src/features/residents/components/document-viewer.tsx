"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { blobSession, documentDates, documentName, fileFetchError, viewerMode, type FileFailure } from "../lib/documents";
import type { StaffDocument } from "../types";

interface DocumentViewerProps {
  // The document to show; null keeps the dialog closed.
  doc: StaffDocument | null;
  onClose: () => void;
  isAdmin: boolean;
}

type Loaded = { url: string } | { failure: FileFailure };
type Session = ReturnType<typeof blobSession>;

const WIDE = "(min-width: 1024px)";
const subscribeWide = (onChange: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
// Wide enough for a framed PDF. False on the server and until hydrated, so
// a phone never mounts the frame at all.
const useWideScreen = () =>
  useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);

// Opens one resident document: fetched on open (logged by the server as a
// view), held as a Blob URL of its allow-listed type. The URL is revoked,
// and a tab it was opened in closed, on close, when the page locks (the
// dialog unmounts) and on unmount. No caching, no storage URL.
export const DocumentViewer = ({ doc, onClose, isAdmin }: DocumentViewerProps) => (
  <Dialog open={doc !== null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
      {/* Keyed by document: each open mounts a fresh body, so one fetch per open. */}
      {doc && <ViewerBody key={doc.documentId} doc={doc} isAdmin={isAdmin} />}
    </DialogContent>
  </Dialog>
);

const ViewerBody = ({ doc, isAdmin }: { doc: StaffDocument; isAdmin: boolean }) => {
  const fetchFile = useResidentFile();
  const downloadDocument = useDownloadDocument();
  const { signOut } = useAuthFlows();
  const wide = useWideScreen();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailure, setDownloadFailure] = useState<FileFailure | null>(null);
  // One fetch per open: Strict Mode runs the effect twice on mount, and the
  // second run reuses the first request (the use-resident-grant pattern).
  const inFlight = useRef<{ documentId: string; request: ReturnType<typeof fetchFile> } | null>(null);
  const session = useRef<Session | null>(null);

  useEffect(() => {
    let live = true;
    if (inFlight.current?.documentId !== doc.documentId) {
      inFlight.current = { documentId: doc.documentId, request: fetchFile(doc, "inline") };
    }
    inFlight.current.request
      .then((result) => {
        if (!live) return;
        if (!result.ok) return setLoaded({ failure: result.failure });
        session.current = blobSession(result.blob);
        setLoaded({ url: session.current.url });
      })
      .catch(() => live && setLoaded({ failure: "network" }));
    return () => {
      live = false;
      session.current?.close();
      session.current = null;
    };
  }, [doc, fetchFile]);

  const download = () => {
    setDownloading(true);
    setDownloadFailure(null);
    void downloadDocument(doc)
      .then(setDownloadFailure)
      .catch(() => setDownloadFailure("network"))
      .finally(() => setDownloading(false));
  };

  // A new tab, not a frame, on narrow screens. The handle is kept (no
  // noopener) so closing the viewer closes the tab too.
  const openInTab = () => session.current?.attachTab(window.open(session.current.url, "_blank"));

  const failure = loaded && "failure" in loaded ? loaded.failure : null;
  const url = loaded && "url" in loaded ? loaded.url : null;
  const mode = viewerMode(doc.contentType, wide);
  const name = documentName(doc);
  const status =
    // A failure is announced by the alert below, not twice.
    failure !== null
      ? ""
      : url === null
        ? "Opening document"
        : mode === "newTab"
          ? `${name} is ready. It opens in a new tab.`
          : `${name} is open.`;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">{name}</DialogTitle>
        <DialogDescription>{documentDates(doc)}</DialogDescription>
      </DialogHeader>

      <p role="status" className="sr-only">
        {status}
      </p>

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
        <Skeleton className="h-[50vh] w-full rounded-md" />
      ) : mode === "frame" ? (
        // No sandbox attribute: Chrome refuses to render a PDF in a sandboxed
        // frame. The protection is the Blob pinned to application/pdf (the
        // row's allow-listed type, never the response's) plus the server's
        // magic-byte check on upload.
        <iframe src={url} title={name} className="h-[70vh] w-full rounded-md border border-border" />
      ) : mode === "newTab" ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            PDFs open in a new tab. Close the document when you&apos;re done.
          </p>
          <Button size="lg" className="h-11 w-full sm:w-auto" onClick={openInTab}>
            <ExternalLinkIcon aria-hidden="true" />
            Open PDF
          </Button>
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a Blob URL; next/image can't load it
        <img src={url} alt={name} className="max-h-[70vh] w-full rounded-md border border-border object-contain" />
      )}

      {downloadFailure !== null && <FormAlert>{fileFetchError(downloadFailure, isAdmin)}</FormAlert>}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />}>Close</DialogClose>
        {isAdmin && (
          <Button type="button" size="lg" className="h-11" onClick={download} disabled={downloading}>
            <DownloadIcon aria-hidden="true" />
            {downloading ? "Downloading…" : "Download"}
          </Button>
        )}
      </DialogFooter>
    </>
  );
};
