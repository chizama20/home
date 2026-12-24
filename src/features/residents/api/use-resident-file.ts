import { useCallback, useEffect, useRef } from "react";
import { useConvexAuth } from "@convex-dev/auth/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { documentFilename, fetchResidentFile, type FileDisposition, type FileFailure } from "../lib/documents";
import type { DocumentContentType, DocumentType } from "../types";

// Fetches one resident file from POST /resident-files on the Convex site
// (never a storage URL). The access row is written by the server before
// any byte leaves. A 401 or network error forces one token refresh.
export function useResidentFile() {
  const { orgId } = useCurrentOrg();
  const { fetchAccessToken } = useConvexAuth();

  return useCallback(
    (doc: { documentId: string; contentType: DocumentContentType }, disposition: FileDisposition) =>
      fetchResidentFile({
        siteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? "",
        orgId,
        documentId: doc.documentId,
        disposition,
        contentType: doc.contentType,
        getToken: () => fetchAccessToken({ forceRefreshToken: false }),
        refreshToken: () => fetchAccessToken({ forceRefreshToken: true }),
      }),
    [orgId, fetchAccessToken],
  );
}

// Saves one document to the device (logged by the server as a download),
// named from type and date only. Resolves to the failure, or null; never
// rejects. Admins only (the file route refuses attachments to staff).
export function useDownloadDocument() {
  const fetchFile = useResidentFile();
  // Blob URLs waiting to be revoked; revoked at once if the page unmounts.
  const pending = useRef(new Map<number, string>());

  useEffect(() => {
    const waiting = pending.current;
    return () => {
      for (const [timer, url] of waiting) {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      waiting.clear();
    };
  }, []);

  return useCallback(
    async (doc: {
      documentId: string;
      contentType: DocumentContentType;
      type: DocumentType;
      completedOn: string;
    }): Promise<FileFailure | null> => {
      const result = await fetchFile(doc, "attachment");
      if (!result.ok) return result.failure;
      try {
        const url = URL.createObjectURL(result.blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = documentFilename(doc.type, doc.completedOn, doc.contentType);
        link.click();
        // Give the browser a moment to start the download first.
        const timer = window.setTimeout(() => {
          URL.revokeObjectURL(url);
          pending.current.delete(timer);
        }, 10_000);
        pending.current.set(timer, url);
        return null;
      } catch {
        return "network";
      }
    },
    [fetchFile],
  );
}
