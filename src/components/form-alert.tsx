import type { ReactNode } from "react";
import { TriangleAlertIcon } from "lucide-react";

interface FormAlertProps {
  children: string;
  // One follow-up the person can take, e.g. "Reset your password".
  action?: ReactNode;
}

// A form- or dialog-level error that isn't about one field. Field errors sit
// under their input instead.
export const FormAlert = ({ children, action }: FormAlertProps) => (
  <div
    role="alert"
    className="flex items-start gap-x-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
  >
    <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
    <div className="space-y-1">
      <p>{children}</p>
      {action}
    </div>
  </div>
);
