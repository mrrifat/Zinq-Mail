import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { privatePageMetadata } from "@/lib/marketing/seo";
import { getSessionUser } from "@/lib/auth";
import { canManageBilling } from "@/lib/roles";
import { getDb } from "@/lib/db";
import { FREE_ORG_ID } from "@/lib/free/constants";
import { canBuyStorage, getStorageAddon } from "@/lib/cloud/storage-addon";
import { peekUnclaimedStorage } from "@/lib/cloud/unclaimed-storage";
import { AddStorageButton } from "@/components/AddStorageButton";

export const metadata: Metadata = privatePageMetadata("Add storage");

export const dynamic = "force-dynamic";

const linkClass =
  "inline-flex items-center rounded-xl bg-[var(--env-accent)] px-4 py-2 text-sm font-semibold text-[var(--env-text)] hover:brightness-95";
const BRAND_NAME = "Zinq Mail";

/** Opened from the email about storage that was paid through a direct Creem link. */
export default async function AddStoragePage({ searchParams }: { searchParams: Promise<{ claim?: string | string[] }> }) {
  const t = await getTranslations("billing");
  const { claim } = await searchParams;
  const token = typeof claim === "string" ? claim : "";
  const db = getDb();
  const bought = peekUnclaimedStorage(db, token);
  const user = await getSessionUser();
  const size = bought ? `${bought.blocks * 100} GB` : "";

  let title = t("addStorageTitle", { size });
  let text = "";
  let action: React.ReactNode = null;
  if (!bought) {
    title = t("linkCantBeUsed");
    text = t("linkAlreadyUsed");
  } else if (!user) {
    text = t("signInAsOwner");
    action = <Link href="/login" className={linkClass}>{t("signIn")}</Link>;
  } else if (!user.org_id || user.org_id === FREE_ORG_ID || !canManageBilling(user.role)) {
    text = t("signedInNotOwner", { email: user.email });
  } else if (!canBuyStorage(db, user.org_id)) {
    text = t("requiresPaidPlan");
    action = <Link href="/admin?billing=open" className={linkClass}>{t("choosePlan")}</Link>;
  } else if (getStorageAddon(db, user.org_id)) {
    text = t("alreadyHasStorage");
  } else {
    const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(user.org_id) as { name: string } | undefined;
    text = t("paymentReadyAdds", { size, team: org?.name || t("yourTeam") });
    action = <AddStorageButton token={token} size={size} />;
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--env-canvas-bg)] px-4 text-[var(--env-text)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt={BRAND_NAME} className="h-6 w-auto" />
        <h1 className="mt-6 text-lg font-bold">{title}</h1>
        <p className="mt-2 text-sm text-[var(--env-muted)]">{text}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </main>
  );
}
