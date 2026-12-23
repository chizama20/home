"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import {
    ArrowLeftRightIcon,
    ChevronsUpDownIcon,
    LogOutIcon,
    ShieldCheckIcon,
    type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { THEME_OPTIONS } from "@/lib/theme";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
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
import { useMyMemberships } from "@/features/orgs/api/use-my-memberships";
import { ORG_PICKER_PATH } from "@/features/orgs/sections";
import { usePlatformViewer } from "@/features/platform/api/use-platform-viewer";
import { useAuthFlows } from "../api/use-auth-flows";
import { useCurrentUser } from "../api/use-current-user";

interface UserButtonProps {
    // "rail" sits on the navy sidebar and shows the name on wide screens.
    variant?: "header" | "rail";
    // Org pages that don't fit in the phone tab bar (Settings, and My shifts
    // for admins), shown as menu items.
    links?: readonly UserMenuLink[];
    // The org being viewed. Someone in several orgs sees it in the menu with
    // "Switch organization"; everyone else sees no org section.
    orgName?: string;
}

export type UserMenuLink = { href: string; label: string; icon: LucideIcon };

export const UserButton = ({ variant = "header", links, orgName }: UserButtonProps) => {
    const { signOut } = useAuthFlows();
    const { theme, setTheme } = useTheme();
    const { data: user, isLoading } = useCurrentUser();
    // Platform admins get a way into /admin/orgs; no one else sees the item.
    const { data: viewer } = usePlatformViewer();
    const { data: memberships } = useMyMemberships();
    const canSwitchOrg = orgName !== undefined && (memberships?.length ?? 0) > 1;
    const isRail = variant === "rail";

    if (isLoading) {
        return <UserButtonSkeleton variant={variant} />;
    }

    if (!user) {
        return null;
    }

    const name = user.name ?? [user.firstName, user.lastName].filter(Boolean).join(" ");
    const avatarLetter = (user.firstName || name || user.email || "?")
        .charAt(0)
        .toUpperCase();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                className={cn(
                    "flex shrink-0 items-center outline-none transition-colors",
                    isRail
                        ? "h-11 w-full justify-center gap-2 rounded-md px-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:bg-sidebar-accent lg:justify-start"
                        : "size-11 justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50"
                )}
            >
                <Avatar className="size-8">
                    <AvatarImage src={user.image ?? undefined} alt="" referrerPolicy="no-referrer" />
                    <AvatarFallback
                        aria-hidden="true"
                        className={cn(
                            isRail
                                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                : "bg-primary text-primary-foreground"
                        )}
                    >
                        {avatarLetter}
                    </AvatarFallback>
                </Avatar>
                <span className="sr-only">Account menu: </span>
                <span
                    className={cn(
                        "min-w-0 flex-1 truncate text-left text-sm font-medium",
                        isRail ? "sr-only lg:not-sr-only" : "sr-only"
                    )}
                >
                    {name || user.email}
                </span>
                {isRail && (
                    <ChevronsUpDownIcon aria-hidden="true" className="hidden size-4 shrink-0 lg:block" />
                )}
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className="w-60"
                side={isRail ? "right" : "bottom"}
                align="end"
            >
                <div className="flex flex-col gap-1 px-1.5 py-1.5">
                    {name && <p className="text-sm font-medium leading-snug break-words">{name}</p>}
                    {user.email && (
                        <p title={user.email} className="truncate text-xs leading-none text-muted-foreground">
                            {user.email}
                        </p>
                    )}
                </div>
                <DropdownMenuSeparator />
                {canSwitchOrg && (
                    <>
                        <DropdownMenuGroup>
                            <DropdownMenuLabel className="truncate" title={orgName}>
                                {orgName}
                            </DropdownMenuLabel>
                            <DropdownMenuItem render={<Link href={ORG_PICKER_PATH} />}>
                                <ArrowLeftRightIcon aria-hidden="true" />
                                Switch organization
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                    </>
                )}
                <DropdownMenuGroup>
                    <DropdownMenuLabel>Theme</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                        {THEME_OPTIONS.map((option) => (
                            <DropdownMenuRadioItem key={option.value} value={option.value}>
                                <option.icon aria-hidden="true" />
                                {option.label}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                {viewer?.isPlatformAdmin && (
                    <DropdownMenuItem render={<Link href="/admin/orgs" />}>
                        <ShieldCheckIcon aria-hidden="true" />
                        Platform admin
                    </DropdownMenuItem>
                )}
                {links?.map((link) => (
                    <DropdownMenuItem key={link.href} render={<Link href={link.href} />}>
                        <link.icon aria-hidden="true" />
                        {link.label}
                    </DropdownMenuItem>
                ))}
                <DropdownMenuItem onClick={() => signOut()}>
                    <LogOutIcon aria-hidden="true" />
                    Sign out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

const UserButtonSkeleton = ({ variant }: { variant: "header" | "rail" }) => {
    if (variant === "rail") {
        return (
            <div className="flex h-11 w-full items-center justify-center gap-2 px-2 lg:justify-start">
                <span role="status" className="sr-only">Loading account</span>
                <Skeleton className="size-8 shrink-0 rounded-full bg-sidebar-accent" />
                <Skeleton className="hidden h-4 flex-1 bg-sidebar-accent lg:block" />
            </div>
        );
    }

    return (
        <div className="flex size-11 shrink-0 items-center justify-center">
            <span role="status" className="sr-only">Loading account</span>
            <Skeleton className="size-8 rounded-full" />
        </div>
    );
};
