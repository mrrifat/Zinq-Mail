"use client";

import { useTranslations } from "next-intl";
import React, { useState } from "react";
import { BarChart3 } from "lucide-react";

export interface SecurityReport {
  totalMailboxes: number;
  activeMailboxes: number;
  with2faCount: number;
  with2faPct: number;
  totalStorageUsedBytes: number;
  totalMessages: number;
  outboundLast7Days: number;
  mailboxes: Array<{ email: string; name: string; status: string; has2fa: boolean; usedBytes: number; quotaBytes: number }>;
}

export interface SignInRiskRow {
  email: string;
  failures: number;
  addresses: number;
  succeededSince: boolean;
}

const FIRST_ROWS = 10;
const card = "rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)]";

/** Many failures, or from many places, with no sign-in after: someone may be guessing the password. */
const isRisky = (r: SignInRiskRow) => !r.succeededSince && (r.failures >= 5 || r.addresses >= 3);

function size(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1) return bytes > 0 ? "Under 1 MB" : "0 MB";
  return mb < 1024 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

/** Security report on Scale: 2FA coverage, risky sign-ins and storage, per mailbox. */
export function SecurityReportCard({ report, risks }: { report: SecurityReport; risks: SignInRiskRow[] }) {
  const t = useTranslations("admin");
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? report.mailboxes : report.mailboxes.slice(0, FIRST_ROWS);
  const byEmail = new Map(risks.map((r) => [r.email, r]));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[
          ["Active mailboxes", `${report.activeMailboxes} of ${report.totalMailboxes}`],
          ["2FA coverage", `${report.with2faPct}% (${report.with2faCount})`],
          ["Risky sign-ins (7 days)", String(risks.filter(isRisky).length)],
          ["Storage used", size(report.totalStorageUsedBytes)],
          ["Emails stored", report.totalMessages.toLocaleString()],
          ["Emails sent (7 days)", report.outboundLast7Days.toLocaleString()],
        ].map(([label, value]) => (
          <div key={label} className={`${card} p-4`}>
            <div className="text-[12px] text-[var(--env-muted)] flex items-center gap-1.5">
              <BarChart3 className="h-3 w-3" />
              {label}
            </div>
            <div className="text-lg font-semibold mt-1">{value}</div>
          </div>
        ))}
      </div>

      <div className={`${card} p-5`}>
        <h3 className="text-sm font-bold">{t("n2faSignInsAndStorage")}</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-[12px] text-[var(--env-muted)]">
              <tr>
                <th className="py-1.5 pr-4 font-medium">{t("mailbox")}</th>
                <th className="py-1.5 pr-4 font-medium">{t("n2faOrPasskey")}</th>
                <th className="py-1.5 pr-4 font-medium">{t("failedSignIns7Days")}</th>
                <th className="py-1.5 font-medium">{t("storage")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const risk = byEmail.get(m.email.toLowerCase());
                return (
                  <tr key={m.email} className="border-t border-[var(--env-card-border)]">
                    <td className="py-2 pr-4 break-all">
                      {m.email}
                      {m.status !== "active" && <span className="ml-1.5 text-[var(--env-muted)]">({m.status})</span>}
                    </td>
                    <td className={`py-2 pr-4 ${m.has2fa ? "" : "font-medium text-[var(--env-warning)]"}`}>
                      {m.has2fa ? t("on") : t("notSetUp")}
                    </td>
                    <td className={`py-2 pr-4 ${risk && isRisky(risk) ? "font-medium text-[var(--env-warning)]" : ""}`}>
                      {risk ? `${risk.failures}${isRisky(risk) ? ", worth a look" : ""}` : t("none")}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {size(m.usedBytes)}
                      {m.quotaBytes > 0 && (
                        <span className="text-[var(--env-muted)]">
                          {" "}{t("ofSize", { size: size(m.quotaBytes) })}{Math.round((m.usedBytes / m.quotaBytes) * 100)}%)
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {report.mailboxes.length > FIRST_ROWS && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-3 px-3 py-1.5 rounded-xl border border-[var(--env-card-border)] text-xs font-semibold cursor-pointer"
          >
            {showAll ? t("showFewer") : t("showAllLength", { length: report.mailboxes.length })}
          </button>
        )}
      </div>
    </div>
  );
}
