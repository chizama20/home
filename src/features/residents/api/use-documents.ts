import { useMemo } from "react";
import { useMutation } from "convex/react";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { NewDocument, VoidReason } from "../types";

// Document writes (admins). Upload is the Convex upload-URL pattern, run
// when the form is submitted (never when a file is picked: the server
// refuses uploads older than an hour): get a URL, POST the file, record it.
export function useDocumentActions() {
  const { orgId } = useCurrentOrg();
  const generateUploadUrl = useMutation(api.residentDocuments.generateUploadUrl);
  const create = useMutation(api.residentDocuments.create);
  const voidDocument = useMutation(api.residentDocuments.voidDocument);
  const setStaffCanView = useMutation(api.residentDocuments.setStaffCanView);

  return useMemo(
    () => ({
      upload: async (residentId: Id<"residents">, doc: NewDocument) => {
        const { uploadUrl } = await generateUploadUrl({ orgId, residentId });
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": doc.file.type },
          body: doc.file,
        });
        if (!response.ok) throw new Error("UPLOAD_FAILED");
        const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
        return create({
          orgId,
          residentId,
          storageId,
          type: doc.type,
          completedOn: doc.completedOn,
          title: doc.title ?? undefined,
          staffCanView: doc.replaces === null && doc.staffCanView !== null ? doc.staffCanView : undefined,
          replaces:
            doc.replaces === null
              ? undefined
              : { documentId: doc.replaces.documentId as Id<"residentDocuments">, how: doc.replaces.how },
        });
      },
      voidDocument: (documentId: Id<"residentDocuments">, reason: VoidReason) =>
        voidDocument({ orgId, documentId, reason }),
      setStaffCanView: (documentId: Id<"residentDocuments">, staffCanView: boolean) =>
        setStaffCanView({ orgId, documentId, staffCanView }),
    }),
    [orgId, generateUploadUrl, create, voidDocument, setStaffCanView],
  );
}
