"use client";

import { useId, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// "More options": the rarer fields, closed by default (simple first).
// Controlled, so a server error on a hidden field can open it.
interface MoreOptionsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // "More options" unless the section has a better name ("More details").
  label?: string;
  children: ReactNode;
}

export const MoreOptions = ({ open, onOpenChange, label = "More options", children }: MoreOptionsProps) => {
  const id = useId();
  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        className="-ml-2 h-11 text-primary md:h-8"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
      >
        {label}
        <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <div id={id} className="mt-2 space-y-4">
          {children}
        </div>
      )}
    </div>
  );
};
