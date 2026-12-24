"use client";

import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  useCurrentOrg,
  type CurrentOrg,
} from "@/features/orgs/components/current-org-provider";
import { orgPath, type OrgSection } from "@/features/orgs/sections";
import { navItem } from "./nav-items";

type RoleText = string | Record<CurrentOrg["role"], string>;

interface SectionEmptyProps {
  section: OrgSection;
  title: RoleText;
  description: RoleText;
  // One way forward, per role, to a section that already has something
  // (e.g. staff Dash → My shifts).
  action?: Partial<Record<CurrentOrg["role"], { label: string; section: OrgSection }>>;
}

// The empty state for a whole section, with copy per role where admins and
// staff use the section differently.
export const SectionEmpty = ({ section, title, description, action }: SectionEmptyProps) => {
  const { role, slug } = useCurrentOrg();
  const roleAction = action?.[role];
  const Icon = navItem(section).icon;
  const forRole = (text: RoleText) => (typeof text === "string" ? text : text[role]);

  return (
    <Empty className="min-h-64 border border-border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{forRole(title)}</EmptyTitle>
        <EmptyDescription>{forRole(description)}</EmptyDescription>
      </EmptyHeader>
      {roleAction && (
        <EmptyContent>
          <Link
            href={orgPath(slug, roleAction.section)}
            className={buttonVariants({ size: "lg", className: "h-11" })}
          >
            {roleAction.label}
          </Link>
        </EmptyContent>
      )}
    </Empty>
  );
};
