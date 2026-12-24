import type { Metadata } from "next";

import { InviteScreen } from "@/features/invites/components/invite-screen";

export const metadata: Metadata = {
  title: "Invite",
  // The token is the invite: keep the URL out of Referer headers and out of
  // search engines.
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

// Open signed out or in; the proxy lets /invite/<token> through without a
// session (src/proxy.ts).
export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  return <InviteScreen token={token} />;
}
