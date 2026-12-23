"use client";

import Link from "next/link";
import { ChevronDownIcon, HouseIcon, SettingsIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { subPagePath } from "@/features/orgs/sections";

// Same box as the switcher's trigger, so the header doesn't move on load.
export const HomeSwitcherSkeleton = () => (
  <Skeleton className="h-11 w-28 shrink-0 rounded-lg min-[400px]:w-32 md:h-8 md:w-40" />
);

// Which home the app is showing, like Homebase's location switcher. Hidden
// when the org has no homes yet (Dash offers to add the first one).
export const HomeSwitcher = () => {
  const { role, slug } = useCurrentOrg();
  const { homes, currentHome, selectHome } = useCurrentHome();

  if (homes === undefined) return <HomeSwitcherSkeleton />;
  if (currentHome === null) return null;

  const onValueChange = (value: unknown) => {
    const next = homes.find((home) => home._id === value);
    if (next) selectHome(next._id);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="lg"
            className="h-11 max-w-28 min-w-0 min-[400px]:max-w-36 sm:max-w-56 md:h-8"
          />
        }
      >
        <HouseIcon aria-hidden="true" className="hidden sm:block" />
        <span className="sr-only">Current home: </span>
        <span className="truncate" title={currentHome.name}>{currentHome.name}</span>
        <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Homes</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={currentHome._id} onValueChange={onValueChange}>
            {homes.map((home) => (
              <DropdownMenuRadioItem key={home._id} value={home._id}>
                <span className="truncate" title={home.name}>{home.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {role === "admin" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href={subPagePath(slug, "homes")} />}>
              <SettingsIcon aria-hidden="true" />
              Manage homes
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
