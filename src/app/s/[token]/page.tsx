import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/lib/db";
import { getProtectedInfo } from "@/lib/mail/protected-mail";
import ProtectedMailView from "./ProtectedMailView";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: t("protectedEmailTitle"),
    robots: { index: false, follow: false },
  };
}

// Public page where someone outside Zinq opens a password-protected email.
export default async function ProtectedMailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations("protectedMail");
  const info = getProtectedInfo(getDb(), token);
  return (
    <main className="min-h-screen flex items-start sm:items-center justify-center bg-[var(--env-canvas-bg)] px-4 py-10 text-[var(--env-text)]">
      <div className="w-full max-w-2xl rounded-3xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-6 shadow-[0_8px_24px_rgba(17,24,39,0.08)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/zinq-logo.svg" alt="Zinq Mail" width={296} height={72} className="h-6 w-auto mb-5" />
        {info ? (
          <ProtectedMailView
            token={token}
            from={info.fromName ? `${info.fromName} <${info.fromEmail}>` : info.fromEmail}
            hint={info.hint}
            expiresAt={info.expiresAt}
          />
        ) : (
          <div>
            <h1 className="text-lg font-semibold">{t("goneTitle")}</h1>
            <p className="mt-1 text-sm text-[var(--env-muted)]">{t("goneText")}</p>
          </div>
        )}
      </div>
    </main>
  );
}
