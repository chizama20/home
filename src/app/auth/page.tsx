import type { Metadata } from "next";

import { AuthScreen } from "@/features/auth/components/auth-screen";

export const metadata: Metadata = {
  title: "Sign in",
  // Keeps ?redirectTo= (e.g. an invite path) out of Referer headers.
  referrer: "no-referrer",
};

export default async function SignInPage({ searchParams }: PageProps<"/auth">) {
  const { redirectTo } = await searchParams;
  return <AuthScreen redirectTo={typeof redirectTo === "string" ? redirectTo : undefined} />;
}
