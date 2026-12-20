import type { ReactNode, Ref } from "react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";

interface AuthCardProps {
  title: string;
  description: ReactNode;
  // Lets the description double as the code field's description.
  descriptionId?: string;
  // Makes the title focusable, for screens that move focus to it when their
  // content changes (the invite page).
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}

// The frame every step of sign-in, sign-up, verification and reset shares.
export const AuthCard = ({
  title,
  description,
  descriptionId,
  titleRef,
  children,
}: AuthCardProps) => (
  <Card className="w-full gap-5 p-6 shadow-sm sm:p-8">
    <CardHeader className="gap-1.5 px-0">
      <h1
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        className="text-2xl font-semibold leading-snug break-words outline-none"
      >
        {title}
      </h1>
      <p id={descriptionId} className="text-sm text-muted-foreground">
        {description}
      </p>
    </CardHeader>
    <CardContent className="space-y-5 px-0">{children}</CardContent>
  </Card>
);
