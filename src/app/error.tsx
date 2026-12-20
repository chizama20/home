"use client";

import { PageError } from "@/components/page-error";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main className="flex flex-1 justify-center px-4 py-16">
      <PageError error={error} retry={retry} titleAs="h1" />
    </main>
  );
}
