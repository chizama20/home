import Link from "next/link";
import { ChevronLeftIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { UserButton, type UserMenuLink } from "@/features/auth/components/user-button";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { HomeSwitcher } from "./home-switcher";
import { HeaderFrame } from "./shell-frame";

interface AppHeaderProps {
  title: string;
  orgName: string;
  // Pages that don't fit in the phone tab bar, for the phone account menu.
  menuLinks: readonly UserMenuLink[];
  // On sub-pages (Settings → Homes), the parent page to go back to.
  back?: { href: string; label: string };
}

// Page title, home switcher and notifications on every screen. On phones it
// also carries the org name and the account menu, which live in the rail on
// wider screens.
export const AppHeader = ({ title, orgName, menuLinks, back }: AppHeaderProps) => (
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
        <p className="truncate text-xs text-muted-foreground md:hidden" title={orgName}>{orgName}</p>
        {title && (
          <h1 className="truncate text-xl font-semibold" title={title}>
            {title}
          </h1>
        )}
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-1 md:gap-2">
      <HomeSwitcher />
      <NotificationBell />
      <div className="md:hidden">
        <UserButton links={menuLinks} orgName={orgName} />
      </div>
    </div>
  </HeaderFrame>
);
