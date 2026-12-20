"use client";

import { TriangleAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";

interface PageErrorProps {
  error: Error;
  retry: () => void;
  // h1 when the page has no other title; h2 inside the app shell's header.
  titleAs: "h1" | "h2";
}

// The body of every error.tsx: what failed, in words from the error mapper,
// and one way to try again.
export const PageError = ({ error, retry, titleAs: Title }: PageErrorProps) => (
  <div role="alert" className="w-full max-w-md space-y-4">
    <div className="flex items-center gap-x-2 text-destructive">
      <TriangleAlertIcon aria-hidden="true" className="size-5 shrink-0" />
      <Title className="text-xl font-semibold">This page couldn&apos;t load</Title>
    </div>
    <p className="text-sm text-muted-foreground">
      {getErrorMessage(error, "Something went wrong on our end. Try again.")}
    </p>
    <Button size="lg" className="h-11" onClick={() => retry()}>
      Try again
    </Button>
  </div>
);
