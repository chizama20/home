"use client";

import { PendingInvites } from "@/features/invites/components/pending-invites";

// The Team page. Step 5.1 builds the invites part; Step 5.2 adds the member
// list here as Active / Deactivated tabs, with pending invites on Active
// (PLAN.md §11, Dec 20). Admin page; the server checks the role on every
// invites and members function.
export const TeamScreen = () => (
  <div className="max-w-3xl">
    <PendingInvites />
  </div>
);
