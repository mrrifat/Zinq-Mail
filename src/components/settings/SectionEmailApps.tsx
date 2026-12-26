"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, Copy, Download, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { APP_PASSWORDS_ID, APP_PASSWORD_NAME_ID, AppPasswordsCard } from "./AppPasswordsCard";
import { SectionHeader, SettingCard, SettingRow, buttonClass } from "./SettingsUi";

export function SectionEmailApps({ userEmail }: { userEmail: string }) {
  const t = useTranslations("settings");
  const [copied, setCopied] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string>("");

  const webHost =
    typeof window !== "undefined"
      ? window.location.hostname
      : `app.${userEmail.split("@")[1] || "zinq.local"}`;
  const mailHost =
    webHost === "localhost" || webHost === "127.0.0.1"
      ? webHost
      : webHost.replace(/^(app|webmail)\./i, "mail.");

  useEffect(() => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : `https://${webHost}`;
    const setupUri = `${origin}/api/autoconfig/mobileconfig?email=${encodeURIComponent(
      userEmail
    )}`;
    QRCode.toDataURL(setupUri, { width: 140, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [webHost, userEmail]);

  function copyText(key: string, val: string) {
    void navigator.clipboard.writeText(val).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  function goToAppPasswords() {
    document.getElementById(APP_PASSWORDS_ID)?.scrollIntoView({ block: "start" });
    document.getElementById(APP_PASSWORD_NAME_ID)?.focus({ preventScroll: true });
  }

  function CopyValue({ id, value, label }: { id: string; value: string; label: string }) {
    const done = copied === id;
    return (
      <span className="inline-flex min-w-0 items-center gap-1">
        <span className="truncate font-mono text-[13px] text-[var(--env-text)]">{value}</span>
        <button
          type="button"
          onClick={() => copyText(id, value)}
          aria-label={t("copyLabel", { label })}
          title={done ? t("copied") : t("copyLabel", { label })}
          className="shrink-0 rounded-full p-1.5 text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)] transition-colors cursor-pointer"
        >
          {done ? (
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
          ) : (
            <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
          )}
        </button>
      </span>
    );
  }

  const servers = [
    { key: "imap", title: t("incomingMailImap"), port: "993", security: "SSL/TLS", alt: t("orPortStarttls", { port: "143" }) },
    { key: "smtp", title: t("outgoingMailSmtp"), port: "465", security: "SSL/TLS", alt: t("orPortStarttls", { port: "587" }) },
  ];

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t("emailApps")}
        description={t("useZinqMailInApple")}
      />

      <SettingCard
        title={t("setUpOnYourPhone")}
        description={t("theQuickestWayOnIphone")}
      >
        <div className="py-3 flex flex-col sm:flex-row sm:items-center gap-4">
          {qrUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrUrl}
              alt={t("qrCodeThatOpensThe")}
              className="size-32 shrink-0 rounded-xl border border-[var(--env-card-border)] bg-white p-1.5"
            />
          ) : (
            <div className="size-32 shrink-0 rounded-xl bg-[var(--env-row-hover)] animate-pulse flex items-center justify-center text-[var(--env-muted)]">
              <QrCode className="w-5 h-5" strokeWidth={1.75} />
            </div>
          )}
          <div className="space-y-3 min-w-0">
            <p className="text-[13px] text-[var(--env-muted)] max-w-sm">{t("scanTheCodeWithYour")}</p>
            <a
              href={`/api/autoconfig/mobileconfig?email=${encodeURIComponent(userEmail)}`}
              className={buttonClass("secondary")}
            >
              <Download strokeWidth={1.75} />{t("downloadSetupProfile")}</a>
          </div>
        </div>
      </SettingCard>

      <SettingCard
        title={t("setUpByHand")}
        description={t("mostAppsFindTheseOn")}
      >
        <div className="py-3 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
          {servers.map((item) => (
            <dl key={item.key} className="space-y-2 min-w-0">
              <dt className="text-sm font-medium text-[var(--env-text)]">{item.title}</dt>
              <dd className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-y-1.5 text-[13px]">
                <span className="text-[var(--env-muted)]">{t("server")}</span>
                <CopyValue id={`${item.key}-host`} value={mailHost} label={t("titleServer", { title: item.title })} />
                <span className="text-[var(--env-muted)]">{t("port")}</span>
                <span>
                  <span className="font-mono">{item.port}</span>{" "}
                  <span className="text-[var(--env-muted)]">({item.security}, {item.alt})</span>
                </span>
                <span className="text-[var(--env-muted)]">{t("username")}</span>
                <CopyValue id={`${item.key}-user`} value={userEmail} label={t("username2")} />
              </dd>
            </dl>
          ))}
        </div>
        <SettingRow
          label={t("password")}
          description={t("useAnAppPasswordNot")}
        >
          <button type="button" onClick={goToAppPasswords} className={buttonClass("secondary", "sm")}>{t("createAnAppPassword")}</button>
        </SettingRow>
      </SettingCard>

      <div id={APP_PASSWORDS_ID} className="scroll-mt-6">
        <AppPasswordsCard />
      </div>
    </div>
  );
}
