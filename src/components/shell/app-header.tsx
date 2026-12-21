import Link from "next/link";
import { ChevronLeftIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { UserButton } from "@/features/auth/components/user-button";
import { HomeSwitcher } from "./home-switcher";
import { HeaderFrame } from "./shell-frame";

interface AppHeaderProps {
  title: string;
  orgName: string;
  settingsHref: string;
  // On sub-pages (Settings → Homes), the parent page to go back to.
  back?: { href: string; label: string };
}

// Page title and home switcher on every screen. On phones it also carries the
// org name and the account menu, which live in the rail on wider screens.
export const AppHeader = ({ title, orgName, settingsHref, back }: AppHeaderProps) => (
  <HeaderFrame>
    <div className="flex min-w-0 items-center gap-1">
      {back && (
        <Link
          href={back.href}
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "-ml-2 size-11 md:size-8")}
        >
          <ChevronLeftIcon aria-hidden="true" className="size-5" />
          <span className="sr-only">Back to {back.label}</span>
        </Link>
      )}
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground md:hidden">{orgName}</p>
        {title && <h1 className="truncate text-xl font-semibold">{title}</h1>}
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <HomeSwitcher />
      <div className="md:hidden">
        <UserButton settingsHref={settingsHref} orgName={orgName} />
      </div>
    </div>
  </HeaderFrame>
);
