import { requireOrgAdminPage } from "@/lib/page-guards";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireOrgAdminPage();
  return children;
}
