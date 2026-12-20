import { TriangleAlertIcon } from "lucide-react";

// A form- or dialog-level error that isn't about one field. Field errors sit
// under their input instead.
export const FormAlert = ({ children }: { children: string }) => (
  <div
    role="alert"
    className="flex items-center gap-x-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
  >
    <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
    <p>{children}</p>
  </div>
);
