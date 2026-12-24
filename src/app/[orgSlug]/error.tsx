"use client";

import { PageError } from "@/components/page-error";

// Page errors under /[orgSlug] render inside the shell, so the rail, header
// and tab bar stay and the person can go somewhere else.
export default function OrgErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <PageError error={error} retry={retry} titleAs="h2" />;
}
