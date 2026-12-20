import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// An inline text action ("Sign up", "Forgot password?"). The vertical
// padding is cancelled by a negative margin, so with text-xs the tap area is
// 44px tall without pushing the surrounding text apart.
export const AuthLinkButton = ({ className, ...props }: ComponentProps<"button">) => (
  <button
    type="button"
    className={cn(
      "-my-3.5 inline-flex items-center rounded-sm py-3.5 font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
      className,
    )}
    {...props}
  />
);
