import { useCallback } from "react";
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
// named from type and date only. Resolves to the failure, or null.
export function useDownloadDocument() {
  const fetchFile = useResidentFile();
  return useCallback(
    async (doc: {
      documentId: string;
      contentType: DocumentContentType;
      type: DocumentType;
      completedOn: string;
    }): Promise<FileFailure | null> => {
      const result = await fetchFile(doc, "attachment");
      if (!result.ok) return result.failure;
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = documentFilename(doc.type, doc.completedOn, doc.contentType);
      link.click();
      // Give the browser a moment to start the download first.
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return null;
    },
    [fetchFile],
  );
}
