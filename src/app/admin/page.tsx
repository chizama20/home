import { redirect } from "next/navigation";

// /admin has one screen for now. Without this page, /admin would fall through
// to /[orgSlug] ("admin" is a reserved slug) and bounce to "/".
export default function AdminPage() {
  redirect("/admin/orgs");
}
