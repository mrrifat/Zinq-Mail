"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { SectionHeader, SettingCard, SettingRow } from "./SettingsUi";

export function SectionEmailApps({ userEmail }: { userEmail: string }) {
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
    navigator.clipboard.writeText(val);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Email apps"
        description="Connect Apple Mail, Thunderbird, Outlook, or mobile clients via IMAP and SMTP."
      />

      <SettingCard
        title="IMAP & SMTP server settings"
        description="Use an App Password from Security if 2FA is enabled."
      >
        <div className="py-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              key: "imap",
              title: "Incoming mail (IMAP)",
              host: mailHost,
              ports: "993 (SSL/TLS) · 143 (STARTTLS)",
            },
            {
              key: "smtp",
              title: "Outgoing mail (SMTP)",
              host: mailHost,
              ports: "465 (SSL/TLS) · 587 (STARTTLS)",
            },
          ].map((item) => (
            <div
              key={item.key}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="rounded-lg border p-3.5 space-y-1.5"
            >
              <div className="text-xs font-semibold">{item.title}</div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span>{item.host}</span>
                <button
                  type="button"
                  onClick={() => copyText(item.key, item.host)}
                  aria-label={`Copy ${item.title} host`}
                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {copied === item.key ? (
                    <Check className="w-3.5 h-3.5 text-[#B4481C]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <div className="text-[11px] font-mono text-[#4B5563] dark:text-[#B4BDC8]">
                {item.ports}
              </div>
            </div>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        title="Autoconfig & mobile setup"
        description="Download a signed configuration profile or scan the QR code on your phone."
      >
        <SettingRow
          label="Apple Mail & iOS profile"
          description="Pre-configures IMAP and SMTP in one click."
        >
          <a
            href={`/api/autoconfig/mobileconfig?email=${encodeURIComponent(userEmail)}`}
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Download .mobileconfig
          </a>
        </SettingRow>

        <SettingRow
          label="Autoconfig endpoints"
          description="Thunderbird & Outlook autodiscovery URLs."
        >
          <div className="flex flex-wrap gap-2 text-xs font-mono">
            <a
              href="/mail/config-v1.1.xml"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              /mail/config-v1.1.xml
            </a>
            <span>·</span>
            <a
              href="/autodiscover/autodiscover.xml"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              /autodiscover/autodiscover.xml
            </a>
          </div>
        </SettingRow>

        <SettingRow
          label="Phone setup QR code"
          description="Scan with your mobile camera to download the mail profile."
        >
          {qrUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrUrl}
              alt="Mobile setup QR code"
              className="w-28 h-28 rounded-lg border border-[var(--env-card-border)] bg-white p-1"
            />
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-[#4B5563]">
              <QrCode className="w-4 h-4" />
              Generating QR...
            </div>
          )}
        </SettingRow>
      </SettingCard>
    </div>
  );
}
