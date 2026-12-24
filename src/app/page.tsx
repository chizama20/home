import { OrgRedirect } from "@/features/orgs/components/org-redirect";
import { ORG_PICKER_PARAM } from "@/features/orgs/sections";

export default async function Home({ searchParams }: PageProps<"/">) {
  const { [ORG_PICKER_PARAM]: pick } = await searchParams;
  return <OrgRedirect pick={pick !== undefined} />;
}
