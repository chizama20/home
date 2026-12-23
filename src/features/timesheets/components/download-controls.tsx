"use client";

import { useState, type ReactNode } from "react";
import { CheckIcon, DownloadIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { downloadedNotice, notApprovedText, NOTHING_APPROVED_TEXT, saveCsv } from "../lib/download";

export type DownloadResult = { filename: string; csv: string; memberCount: number };

interface DownloadControlsProps {
  // People approved in this period: the file holds only them.
  approvedCount: number;
  // People in the period not approved: said before downloading.
  notApprovedCount: number;
  // The main action once everyone is approved.
  primary: boolean;
  // Rejects with the server error, shown here.
  onDownload: () => Promise<DownloadResult>;
  toMessage: (err: unknown) => string;
  // Other actions on the same line (Print summary).
  children?: ReactNode;
}

// "Download for payroll" (§11a): approved hours in the basic CSV. Says
// before downloading who the file leaves out (people not approved yet),
// then what was downloaded. The server builds the file; the browser saves
// it.
export const DownloadControls = ({
  approvedCount,
  notApprovedCount,
  primary,
  onDownload,
  toMessage,
  children,
}: DownloadControlsProps) => {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const blocked = approvedCount === 0;
  const leftOut = notApprovedText(notApprovedCount);
  const hint = blocked ? NOTHING_APPROVED_TEXT : leftOut;

  const download = () => {
    setNotice(null);
    setError(null);
    setBusy(true);
    onDownload()
      .then((result) => {
        saveCsv(result.filename, result.csv);
        setNotice(downloadedNotice(result));
      })
      .catch((err: unknown) => setError(toMessage(err)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={primary ? "default" : "outline"}
          size="lg"
          className="h-11 md:h-8"
          disabled={busy || blocked}
          aria-describedby={hint !== null ? "download-hint" : undefined}
          onClick={download}
        >
          <DownloadIcon aria-hidden="true" />
          {busy ? "Downloading…" : "Download for payroll"}
        </Button>
        {children}
      </div>
      {hint !== null && (
        <p id="download-hint" className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error !== null && <FormAlert>{error}</FormAlert>}
      <div role="status">
        {notice !== null && (
          <p className="flex items-start gap-1.5 text-sm">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {notice}
          </p>
        )}
      </div>
    </div>
  );
};
