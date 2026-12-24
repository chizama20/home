import { CheckIcon, XIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { passwordRequirements } from "../../../../convex/passwordRequirements";

// The live password rules under a new-password field. The same list the
// server enforces (convex/passwordRequirements.ts).
export const PasswordChecklist = ({ password }: { password: string }) => (
  <ul className="space-y-1 text-xs">
    {passwordRequirements.map((requirement) => {
      const met = requirement.test(password);
      return (
        <li
          key={requirement.label}
          className={cn(
            "flex items-center gap-x-1.5 transition-colors",
            met ? "text-success" : "text-muted-foreground",
          )}
        >
          {met ? (
            <CheckIcon aria-hidden="true" className="size-3.5" />
          ) : (
            <XIcon aria-hidden="true" className="size-3.5" />
          )}
          <span className="sr-only">{met ? "Done:" : "Needed:"}</span>
          {requirement.label}
        </li>
      );
    })}
  </ul>
);
