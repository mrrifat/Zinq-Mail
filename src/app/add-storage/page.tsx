import type { Metadata } from "next";
import Link from "next/link";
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

/** Opened from the email about storage that was paid through a direct Creem link. */
export default async function AddStoragePage({ searchParams }: { searchParams: Promise<{ claim?: string | string[] }> }) {
  const { claim } = await searchParams;
  const token = typeof claim === "string" ? claim : "";
  const db = getDb();
  const bought = peekUnclaimedStorage(db, token);
  const user = await getSessionUser();
  const size = bought ? `${bought.blocks * 100} GB` : "";

  let title = `Add ${size} to your team`;
  let text = "";
  let action: React.ReactNode = null;
  if (!bought) {
    title = "This link can't be used";
    text = "It was already used or is not valid. If you paid and don't see your storage, contact support@zinqmail.com.";
  } else if (!user) {
    text = "Sign in as the team owner, then open the link from your email again.";
    action = <Link href="/login" className={linkClass}>Sign in</Link>;
  } else if (!user.org_id || user.org_id === FREE_ORG_ID || !canManageBilling(user.role)) {
    text = `You're signed in as ${user.email}. Only a team owner can add this storage. Sign in as the owner, then open the link again.`;
  } else if (!canBuyStorage(db, user.org_id)) {
    text = "Extra storage works with a paid Solo, Team, Business or Scale plan. Choose a plan first, then open the link again. It keeps working.";
    action = <Link href="/admin?billing=open" className={linkClass}>Choose a plan</Link>;
  } else if (getStorageAddon(db, user.org_id)) {
    text = "Your team already pays for extra storage. Contact support@zinqmail.com and we'll combine the two.";
  } else {
    const org = db.prepare("SELECT name FROM organisations WHERE id = ?").get(user.org_id) as { name: string } | undefined;
    text = `Your payment is ready. This adds ${size} of shared storage to ${org?.name || "your team"}.`;
    action = <AddStorageButton token={token} size={size} />;
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--env-canvas-bg)] px-4 text-[var(--env-text)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" className="h-6 w-auto" />
        <h1 className="mt-6 text-lg font-bold">{title}</h1>
        <p className="mt-2 text-sm text-[var(--env-muted)]">{text}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </main>
  );
}
