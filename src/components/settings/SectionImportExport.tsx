"use client";

import Link from "next/link";
import { ArrowRight, Download, Upload } from "lucide-react";
import { SectionHeader, SettingCard, SettingRow } from "./SettingsUi";

export function SectionImportExport({ userRole }: { userRole: string }) {
  const isAdmin = userRole === "owner" || userRole === "admin";

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Import & export"
        description="Bring mail from Gmail, Microsoft 365, or IMAP, or download an archive of your mailbox."
      />

      <SettingCard
        title="Import mail"
        description="Migrate existing folders and messages using IMAP or .mbox/.eml archives."
      >
        <SettingRow
          label="Gmail, Microsoft 365 & IMAP migration"
          description="Resumable server-side IMAP sync with automatic deduplication."
        >
          {isAdmin ? (
            <Link
              href="/admin"
              style={{
                backgroundColor: "var(--env-accent)",
                color: "var(--env-on-accent)",
              }}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
            >
              Open Migration Wizard
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <span className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
              Contact your workspace admin to run domain migrations.
            </span>
          )}
        </SettingRow>

        <SettingRow
          label="Upload .mbox or .eml file"
          description="Import exported mailbox archives directly into your workspace."
        >
          {isAdmin ? (
            <Link
              href="/admin"
              style={{ borderColor: "var(--env-card-border)" }}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload in Admin Console
            </Link>
          ) : (
            <span className="text-xs text-[#4B5563] dark:text-[#B4BDC8]">
              Admin permission required
            </span>
          )}
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Export mailbox"
        description="Download all non-deleted messages in standard RFC 4155 .mbox format."
      >
        <SettingRow
          label="Export my mailbox (.mbox)"
          description="Includes Inbox, Sent, Drafts, Archive, and Spam."
        >
          <a
            href="/api/settings/export"
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Download .mbox
          </a>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
